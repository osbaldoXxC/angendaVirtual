/**
 * Evaluates a trusted, transactionally consistent snapshot of current assignments.
 * Completion is distinct from acknowledgement. This result does not authorize or
 * perform a transition; an empty set requires an explicit owner action.
 */
export function evaluateCurrentAssignmentCompletion(
  currentAssignments: readonly { readonly completed: boolean }[],
): "all_completed" | "incomplete" | "owner_manual_required" {
  if (currentAssignments.length === 0) return "owner_manual_required";
  for (const assignment of currentAssignments) {
    if (assignment?.completed !== true) return "incomplete";
  }
  return "all_completed";
}
