import type { Locale } from "./messages";

export function ReassignmentProposal({
  patch,
  locale,
}: {
  patch: unknown;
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
        {es ? "Asignación" : "Assignment"}: {assignmentId}
      </p>
      <p>
        {es ? "Colaborador de destino" : "Destination collaborator"}:{" "}
        {targetAssigneeId}
      </p>
    </div>
  );
}
