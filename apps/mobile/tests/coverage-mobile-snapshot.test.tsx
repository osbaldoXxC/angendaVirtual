import { it, vi, expect } from "vitest";
import { createAndroidOfflineSnapshot } from "../src/offline/sqlcipher-candidate";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/snapshot.json";
const m = vi.hoisted(() => ({
  app: { currentState: "active", addEventListener: () => ({ remove() {} }) },
  open: vi.fn(),
  ledger: vi.fn(),
  enroll: vi.fn(),
  clock: vi.fn(),
  purge: vi.fn(),
  provision: vi.fn(),
  stop: vi.fn(),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "android" },
  AppState: m.app,
}));
vi.mock("expo-sqlite", () => ({ openDatabaseAsync: m.open }));
vi.mock("expo-crypto", () => ({
  randomUUID: () => "11111111-1111-4111-8111-111111111111",
}));
vi.mock("../src/offline/secure-key-store", () => ({
  readOfflineKey: async () => "a".repeat(64),
  provisionOfflineKey: m.provision,
}));
vi.mock("../src/offline/purge-candidate", () => ({
  getAndroidOfflineDatabaseDirectory: async () => "/test",
  createAndroidNativePurgeProvider: vi.fn(),
  createPurgeCandidate: m.purge,
}));
vi.mock("../src/offline/android-persistent-clock-candidate", () => ({
  createAndroidPersistentClockCandidate: m.clock,
}));
vi.mock("../src/offline/secure-purge-ledger-candidate", () => ({
  canInitializeAndroidOfflineLedger: async () => true,
  createAndroidOfflineEnrollmentStore: m.enroll,
  createSecurePurgeLedgerCandidate: m.ledger,
}));
vi.mock("../src/offline/sync-coordinator", () => ({
  createOfflineSyncCoordinator: () => ({ stop: m.stop }),
}));
const actorId = "11111111-1111-4111-8111-111111111111",
  sessionId = "22222222-2222-4222-8222-222222222222",
  origin = "https://example.test",
  calendarId = "33333333-3333-4333-8333-333333333333";
const scope = { origin, actorId, ownerId: actorId, sessionId };
const variants: Record<string, string[]> = {
  Failed: [
    "origin",
    "pending",
    "auth",
    "unavailable",
    "provision",
    "store",
    "background",
  ],
  Denied: [
    "verify",
    "session",
    "marked",
    "auth",
    "restore",
    "empty",
    "invalid",
    "shape",
    "init",
    "origin",
    "background",
  ],
  Removed: ["legacy", "metadata", "noCalendar", "withoutAssignees"],
};
for (const [key, steps] of Object.entries(traces))
  for (const v of variants[key] ?? ["normal"])
    it(key + " " + v, async () => {
      type Enrollment = typeof scope & { state: string; handle: string };
      let entry: Enrollment | null = null,
        marked = false,
        saved = "",
        previous: Uint8Array | undefined;
      m.app.currentState = "active";
      const enrollment = {
        read: vi.fn(async () => entry),
        begin: vi.fn(async (value: Enrollment) => {
          entry = value;
        }),
        finish: vi.fn(async () => {
          entry = { ...entry!, state: "ready" };
        }),
        removeAfterPurge: vi.fn(async () => {
          entry = null;
          marked = false;
        }),
      };
      const ledger = {
        isMarked: async () => marked,
        mark: async () => {
          marked = true;
        },
        initializeEmpty: vi.fn(),
        listPending: async () => (v === "pending" ? ["pending"] : []),
        register: vi.fn(),
      };
      m.enroll.mockReturnValue(enrollment);
      m.ledger.mockReturnValue(ledger);
      const restore = vi.fn().mockResolvedValue(true),
        auth = vi.fn().mockResolvedValue(true);
      m.clock.mockImplementation(({ mayAccessScope }) => ({
        validateOnline: async (run: () => Promise<unknown>) =>
          (await mayAccessScope()) && !!(await run()),
        restore,
        trustedElapsedMs: async () => 50,
        invalidate: vi.fn(),
        dispose: vi.fn(),
        deleteForPurge: async () => true,
      }));
      m.purge.mockImplementation(({ closeStore, deleteClockAnchor }) => ({
        resume: async () => {
          await closeStore();
          await deleteClockAnchor();
          return "complete";
        },
      }));
      const db = {
        execAsync: vi.fn(),
        getFirstAsync: vi.fn(async (sql: string) => {
          if (sql.includes("cipher_version")) return { cipher_version: "4" };
          if (sql.includes("SELECT account_id"))
            return { account_id: actorId, owner_id: actorId };
          if (sql.includes("SELECT payload")) {
            if (v === "empty") return null;
            previous = new TextEncoder().encode(saved);
            return { payload: previous };
          }
          return { name: "scope_metadata" };
        }),
        runAsync: vi.fn(
          async (
            _: string,
            _area: string,
            _id: string,
            payload: Uint8Array,
          ) => {
            saved = new TextDecoder().decode(payload);
            previous = payload;
          },
        ),
        closeAsync: vi.fn(),
      };
      m.open.mockResolvedValue(db);
      const api = createAndroidOfflineSnapshot(origin, auth),
        session = {} as Parameters<typeof api.queue>[0];
      const load = vi.fn(async () => ({
        scope,
        items: [],
        calendarId,
        assignees: [sessionId, sessionId, "bad"],
      }));
      for (const [action] of steps) {
        switch (action) {
          case "empty":
            expect(await api.queue(session)).toBeNull();
            expect(await api.replaceSnapshot([])).toBe(false);
            expect(await api.open()).toBeNull();
            expect(await api.checkLease()).toBeUndefined();
            break;
          case "fail":
            if (v === "auth") auth.mockResolvedValueOnce(false);
            if (v === "provision")
              m.provision.mockRejectedValueOnce(Error("device"));
            if (v === "store") m.open.mockRejectedValueOnce(Error("open"));
            if (v === "background") m.app.currentState = "background";
            expect(
              await api.capture(
                v === "origin"
                  ? { ...scope, origin: "https://other.test" }
                  : scope,
                v === "unavailable" ? async () => null : load,
              ),
            ).toBe("unavailable");
            expect(enrollment.finish).not.toHaveBeenCalled();
            expect(await enrollment.read()).toBeNull();
            break;
          case "capture":
            expect(await api.capture(scope, load)).toBe("saved");
            expect(await enrollment.read()).toMatchObject({ state: "ready" });
            expect(previous!.every((x) => x === 0)).toBe(true);
            expect(JSON.parse(saved).calendarId).toBe(calendarId);
            break;
          case "existing":
            expect(await api.capture(scope, load)).toBe("existing");
            expect(load).toHaveBeenCalledOnce();
            break;
          case "deny":
            if (v === "verify")
              expect(
                await api.open({ sessionId, verifyScope: async () => false }),
              ).toBeNull();
            else if (v === "session")
              expect(
                await api.open({
                  sessionId: actorId,
                  verifyScope: async () => true,
                }),
              ).toBeNull();
            else {
              if (v === "marked") marked = true;
              if (v === "background") m.app.currentState = "background";
              if (v === "restore") restore.mockResolvedValueOnce(false);
              if (v === "auth") auth.mockResolvedValueOnce(false);
              if (v === "invalid") saved = "{";
              if (v === "shape") saved = '{"items":1}';
              if (v === "init" || v === "origin")
                enrollment.read.mockResolvedValueOnce({
                  ...(await enrollment.read())!,
                  state: v === "init" ? "initializing" : "ready",
                  origin: v === "origin" ? "https://old.test" : origin,
                } as Enrollment);
              expect(await api.open()).toBeNull();
            }
            expect(await api.queue(session)).toBeNull();
            break;
          case "open":
            if (v === "legacy") saved = "[]";
            if (v === "noCalendar")
              saved = JSON.stringify({ items: [], calendarId: "bad" });
            if (v === "withoutAssignees")
              saved = JSON.stringify({ items: [], calendarId });
            expect(
              await api.open({ sessionId, verifyScope: async () => true }),
            ).toEqual([]);
            expect(previous!.every((x) => x === 0)).toBe(true);
            expect((await api.checkLease())?.state).toBe("valid");
            break;
          case "queue":
            expect(await api.queue(session)).toMatchObject({
              scope,
              calendarId:
                v === "legacy" || v === "noCalendar" ? undefined : calendarId,
              assignees: v === "metadata" ? [sessionId] : [],
            });
            break;
          case "replace":
            expect(await api.replaceSnapshot([])).toBe(true);
            expect(JSON.parse(saved).items).toEqual([]);
            expect(previous!.every((x) => x === 0)).toBe(true);
            break;
          case "lock":
            api.lock();
            expect(await api.queue(session)).toBeNull();
            expect(m.stop).toHaveBeenCalled();
            break;
          case "remove":
            expect(await api.purge()).toBe(true);
            expect(await enrollment.read()).toBeNull();
            expect(await api.purge()).toBe(true);
            break;
          default:
            throw Error(action);
        }
      }
    });
