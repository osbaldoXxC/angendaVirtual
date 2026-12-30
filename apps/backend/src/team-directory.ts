import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";

const names = [
  "Ámbar",
  "Brisa",
  "Coral",
  "Dalia",
  "Estrella",
  "Faro",
  "Girasol",
  "Horizonte",
  "Iris",
  "Jade",
  "Luna",
  "Mar",
  "Nube",
  "Olivo",
  "Pino",
  "Sol",
];

// Stable within one agenda. Never derive a label from login credentials.
export function teamAlias(
  owner: string,
  person: string,
  username?: string | null,
) {
  if (username) return "@" + username;
  const bytes = createHash("sha256")
    .update(owner + ":" + person)
    .digest();
  return (
    names[bytes[0] % names.length] +
    " " +
    String(bytes.readUInt32BE(1) % 1000000).padStart(6, "0")
  );
}

// Only called from an authorized detail read, before the session is rechecked.
export async function reassignmentTargets(
  tx: Prisma.TransactionClient,
  owner: string,
  actor: string,
  appointment: string,
  now: Date,
) {
  const rows = await tx.$queryRaw<{ assistant_id: string }[]>`
 SELECT dest.assistant_id FROM timed_appointments a
 JOIN appointment_assignments src ON src.appointment_id=a.id AND src.owner_id=a.owner_id
 JOIN owner_assistant_links current_link ON current_link.owner_id=a.owner_id AND current_link.assistant_id=src.assignee_id
 JOIN owner_assistant_links dest ON dest.owner_id=a.owner_id
 WHERE a.id=${appointment}::uuid AND a.owner_id=${owner}::uuid AND a.visibility='SHARED'
 AND a.starts_at>${now} AND a.deleted_at IS NULL AND a.completed_at IS NULL AND a.cancelled_at IS NULL
 AND src.assignee_id=${actor}::uuid AND src.removed_at IS NULL AND src.completed_at IS NULL
 AND current_link.status='ACTIVE' AND current_link.revision=src.link_revision
 AND dest.status='ACTIVE' AND dest.assistant_id<>src.assignee_id
 AND agenda_viewer_allowed(a.viewer_links,a.owner_id,src.assignee_id)
 AND agenda_viewer_allowed(a.viewer_links,a.owner_id,dest.assistant_id)
 AND NOT EXISTS (SELECT 1 FROM appointment_assignments x WHERE x.appointment_id=a.id AND x.owner_id=a.owner_id
 AND x.assignee_id=dest.assistant_id AND x.removed_at IS NULL)
 ORDER BY dest.assistant_id FOR SHARE OF src,current_link,dest,a`;
  return rows.map((row) => ({
    id: row.assistant_id,
    alias: teamAlias(owner, row.assistant_id),
  }));
}
