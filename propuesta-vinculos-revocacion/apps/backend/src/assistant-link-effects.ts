import type { LinkRevocationEffects } from "./assistant-link-revocation.js";
import { returnPendingAssignments } from "./assignment-revocation-effects.js";
import { collaborationEffects } from "./collaboration-effects.js";

/** No default for link-wide reminder cancellation: every producer must join. */
export function createLinkRevocationEffects(
  cancelLinkReminders: LinkRevocationEffects["cancelLinkReminders"],
): LinkRevocationEffects {
  return {
    returnPendingAssignments,
    cancelLinkRequests: (tx, scope) => collaborationEffects.cancelLinkRequests(tx, scope),
    cancelLinkReminders,
  };
}
