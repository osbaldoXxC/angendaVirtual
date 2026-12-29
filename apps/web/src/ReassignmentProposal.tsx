import type { Locale } from "./messages";

export function ReassignmentProposal({
  patch,
  targetAlias,
  locale,
}: {
  patch: unknown;
  targetAlias?: string;
  locale: Locale;
}) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
  const value = (patch as { reassignment?: unknown }).reassignment;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { assignmentId, targetAssigneeId } = value as {
    assignmentId?: unknown;
    targetAssigneeId?: unknown;
  };
  if (typeof assignmentId !== "string" || typeof targetAssigneeId !== "string")
    return null;
  const es = locale === "es-MX";
  return (
    <div>
      <strong>{es ? "Reasignación propuesta" : "Proposed reassignment"}</strong>
      <p>
        {targetAlias ||
          (es ? "Responsable no disponible" : "Assignee unavailable")}
      </p>
    </div>
  );
}
