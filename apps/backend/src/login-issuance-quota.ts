import { createHmac } from "node:crypto";
import { isIP, SocketAddress } from "node:net";
import type { Prisma } from "@prisma/client";

const ACCOUNT_WINDOW_MS = 1_800_000;
const ACCOUNT_LIMIT = 5;
const IP_SHORT_WINDOW_MS = 900_000;
const IP_SHORT_LIMIT = 20;
const IP_LONG_WINDOW_MS = 3_600_000;
const IP_LONG_LIMIT = 60;
const IP_DIGEST_DOMAIN = "agenda-virtual:LOGIN-issuance-ip:v1";

export function canonicalLoginIp(ip: string): string | null {
  const family = isIP(ip);
  if (family === 0) return null;
  const { address } = new SocketAddress({
    address: ip,
    family: family === 4 ? "ipv4" : "ipv6",
  });
  return address.startsWith("::ffff:") ? address.slice(7) : address;
}

export function digestLoginIssuanceIp(ip: string, key: Uint8Array): string {
  return createHmac("sha256", key)
    .update(`${IP_DIGEST_DOMAIN}\0${ip}`, "utf8")
    .digest("hex");
}

export async function lockLoginIssuanceIp(
  tx: Prisma.TransactionClient,
  ipDigest: string,
): Promise<void> {
  // PostgreSQL advisory locks accept a signed 64-bit key. The ledger uses the full digest.
  const lockKey = BigInt.asIntN(64, BigInt(`0x${ipDigest.slice(0, 16)}`));
  await tx.$executeRaw`SELECT 1 FROM pg_advisory_xact_lock(${lockKey}::bigint)`;
}

export async function hasLoginIssuanceCapacity(
  tx: Prisma.TransactionClient,
  userId: string,
  ipDigest: string,
  now: Date,
): Promise<boolean> {
  const accountIssuances = await tx.loginChallenge.findMany({
    where: {
      userId,
      createdAt: { gt: new Date(now.getTime() - ACCOUNT_WINDOW_MS) },
    },
    take: ACCOUNT_LIMIT,
    select: { id: true },
  });
  if (accountIssuances.length === ACCOUNT_LIMIT) return false;

  const ipIssuances = await tx.loginChallenge.findMany({
    where: {
      createdAt: { gt: new Date(now.getTime() - IP_LONG_WINDOW_MS) },
      // Legacy rows have no recorded IP and count against every IP until they age out.
      OR: [{ issuanceIpDigest: ipDigest }, { issuanceIpDigest: null }],
    },
    orderBy: { createdAt: "desc" },
    take: IP_LONG_LIMIT,
    select: { createdAt: true },
  });
  if (ipIssuances.length === IP_LONG_LIMIT) return false;

  const twentiethNewest = ipIssuances[IP_SHORT_LIMIT - 1];
  return (
    twentiethNewest === undefined ||
    twentiethNewest.createdAt.getTime() <= now.getTime() - IP_SHORT_WINDOW_MS
  );
}
