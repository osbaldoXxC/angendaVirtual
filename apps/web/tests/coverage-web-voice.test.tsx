import { afterEach, expect, it, vi } from "vitest";
import { createHttpNluTransport } from "../src/NluConversation";
import { post } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/voice.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn(), post: vi.fn() }));
const send = vi.mocked(post);
const root = "/api/v1/ml/voice/";
const id = "22000000-0000-4000-8000-000000000002";
const second = "33000000-0000-4000-8000-000000000003";
const preferences = {
  microphone: true,
  notices: false,
  rate: 1,
  name: false,
  case: false,
  address: false,
  time: false,
  reason: false,
} as const;
const transcript = {
  status: "review_required",
  revision: 2,
  text: "Consulta de prueba",
};
const grant = (id: string, revision: number) =>
  Response.json({ status: "configured", id, revision });
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
const invalid = [
  { size: 43 },
  { size: 1920045 },
  { type: "audio/ogg" },
  { revision: 0 },
  { revision: 1.5 },
];
const server = [
  { status: 400, expected: "invalid" },
  { status: 413, expected: "invalid" },
  { status: 415, expected: "invalid" },
  { status: 503, expected: "unavailable" },
  { status: 200, body: { status: "stale" }, expected: "stale" },
  {
    status: 200,
    body: { ...transcript, text: "a".repeat(1025) },
    expected: "unavailable",
  },
  {
    status: 200,
    body: { ...transcript, revision: 0 },
    expected: "unavailable",
  },
];
type Variant = {
  size?: number;
  type?: string;
  revision?: number;
  status?: number;
  body?: unknown;
  expected?: string;
};
for (const [scenario, steps] of Object.entries(traces)) {
  const variants: Variant[] =
    scenario === "Local" ? invalid : scenario === "Server" ? server : [{}];
  it.each(variants.map((item, index) => [index, item] as const))(
    "voice " + scenario + " %i",
    async (_, variant) => {
      const client = createHttpNluTransport({ voiceEnabled: true });
      const voice = client.voice!;
      const { signal } = new AbortController();
      const permission = Promise.withResolvers<Response>(),
        upload = Promise.withResolvers<Response>();
      send
        .mockReturnValueOnce(permission.promise)
        .mockResolvedValue(new Response(null, { status: 204 }));
      const fetcher = vi.fn().mockReturnValueOnce(upload.promise);
      vi.stubGlobal("fetch", fetcher);
      const audio = new Blob([new Uint8Array(variant.size ?? 44)], {
        type: variant.type ?? "audio/wav",
      });
      let consent!: ReturnType<typeof voice.configure>;
      let text!: ReturnType<typeof voice.transcribe>;
      for (const [action] of steps) {
        switch (action) {
          case "ask":
            consent = voice.configure(preferences, signal);
            expect(send).toHaveBeenCalledWith(root + "configure", preferences);
            break;
          case "closePending":
            client.close();
            expect(send).toHaveBeenCalledTimes(1);
            break;
          case "lateGrant":
            permission.resolve(grant(id, 1));
            expect(await consent).toEqual({ status: "unavailable" });
            expect(send).toHaveBeenLastCalledWith(root + id + "/revoke", {});
            expect(fetcher).not.toHaveBeenCalled();
            break;
          case "accept":
            permission.resolve(grant(id, 1));
            expect(await consent).toEqual({
              status: "configured",
              revision: 1,
            });
            break;
          case "invalidAudio":
            expect(
              await voice.transcribe(audio, signal, variant.revision ?? 1),
            ).toEqual({ status: "invalid" });
            expect(fetcher).not.toHaveBeenCalled();
            break;
          case "upload":
            text = voice.transcribe(audio, signal, 1);
            expect(fetcher).toHaveBeenCalledWith(
              root + id + "/transcribe/1",
              expect.objectContaining({
                body: audio,
                cache: "no-store",
                signal,
                headers: expect.objectContaining({
                  "Content-Type": "audio/wav",
                  "X-Agenda-CSRF": "1",
                }),
              }),
            );
            break;
          case "replace":
            send.mockResolvedValueOnce(grant(second, 2));
            expect(
              await voice.configure({ ...preferences, rate: 1.5 }, signal),
            ).toEqual({ status: "configured", revision: 2 });
            expect(send).toHaveBeenLastCalledWith(root + id + "/revoke", {});
            break;
          case "staleTranscript":
            upload.resolve(Response.json(transcript));
            expect(await text).toEqual({ status: "unavailable" });
            break;
          case "rejectAudio":
            upload.resolve(
              Response.json(variant.body ?? {}, { status: variant.status }),
            );
            expect(await text).toEqual({ status: variant.expected });
            break;
          case "transcript":
            upload.resolve(Response.json(transcript));
            expect(await text).toEqual(transcript);
            break;
          case "prepare": {
            const input = { text: transcript.text, revision: 2, controls: [] };
            const result = {
              status: "review",
              views: [],
              transcriptRevision: 3,
            };
            fetcher.mockResolvedValueOnce(Response.json(result));
            expect(await voice.prepare(input, signal)).toEqual(result);
            expect(fetcher).toHaveBeenLastCalledWith(
              root + id + "/prepare",
              expect.objectContaining({ body: JSON.stringify(input) }),
            );
            break;
          }
          case "discard": {
            const event = {
              action: "discard",
              proposalId: "synthetic",
            } as const;
            fetcher.mockResolvedValueOnce(
              Response.json({ status: "discarded" }),
            );
            expect(await voice.click(event, signal)).toEqual({
              status: "discarded",
            });
            expect(fetcher).toHaveBeenLastCalledWith(
              root + id + "/click",
              expect.objectContaining({ body: JSON.stringify(event) }),
            );
            break;
          }
          case "close":
            client.close();
            expect(send).toHaveBeenLastCalledWith(root + id + "/revoke", {});
            break;
          default:
            throw Error(action);
        }
      }
    },
  );
}
