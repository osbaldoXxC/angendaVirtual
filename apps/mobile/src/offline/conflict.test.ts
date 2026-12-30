import { describe, expect, it } from "vitest";
import {
  chooseConflictDisposition,
  compareOfflineTextFields,
  prepareManualTextProposal,
} from "./conflict.js";

const allowed = new Set(["title", "reason"] as const);
const snapshot = {
  field: "title",
  base: "base",
  server: "server",
  draft: "draft",
} as const;
const combine = (selectedFields: string[]) => ({
  kind: "combineManually" as const,
  selectedFields,
});

describe("explicit offline conflict decisions", () => {
  it("rejects duplicate, empty, non-text or revoked fields before any proposal", () => {
    for (const fields of [
      [],
      [""],
      ["title", "title"],
      ["title", "place"],
      ["startsAt"],
      ["reason", "address"],
    ]) {
      expect(chooseConflictDisposition(combine(fields), true, allowed)).toEqual(
        { state: "blocked" },
      );
    }
    expect(chooseConflictDisposition(combine(["title"]), true)).toEqual({
      state: "blocked",
    });
    expect(
      chooseConflictDisposition(combine(["title"]), false, allowed),
    ).toEqual({ state: "blocked" });
  });

  it("copies only the selected field list and does not retain private metadata", () => {
    const fields = ["reason", "title"];
    const choice = { ...combine(fields), privateNote: "fixture" };
    const proposal = chooseConflictDisposition(choice, true, allowed);
    fields.push("address");
    expect(proposal).toEqual({
      state: "requiresServerRevalidation",
      choice: combine(["reason", "title"]),
    });
  });

  it("ignores revoked fields without reading private content", () => {
    const revoked = {
      ...snapshot,
      field: "address" as const,
      get draft(): string {
        throw new Error("private field was read");
      },
    };
    expect(compareOfflineTextFields([revoked, snapshot], allowed)).toEqual([
      { ...snapshot, state: "conflict" },
    ]);
    expect(
      prepareManualTextProposal([revoked], allowed, [
        { field: "address", source: "draft" },
      ]),
    ).toBeNull();
  });

  it("requires a choice per conflict and retains only selected draft differences", () => {
    const two = [snapshot, { ...snapshot, field: "reason" as const }];
    const pick = { field: "title", source: "draft" } as const;
    expect(prepareManualTextProposal(two, allowed, [pick])).toBeNull();
    expect(
      prepareManualTextProposal(two, allowed, [
        pick,
        { field: "reason", source: "server" },
      ]),
    ).toEqual({
      state: "requiresServerRevalidation",
      changes: [{ field: "title", value: "draft" }],
    });
  });
});
