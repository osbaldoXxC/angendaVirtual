import { z } from "zod";

const field = z.string().trim().min(1).max(4096);
const uuid = z.uuid().transform((value) => value.toLowerCase());
const textFields = {
  title: field.optional(),
  reason: field.optional(),
  place: field.optional(),
};
export const changeRequestPatchSchema = z
  .strictObject({
    ...textFields,
    reassignment: z
      .strictObject({ assignmentId: uuid, targetAssigneeId: uuid })
      .optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);
// The link revision is written by the server at request time, never accepted
// from the requester. Reinvitation must not revive an earlier proposal.
export const storedChangeRequestPatchSchema = z
  .strictObject({
    ...textFields,
    reassignment: z
      .strictObject({
        assignmentId: uuid,
        targetAssigneeId: uuid,
        targetLinkRevision: z.number().int().positive(),
      })
      .optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);

/** Pure preparation only: it conveys no authority and never writes or approves. */
export function prepareChangeRequestPatch(
  current: { title: string; reason: string; place: string },
  patch: unknown,
) {
  const parsed = changeRequestPatchSchema.safeParse(patch);
  if (!parsed.success) return null;
  // The text-only preparation must never silently discard a reassignment.
  if (parsed.data.reassignment) return null;
  const proposed = {
    title: parsed.data.title ?? current.title,
    reason: parsed.data.reason ?? current.reason,
    place: parsed.data.place ?? current.place,
  };
  return {
    proposed,
    changed:
      proposed.title !== current.title ||
      proposed.reason !== current.reason ||
      proposed.place !== current.place,
  };
}
