import { describe, expect, it, vi } from "vitest";
import { requireOptionalNativeModule } from "expo";
import { createOfflineGate } from "../src/offline/offline-gate";
import {
  createAndroidNativePurgeProvider,
  createPurgeCandidate,
} from "../src/offline/purge-candidate";
import {
  canInitializeAndroidOfflineLedger,
  createSecurePurgeLedgerCandidate,
} from "../src/offline/secure-purge-ledger-candidate";
import { provisionOfflineKey } from "../src/offline/secure-key-store";
import { createAndroidOfflineSnapshot } from "../src/offline/sqlcipher-candidate";
import { createOwnAgendaScopeRevalidator } from "../src/offline/android-persistent-clock-candidate";
import {
  assessOfflineLease,
  OFFLINE_LEASE_MS,
  offlineCivilWindow,
  loadOwnAgendaSnapshot,
} from "../src/offline/policy";

const secureStore = vi.hoisted(() => {
  const values = new Map<string, string>();
  const events: string[] = [];
  return {
    values,
    events,
    getItemAsync: vi.fn(async (key: string) => values.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
    deleteItemAsync: vi.fn(async (key: string) => {
      events.push("key-delete");
      values.delete(key);
    }),
  };
});

const getRandomBytesAsync = vi.hoisted(() => vi.fn());
const openDatabaseAsync = vi.hoisted(() => vi.fn());
vi.mock("expo-sqlite", () => ({ openDatabaseAsync }));
vi.mock("expo-crypto", () => ({
  getRandomBytesAsync,
  randomUUID: () => "11111111-1111-4111-a111-111111111111",
}));

vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "when-unlocked-device-only",
  getItemAsync: secureStore.getItemAsync,
  setItemAsync: secureStore.setItemAsync,
  deleteItemAsync: secureStore.deleteItemAsync,
}));

vi.mock("expo", () => ({
  requireOptionalNativeModule: vi.fn(() => null),
}));

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove() {} }),
  },
}));

function gateWithElapsed(elapsed: () => number | null) {
  const markPurgeRequired = vi.fn(async () => {});
  const purgeScope = vi.fn(async () => {});
  const unlockDevice = vi.fn(async () => true);
  const gate = createOfflineGate({
    trustedElapsedMs: async () => elapsed(),
    unlockDevice,
    markPurgeRequired,
    purgeScope,
  });
  return { gate, markPurgeRequired, purgeScope, unlockDevice };
}

describe("S01 offline authorization lifecycle", () => {
  const ownScope = {
    origin: "https://agenda.example.test",
    actorId: "00000000-0000-4000-8000-000000000017",
    ownerId: "00000000-0000-4000-8000-000000000017",
    sessionId: "00000000-0000-4000-8000-000000000018",
  };

  it("revalidates the own-agenda owner between matching authenticated sessions", async () => {
    const transport = {
      loadCurrentSession: vi
        .fn()
        .mockResolvedValue({ status: "active", id: ownScope.sessionId }),
      read: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            calendarId: "00000000-0000-4000-8000-000000000019",
            ownerId: ownScope.ownerId,
          }),
          { status: 200 },
        ),
      ),
    };
    const revalidate = createOwnAgendaScopeRevalidator(
      ownScope,
      ownScope.origin,
      transport,
    );

    await expect(revalidate()).resolves.toEqual(ownScope);
    expect(transport.loadCurrentSession).toHaveBeenCalledTimes(2);
    expect(transport.read).toHaveBeenCalledTimes(1);
    expect(transport.read).toHaveBeenCalledWith("/api/v1/appointments/mine");
  });

  it("fails closed for changed, stale, revoked or mismatched sessions", async () => {
    const firstSessionMismatch = {
      loadCurrentSession: vi.fn().mockResolvedValue({
        status: "active",
        id: "00000000-0000-4000-8000-000000000099",
      }),
      read: vi.fn(),
    };
    await expect(
      createOwnAgendaScopeRevalidator(
        ownScope,
        ownScope.origin,
        firstSessionMismatch,
      )(),
    ).resolves.toBeNull();
    expect(firstSessionMismatch.read).not.toHaveBeenCalled();

    const sessionChangedAfterRead = {
      loadCurrentSession: vi
        .fn()
        .mockResolvedValueOnce({ status: "active", id: ownScope.sessionId })
        .mockResolvedValueOnce({ status: "stale" }),
      read: vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            calendarId: "00000000-0000-4000-8000-000000000019",
            ownerId: ownScope.ownerId,
          }),
          { status: 200 },
        ),
      ),
    };
    await expect(
      createOwnAgendaScopeRevalidator(
        ownScope,
        ownScope.origin,
        sessionChangedAfterRead,
      )(),
    ).resolves.toBeNull();
  });

  it("rejects non-200, malformed and delegated-owner agenda responses", async () => {
    const responses = [
      new Response(null, { status: 404 }),
      new Response(JSON.stringify({ ownerId: ownScope.ownerId }), {
        status: 200,
      }),
      new Response(
        JSON.stringify({
          calendarId: "00000000-0000-4000-8000-000000000019",
          ownerId: "00000000-0000-4000-8000-000000000020",
        }),
        { status: 200 },
      ),
    ];
    for (const response of responses) {
      const transport = {
        loadCurrentSession: vi
          .fn()
          .mockResolvedValue({ status: "active", id: ownScope.sessionId }),
        read: vi.fn().mockResolvedValue(response),
      };
      await expect(
        createOwnAgendaScopeRevalidator(ownScope, ownScope.origin, transport)(),
      ).resolves.toBeNull();
    }

    const delegatedScope = {
      ...ownScope,
      ownerId: "00000000-0000-4000-8000-000000000020",
    };
    const delegatedTransport = {
      loadCurrentSession: vi.fn(),
      read: vi.fn(),
    };
    await expect(
      createOwnAgendaScopeRevalidator(
        delegatedScope,
        ownScope.origin,
        delegatedTransport,
      )(),
    ).resolves.toBeNull();
    expect(delegatedTransport.loadCurrentSession).not.toHaveBeenCalled();
  });

  it("rejects an origin mismatch or non-HTTPS origin", async () => {
    const transport = {
      loadCurrentSession: vi.fn(),
      read: vi.fn(),
    };
    await expect(
      createOwnAgendaScopeRevalidator(
        ownScope,
        "http://agenda.example.test",
        transport,
      )(),
    ).resolves.toBeNull();
    await expect(
      createOwnAgendaScopeRevalidator(
        ownScope,
        "https://other.example.test",
        transport,
      )(),
    ).resolves.toBeNull();
    expect(transport.loadCurrentSession).not.toHaveBeenCalled();
  });

  it("fails closed when server elapsed time is unavailable", async () => {
    const { gate, unlockDevice, markPurgeRequired } = gateWithElapsed(
      () => null,
    );

    await expect(gate.unlock()).resolves.toBe(false);
    expect(gate.getState()).toBe("locked");
    expect(unlockDevice).not.toHaveBeenCalled();
    expect(markPurgeRequired).not.toHaveBeenCalled();
  });

  it("accepts only a lease shorter than 168 hours and expires at the boundary", async () => {
    expect(assessOfflineLease(OFFLINE_LEASE_MS - 1).state).toBe("valid");
    expect(assessOfflineLease(OFFLINE_LEASE_MS).state).toBe("expired");

    const { gate, markPurgeRequired, purgeScope, unlockDevice } =
      gateWithElapsed(() => OFFLINE_LEASE_MS);
    await expect(gate.unlock()).resolves.toBe(false);
    expect(unlockDevice).not.toHaveBeenCalled();
    expect(markPurgeRequired).toHaveBeenCalledOnce();
    expect(purgeScope).toHaveBeenCalledOnce();
    expect(gate.getState()).toBe("locked");
  });

  it("does not extend authorization by unlocking again", async () => {
    let elapsed = 1;
    const { gate } = gateWithElapsed(() => elapsed);

    await expect(gate.unlock()).resolves.toBe(true);
    elapsed = OFFLINE_LEASE_MS - 1;
    await expect(gate.unlock()).resolves.toBe(true);
    elapsed = OFFLINE_LEASE_MS;
    await expect(gate.unlock()).resolves.toBe(false);
    expect(gate.getState()).toBe("locked");
  });

  it("locks synchronously on background and clears a read that resolves late", async () => {
    const { gate } = gateWithElapsed(() => 1);
    expect(await gate.unlock()).toBe(true);

    let finishRead!: (value: Uint8Array) => void;
    const pendingRead = gate.read(
      () =>
        new Promise<Uint8Array>((resolve) => {
          finishRead = resolve;
        }),
    );
    await vi.waitFor(() => expect(finishRead).toBeTypeOf("function"));
    gate.lock();
    const bytes = new Uint8Array([9, 8, 7]);
    finishRead(bytes);

    await expect(pendingRead).resolves.toBeNull();
    expect(bytes).toEqual(new Uint8Array([0, 0, 0]));
    expect(gate.getState()).toBe("locked");
  });

  it("records purge intent before deletion and waits for pending storage writes", async () => {
    const order: string[] = [];
    let finishWrite!: () => void;
    const gate = createOfflineGate({
      trustedElapsedMs: async () => 1,
      unlockDevice: async () => true,
      markPurgeRequired: async () => {
        order.push("mark");
      },
      purgeScope: async () => {
        order.push("purge");
      },
    });
    await gate.unlock();
    const write = gate.write(
      () =>
        new Promise<void>((resolve) => {
          finishWrite = () => {
            order.push("write-settled");
            resolve();
          };
        }),
    );
    await vi.waitFor(() => expect(finishWrite).toBeTypeOf("function"));
    const purge = gate.purgeScope();
    await Promise.resolve();
    expect(order).toEqual(["mark"]);

    finishWrite();
    await write;
    await expect(purge).resolves.toBe(true);
    expect(order).toEqual(["mark", "write-settled", "purge"]);
  });

  it("uses the 121-day civil window with an exclusive next-day bound", () => {
    expect(offlineCivilWindow("2026-12-17")).toEqual({
      startInclusive: "2026-11-17",
      endExclusive: "2027-03-18",
    });
    expect(offlineCivilWindow("2024-02-29")).toEqual({
      startInclusive: "2024-01-30",
      endExclusive: "2024-05-30",
    });
  });

  it("keeps the purge marker until native file absence and directory durability are confirmed", async () => {
    const handle = "a".repeat(32);
    secureStore.values.clear();
    secureStore.events.length = 0;
    secureStore.values.set(`agenda.offline.key.${handle}`, "b".repeat(64));
    let marked = false;
    const candidate = createPurgeCandidate({
      handle,
      ledger: {
        mark: async () => {
          secureStore.events.push("mark");
          marked = true;
        },
        isMarked: async () => marked,
        clear: async () => {
          secureStore.events.push("clear");
          marked = false;
        },
      },
      closeStore: async () => {
        secureStore.events.push("close");
      },
      deleteClockAnchor: async () => {
        secureStore.events.push("clock-delete");
        return true;
      },
      native: {
        removeAndConfirm: async () => {
          secureStore.events.push("native-delete");
          return {
            handle,
            scopeVersion: "android-no-backup-v1",
            standardBackupExclusion: "confirmed",
            database: "absent",
            wal: "unconfirmed",
            shm: "absent",
            journal: "absent",
            backups: "unconfirmed",
            durable: false,
          };
        },
      },
    });

    await expect(candidate.start()).resolves.toBe("pending");
    expect(secureStore.events).toEqual([
      "mark",
      "close",
      "clock-delete",
      "key-delete",
      "native-delete",
    ]);
    expect(marked).toBe(true);
    expect(secureStore.values.has(`agenda.offline.key.${handle}`)).toBe(false);
  });

  it("clears the durable purge marker only after all native files are absent", async () => {
    const handle = "c".repeat(32);
    secureStore.values.clear();
    secureStore.events.length = 0;
    secureStore.values.set(`agenda.offline.key.${handle}`, "d".repeat(64));
    let marked = false;
    const candidate = createPurgeCandidate({
      handle,
      ledger: {
        mark: async () => {
          secureStore.events.push("mark");
          marked = true;
        },
        isMarked: async () => marked,
        clear: async () => {
          secureStore.events.push("clear");
          marked = false;
        },
      },
      closeStore: async () => {
        secureStore.events.push("close");
      },
      deleteClockAnchor: async () => {
        secureStore.events.push("clock-delete");
        return true;
      },
      native: {
        removeAndConfirm: async () => {
          secureStore.events.push("native-delete");
          return {
            handle,
            scopeVersion: "android-no-backup-v1",
            standardBackupExclusion: "confirmed",
            database: "absent",
            wal: "absent",
            shm: "absent",
            journal: "absent",
            backups: "unconfirmed",
            durable: true,
          };
        },
      },
    });

    await expect(candidate.start()).resolves.toBe("complete");
    expect(secureStore.events).toEqual([
      "mark",
      "close",
      "clock-delete",
      "key-delete",
      "native-delete",
      "clear",
    ]);
    expect(marked).toBe(false);
  });

  it("does not infer backup absence from local noBackupFilesDir deletion", async () => {
    const handle = "e".repeat(32);
    const result = {
      handle,
      scopeVersion: "android-no-backup-v1",
      standardBackupExclusion: "confirmed",
      database: "absent",
      wal: "absent",
      shm: "absent",
      journal: "absent",
      backups: "unconfirmed",
      durable: true,
    } as const;
    vi.mocked(requireOptionalNativeModule).mockReturnValue({
      databaseDirectory: async () =>
        "C:/synthetic/noBackupFilesDir/agenda-offline-v1",
      registerOfflineScope: async () => "android-no-backup-v1",
      removeAndConfirm: async () => result,
    } as never);

    try {
      const provider = createAndroidNativePurgeProvider();
      await expect(provider.removeAndConfirm(handle)).resolves.toEqual(result);
    } finally {
      vi.mocked(requireOptionalNativeModule).mockReturnValue(null as never);
    }
  });

  it("completes local purge without claiming external-backup deletion", async () => {
    const handle = "f".repeat(32);
    secureStore.values.clear();
    secureStore.events.length = 0;
    secureStore.values.set(`agenda.offline.key.${handle}`, "a".repeat(64));
    let marked = false;
    const candidate = createPurgeCandidate({
      handle,
      ledger: {
        mark: async () => {
          marked = true;
        },
        isMarked: async () => marked,
        clear: async () => {
          marked = false;
        },
      },
      closeStore: async () => {},
      deleteClockAnchor: async () => true,
      native: {
        removeAndConfirm: async () => ({
          handle,
          scopeVersion: "android-no-backup-v1",
          standardBackupExclusion: "confirmed",
          database: "absent",
          wal: "absent",
          shm: "absent",
          journal: "absent",
          backups: "unconfirmed",
          durable: true,
        }),
      },
    });

    await expect(candidate.start()).resolves.toBe("complete");
    expect(marked).toBe(false);
    expect(secureStore.values.has(`agenda.offline.key.${handle}`)).toBe(false);
  });

  it("keeps purge pending for an unrecognized scope or uncertain backup policy", async () => {
    const handle = "3".repeat(32);
    secureStore.values.clear();
    secureStore.values.set(`agenda.offline.key.${handle}`, "c".repeat(64));
    let marked = false;
    const candidate = createPurgeCandidate({
      handle,
      ledger: {
        mark: async () => {
          marked = true;
        },
        isMarked: async () => marked,
        clear: async () => {
          marked = false;
        },
      },
      closeStore: async () => {},
      deleteClockAnchor: async () => true,
      native: {
        removeAndConfirm: async () => ({
          handle,
          scopeVersion: "unconfirmed",
          standardBackupExclusion: "unconfirmed",
          database: "absent",
          wal: "absent",
          shm: "absent",
          journal: "absent",
          backups: "unconfirmed",
          durable: true,
        }),
      },
    });

    await expect(candidate.start()).resolves.toBe("pending");
    expect(marked).toBe(true);
  });

  it("recovers a native pending marker after a crash before SecureStore update", async () => {
    const handle = "1".repeat(32);
    secureStore.values.clear();
    secureStore.values.set(
      "agenda.offline.purge-ledger.v1",
      JSON.stringify({ format: 1, entries: [{ handle, pending: false }] }),
    );
    const markers = new Map<string, string>();
    vi.mocked(requireOptionalNativeModule).mockReturnValue({
      registerOfflineScope: async () => "android-no-backup-v1",
      databaseDirectory: async () =>
        "/synthetic/noBackupFilesDir/agenda-offline-v1",
      readPurgeMarker: async (scope: string) => markers.get(scope) ?? "absent",
      markPurgeMarker: async (scope: string) => {
        markers.set(scope, "pending");
        return "pending";
      },
      clearPurgeMarker: async (scope: string) => {
        markers.delete(scope);
        return "absent";
      },
    } as never);

    try {
      const first = createSecurePurgeLedgerCandidate();
      secureStore.setItemAsync.mockRejectedValueOnce(
        new Error("simulated interruption after native marker fsync"),
      );
      await expect(first.mark(handle)).rejects.toThrow(
        "simulated interruption",
      );
      expect(markers.get(handle)).toBe("pending");

      const restored = createSecurePurgeLedgerCandidate();
      await expect(restored.isMarked(handle)).resolves.toBe(true);
      await restored.clear(handle);
      await expect(restored.isMarked(handle)).resolves.toBe(false);
      expect(markers.has(handle)).toBe(false);
    } finally {
      vi.mocked(requireOptionalNativeModule).mockReturnValue(null as never);
    }
  });

  it("registers a fresh handle only in the versioned noBackupFilesDir namespace", async () => {
    const handle = "4".repeat(32);
    secureStore.values.clear();
    secureStore.values.set(
      "agenda.offline.purge-ledger.v1",
      JSON.stringify({ format: 1, entries: [] }),
    );
    const calls: string[] = [];
    vi.mocked(requireOptionalNativeModule).mockReturnValue({
      registerOfflineScope: async (scope: string) => {
        calls.push(`register:${scope}`);
        return "android-no-backup-v1";
      },
      databaseDirectory: async (scope: string) => {
        calls.push(`directory:${scope}`);
        return "/synthetic/noBackupFilesDir/agenda-offline-v1";
      },
      readPurgeMarker: async (scope: string) => {
        calls.push(`marker:${scope}`);
        return "absent";
      },
      markPurgeMarker: async () => "pending",
      clearPurgeMarker: async () => "absent",
      removeAndConfirm: async () => ({}),
    } as never);

    try {
      await createSecurePurgeLedgerCandidate().register(handle);
      expect(calls).toEqual([
        `register:${handle}`,
        `directory:${handle}`,
        `marker:${handle}`,
      ]);
      expect(
        JSON.parse(
          secureStore.values.get("agenda.offline.purge-ledger.v1") ?? "{}",
        ).entries,
      ).toEqual([{ handle, pending: false }]);
    } finally {
      vi.mocked(requireOptionalNativeModule).mockReturnValue(null as never);
    }
  });

  it("rejects a full ledger before creating a native scope marker", async () => {
    const entries = Array.from({ length: 32 }, (_, index) => ({
      handle: index.toString(16).padStart(32, "0"),
      pending: false,
    }));
    const handle = "f".repeat(32);
    secureStore.values.clear();
    secureStore.values.set(
      "agenda.offline.purge-ledger.v1",
      JSON.stringify({ format: 1, entries }),
    );
    const registerOfflineScope = vi.fn(async () => "android-no-backup-v1");
    vi.mocked(requireOptionalNativeModule).mockReturnValue({
      registerOfflineScope,
      databaseDirectory: async () =>
        "/synthetic/noBackupFilesDir/agenda-offline-v1",
      readPurgeMarker: async () => "absent",
      markPurgeMarker: async () => "pending",
      clearPurgeMarker: async () => "absent",
      removeAndConfirm: async () => ({}),
    } as never);

    try {
      await expect(
        createSecurePurgeLedgerCandidate().register(handle),
      ).rejects.toThrow("Purge ledger full");
      expect(registerOfflineScope).not.toHaveBeenCalled();
    } finally {
      vi.mocked(requireOptionalNativeModule).mockReturnValue(null as never);
    }
  });

  it("retries the same native scope safely if SecureStore fails after registration", async () => {
    const handle = "5".repeat(32);
    secureStore.values.clear();
    secureStore.values.set(
      "agenda.offline.purge-ledger.v1",
      JSON.stringify({ format: 1, entries: [] }),
    );
    const registered = new Set<string>();
    const registerOfflineScope = vi.fn(async (scope: string) => {
      registered.add(scope);
      return "android-no-backup-v1";
    });
    const clearPurgeMarker = vi.fn(async () => "absent");
    vi.mocked(requireOptionalNativeModule).mockReturnValue({
      registerOfflineScope,
      databaseDirectory: async () =>
        "/synthetic/noBackupFilesDir/agenda-offline-v1",
      readPurgeMarker: async () => "absent",
      markPurgeMarker: async () => "pending",
      clearPurgeMarker,
      removeAndConfirm: async () => ({}),
    } as never);

    try {
      const ledger = createSecurePurgeLedgerCandidate();
      secureStore.setItemAsync.mockRejectedValueOnce(
        new Error("simulated SecureStore write failure"),
      );
      await expect(ledger.register(handle)).rejects.toThrow(
        "simulated SecureStore write failure",
      );
      expect(registered.has(handle)).toBe(true);
      expect(clearPurgeMarker).not.toHaveBeenCalled();

      await ledger.register(handle);
      expect(registerOfflineScope).toHaveBeenCalledTimes(2);
      expect(registered.has(handle)).toBe(true);
      expect(clearPurgeMarker).not.toHaveBeenCalled();
      expect(
        JSON.parse(
          secureStore.values.get("agenda.offline.purge-ledger.v1") ?? "{}",
        ).entries,
      ).toEqual([{ handle, pending: false }]);
    } finally {
      vi.mocked(requireOptionalNativeModule).mockReturnValue(null as never);
    }
  });

  it("fails closed when Android marker state is corrupt or ambiguous", async () => {
    const handle = "2".repeat(32);
    secureStore.values.clear();
    secureStore.values.set(
      "agenda.offline.purge-ledger.v1",
      JSON.stringify({ format: 1, entries: [{ handle, pending: false }] }),
    );
    vi.mocked(requireOptionalNativeModule).mockReturnValue({
      registerOfflineScope: async () => "unconfirmed",
      databaseDirectory: async () => null,
      readPurgeMarker: async () => "unconfirmed",
      markPurgeMarker: async () => "unconfirmed",
      clearPurgeMarker: async () => "unconfirmed",
    } as never);

    try {
      const ledger = createSecurePurgeLedgerCandidate();
      await expect(ledger.isMarked(handle)).rejects.toThrow(
        "Android purge marker unavailable",
      );
      await expect(ledger.mark(handle)).rejects.toThrow(
        "Android purge marker not durable",
      );
    } finally {
      vi.mocked(requireOptionalNativeModule).mockReturnValue(null as never);
    }
  });
});

const lifecycleHour = 60 * 60 * 1000;

it("exposes lease warnings without opening a vault and purges on a foreground expiry check", async () => {
  let elapsed = OFFLINE_LEASE_MS - 48 * lifecycleHour;
  const cleanup: string[] = [];
  const unlockDevice = vi.fn(async () => true);
  const read = vi.fn(async () => new Uint8Array([1]));
  const gate = createOfflineGate({
    trustedElapsedMs: async () => elapsed,
    unlockDevice,
    markPurgeRequired: async () => {
      cleanup.push("intent");
    },
    purgeScope: async () => {
      cleanup.push("delete");
    },
  });

  for (const remainingHours of [48, 24, 1]) {
    elapsed = OFFLINE_LEASE_MS - remainingHours * lifecycleHour;
    expect(await gate.checkLease()).toEqual({
      state: "valid",
      remainingMs: remainingHours * lifecycleHour,
      warningsDueHours: [48, 24, 1].filter((value) => remainingHours <= value),
    });
    expect(gate.getState()).toBe("locked");
  }
  expect(unlockDevice).not.toHaveBeenCalled();
  expect(await gate.unlock()).toBe(true);
  gate.lock();
  elapsed = OFFLINE_LEASE_MS;
  expect(await gate.checkLease()).toEqual({
    state: "expired",
    purgeRequired: true,
  });
  expect(cleanup).toEqual(["intent", "delete"]);
  expect(await gate.read(read)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("discards an expiry sample taken before the foreground lock", async () => {
  let finish: (elapsed: number) => void = () => {};
  const deleteScope = vi.fn(async () => {});
  const gate = createOfflineGate({
    trustedElapsedMs: () =>
      new Promise<number>((resolve) => {
        finish = resolve;
      }),
    unlockDevice: async () => true,
    markPurgeRequired: async () => {},
    purgeScope: deleteScope,
  });

  const check = gate.checkLease();
  gate.lock();
  finish(OFFLINE_LEASE_MS);
  expect(await check).toEqual({ state: "unverifiable" });
  expect(deleteScope).not.toHaveBeenCalled();
  expect(gate.getState()).toBe("locked");
});
describe("Android offline key and ledger initialization", () => {
  const handle = "c".repeat(32);
  const key = "agenda.offline.key." + handle;

  it("stores a 256-bit key from native entropy and clears the temporary bytes", async () => {
    const bytes = new Uint8Array(32).fill(0x9c);
    getRandomBytesAsync.mockResolvedValueOnce(bytes);
    try {
      await provisionOfflineKey(handle);
      expect(getRandomBytesAsync).toHaveBeenCalledWith(32);
      expect(secureStore.values.get(key)).toBe("9c".repeat(32));
      expect(bytes.every((byte) => byte === 0)).toBe(true);
    } finally {
      secureStore.values.delete(key);
    }
  });

  it("keeps the vault unprovisioned when native entropy is unavailable", async () => {
    getRandomBytesAsync.mockRejectedValueOnce(new Error("No secure module"));
    await expect(provisionOfflineKey(handle)).rejects.toThrow(
      "No secure module",
    );
    expect(secureStore.values.has(key)).toBe(false);
  });

  it("only initializes an empty ledger on confirmed absence of the native namespace", async () => {
    const ledgerKey = "agenda.offline.purge-ledger.v1";
    secureStore.values.delete(ledgerKey);
    const ledger = createSecurePurgeLedgerCandidate();
    const mock = vi.mocked(requireOptionalNativeModule);
    mock.mockReturnValueOnce(null);
    try {
      await expect(
        ledger.initializeEmpty(canInitializeAndroidOfflineLedger),
      ).rejects.toThrow("Cannot initialize purge ledger");
      expect(secureStore.values.has(ledgerKey)).toBe(false);
      mock.mockReturnValueOnce({
        canInitializeOfflineLedger: async () => true,
      });
      await expect(
        ledger.initializeEmpty(canInitializeAndroidOfflineLedger),
      ).resolves.toBeUndefined();
      expect(secureStore.values.get(ledgerKey)).toBe(
        '{"format":1,"entries":[]}',
      );
    } finally {
      secureStore.values.delete(ledgerKey);
    }
  });
});
describe("own agenda snapshot", () => {
  const id = "00000000-0000-4000-8000-000000000018";
  const day = "2026-12-18";
  function page(items: unknown[], nextCursor: string | null = null) {
    return Response.json({ items, nextCursor });
  }

  it("captures all three authorized windows and excludes fields not needed for the offline list", async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(
        page(
          [
            {
              id,
              title: "Ficticia",
              version: 1,
              type: "TIMED",
              startsAt: day + "T20:00:00Z",
              endsAt: null,
              notes: "no copiar",
            },
          ],
          "next",
        ),
      )
      .mockResolvedValueOnce(page([]))
      .mockResolvedValueOnce(
        page([
          {
            id,
            title: "Día ficticio",
            version: 1,
            type: "DATE_ONLY",
            startDate: day,
          },
        ]),
      )
      .mockResolvedValueOnce(
        page([
          {
            id,
            title: "Bloque ficticio",
            version: 1,
            type: "ALL_DAY",
            startDate: day,
            endDate: "2026-12-22",
          },
        ]),
      );
    const result = await loadOwnAgendaSnapshot(read, day);
    expect(result).toEqual([
      {
        id,
        title: "Ficticia",
        version: 1,
        type: "TIMED",
        starts: day + "T20:00:00Z",
        ends: null,
      },
      {
        id,
        title: "Día ficticio",
        version: 1,
        type: "DATE_ONLY",
        starts: day,
        ends: null,
      },
      {
        id,
        title: "Bloque ficticio",
        version: 1,
        type: "ALL_DAY",
        starts: day,
        ends: "2026-12-22",
      },
    ]);
    expect(read).toHaveBeenNthCalledWith(2, {
      type: "TIMED",
      rangeStart: new Date("2026-11-18T00:00:00").toISOString(),
      rangeEnd: new Date("2027-03-19T00:00:00").toISOString(),
      cursor: "next",
    });
    expect(read).toHaveBeenNthCalledWith(3, {
      type: "DATE_ONLY",
      startDate: "2026-11-18",
      endDate: "2027-03-19",
    });
  });

  it.each([undefined, 0, 1.5])(
    "discards a snapshot with an invalid appointment version %s",
    async (version) => {
      const read = vi
        .fn()
        .mockResolvedValueOnce(
          page([
            {
              id,
              title: "Ficticia",
              version,
              type: "DATE_ONLY",
              startDate: day,
            },
          ]),
        );
      await expect(loadOwnAgendaSnapshot(read, day)).resolves.toBeNull();
    },
  );

  it("discards the whole snapshot when a next page is denied or repeats a cursor", async () => {
    const item = {
      id,
      title: "Ficticia",
      version: 1,
      type: "TIMED",
      startsAt: day + "T20:00:00Z",
      endsAt: null,
    };
    const denied = vi
      .fn()
      .mockResolvedValueOnce(page([item], "next"))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(loadOwnAgendaSnapshot(denied, day)).resolves.toBeNull();
    const repeated = vi
      .fn()
      .mockResolvedValueOnce(page([item], "next"))
      .mockResolvedValueOnce(
        page([{ ...item, id: "00000000-0000-4000-8000-000000000019" }], "next"),
      );
    await expect(loadOwnAgendaSnapshot(repeated, day)).resolves.toBeNull();
  });
});
it("mounts the Android snapshot lifecycle, permits only a valid lease and purges before a late read", async () => {
  secureStore.values.clear();
  secureStore.events.length = 0;
  const registration = new Set<string>();
  const marked = new Set<string>();
  const ownerId = "00000000-0000-4000-8000-000000000017";
  const sessionId = "00000000-0000-4000-8000-000000000018";
  const scope = {
    origin: "https://agenda.example.test",
    ownerId,
    actorId: ownerId,
    sessionId,
  };
  const items = [
    {
      id: "00000000-0000-4000-8000-000000000021",
      title: "Cita ficticia",
      version: 1,
      type: "DATE_ONLY" as const,
      starts: "2026-12-18",
      ends: null,
    },
  ];
  let elapsedMs = 100;
  let databaseHasScope = false;
  let payload: Uint8Array | null = null;
  const openCount = () => openDatabaseAsync.mock.calls.length;
  const native = {
    canInitializeOfflineLedger: async () => registration.size === 0,
    registerOfflineScope: async (handle: string) => {
      registration.add(handle);
      return "android-no-backup-v1";
    },
    databaseDirectory: async () =>
      "/synthetic/noBackupFilesDir/agenda-offline-v1",
    readPurgeMarker: async (handle: string) =>
      marked.has(handle) ? "pending" : "absent",
    markPurgeMarker: async (handle: string) => {
      marked.add(handle);
      return "pending";
    },
    clearPurgeMarker: async (handle: string) => {
      marked.delete(handle);
      return "absent";
    },
    sample: async () => ({
      source: "android.elapsedRealtime.bootCount",
      bootCount: 5,
      elapsedMs,
      processToken: sessionId,
    }),
    removeAndConfirm: async (handle: string) => {
      expect(marked.has(handle)).toBe(true);
      payload = null;
      databaseHasScope = false;
      return {
        handle,
        scopeVersion: "android-no-backup-v1",
        standardBackupExclusion: "confirmed",
        database: "absent",
        wal: "absent",
        shm: "absent",
        journal: "absent",
        backups: "unconfirmed",
        durable: true,
      };
    },
  };
  const connection = {
    closeAsync: vi.fn(async () => {}),
    getFirstAsync: async (query: string) => {
      if (query === "PRAGMA cipher_version")
        return { cipher_version: "synthetic" };
      if (query.includes("COUNT") || query.includes("count(*)"))
        return { count: 1 };
      if (query.includes("sqlite_master"))
        return databaseHasScope ? { name: "scope_metadata" } : null;
      if (query.includes("FROM scope_metadata"))
        return { account_id: ownerId, owner_id: ownerId };
      return payload ? { payload: payload.slice() } : null;
    },
    execAsync: async () => {},
    withTransactionAsync: async (operation: () => Promise<void>) => operation(),
    runAsync: async (query: string, ...params: unknown[]) => {
      if (query.startsWith("INSERT INTO scope_metadata"))
        databaseHasScope = true;
      if (query.startsWith("INSERT INTO payloads"))
        payload = (params[2] as Uint8Array).slice();
    },
  };
  vi.mocked(requireOptionalNativeModule).mockReturnValue(native as never);
  openDatabaseAsync.mockResolvedValue(connection);
  getRandomBytesAsync.mockResolvedValueOnce(new Uint8Array(32).fill(0x4c));
  const setSecureItem = secureStore.setItemAsync.getMockImplementation();
  if (!setSecureItem)
    throw new Error("Synthetic store implementation required");
  let failEnrollment = true;
  secureStore.setItemAsync.mockImplementation(async (key, value) => {
    if (key === "agenda.offline.enrollment.v1" && failEnrollment) {
      failEnrollment = false;
      throw new Error("Simulated interrupted enrollment");
    }
    await setSecureItem(key, value);
  });
  const authenticate = vi.fn(async () => true);
  const snapshot = createAndroidOfflineSnapshot(scope.origin, authenticate);
  try {
    await expect(
      snapshot.capture(scope, async () => ({ scope, items })),
    ).resolves.toBe("unavailable");
    expect(secureStore.values.get("agenda.offline.purge-ledger.v1")).toBe(
      '{"format":1,"entries":[]}',
    );
    expect(openCount()).toBe(0);
    expect(marked.size).toBe(0);

    await expect(
      snapshot.capture(scope, async () => ({ scope, items })),
    ).resolves.toBe("saved");
    expect(openCount()).toBe(1);
    expect(connection.closeAsync).toHaveBeenCalledTimes(1);
    await expect(snapshot.open()).resolves.toEqual(items);
    expect(openCount()).toBe(2);
    snapshot.lock();
    elapsedMs += OFFLINE_LEASE_MS;
    await expect(snapshot.open()).resolves.toBeNull();
    expect(openCount()).toBe(2);
    expect(marked.size).toBe(0);
    expect(payload).toBeNull();
    expect([...secureStore.values.keys()]).toEqual([
      "agenda.offline.purge-ledger.v1",
    ]);
  } finally {
    snapshot.lock();
    vi.mocked(requireOptionalNativeModule).mockReturnValue(null);
    secureStore.values.clear();
    secureStore.setItemAsync.mockImplementation(setSecureItem);
    openDatabaseAsync.mockReset();
  }
});
