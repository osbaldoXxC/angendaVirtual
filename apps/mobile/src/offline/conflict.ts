/**
 * A conflict remains pending until a person chooses an outcome. The caller
 * must first revalidate the current session, scope and server version; this
 * model neither sends requests nor authorizes access to conflict details.
 */
export type ConflictChoice =
  | { kind: "keepServer" }
  | { kind: "proposeLocal" }
  | { kind: "combineManually"; selectedFields: readonly string[] };

export type ConflictDisposition =
  | { state: "blocked" }
  | { state: "discardLocalAfterRevalidation" }
  | { state: "requiresServerRevalidation"; choice: ConflictChoice };

export function chooseConflictDisposition(
  choice: ConflictChoice | null,
  stillAuthorized: boolean,
): ConflictDisposition {
  if (!stillAuthorized || choice === null) return { state: "blocked" };
  switch (choice.kind) {
    case "keepServer":
      return { state: "discardLocalAfterRevalidation" };
    case "proposeLocal":
      return { state: "requiresServerRevalidation", choice };
    case "combineManually":
      if (
        choice.selectedFields.length === 0 ||
        choice.selectedFields.some((field) => !field)
      ) {
        return { state: "blocked" };
      }
      return { state: "requiresServerRevalidation", choice };
    default:
      return { state: "blocked" };
  }
}
