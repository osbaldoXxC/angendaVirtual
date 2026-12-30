import type { Prisma } from "@prisma/client";
import { z } from "zod";

export const viewerSelection = z
  .array(
    z.strictObject({
      linkId: z.uuid().transform((id) => id.toLowerCase()),
      revision: z.number().int().positive().max(2147483647),
    }),
  )
  .min(1)
  .refine(
    (rows) => new Set(rows.map((row) => row.linkId)).size === rows.length,
  );

// Called while holding the owner's calendar lock. Never accept an assistant
// identity supplied by the client as proof of an active link.
export async function lockViewers(
  tx: Prisma.TransactionClient,
  owner: string,
  selection?: z.infer<typeof viewerSelection>,
) {
  if (!selection) return null;
  const map = Object.fromEntries(
    selection.map((link) => [link.linkId, link.revision]),
  );
  const json = JSON.stringify(map);
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM owner_assistant_links WHERE owner_id = ${owner}::uuid AND status = 'ACTIVE'
      AND ${json}::jsonb -> id::text = to_jsonb(revision)
    ORDER BY assistant_id FOR SHARE
  `;
  return rows.length === selection.length ? json : false;
}
