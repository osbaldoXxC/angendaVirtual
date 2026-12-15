/** Isolated Expo Push transport. No worker, persistence, consent or retry policy. */
const sendUrl = "https://exp.host/--/api/v2/push/send";
const receiptsUrl = "https://exp.host/--/api/v2/push/getReceipts";
const devicePattern =
  /^(?:ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]{1,256}\]$/;
const opaqueReference =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const receiptPattern = /^[A-Za-z0-9_-]{1,256}$/;
const maxResponseBytes = 65_536;

type PushError =
  | "DeviceNotRegistered"
  | "MessageTooBig"
  | "MessageRateExceeded"
  | "MismatchSenderId"
  | "InvalidCredentials"
  | "other";
type Ticket =
  | { status: "accepted"; ticketId: string }
  | { status: "rejected"; error: PushError }
  | { status: "uncertain" };
type Receipt =
  | { status: "provider-accepted" }
  | { status: "pending" }
  | { status: "rejected"; error: PushError }
  | { status: "uncertain" };

function errorCode(value: unknown): PushError {
  if (value && typeof value === "object" && "details" in value) {
    const details = value.details;
    if (details && typeof details === "object" && "error" in details) {
      const code = details.error;
      if (
        code === "DeviceNotRegistered" ||
        code === "MessageTooBig" ||
        code === "MessageRateExceeded" ||
        code === "MismatchSenderId" ||
        code === "InvalidCredentials"
      )
        return code;
    }
  }
  return "other";
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("Response unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > maxResponseBytes - size)
        throw new Error("Response unavailable");
      size += value.byteLength;
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Caller must independently check consent, recipient, resource and revision immediately before use. */
export function createExpoPushTransport(config: {
  accessToken: string;
  timeoutMs: number;
}) {
  if (
    typeof config.accessToken !== "string" ||
    !/^[\x21-\x7e]{1,4096}$/.test(config.accessToken) ||
    !Number.isSafeInteger(config.timeoutMs) ||
    config.timeoutMs < 1 ||
    config.timeoutMs > 2_147_483_647
  )
    throw new TypeError("Expo push configuration unavailable");
  const accessToken = config.accessToken,
    timeoutMs = config.timeoutMs;
  async function request(
    url: string,
    body: object,
  ): Promise<
    { kind: "response"; data: unknown } | { kind: "rejected" | "uncertain" }
  > {
    try {
      const response = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return {
          kind:
            response.status >= 400 && response.status < 500
              ? "rejected"
              : "uncertain",
        };
      }
      return { kind: "response", data: await readJson(response) };
    } catch {
      return { kind: "uncertain" };
    }
  }
  return {
    async send(deviceToken: string, reference: string): Promise<Ticket> {
      if (
        typeof deviceToken !== "string" ||
        !devicePattern.test(deviceToken) ||
        typeof reference !== "string" ||
        !opaqueReference.test(reference)
      )
        throw new TypeError("Expo push input unavailable");
      const result = await request(sendUrl, {
        to: deviceToken,
        body: "Tienes un aviso nuevo.",
        data: { reference },
      });
      if (result.kind === "rejected")
        return { status: "rejected", error: "other" };
      if (
        result.kind !== "response" ||
        !result.data ||
        typeof result.data !== "object" ||
        !("data" in result.data)
      )
        return { status: "uncertain" };
      const ticket = result.data.data;
      if (!ticket || typeof ticket !== "object" || !("status" in ticket))
        return { status: "uncertain" };
      if (ticket.status === "error")
        return { status: "rejected", error: errorCode(ticket) };
      if (
        ticket.status === "ok" &&
        "id" in ticket &&
        typeof ticket.id === "string" &&
        receiptPattern.test(ticket.id)
      )
        return { status: "accepted", ticketId: ticket.id };
      return { status: "uncertain" };
    },
    async receipt(ticketId: string): Promise<Receipt> {
      if (typeof ticketId !== "string" || !receiptPattern.test(ticketId))
        throw new TypeError("Expo receipt input unavailable");
      const result = await request(receiptsUrl, { ids: [ticketId] });
      if (
        result.kind !== "response" ||
        !result.data ||
        typeof result.data !== "object" ||
        !("data" in result.data)
      )
        return { status: "uncertain" };
      const data = result.data.data;
      if (!data || typeof data !== "object" || Array.isArray(data))
        return { status: "uncertain" };
      if (!Object.hasOwn(data, ticketId)) return { status: "pending" };
      const receipt = (data as Record<string, unknown>)[ticketId];
      if (!receipt || typeof receipt !== "object" || !("status" in receipt))
        return { status: "uncertain" };
      if (receipt.status === "ok") return { status: "provider-accepted" };
      if (receipt.status === "error")
        return { status: "rejected", error: errorCode(receipt) };
      return { status: "uncertain" };
    },
  };
}
