import { describe, expect, it } from "vitest";
import { reviseAriTime } from "../src/ari-timed-revision.js";

const review = {
  title: "Visita",
  reason: "Revisar el contrato con Luis Pérez",
  place: "Los Amparos",
  address: "Calle Roble 24",
  modality: "IN_PERSON",
  priority: "NORMAL",
  startsAt: "2026-06-13T10:00:00-06:00",
  endsAt: "2026-06-13T10:30:00-06:00",
  timeZone: "America/Mexico_City",
};

describe("Ari revises a time without losing the appointment description", () => {
  it("moves a suggested slot across a date boundary in the agenda zone", () => {
    const command = reviseAriTime(review, "", "2026-06-14T14:30:00.000Z");
    expect(command).toContain("2026-06-14 a las 08:30 durante 30 minutos");
    expect(command).toContain("motivo: Revisar el contrato con Luis Pérez");
    expect(command).toContain("dirección: Calle Roble 24");
  });
  it("preserves the fields and duration as part of a new instruction", () => {
    expect(
      reviseAriTime(review, "Confirmo cita, pero a las once de la mañana"),
    ).toBe(
      "Crea una cita titulada «Visita» el 2026-06-13 a las 11:00 durante 30 minutos, motivo: Revisar el contrato con Luis Pérez, lugar: Los Amparos, modalidad: presencial, dirección: Calle Roble 24",
    );
  });

  it("carries an explicit interpretation correction for the prior time", () => {
    expect(
      reviseAriTime(
        { ...review, startsAt: "2026-06-13T22:00:00-06:00", endsAt: undefined },
        "Dije por la mañana",
      ),
    ).toContain("2026-06-13 a las 10:00");
  });

  it.each([
    "mejor a las once",
    "confirmo",
    "y borra la otra cita",
    "mejor a las once de la mañana si no llueve",
  ])(
    "leaves an unrecognized or ambiguous turn for manual editing: %j",
    (speech) => expect(reviseAriTime(review, speech)).toBeUndefined(),
  );
});
