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

const textFields = ["title", "reason", "place", "address"] as const;
type OfflineTextField = (typeof textFields)[number];
type TextValue = string | null;

type TextSnapshot = Readonly<{
  field: OfflineTextField;
  base: TextValue;
  server: TextValue;
  draft: TextValue;
}>;

type TextComparison = TextSnapshot & {
  state:
    "unchanged" | "same-change" | "draft-only" | "server-only" | "conflict";
};

type ManualSelection = Readonly<{
  field: OfflineTextField;
  source: "server" | "draft";
}>;

function compareText(snapshot: TextSnapshot): TextComparison["state"] {
  const { base, server, draft } = snapshot;
  if (server === draft) return server === base ? "unchanged" : "same-change";
  if (server === base) return "draft-only";
  if (draft === base) return "server-only";
  return "conflict";
}

function isTextValue(value: unknown): value is TextValue {
  return value === null || typeof value === "string";
}

/** The permission set comes from revalidation of both visibility and editing. */
export function compareOfflineTextFields(
  snapshots: readonly TextSnapshot[],
  allowedFields: ReadonlySet<OfflineTextField>,
): TextComparison[] | null {
  const result: TextComparison[] = [];
  const seen = new Set<OfflineTextField>();
  for (const snapshot of snapshots) {
    const { field } = snapshot;
    if (!textFields.includes(field) || !allowedFields.has(field)) continue;
    const { base, server, draft } = snapshot;
    if (
      seen.has(field) ||
      !isTextValue(base) ||
      !isTextValue(server) ||
      !isTextValue(draft)
    ) {
      return null;
    }

    seen.add(field);
    result.push({
      field,
      base,
      server,
      draft,
      state: compareText({ field, base, server, draft }),
    });
  }
  return result;
}

/** Builds a local proposal only after each conflicting field has a choice. */
export function prepareManualTextProposal(
  snapshots: readonly TextSnapshot[],
  allowedFields: ReadonlySet<OfflineTextField>,
  selections: readonly ManualSelection[],
): {
  state: "requiresServerRevalidation";
  changes: Array<{ field: OfflineTextField; value: TextValue }>;
} | null {
  const compared = compareOfflineTextFields(snapshots, allowedFields);
  if (!compared) return null;

  const available = new Set(compared.map((entry) => entry.field));
  const chosen = new Map<OfflineTextField, ManualSelection["source"]>();
  for (const { field, source } of selections) {
    if (
      !available.has(field) ||
      chosen.has(field) ||
      (source !== "draft" && source !== "server")
    ) {
      return null;
    }
    chosen.set(field, source);
  }

  const changes = [];
  for (const { field, state, server, draft } of compared) {
    const source = chosen.get(field);
    if (state === "conflict" && source === undefined) return null;
    if (source === "draft" && draft !== server)
      changes.push({ field, value: draft });
  }
  return changes.length > 0
    ? { state: "requiresServerRevalidation", changes }
    : null;
}

export function chooseConflictDisposition(
  choice: ConflictChoice | null,
  stillAuthorized: boolean,
  allowedFields?: ReadonlySet<OfflineTextField>,
): ConflictDisposition {
  if (stillAuthorized !== true || choice === null) return { state: "blocked" };
  switch (choice.kind) {
    case "keepServer":
      return { state: "discardLocalAfterRevalidation" };
    case "proposeLocal":
      return {
        state: "requiresServerRevalidation",
        choice: { kind: "proposeLocal" },
      };
    case "combineManually": {
      if (
        !allowedFields ||
        !Array.isArray(choice.selectedFields) ||
        !choice.selectedFields.length
      )
        return { state: "blocked" };
      const selected = new Set<OfflineTextField>();
      for (const name of choice.selectedFields) {
        const field = textFields.find((candidate) => candidate === name);
        if (!field || !allowedFields.has(field) || selected.has(field))
          return { state: "blocked" };
        selected.add(field);
      }
      return {
        state: "requiresServerRevalidation",
        choice: { kind: "combineManually", selectedFields: [...selected] },
      };
    }
    default:
      return { state: "blocked" };
  }
}
