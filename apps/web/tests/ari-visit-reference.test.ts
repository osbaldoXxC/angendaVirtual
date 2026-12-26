import { describe, expect, it } from "vitest";
import { visitDraft, visitReason } from "../src/NluVisitClarification";

const question = ["¿Cuál es el motivo de la cita?"];

describe("literal visit references", () => {
  it("keeps an individually suggested period unanswered", () => {
    expect(
      visitDraft("Quiero una cita para mañana a las diez en Los Amparos", [
        "¿A las 10 de la mañana?",
      ]),
    ).toMatchObject({
      time: "",
      preferredPeriod: "am",
      choices: ["10:00", "22:00"],
    });
  });
  it("keeps an explicitly named person separate from the location and title", () => {
    const draft = visitDraft(
      "Quiero una cita para mañana a las diez de la mañana en Los Amparos con Luis Pérez.",
      question,
    );
    expect(draft).toMatchObject({
      place: "Los Amparos",
      reference: "con Luis Pérez",
      reason: "",
      title: "",
    });
  });

  it("retains a deictic reference without choosing a contact", () => {
    const draft = visitDraft(
      "Quiero una cita para mañana a las diez de la mañana en Los Amparos para este cliente.",
      question,
    );
    expect(draft).toMatchObject({
      place: "Los Amparos",
      reference: "para este cliente",
      reason: "",
      title: "",
    });
  });

  it("keeps an independently stated purpose as the title", () => {
    const draft = visitDraft(
      "Quiero una cita para mañana a las diez de la mañana en Los Amparos para revisión con Luis Pérez.",
      ["¿Cómo será la cita?"],
    );
    expect(draft).toMatchObject({
      place: "Los Amparos",
      reference: "con Luis Pérez",
      reason: "revisión",
      title: "Revisión",
    });
    expect(visitReason(draft!.reason, draft!.reference)).toBe(
      "revisión con Luis Pérez",
    );
  });
});
