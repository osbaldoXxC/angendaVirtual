import React, {
  act,
  createElement,
  isValidElement,
  type ReactNode,
  type ReactElement,
} from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { NluConversation, type NluPrepared } from "../src/NluConversation";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/clarification.json";

type Props = {
  children?: ReactNode;
  value?: string;
  disabled?: boolean;
  onClick?: () => void;
  onChange?: (event: { target: { value: string } }) => void;
  onSubmit?: (event: { preventDefault: () => void }) => void;
};
function nodes(tree: ReactNode): ReactElement<Props>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!isValidElement<Props>(tree)) return [];
  return [tree, ...nodes(tree.props.children)];
}
const continuationId = "11000000-0000-4000-8000-000000000001";
const date = "2028-02-29";
const header = "agenda Taller el 29 de febrero de 2028 a las 10:30";
const options = {
  title: "Taller",
  place: "Sala",
  reason: "Práctica",
  address: "Calle Azul",
  priority: "HIGH",
  visibility: "PRIVATE",
  modality: "IN_PERSON",
};
const timed = {
  kind: "TIMED",
  title: "Lectura",
  startsAt: date + "T10:00:00Z",
  endsAt: date + "T11:30:00Z",
};
const steps = [
  { step: 0, start: 0, end: 7, questions: ["¿Qué cita?"] },
  { step: 1, start: 10, end: 14, questions: ["¿Qué día?"] },
];
type Example = {
  text: string;
  bad?: string;
  values?: string[];
  mode?: string;
  expected?: string;
  civil?: boolean;
  clocks?: string[];
  spans?: unknown;
  fields?: object;
  locale?: "es-MX" | "en-US";
  empty?: boolean;
  allDay?: boolean;
  range?: boolean;
};
const examples: Record<keyof typeof traces, Example[]> = {
  Single: [
    {
      text: "cancela la cita",
      bad: "a;b",
      values: ["Taller"],
      expected: "cancela la cita «Taller»",
    },
    {
      text: "completa mi cita titulada Taller",
      bad: "«Taller»",
      values: ["Cuentas"],
      expected: "completa mi cita «Cuentas»",
    },
    ...[
      ["¿Qué tengo?", "¿Qué tengo el " + date + "?"],
      ["consulta mi agenda", "consulta mi agenda del " + date],
      [
        "busca mis citas tituladas «Taller».",
        "busca mis citas tituladas «Taller» el " + date + ".",
      ],
      [
        "consulta mis citas con prioridad alta",
        "consulta mis citas del " + date + " con prioridad alta",
      ],
      [
        '¿Tengo citas tituladas "Taller"?',
        "¿Tengo citas el " + date + ' tituladas "Taller"?',
      ],
    ].map(([text, expected]) => ({
      text,
      bad: "2028-2",
      values: [date],
      expected,
    })),
    {
      text: "hola crea una cita para mañana alas 10 de la mañana voy a ir a ver ami hermano alas 10 de la mañana",
      bad: ";",
      values: ["Ver a mi hermano", "ver a mi hermano", "Casa"],
      mode: "presencial",
      expected:
        "Crea una cita titulada «Ver a mi hermano» mañana a las 10 de la mañana, motivo: ver a mi hermano, lugar: Casa, modalidad: presencial, dirección: Calle Azul",
    },
    {
      text: "agenda una cita",
      bad: ";",
      values: ["Taller", date, "10:30", "revisión", "Sala"],
      mode: "presencial",
      expected:
        "agenda una cita titulada «Taller» el 2028-02-29 a las 10:30, motivo: revisión, lugar: Sala, modalidad: presencial, dirección: Calle Azul",
    },
    {
      text: "crea «Taller» el 2028-02-29 a las 10:30",
      bad: "no",
      values: ["revisión", "Sala"],
      mode: "virtual",
      expected:
        "crea «Taller» el 2028-02-29 a las 10:30, motivo: revisión, lugar: Sala, modalidad: virtual",
    },
    {
      text: "crea «Taller» el 2028-02-29 a las 10:00 ",
      bad: "quizá",
      values: ["revisión", "Sala"],
      mode: "virtual",
      expected:
        "crea «Taller» el 2028-02-29 a las 10:00, motivo: revisión, lugar: Sala, modalidad: virtual",
    },
    {
      text: header,
      bad: "no",
      values: ["revisión", "Sala"],
      mode: "telefónica",
      expected: header + " para revisión en Sala modalidad telefónica",
    },
    {
      text: header + " en Sala",
      bad: "no",
      values: ["revisión"],
      mode: "virtual",
      expected: header + " para revisión en Sala modalidad virtual",
    },
    {
      text: header + " en Sala para revisión",
      mode: "presencial",
      values: [],
      expected:
        header +
        " en Sala para revisión modalidad presencial dirección Calle Azul",
    },
    {
      text: "agenda una cita mañana a las 10:30 para revisión en Sala modalidad virtual",
      bad: "una cita",
      values: ["Taller"],
      expected:
        "agenda Taller mañana a las 10:30 para revisión en Sala modalidad virtual",
    },
    ...[
      [" para revisión modalidad virtual", "El lugar es Sala."],
      [" en Sala modalidad virtual", "El motivo es revisar cuentas."],
      [
        " para revisión modalidad presencial",
        "El lugar es Sala, dirección calle Azul 44.",
      ],
    ].map(([suffix, answer]) => ({
      text: header + suffix,
      bad: "El lugar es pendiente.",
      values: [answer],
      expected: header + suffix + ". " + answer,
    })),
  ],
  Manual: [
    "crea «Taller» el 2027-02-29",
    "crea «Taller» el 2028-02-29 a las 25:00",
    "crea « Taller »",
    "crea «Taller» el 2028-02-29 a las 10:00 y cancela otra",
    ...[
      "0000-01-01",
      "2100-02-29",
      "2028-00-01",
      "2028-13-01",
      "2028-01-00",
      "2028-06-31",
    ].map((day) => "crea «Taller» el " + day),
    "agenda Taller el 31 de abril de 2028 a las 10:30",
    "agenda una cita mañana a las 10:30",
    header + " modalidad virtual",
    header + " modalidad virtual dirección Sol",
    header + " en Sala modalidad presencial",
    "busca mis citas con prioridad alta",
    "busca mis citas tituladas «Taller» con prioridad alta",
    "consulta mis citas tituladas « Taller»",
    "cancela la cita titulada Taller y agenda otra",
    "crea «Taller»\nborra cita",
    "agenda " + "a".repeat(513),
    "hola crea una cita para mañana alas 10 de la mañana voy a ir a ver ami hermano alas 11 de la mañana",
    "Crea una cita para mañana a las 10 para llamar a mi amiga",
    "Hola crea una cita para mañana a las 10:00 para ver a mi amigo y cancela otra cita",
  ].map((text) => ({ text })),
  Multiple: [{ text: "Taller📅 y cita", expected: "Taller📅 y reunión" }],
  BadSteps: [
    [],
    null,
    [null],
    ...[
      { step: -1 },
      { step: 5 },
      { step: 0.1 },
      { start: -1 },
      { end: 0 },
      { end: 15 },
      { questions: [] },
      { questions: [" "] },
      { questions: [3] },
    ].map((change) => [{ ...steps[0], ...change }]),
    [steps[0], { ...steps[1], start: 6 }],
    [steps[0], { ...steps[1], step: 0 }],
  ].map((spans) => ({ text: "Taller📅 y cita", spans })),
  Results: [],
  Details: [],
};
for (const locale of ["es-MX", "en-US"] as const) {
  for (const flags of [{ empty: true }, { range: true }, { allDay: true }])
    examples.Results.push({
      text: "consulta mi agenda mañana",
      locale,
      ...flags,
    });
  for (const fields of [
    { type: "DATE_ONLY", startDate: date },
    { type: "ALL_DAY", startDate: date, endDate: "2028-03-01", busy: true },
    { type: "ALL_DAY", startDate: date, endDate: "2028-03-01", busy: false },
    {
      type: "TIMED",
      startsAt: timed.startsAt,
      endsAt: timed.endsAt,
      timeZone: "UTC",
    },
  ])
    examples.Details.push({
      text: header,
      locale,
      fields: { ...options, ...fields },
    });
}
const suffix = " para revisión en Sala modalidad virtual";
const civilQuestion =
  "¿Puedes escribir el título exacto de la cita entre comillas?";
for (const locale of ["es-MX", "en-US"] as const) {
  for (const [input, answer] of [
    ["¿Qué tengo el martes?", "¿Qué tengo el " + date + "?"],
    [
      "agenda Taller este martes sin hora" + suffix,
      "agenda Taller el " + date + " sin hora" + suffix,
    ],
    [
      "agenda «Taller» el martes a las 10:00" + suffix,
      "agenda «Taller» el " + date + " a las 10:00" + suffix,
    ],
  ]) {
    for (const bad of input.startsWith("¿") && locale === "es-MX"
      ? [
          "2028-02-28",
          "2100-02-29",
          "2028-13-01",
          "0000-01-01",
          "bad",
          "2028-00-01",
          "2028-02-00",
        ]
      : ["2028-02-28"])
      examples.Single.push({
        locale,
        text: input,
        bad,
        values: [date],
        expected: answer,
      });
  }
  for (const [clock, first, second] of [
    ["doce", "00:00", "12:00"],
    ["3 y media", "03:30", "15:30"],
    ["dos y cuarto", "02:15", "14:15"],
  ]) {
    const prefix =
      clock === "doce"
        ? "crea «Taller» mañana a las "
        : "agenda Taller el 2028-02-29 a las ";
    const selected = locale === "en-US" ? second : first;
    examples.Single.push({
      locale,
      text: prefix + clock + suffix,
      clocks: [first, second],
      values: [selected],
      expected: prefix + selected + suffix,
    });
  }
  for (const period of [
    "mañana sin hora",
    "el 29 de febrero de 2028 sin hora",
    "el 2028-02-29 todo el día",
    "del 2028-02-29 al 2028-03-01 inclusive todo el día ocupado",
  ]) {
    const tail = " " + period + suffix;
    examples.Single.push({
      locale,
      text: "agenda Taller" + tail,
      civil: true,
      bad: "Taller;",
      values: ["Revisión anual"],
      expected: "agenda «Revisión anual»" + tail,
    });
  }
}
for (const period of [
  "el 2027-02-29 sin hora",
  "el 9999-12-31 todo el día",
  "del 2028-03-01 al 2028-02-29 inclusive todo el día",
  "del 2028-03-01 al 9999-12-31 inclusive todo el día",
  "el 2028-13-01 sin hora",
  "el 2028-00-01 sin hora",
  "el 0000-02-01 sin hora",
  "el 2028-02-00 sin hora",
])
  examples.Manual.push({
    civil: true,
    text: "agenda Taller " + period + suffix,
  });
for (const title of [
  "cita",
  "mañana",
  "Taller de",
  "Taller a las dos",
  " Taller",
  " ",
]) {
  for (const when of ["el martes sin hora", "el 2028-02-29 a las dos"])
    examples.Manual.push({ text: "agenda «" + title + "» " + when + suffix });
}
for (const when of ["el martes sin hora", "el 2028-02-29 a las dos"])
  examples.Manual.push({
    text: "agenda Taller " + when + suffix.replace("virtual", "presencial"),
  });
for (const key of Object.keys(traces) as Array<keyof typeof traces>) {
  it.each(examples[key].map((item, index) => [index, item] as const))(
    "clarification " + key + " %i",
    async (_, example) => {
      const locale = example.locale ?? "en-US",
        es = locale === "es-MX";
      const doc = Object.assign(new EventTarget(), {
        visibilityState: "visible",
        activeElement: null,
      });
      vi.stubGlobal("React", React);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      vi.stubGlobal("document", doc);
      vi.stubGlobal("window", {
        document: doc,
        HTMLIFrameElement: class {},
        setInterval,
        clearInterval,
      });
      const root = createRoot({
        nodeType: 1,
        tagName: "DIV",
        ownerDocument: doc,
        addEventListener() {},
      } as unknown as Element);
      const reply = Promise.withResolvers<NluPrepared>();
      const prepare = vi
        .fn()
        .mockReturnValueOnce(reply.promise)
        .mockResolvedValue({ status: "unavailable" });
      const transport = {
        prepare,
        close: vi.fn(),
        click: vi.fn().mockResolvedValue({ status: "discarded" }),
      };
      const output: ReactNode[] = [];
      // Follow the single clarification panel through its nested draft components.
      // React owns each component's hooks. Controls are inspected before DOM layout.
      function Panel({
        element,
        depth,
      }: {
        element: ReactElement<Props>;
        depth: number;
      }): ReactNode {
        const Component = element.type as (props: Props) => ReactNode;
        output.length = depth;
        output[depth] = Component(element.props);
        return panel(depth);
      }
      function panel(depth: number): ReactNode {
        const nested = nodes(output[depth]).find(
          (el) => typeof el.type === "function",
        );
        if (
          !nested ||
          key === "Results" ||
          key === "Details" ||
          (key === "Multiple" && depth > 0)
        )
          return null;
        return createElement(Panel, {
          element: nested,
          depth: depth + 1,
          key: (nested.type as { name: string }).name + ":" + nested.key,
        });
      }
      function Probe() {
        output.length = 0;
        output[0] = NluConversation({
          locale,
          sessionKey: "test",
          transport,
          onClose: vi.fn(),
          onUnauthorized: vi.fn(),
        });
        return panel(0);
      }
      const tags = (tag: string, tree: ReactNode = output.at(-1)) =>
        nodes(tree)
          .filter((e) => e.type === tag)
          .map((e) => e.props);
      const main = () => tags("textarea", output[0])[0];
      const change = (props: Props, value: string) =>
        act(async () => props.onChange!({ target: { value } }));
      const submit = () =>
        act(async () =>
          tags("form", output[0])[0].onSubmit!({ preventDefault: vi.fn() }),
        );
      const apply = () =>
        tags("button").find(
          (p) =>
            p.children === "Usar instrucción completa" ||
            p.children === "Use complete instruction" ||
            p.children === "Apply changes to message",
        );
      const respond = async (result: unknown) =>
        act(async () => reply.resolve(result as NluPrepared));
      const ask = (extra = {}) =>
        respond({
          status: "clarification_required",
          questions: [example.civil ? civilQuestion : "¿Qué falta?"],
          continuationId,
          ...extra,
        });
      const details = () =>
        nodes(output[0])
          .filter((e) => typeof e.type === "function")
          .map((e) => renderToStaticMarkup(e))
          .join("");
      try {
        await act(async () => {
          root.render(createElement(Probe));
        });
        for (const [action] of traces[key]) {
          switch (action) {
            case "enter":
              await change(main(), example.text);
              expect(main().value).toBe(example.text);
              expect(prepare).not.toHaveBeenCalled();
              break;
            case "request":
              await submit();
              expect(prepare).toHaveBeenCalledWith(
                { text: example.text, controls: [] },
                expect.any(AbortSignal),
              );
              expect(transport.click).not.toHaveBeenCalled();
              break;
            case "ask":
              await ask();
              expect(apply()).toBeDefined();
              break;
            case "unknown":
              await ask();
              expect(apply()).toBeUndefined();
              expect(main().value).toBe(example.text);
              break;
            case "invalidAnswer":
              if (example.clocks)
                expect(tags("input").map((p) => p.value)).toEqual(
                  example.clocks,
                );
              else if (example.bad !== undefined)
                await change(tags("input")[0], example.bad);
              else {
                await change(tags("select")[0], "presencial");
                await change(tags("input").at(-1)!, ";");
              }
              if (
                example.values?.[0] === date &&
                example.text.includes("martes")
              )
                expect(tags("p").map((p) => p.children)).toContain(
                  es
                    ? "La fecha no corresponde al día indicado."
                    : "The date does not match the specified weekday.",
                );
              expect(apply()?.disabled).toBe(true);
              expect(main().value).toBe(example.text);
              break;
            case "complete":
              for (const [index, value] of example.values!.entries())
                await change(
                  example.clocks
                    ? tags("input").find((p) => p.value === value)!
                    : tags("input")[index],
                  value,
                );
              if (example.mode) await change(tags("select")[0], example.mode);
              if (example.mode === "presencial") {
                if (example.bad === undefined)
                  await change(tags("input").at(-1)!, "");
                expect(apply()?.disabled).toBe(false);
                await change(tags("input").at(-1)!, "Calle Azul");
              }
              expect(tags("p").map((p) => p.children)).toContain(
                example.expected,
              );
              expect(apply()?.disabled).toBe(false);
              break;
            case "steps":
              await ask({ steps });
              expect(tags("textarea").map((t) => t.value)).toEqual([
                "Taller📅",
                "cita",
              ]);
              expect(apply()?.disabled).toBe(true);
              break;
            case "badSpans":
              await ask({ steps: example.spans });
              expect(tags("textarea")).toHaveLength(1);
              expect(main().value).toBe(example.text);
              expect(apply()).toBeUndefined();
              break;
            case "editStep":
              await change(tags("textarea")[1], "reunión");
              expect(tags("p").map((p) => p.children)).toContain(
                example.expected,
              );
              expect(apply()?.disabled).toBe(false);
              break;
            case "apply":
              await act(async () => apply()!.onClick!());
              expect(main().value).toBe(example.expected);
              expect(prepare).toHaveBeenCalledOnce();
              expect(transport.click).not.toHaveBeenCalled();
              break;
            case "resend":
              await submit();
              expect(prepare).toHaveBeenLastCalledWith(
                { text: example.expected, controls: [], continuationId },
                expect.any(AbortSignal),
              );
              break;
            case "results": {
              const day = {
                step: 0,
                date,
                timeZone: "UTC",
                partial: true,
                priority: "HIGH",
                titleText: "Taller",
                throughDate: example.range ? "2028-03-01" : date,
                items: example.empty
                  ? []
                  : [
                      timed,
                      { kind: "DATE_ONLY", title: "Pago", startDate: date },
                      {
                        kind: "ALL_DAY",
                        title: "Taller",
                        startDate: date,
                        endDate: "2028-03-01",
                      },
                    ],
              };
              const busy = {
                step: 1,
                date,
                timeZone: "UTC",
                partial: true,
                allDayBusy: !!example.allDay,
                intervals: example.empty
                  ? []
                  : [{ startsAt: timed.startsAt, endsAt: timed.endsAt }],
              };
              await respond({
                status: "review",
                views: [],
                answers: [busy, day],
              });
              const html = details();
              expect(html).toContain(es ? "Mi agenda" : "My calendar");
              expect(
                html.indexOf(es ? "Mi agenda" : "My calendar"),
              ).toBeLessThan(
                html.indexOf(
                  es
                    ? "Ocupación de agenda delegada"
                    : "Delegated calendar busy times",
                ),
              );
              expect(html).toContain(
                es ? "Información parcial" : "Partial results",
              );
              expect(html).toContain(
                example.empty
                  ? es
                    ? "La consulta no devolvió citas."
                    : "The search returned no appointments."
                  : "Lectura",
              );
              if (example.range)
                expect(html).toContain(es ? "(exclusivo)" : "(exclusive)");
              if (example.allDay)
                expect(html).toContain(
                  es ? "Ocupada todo el día" : "Busy all day",
                );
              break;
            }
            case "clear":
              await change(main(), "");
              expect(details()).toBe("");
              expect(transport.click).not.toHaveBeenCalled();
              break;
            case "proposal": {
              const fields = example.fields as Record<string, unknown>;
              await respond({
                status: "review",
                views: [
                  {
                    action: "CREATE_EVENT",
                    scope: "OWN",
                    expiresAt: Date.now() + 60000,
                    proposalId: "one",
                    fields,
                  },
                ],
              });
              const html = details();
              expect(html).toContain("Calle Azul");
              if (fields.type === "TIMED") {
                expect(html).toContain(timed.endsAt);
                expect(html).toContain("UTC");
              } else {
                expect(html).toContain(date);
                expect(html).not.toContain("UTC");
                if (fields.type === "ALL_DAY") {
                  expect(html).toContain("2028-03-01");
                  expect(html).toContain(
                    fields.busy
                      ? es
                        ? "Ocupado"
                        : "Busy"
                      : es
                        ? "Libre"
                        : "Free",
                  );
                } else expect(html).toContain(es ? "Sin hora" : "No time set");
              }
              expect(transport.click).not.toHaveBeenCalled();
              break;
            }
            case "remove":
              await act(async () =>
                tags("button").find(
                  (p) => p.children === (es ? "Descartar" : "Discard"),
                )!.onClick!(),
              );
              expect(details()).toBe("");
              expect(transport.click).toHaveBeenCalledWith(
                { action: "discard", proposalId: "one" },
                expect.any(AbortSignal),
              );
              break;
            default:
              throw Error(action);
          }
        }
      } finally {
        await act(async () => root.unmount());
        vi.unstubAllGlobals();
      }
    },
  );
}
