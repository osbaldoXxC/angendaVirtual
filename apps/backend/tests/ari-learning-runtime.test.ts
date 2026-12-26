import { expect, it, vi } from "vitest";
const store = vi.hoisted(() => ({
  get: vi.fn(),
  enable: vi.fn(),
  pause: vi.fn(),
  erase: vi.fn(),
}));
vi.mock("../src/ari-personalization-store.js", () => ({
  createAriPersonalizationStore: () => store,
}));
vi.mock("../src/session-tokens.js", async (original) => ({
  ...(await original<typeof import("../src/session-tokens.js")>()),
  authenticateAccessToken: vi.fn(async () => ({
    userId: "actor",
    sessionId: "session",
  })),
}));
import { createMlTextRuntime } from "../src/ml-coordinator.js";

it("keeps learning disabled by default and exposes no generation from the experimental store", async () => {
  const prisma = {
    $transaction: async (run: (tx: object) => unknown) => run({}),
  };
  const base = {
    prisma: prisma as never,
    redis: {} as never,
    opaqueAccount: () => "account",
    infer: vi.fn(),
    clock: () => new Date(),
  };
  const normal = createMlTextRuntime(base);
  expect(await normal.learning.state("token", { action: "enable" })).toEqual({
    status: "ok",
    enabled: false,
    available: false,
  });
  expect(store.enable).not.toHaveBeenCalled();
  const lab = createMlTextRuntime({ ...base, ariPersonalizationEnabled: true });
  store.enable.mockResolvedValue({
    status: "ok",
    enabled: true,
    generation: "secret-generation",
    rebuildRequired: false,
  });
  expect(await lab.learning.state("token", { action: "enable" })).toEqual({
    status: "ok",
    enabled: true,
    available: true,
  });
  expect(store.enable).toHaveBeenCalledWith("token");
  expect(
    await lab.learning.state("token", { action: "erase", accountId: "other" }),
  ).toEqual({ status: "invalid" });
  expect(store.erase).not.toHaveBeenCalled();
});
