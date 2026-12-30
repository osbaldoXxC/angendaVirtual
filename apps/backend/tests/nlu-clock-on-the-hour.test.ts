import { describe, expect, it } from "vitest";
import { checkedCreationFields } from "../src/nlu-creation-input.js";
import { literalClock } from "../src/nlu-dictated-creation.js";

const controls = { timeZone: "UTC", visibility: "PRIVATE" };
const clock = () => new Date("2028-01-01T12:00:00Z");
function input(time: string, value = time, offset = 0) {
  const text = `Agenda taller de acuarela mañana a las ${time} para pintar en estudio modalidad virtual`;
  const entities = Object.entries({
    EVENT_TITLE: "taller de acuarela",
    DATE: "mañana",
    TIME: value,
    REASON: "pintar",
    LOCATION: "estudio",
    MODALITY: "virtual",
  }).map(([label, v]) => {
    const start =
      text.indexOf(label === "TIME" ? time : v) +
      (label === "TIME" ? offset : 0);
    return { label, value: v, start, end: start + v.length };
  });
  return checkedCreationFields(
    text,
    { intent: "CREATE_EVENT", entities },
    controls,
    clock,
  );
}

describe("literal clock en punto", () => {
  it("retains the existing unambiguous hour policy for each number and period", () => {
    const words = [
      "una",
      "dos",
      "tres",
      "cuatro",
      "cinco",
      "seis",
      "siete",
      "ocho",
      "nueve",
      "diez",
      "once",
      "doce",
    ];
    for (const [index, word] of words.entries()) {
      for (const hour of [word, String(index + 1)]) {
        for (const period of ["mañana", "tarde", "noche"]) {
          expect(literalClock(`${hour} en punto de la ${period}`)).toBe(
            literalClock(`${hour} de la ${period}`),
          );
        }
      }
    }
    expect(input("siete en punto de la mañana")).toMatchObject({
      startsAt: "2028-01-02T07:00:00+00:00",
      title: "taller de acuarela",
      reason: "pintar",
      place: "estudio",
      modality: "VIRTUAL",
    });
    expect(input("7 en punto de la tarde")?.startsAt).toBe(
      "2028-01-02T19:00:00+00:00",
    );
    expect(input("doce en punto de la noche")?.startsAt).toBe(
      "2028-01-02T00:00:00+00:00",
    );
  });
  it("requires the exact time span and rejects ambiguous and contradictory wording", () => {
    for (const time of [
      "siete en punto",
      "doce en punto de la mañana",
      "siete en punto de la noche",
      "13 en punto de la tarde",
      "siete y media en punto de la mañana",
      "siete en punto y media de la mañana",
      "siete en punto de la tarde en punto de la noche",
      "siete en punto de la mañana o tarde",
      "siete en punto de la mañana y ocho de la mañana",
    ]) {
      expect(input(time), time).toBeNull();
    }
    expect(
      input("siete en punto de la mañana", "siete de la mañana"),
    ).toBeNull();
    expect(
      input("siete en punto de la mañana", "siete en punto de la mañana", 1),
    ).toBeNull();
  });
});
