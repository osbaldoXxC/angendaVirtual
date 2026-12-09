import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";

/** This primitive is experimental: every protected write must use its transaction.
 * It does not identify a restored database or coordinate nonparticipants. */
export type ExperimentalGenerationIdentity = {
  storeId: string;
  dbEpoch: string;
  generation: string;
};
type Identity = ExperimentalGenerationIdentity;
type Row = {
  store_id: string;
  db_epoch: string;
  generation: string;
  state: string;
};
type Result<T> =
  { status: "ok"; value: T } | { status: "unavailable" | "indeterminate" };
const identitySchema = z.strictObject({
  storeId: z.string().uuid(),
  dbEpoch: z.string().uuid(),
  generation: z.string().uuid(),
});
const transactionOptions = {
  isolationLevel: "ReadCommitted" as const,
  timeout: 30000,
};

function matches(
  row: Row | undefined,
  identity: Identity,
  state: string,
): boolean {
  return (
    row?.store_id === identity.storeId &&
    row.db_epoch === identity.dbEpoch &&
    row.generation === identity.generation &&
    row.state === state
  );
}

/** Acquire inside an existing participant transaction; the lock lasts until its commit. */
export async function lockExperimentalGeneration(
  tx: Prisma.TransactionClient,
  identity: ExperimentalGenerationIdentity,
): Promise<boolean> {
  const parsed = identitySchema.safeParse(identity);
  if (!parsed.success) return false;
  const rows = await tx.$queryRaw<
    Row[]
  >`SELECT store_id::text, db_epoch::text, generation::text, state FROM experimental_generation_fence WHERE singleton = true FOR SHARE`;
  return rows.length === 1 && matches(rows[0], parsed.data, "ACTIVE");
}

/** Shared row lock covers the callback and the database commit. The callback
 * must use only tx for protected writes and settle all work before returning. */
export async function withExperimentalGeneration<T>(options: {
  prisma: PrismaClient;
  identity: Identity;
  work: (tx: Prisma.TransactionClient) => Promise<T>;
}): Promise<Result<T>> {
  const parsed = identitySchema.safeParse(options.identity);
  if (!parsed.success) return { status: "unavailable" };
  let admitted = false;
  try {
    const result = await options.prisma.$transaction(async (tx) => {
      if (!(await lockExperimentalGeneration(tx, parsed.data)))
        return { status: "unavailable" } as const;
      admitted = true;
      return { status: "ok", value: await options.work(tx) } as const;
    }, transactionOptions);
    return result;
  } catch {
    return { status: admitted ? "indeterminate" : "unavailable" };
  }
}

/** Seal and rotate only the expected generation. The exclusive row lock waits
 * for every participating transaction to commit or roll back before sealing. */
export async function sealExperimentalGeneration(options: {
  prisma: PrismaClient;
  identity: Identity;
}): Promise<Result<Identity>> {
  const parsed = identitySchema.safeParse(options.identity);
  if (!parsed.success) return { status: "unavailable" };
  let changed = false;
  try {
    return await options.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Row[]
      >`SELECT store_id::text, db_epoch::text, generation::text, state FROM experimental_generation_fence WHERE singleton = true FOR UPDATE`;
      if (rows.length !== 1 || !matches(rows[0], parsed.data, "ACTIVE"))
        return { status: "unavailable" } as const;
      const next = { ...parsed.data, generation: randomUUID() };
      changed = true;
      await tx.$executeRaw`UPDATE experimental_generation_fence SET generation = ${next.generation}::uuid, state = 'SEALED' WHERE singleton = true`;
      return { status: "ok", value: next } as const;
    }, transactionOptions);
  } catch {
    return { status: changed ? "indeterminate" : "unavailable" };
  }
}

/** The caller supplies authoritative reconciliation, entirely inside tx. An
 * exception rolls back activation; external effects cannot be made atomic. */
export async function activateExperimentalGeneration(options: {
  prisma: PrismaClient;
  identity: Identity;
  reconcile: (tx: Prisma.TransactionClient) => Promise<boolean>;
}): Promise<Result<null>> {
  const parsed = identitySchema.safeParse(options.identity);
  if (!parsed.success) return { status: "unavailable" };
  let started = false;
  try {
    return await options.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Row[]
      >`SELECT store_id::text, db_epoch::text, generation::text, state FROM experimental_generation_fence WHERE singleton = true FOR UPDATE`;
      if (rows.length !== 1 || !matches(rows[0], parsed.data, "SEALED"))
        return { status: "unavailable" } as const;
      started = true;
      if (!(await options.reconcile(tx)))
        throw new Error("Reconciliation not confirmed");
      await tx.$executeRaw`UPDATE experimental_generation_fence SET state = 'ACTIVE' WHERE singleton = true`;
      return { status: "ok", value: null } as const;
    }, transactionOptions);
  } catch {
    return { status: started ? "indeterminate" : "unavailable" };
  }
}
