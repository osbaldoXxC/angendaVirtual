import { act, mount, text } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { CivilDeleted } from "../src/CivilDeleted";
import { CivilDeletion } from "../src/CivilDeletion";
import { SharedCivilDetail } from "../src/SharedCivilDetail";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/civilread.json";

const get = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const ownerId = "22222222-2222-4222-8222-222222222222";
const row = {
  id,
  title: "Revisión",
  startDate: "2027-03-04",
  deletedAt: "2026-12-20T00:00:00Z",
  restorableUntil: "2027-03-20T00:00:00Z",
  version: 4,
};
const detail = {
  id,
  address: "Calle 1",
  modality: "IN_PERSON",
  meetingLink: null,
  phoneNumber: null,
  priority: "HIGH",
  version: 4,
};
const status = (code: number) => new Response(null, { status: code });
const empty = () => Response.json({ items: [], nextCursor: null });
async function replay(
  key: keyof typeof traces,
  shared: boolean,
  es: boolean,
  failure?: Response,
  mode = "IN_PERSON",
) {
  const onUnauthorized = vi.fn(),
    onScopeLost = vi.fn(),
    onChanged = vi.fn();
  const locale = es ? ("es-MX" as const) : ("en-US" as const);
  const ui = await mount(() =>
    shared
      ? SharedCivilDetail({
          session: { read: get } as Parameters<
            typeof SharedCivilDetail
          >[0]["session"],
          ownerId,
          appointmentId: id,
          locale,
          onScopeLost,
          onUnauthorized,
        })
      : CivilDeleted({
          session: { read: get } as Parameters<
            typeof CivilDeleted
          >[0]["session"],
          locale,
          onChanged,
          onUnauthorized,
        }),
  );
  const load = shared
    ? es
      ? "Consultar detalles"
      : "Load details"
    : es
      ? "Consultar eliminadas"
      : "Load deleted";
  const more = es ? "Cargar más" : "Load more",
    close = es ? "Cerrar" : "Close";
  const base = shared
    ? "/api/v1/shared-agendas/" + ownerId + "/civil/item/" + id
    : "/api/v1/appointments/civil/deleted";
  const first = Promise.withResolvers<Response>(),
    second = Promise.withResolvers<Response>();
  const fields = {
    ...detail,
    modality: mode,
    ...(mode === "CUSTOM"
      ? { customModalityName: "Taller" }
      : mode === "PHONE"
        ? { address: null, phoneNumber: "12345" }
        : mode === "VIRTUAL"
          ? { address: null, meetingLink: "https://example.test/a" }
          : {}),
  };
  for (const [action] of traces[key]) {
    switch (action) {
      case "load":
        get.mockReturnValueOnce(first.promise);
        await ui.press(load);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.button(load)?.disabled).toBe(true);
        break;
      case "failed":
        await act(async () => first.resolve(failure!));
        expect(ui.contents()).toContain(
          shared
            ? es
              ? "No se pudieron cargar los detalles"
              : "Could not load details"
            : es
              ? "No se pudo cargar la lista"
              : "Could not load the list",
        );
        expect(ui.button(close)).toBeUndefined();
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              text(p.children).includes(es ? " · Hasta:" : " · Until:"),
            ),
        ).toHaveLength(0);
        break;
      case "expired":
        await act(async () => first.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "none":
        await act(async () => first.resolve(empty()));
        expect(ui.contents()).toContain(
          es ? "Sin citas en la lista" : "No appointments in the list",
        );
        break;
      case "firstPage":
        await act(async () =>
          first.resolve(
            Response.json({ items: [row], nextCursor: "next/page" }),
          ),
        );
        expect(ui.contents()).toContain(row.title);
        expect(ui.child(CivilDeletion)).toMatchObject({
          operation: "restore",
          version: 4,
          id,
        });
        break;
      case "nextPage":
        get.mockResolvedValueOnce(
          Response.json({
            items: [{ ...row, id: ownerId, title: "Otra cita" }],
            nextCursor: null,
          }),
        );
        await ui.press(more);
        expect(get).toHaveBeenLastCalledWith(base + "/page/next%2Fpage");
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              text(p.children).includes(es ? " · Hasta:" : " · Until:"),
            ),
        ).toHaveLength(2);
        expect(ui.button(more)).toBeUndefined();
        break;
      case "restore":
        get.mockResolvedValueOnce(empty());
        await act(async () => ui.child(CivilDeletion)!.onChanged());
        expect(onChanged).toHaveBeenCalledOnce();
        expect(get).toHaveBeenLastCalledWith(base);
        expect(
          ui
            .tags("Text")
            .filter((p) =>
              text(p.children).includes(es ? " · Hasta:" : " · Until:"),
            ),
        ).toHaveLength(0);
        break;
      case "show":
        await act(async () => first.resolve(Response.json(fields)));
        expect(ui.contents()).toContain(mode === "CUSTOM" ? "Taller" : mode);
        expect(ui.contents()).toContain(
          fields.meetingLink ?? fields.phoneNumber ?? "Calle 1",
        );
        break;
      case "close":
        await ui.press(close);
        expect(ui.contents()).not.toContain("HIGH");
        expect(ui.button(close)).toBeUndefined();
        break;
      case "reload":
        get.mockReturnValueOnce(second.promise);
        await ui.press(load);
        expect(ui.contents()).not.toContain("Calle 1");
        expect(ui.button(close)).toBeUndefined();
        break;
      case "gone":
        await act(async () => second.resolve(status(404)));
        expect(onScopeLost).toHaveBeenCalledOnce();
        expect(ui.contents()).not.toContain("HIGH");
        break;
      default:
        throw Error(action);
    }
  }
  if (key !== "Expired") expect(onUnauthorized).not.toHaveBeenCalled();
  if (key !== "Lost") expect(onScopeLost).not.toHaveBeenCalled();
}
for (const es of [true, false]) {
  const lang = es ? "es " : "en ";
  for (const shared of [true, false]) {
    it(lang + "expired shared=" + shared, () => replay("Expired", shared, es));
    it(lang + "failed shared=" + shared, () =>
      replay("Failed", shared, es, status(503)),
    );
  }
  for (const key of ["Empty", "Restored"] as const)
    it(lang + key, () => replay(key, false, es));
  for (const mode of ["IN_PERSON", "PHONE", "CUSTOM", "VIRTUAL"])
    it(lang + mode, () => replay("Closed", true, es, undefined, mode));
  it(lang + "lost", () => replay("Lost", true, es));
}
for (const [i, invalid] of [
  { items: null },
  { nextCursor: 3 },
  ...[
    { version: 2.5 },
    { deletedAt: "bad" },
    { restorableUntil: "bad" },
    ...Object.keys(row)
      .filter((k) => k !== "version")
      .map((k) => ({ [k]: 3 })),
  ].map((v) => ({ items: [{ ...row, ...v }] })),
].entries())
  it("invalid deleted " + i, () =>
    replay(
      "Failed",
      false,
      false,
      Response.json({ items: [], nextCursor: null, ...invalid }),
    ),
  );
for (const key of Object.keys(detail))
  it("invalid shared " + key, () =>
    replay("Failed", true, false, Response.json({ ...detail, [key]: 1.5 })),
  );
