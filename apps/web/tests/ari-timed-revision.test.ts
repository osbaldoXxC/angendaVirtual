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

describe("Ari revises a single timed draft across turns", () => {
  it("keeps the local time for an explicit change of date", () => {
    expect(
      reviseAriTime(
        review,
        "Oye, Ari, mejor el 29 de febrero de 2028 a la misma hora",
      ),
    ).toContain("2028-02-29 a las 10:00 durante 30 minutos");
    for (const text of [
      "mejor el 29 de febrero de 2027",
      "mejor 2027-04-31",
      "mejor el viernes",
      "no la cambies",
      "mejor 2027-03-01 y cancela la otra",
    ]) {
      expect(reviseAriTime(review, text)).toBeUndefined();
    }
  });

  it("runs 500 synthetic dialogues with linked drafts, corrections and a final refusal", () => {
    const phrases = [
      "quise decir",
      "no, mejor",
      "perdón, era",
      "mejor que quede",
      "mejro",
    ];
    for (let i = 0; i < 500; i++) {
      const title = "Taller " + i;
      const draft = { ...review, title };
      const clock =
        String(13 + (i % 8)).padStart(2, "0") +
        ":" +
        String(i % 60).padStart(2, "0");
      const first = reviseAriTime(
        draft,
        phrases[i % 5] + " a las " + clock + " porfa",
      );
      expect(first).toContain("«" + title + "» el 2026-06-13 a las " + clock);
      const local = first?.match(/el ([-\d]+) a las (\d\d:\d\d)/u);
      if (!local) throw new Error("Missing proposed time");
      const next = {
        ...draft,
        startsAt: local[1] + "T" + local[2] + ":00-06:00",
        endsAt: new Date(
          Date.parse(local[1] + "T" + local[2] + ":00-06:00") + 1800000,
        ).toISOString(),
      };
      const date = new Date(Date.UTC(2028, 0, i + 1))
        .toISOString()
        .slice(0, 10);
      const second = reviseAriTime(
        next,
        "pásala para el " + date + " a la misma hora",
      );
      expect(second).toContain(
        "«" +
          title +
          "» el " +
          date +
          " a las " +
          clock +
          " durante 30 minutos",
      );
      expect(second).toContain(review.reason);
      expect(
        reviseAriTime(
          {
            ...next,
            startsAt: date + "T" + clock + ":00-06:00",
            endsAt: undefined,
          },
          i % 2 ? "no la guardes" : "mejor no",
        ),
      ).toBeUndefined();
    }
  });
});
