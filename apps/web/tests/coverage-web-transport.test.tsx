import { afterEach, expect, it, vi } from "vitest";
import { createHttpNluTransport } from "../src/NluConversation";
import { getWithSession, post } from "../src/http";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const ownerId = "11000000-0000-4000-8000-000000000001";
const id = "22000000-0000-4000-8000-000000000002";
const root = "/api/v1/ml/";
const job = root + id;
const click = { action: "discard", proposalId: "synthetic" } as const;
const rating = { rating: "positive" } as const;
const read = vi.mocked(getWithSession),
  send = vi.mocked(post);
const response = (status: number) => new Response(null, { status });
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
import traces from "../../../docs/operacion/evidencias/I02/T-030b/transport.json";

it("waits for cancellation before submitting a replacement proposal", async () => {
  vi.useFakeTimers();
  const client = createHttpNluTransport({ voiceEnabled: false });
  const { signal } = new AbortController();
  const input = { text: "Consulta de prueba", controls: [] };
  const cancellation = Promise.withResolvers<Response>();
  read
    .mockResolvedValueOnce(Response.json({ ownerId }))
    .mockResolvedValueOnce(
      Response.json({
        status: "SUCCEEDED",
        result: { status: "review", views: [] },
      }),
    )
    .mockResolvedValueOnce(Response.json({ ownerId }));
  send
    .mockResolvedValueOnce(Response.json({ id }, { status: 201 }))
    .mockReturnValueOnce(cancellation.promise)
    .mockResolvedValueOnce(response(503));

  const original = client.prepare(input, signal);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await original).toMatchObject({ status: "review" });

  const replacement = { text: "Consulta corregida", controls: [] };
  const next = client.prepare(replacement, signal);
  await vi.advanceTimersByTimeAsync(0);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith(job + "/cancel", {});

  cancellation.resolve(response(204));
  await expect(next).resolves.toEqual({ status: "unavailable" });
  expect(send).toHaveBeenLastCalledWith(root, {
    ownerId,
    ...replacement,
    continuationId: null,
  });
});

const outcomes = [
  { status: "review", views: [], answers: [] },
  { status: "clarification_required", questions: ["¿Cuándo?"] },
  { status: "split_required", questions: ["¿Qué cita?"] },
  { status: "unsupported", questions: [] },
];
for (const [scenario, steps] of Object.entries(traces)) {
  const inputs = scenario === "Review" ? outcomes : [outcomes[0]];
  it.each(inputs.map((result) => [result]))(
    "transport " + scenario + " %j",
    async (result) => {
      vi.useFakeTimers();
      const client = createHttpNluTransport({
        feedbackEnabled: true,
        voiceEnabled: false,
      });
      const { signal } = new AbortController();
      const receipt = Promise.withResolvers<Response>();
      const scope = Promise.withResolvers<Response>();
      const input = { text: "Consulta de prueba", controls: [] };
      let prepared!: ReturnType<typeof client.prepare>;
      const submit = async () => {
        scope.resolve(Response.json({ ownerId }));
        await vi.advanceTimersByTimeAsync(0);
        expect(send).toHaveBeenCalledWith(root, {
          ownerId,
          ...input,
          continuationId: null,
        });
      };
      const poll = async (delay: number, snapshot: Response) => {
        const count = read.mock.calls.length;
        read.mockResolvedValueOnce(snapshot);
        await vi.advanceTimersByTimeAsync(delay - 1);
        expect(read).toHaveBeenCalledTimes(count);
        await vi.advanceTimersByTimeAsync(1);
        expect(read).toHaveBeenCalledTimes(count + 1);
        expect(read).toHaveBeenLastCalledWith(job);
      };
      for (const [action] of steps) {
        switch (action) {
          case "submit":
            read.mockReturnValueOnce(scope.promise);
            send
              .mockReturnValueOnce(receipt.promise)
              .mockResolvedValue(response(204));
            prepared = client.prepare(input, signal);
            expect(read).toHaveBeenCalledWith("/api/v1/appointments/mine");
            expect(send).not.toHaveBeenCalled();
            break;
          case "rejectScope":
            scope.resolve(response(401));
            expect(await prepared).toEqual({ status: "unauthorized" });
            expect(send).not.toHaveBeenCalled();
            break;
          case "admit":
            await submit();
            receipt.resolve(Response.json({ id }, { status: 201 }));
            await vi.advanceTimersByTimeAsync(0);
            expect(read).toHaveBeenCalledTimes(1);
            break;
          case "stopBeforeReceipt":
            await submit();
            client.close();
            expect(await prepared).toEqual({ status: "unavailable" });
            expect(send).toHaveBeenCalledTimes(1);
            break;
          case "lateReceipt":
            receipt.resolve(Response.json({ id }, { status: 201 }));
            await vi.advanceTimersByTimeAsync(0);
            expect(send).toHaveBeenLastCalledWith(job + "/cancel", {});
            expect(read).toHaveBeenCalledTimes(1);
            break;
          case "queue":
            await poll(1000, Response.json({ status: "WAITING" }));
            break;
          case "temporaryFailure":
            await poll(2000, response(503));
            break;
          case "run":
            await poll(4000, Response.json({ status: "RUNNING" }));
            break;
          case "finish":
            await poll(1000, Response.json({ status: "SUCCEEDED", result }));
            expect(await prepared).toEqual(result);
            break;
          case "feedback":
            expect(await client.feedback!(rating)).toBe("recorded");
            expect(send).toHaveBeenLastCalledWith(job + "/feedback", rating);
            break;
          case "click":
            send.mockResolvedValueOnce(Response.json({ status: "discarded" }));
            expect(await client.click(click, signal)).toEqual({
              status: "discarded",
            });
            expect(send).toHaveBeenLastCalledWith(job + "/click", click);
            break;
          case "expire":
            await poll(1000, response(401));
            expect(await prepared).toEqual({ status: "unauthorized" });
            expect(send).toHaveBeenLastCalledWith(job + "/cancel", {});
            break;
          case "close":
            client.close();
            expect(send).toHaveBeenLastCalledWith(job + "/cancel", {});
            break;
          default:
            throw Error(action);
        }
      }
      const writes = send.mock.calls.length;
      expect(await client.click(click, signal)).toEqual({
        status: "unavailable",
      });
      expect(await client.feedback!(rating)).toBe("unavailable");
      expect(send).toHaveBeenCalledTimes(writes);
      expect(vi.getTimerCount()).toBe(0);
    },
  );
}
