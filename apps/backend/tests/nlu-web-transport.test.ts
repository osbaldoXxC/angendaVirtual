import { afterEach, expect, it, vi } from "vitest";
import { createHttpNluTransport } from "../../web/src/NluConversation.js";

const ownerId = "00000000-0000-4000-8000-000000000001";
const id = "00000000-0000-4000-8000-000000000002";
const command = { text: "Consulta ficticia", controls: [] };
const root = "/api/v1/ml/";

afterEach(() => vi.unstubAllGlobals());

it("settles on abort while scope lookup is pending and never submits the abandoned text", async () => {
  const scope = Promise.withResolvers<Response>();
  const fetch = vi.fn((_path: string) => scope.promise);
  vi.stubGlobal("fetch", fetch);
  const abort = new AbortController();
  const pending = createHttpNluTransport().prepare(command, abort.signal);
  expect(fetch.mock.calls).toEqual([
    ["/api/v1/appointments/mine", expect.anything()],
  ]);
  try {
    abort.abort();
    await expect(pending).resolves.toMatchObject({ status: "unavailable" });
  } finally {
    scope.resolve(Response.json({ ownerId }));
  }
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(fetch).toHaveBeenCalledTimes(1);
}, 1500);

it("settles on close during admission and cancels the late receipt exactly once", async () => {
  const receipt = Promise.withResolvers<Response>();
  const submitted = Promise.withResolvers<void>();
  const fetch = vi.fn(async (path: string) => {
    if (path === "/api/v1/appointments/mine") return Response.json({ ownerId });
    if (path === root) {
      submitted.resolve();
      return receipt.promise;
    }
    expect(path).toBe(`${root}${id}/cancel`);
    return Response.json({ status: "cancelled" });
  });
  vi.stubGlobal("fetch", fetch);
  const transport = createHttpNluTransport();
  const pending = transport.prepare(command, new AbortController().signal);
  await submitted.promise;
  try {
    transport.close?.();
    await expect(pending).resolves.toMatchObject({ status: "unavailable" });
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    receipt.resolve(Response.json({ id }, { status: 201 }));
  }
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  transport.close?.();
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([
    "/api/v1/appointments/mine",
    root,
    `${root}${id}/cancel`,
  ]);
}, 1500);
