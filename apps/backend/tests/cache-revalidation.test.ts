import { describe, expect, it } from "vitest";
import type { AuthorizedAgendaScope } from "../src/cache/agenda-keys.js";
import { readAgendaCache } from "../src/cache/redis-adapter.js";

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
