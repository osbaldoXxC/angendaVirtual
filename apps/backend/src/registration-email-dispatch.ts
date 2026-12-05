import type { PrismaClient } from "@prisma/client";

/** Internal provider boundary. Callback holds the message only in RAM and must
 * use the supplied event ID as its idempotency key. Acceptance is not delivery. */
export async function dispatchRegistrationResend(
  prisma: PrismaClient,
  eventId: string,
  provider: (idempotencyKey: string) => Promise<"accepted">,
): Promise<
  "not-attempted" | "provider-accepted" | "provider-failed" | "unconfirmed"
> {
  const claimed = await prisma.registrationResendEvent.updateMany({
    where: { id: eventId, status: "RESERVED" },
    data: { status: "SENDING" },
  });
  if (claimed.count !== 1) return "not-attempted";
  let accepted = false;
  try {
    accepted = (await provider(eventId)) === "accepted";
  } catch {
    /* No secrets in logs. */
  }
  const recorded = await prisma.registrationResendEvent.updateMany({
    where: { id: eventId, status: "SENDING" },
    data: { status: accepted ? "PROVIDER_ACCEPTED" : "PROVIDER_FAILED" },
  });
  if (recorded.count !== 1) return "unconfirmed";
  return accepted ? "provider-accepted" : "provider-failed";
}
