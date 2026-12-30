/** Allowed preparation is not authorization to commit a server mutation. */
export type OfflineAction =
  | "createAppointment"
  | "modifyAppointment"
  | "cancelAppointment"
  | "deleteAppointment"
  | "addOwnComment"
  | "editOwnComment"
  | "acknowledge"
  | "markDone"
  | "prepareDelegation"
  | "prepareApproval";

export type PreparationContext = {
  action: OfflineAction;
  actorId: string;
  ownerId: string;
  /** Original author, required when editing a comment. */
  commentAuthorId?: string;
  /** Original owner of the request, required for a prepared approval. */
  requestOwnerId?: string;
};

export type PreparationDecision =
  | { allowed: false }
  | {
      allowed: true;
      outcome: "pending" | "owner-request" | "online-approval-required";
    };

/**
 * Additional resource-specific permissions must already have been established
 * in the validated scope; this policy alone never grants them.
 */
export function classifyOfflinePreparation(
  context: PreparationContext,
): PreparationDecision {
  if (!context.actorId || !context.ownerId) return { allowed: false };

  switch (context.action) {
    case "editOwnComment":
      return context.commentAuthorId === context.actorId
        ? { allowed: true, outcome: "pending" }
        : { allowed: false };
    case "prepareApproval":
      return context.actorId === context.ownerId &&
        context.requestOwnerId === context.actorId
        ? { allowed: true, outcome: "online-approval-required" }
        : { allowed: false };
    case "modifyAppointment":
    case "cancelAppointment":
    case "deleteAppointment":
      return {
        allowed: true,
        outcome:
          context.actorId === context.ownerId ? "pending" : "owner-request",
      };
    case "createAppointment":
    case "addOwnComment":
    case "acknowledge":
    case "markDone":
    case "prepareDelegation":
      return { allowed: true, outcome: "pending" };
    default:
      return { allowed: false };
  }
}
