import { describe, expect, it, vi } from "vitest";
import type { AuthorizedAgendaScope } from "../src/cache/agenda-keys.js";
import {
  createAgendaReader,
  readAgendaCache,
} from "../src/cache/redis-adapter.js";

const scope: AuthorizedAgendaScope = {
  actorId: "actor",
  sessionId: "session",
  ownerId: "owner",
  calendarId: "calendar",
  permissionsRevision: 1n,
  link: { id: "link", revision: 1n },
  representation: "month",
  representationVersion: "v1",
  dataRevision: 4n,
  queryKey: "fixture",
};

const limits = { timeoutMs: 5000, maxBytes: 1024 };

describe("AP59/80/119/688 isolated agenda reads", () => {
  it("bounds shared work, rechecks each session and ignores late cache bytes", async () => {
    vi.useFakeTimers();
    try {
      const stale = Promise.withResolvers<string>();
      const signals: AbortSignal[] = [];
      const read = createAgendaReader(async (_key, signal) => {
        signals.push(signal);
        return signals.length === 1 ? stale.promise : "current";
      }, limits);
      let valid = true;
      const fallback = async () => ({ scope, value: "from SQL" });
      const live = read(async () => scope, fallback);
      const revoked = read(async () => (valid ? scope : null), fallback);
      await vi.advanceTimersByTimeAsync(1);
      valid = false;
      await vi.advanceTimersByTimeAsync(limits.timeoutMs);
      expect(await live).toEqual({ status: "fresh", value: "from SQL" });
      expect(await revoked).toEqual({ status: "denied" });
      expect(signals).toHaveLength(1);
      expect(signals[0].aborted).toBe(true);
      stale.resolve("stale");
      expect(await read(async () => scope, fallback)).toEqual({
        status: "hit",
        value: "current",
      });
      expect(signals).toHaveLength(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it("measures UTF-8 bytes and rejects invalid limits before reading", async () => {
    const authorize = async () => scope;
    const load = async () => ({ scope, value: "fresh" });
    for (const value of [0, -1, NaN, 1.5, Infinity]) {
      expect(() =>
        createAgendaReader(async () => null, { ...limits, maxBytes: value }),
      ).toThrow(RangeError);
      expect(() =>
        createAgendaReader(async () => null, { ...limits, timeoutMs: value }),
      ).toThrow(RangeError);
    }
    const exact = createAgendaReader(async () => "Sí", {
      ...limits,
      maxBytes: 3,
    });
    const over = createAgendaReader(async () => "Sí", {
      ...limits,
      maxBytes: 2,
    });
    expect(await exact(authorize, load)).toEqual({
      status: "hit",
      value: "Sí",
    });
    expect(await over(authorize, load)).toEqual({
      status: "fresh",
      value: "fresh",
    });
  });
  it("shares a pending lookup but never the caller's permission check", async () => {
    const release = Promise.withResolvers<string>();
    let lookups = 0,
      checks = 0;
    const read = createAgendaReader(async () => {
      lookups++;
      return release.promise;
    }, limits);
    const first = read(
      async () => scope,
      async () => null,
    );
    const revoked = read(
      async () => (++checks === 1 ? scope : null),
      async () => null,
    );
    release.resolve("view");
    expect(await first).toEqual({ status: "hit", value: "view" });
    expect(await revoked).toEqual({ status: "denied" });
    expect(lookups).toBe(1);
    await read(
      async () => scope,
      async () => null,
    );
    expect(lookups).toBe(2);
  });
  it("isolates simultaneous lookups across contexts and revisions", async () => {
    const keys = new Set<string>();
    const read = createAgendaReader(async (key) => {
      keys.add(key);
      return key;
    }, limits);
    const scopes = [
      scope,
      { ...scope, ownerId: "other" },
      { ...scope, sessionId: "new" },
      { ...scope, permissionsRevision: 2n },
      { ...scope, dataRevision: 5n },
      { ...scope, representation: "day" },
      { ...scope, queryKey: "page2" },
    ];
    const results = await Promise.all(
      scopes.map((current) =>
        read(
          async () => current,
          async () => null,
        ),
      ),
    );
    expect(keys.size).toBe(scopes.length);
    expect(
      new Set(
        results.map((result) =>
          result.status === "hit" ? result.value : null,
        ),
      ),
    ).toEqual(keys);
  });
  it("discards failed lookups and only serves consistent authorized fallback data", async () => {
    let attempts = 0;
    const read = createAgendaReader(async () => {
      if (++attempts === 1) throw new Error("synthetic cache outage");
      return null;
    }, limits);
    const load = async () => ({ scope, value: "fresh" });
    expect(await read(async () => scope, load)).toEqual({
      status: "fresh",
      value: "fresh",
    });
    expect(
      await read(
        async () => scope,
        async () => ({
          ...(await load()),
          scope: { ...scope, dataRevision: 3n },
        }),
      ),
    ).toEqual({ status: "miss" });
    expect(
      await read(
        async () => scope,
        async () => null,
      ),
    ).toEqual({ status: "denied" });
    expect(
      await read(
        async () => scope,
        async () => {
          throw new Error("source unavailable");
        },
      ),
    ).toEqual({ status: "authority-unavailable" });
    expect(attempts).toBe(4);
  });
  it("does not load after a revocation during outage or expose a late source response", async () => {
    let current: AuthorizedAgendaScope | null = scope,
      loads = 0;
    const authorize = async () => current;
    const load = async () => {
      loads++;
      current = null;
      return { scope, value: "private" };
    };
    const failing = createAgendaReader(async () => {
      current = null;
      throw new Error("cache");
    }, limits);
    expect(await failing(authorize, load)).toEqual({ status: "denied" });
    expect(loads).toBe(0);
    current = scope;
    const read = createAgendaReader(async () => null, limits);
    expect(await read(authorize, load)).toEqual({ status: "denied" });
    expect(loads).toBe(1);
  });
});

describe("AP688 simulated cache response revalidation", () => {
  it("withholds hits after revocation or a changed authorized scope", async () => {
    for (const after of [
      null,
      { ...scope, sessionId: "new" },
      { ...scope, permissionsRevision: 2n },
      { ...scope, link: null },
      { ...scope, link: { id: "link", revision: 2n } },
      { ...scope, dataRevision: 5n },
      { ...scope, representationVersion: "v2" },
    ]) {
      let current: AuthorizedAgendaScope | null = scope;
      const result = await readAgendaCache(
        async () => current,
        async () => {
          current = after;
          return "previous view";
        },
      );
      expect(result).toEqual({ status: after === null ? "denied" : "miss" });
    }
  });

  it("returns no payload if the second authorization check fails", async () => {
    let available = true;
    const result = await readAgendaCache(
      async () => {
        if (!available) throw new Error("simulated authority failure");
        return scope;
      },
      async () => {
        available = false;
        return "cached fixture";
      },
    );
    expect(result).toEqual({ status: "authority-unavailable" });
  });

  it("only rechecks on a hit and accepts a fresh, equivalent scope", async () => {
    const calls: string[] = [];
    const resolve = async () => {
      calls.push("authority");
      return { ...scope };
    };
    expect(
      await readAgendaCache(resolve, async () => {
        calls.push("lookup");
        return "ok";
      }),
    ).toEqual({ status: "hit", value: "ok" });
    expect(calls).toEqual(["authority", "lookup", "authority"]);
    calls.length = 0;
    expect(await readAgendaCache(resolve, async () => null)).toEqual({
      status: "miss",
    });
    expect(calls).toEqual(["authority"]);
  });
});
