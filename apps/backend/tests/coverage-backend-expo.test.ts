import { it, expect, vi } from "vitest";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/expo.json";
import { createExpoPushTransport } from "../src/expo-push.js";
const reference = "00000000-0000-4000-8000-000000000001",
  device = "ExpoPushToken[synthetic]";
for (const [name, trace] of Object.entries(traces)) {
  const errors = [
    "DeviceNotRegistered",
    "MessageTooBig",
    "MessageRateExceeded",
    "MismatchSenderId",
    "InvalidCredentials",
    "unrecognized",
  ];
  for (const error of name === "Error" || name === "RetryDenied"
    ? errors
    : ["other"])
    it(name + " " + error, async () => {
      const request = vi.fn();
      vi.stubGlobal("fetch", request);
      try {
        let ticket = "";
        for (const [, state] of trace) {
          const config = { accessToken: "synthetic", timeoutMs: 1000 };
          if (state === "misconfigured") {
            for (const cfg of [
              { accessToken: "a b" },
              { timeoutMs: 0 },
              { timeoutMs: 2 ** 31 },
              { timeoutMs: 1.2 },
            ])
              expect(() =>
                createExpoPushTransport({ ...config, ...cfg }),
              ).toThrow(TypeError);
            expect(request).not.toHaveBeenCalled();
            continue;
          }
          const api = createExpoPushTransport(config);
          if (state === "invalid") {
            await expect(api.send("bad", reference)).rejects.toThrow(TypeError);
            await expect(api.send(device, "bad")).rejects.toThrow(TypeError);
            expect(request).not.toHaveBeenCalled();
            continue;
          }
          const fail = { status: "error", details: { error } };
          if (state === "invalidReceipt") {
            await expect(api.receipt(" ")).rejects.toThrow(TypeError);
            expect(request).toHaveBeenCalledTimes(1);
            continue;
          }
          const code = error === "unrecognized" ? "other" : error;
          if (ticket) {
            const data =
              state === "malformedReceipt"
                ? []
                : state === "pending"
                  ? {}
                  : {
                      [ticket]:
                        state === "retryDenied"
                          ? fail
                          : state === "unknown"
                            ? {}
                            : { status: "ok" },
                    };
            request.mockResolvedValueOnce(
              state === "lost"
                ? new Response(null, { status: 502 })
                : Response.json({ data }),
            );
            const result = await api.receipt(ticket);
            expect(result).toEqual(
              state === "retryDenied"
                ? { status: "rejected", error: code }
                : {
                    status:
                      state === "ok"
                        ? "provider-accepted"
                        : state === "pending"
                          ? "pending"
                          : "uncertain",
                  },
            );
            expect(JSON.parse(request.mock.lastCall![1].body)).toEqual({
              ids: [ticket],
            });
            continue;
          }
          if (state === "network")
            request.mockRejectedValueOnce(Error("offline"));
          else
            request.mockResolvedValueOnce(
              state === "large"
                ? new Response("x".repeat(65537))
                : state === "malformed"
                  ? new Response("{")
                  : state === "noBody"
                    ? new Response(null)
                    : state === "rejected" || state === "server"
                      ? new Response("fail", {
                          status: state === "rejected" ? 400 : 500,
                        })
                      : Response.json({
                          data:
                            state === "error"
                              ? fail
                              : state === "noTicket"
                                ? null
                                : {
                                    status: "ok",
                                    id: state === "badTicket" ? "?" : "job",
                                  },
                        }),
            );
          const result = await api.send(device, reference);
          expect(result).toEqual(
            state === "accepted"
              ? { status: "accepted", ticketId: "job" }
              : state === "error" || state === "rejected"
                ? { status: "rejected", error: code }
                : { status: "uncertain" },
          );
          expect(request).toHaveBeenCalledOnce();
          const [, init] = request.mock.lastCall!;
          expect(init.redirect).toBe("error");
          expect(JSON.parse(init.body)).toEqual({
            to: device,
            body: "Tienes un aviso nuevo.",
            data: { reference },
          });
          if (result.status === "accepted") ticket = result.ticketId;
        }
      } finally {
        vi.unstubAllGlobals();
      }
    });
}
