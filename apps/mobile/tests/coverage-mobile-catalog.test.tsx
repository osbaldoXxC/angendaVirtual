import { it, expect, vi } from "vitest";
import { act, mount } from "./coverage-mobile-controls";
import { useState } from "react";
import { CreateCategorySelector } from "../src/CreateCategorySelector";
import { CustomModalitySelector } from "../src/CustomModalitySelector";
import catalogs from "../../../docs/operacion/evidencias/I02/T-030c/catalog.json";
const get = vi.fn(),
  send = vi.fn();
const id = "11000000-0000-4000-8000-000000000001";
const calendarId = "22000000-0000-4000-8000-000000000002";
const assignee = "33000000-0000-4000-8000-000000000003";

for (const es of [true, false])
  for (const category of [true, false]) {
    const load = es
      ? category
        ? "Cargar categorías"
        : "Cargar modalidades"
      : category
        ? "Load categories"
        : "Load modalities";
    const more = es
      ? category
        ? "Más categorías"
        : "Cargar más"
      : category
        ? "More categories"
        : "Load more";
    const first = { id, name: "Taller", color: "blue" };
    const second = { id: assignee, name: "Visita", color: "red" };
    const bad = [
      { items: null },
      { items: [{ ...first, id: null }] },
      { items: [{ ...first, name: 5 }] },
      { nextCursor: 42 },
      ...(category
        ? [
            { items: [{ ...first, color: null }] },
            { items: [{ ...first, id: "invalid" }] },
            { nextCursor: "invalid" },
          ]
        : []),
    ];
    for (const scenario of Object.keys(catalogs) as Array<
      keyof typeof catalogs
    >) {
      if (
        (scenario === "Category" && !category) ||
        (scenario === "Modality" && category)
      )
        continue;
      const variations = scenario === "Recovery" ? (es ? [bad[0]] : bad) : [{}];
      it.each(variations.map((patch, index) => [index, patch] as const))(
        load + " " + scenario + " %i",
        async (_, patch) => {
          const onUnauthorized = vi.fn();
          const firstRead = Promise.withResolvers<Response>(),
            retry = Promise.withResolvers<Response>();
          const ownerId =
            scenario === "Expired" || scenario === "Recovery"
              ? undefined
              : calendarId;
          const endpoint = category
            ? ownerId
              ? "/api/v1/categories/owner/" + ownerId
              : "/api/v1/categories/"
            : "/api/v1/custom-modalities/" + (ownerId ?? "me");
          const base = {
            session: { read: get, write: send } as Parameters<
              typeof CreateCategorySelector
            >[0]["session"],
            locale: es ? "es-MX" : "en-US",
            ownerId,
            disabled: false,
            onUnauthorized,
          } as const;
          function Categories() {
            const [selected, onChange] = useState<string[]>([]);
            return CreateCategorySelector({ ...base, selected, onChange });
          }
          function Modalities() {
            const [selected, onChange] = useState(es ? calendarId : "");
            return CustomModalitySelector({ ...base, selected, onChange });
          }
          const ui = await mount(category ? Categories : Modalities);
          const label = (name: string) =>
            !category
              ? name
              : name + " · " + (name === "Taller" ? "blue" : "red");
          const checked = (name: string) => {
            if (category) {
              const state = ui.button(label(name))?.accessibilityState;
              return state && "checked" in state ? state.checked : undefined;
            }
            if (ui.button("✓ " + name)) return true;
            if (ui.button(name)) return false;
            return undefined;
          };
          const empty = { items: [], nextCursor: null };
          for (const [action] of catalogs[scenario]) {
            switch (action) {
              case "load":
                get.mockReturnValueOnce(firstRead.promise);
                await ui.press(load);
                expect(get).toHaveBeenCalledWith(endpoint);
                expect(ui.button(load)?.disabled).toBe(true);
                break;
              case "unauthorized":
                await act(async () =>
                  firstRead.resolve(new Response(null, { status: 401 })),
                );
                expect(onUnauthorized).toHaveBeenCalledOnce();
                expect(
                  ui.buttons().filter((b) => b !== ui.button(load)),
                ).toHaveLength(0);
                break;
              case "malformed":
                await act(async () =>
                  firstRead.resolve(Response.json({ ...empty, ...patch })),
                );
                expect(ui.notice()).toContain(
                  es
                    ? "No se pudo cargar el catálogo."
                    : "Could not load the catalog.",
                );
                expect(
                  ui.buttons().filter((b) => b !== ui.button(load)),
                ).toHaveLength(0);
                break;
              case "retry":
                get.mockReturnValueOnce(retry.promise);
                await ui.press(load);
                expect(get).toHaveBeenCalledTimes(2);
                expect(get).toHaveBeenLastCalledWith(endpoint);
                break;
              case "empty":
                await act(async () => retry.resolve(Response.json(empty)));
                expect(ui.notice()).toEqual([]);
                expect(
                  ui.buttons().filter((b) => b !== ui.button(load)),
                ).toHaveLength(0);
                expect(ui.button(more)).toBeUndefined();
                if (category)
                  expect(ui.contents()).toContain(
                    es ? "No hay categorías." : "No categories.",
                  );
                break;
              case "receive":
                await act(async () =>
                  firstRead.resolve(
                    Response.json({ items: [first], nextCursor: assignee }),
                  ),
                );
                expect(checked("Taller")).toBe(false);
                if (!category && es)
                  expect(ui.contents()).toContain(
                    "Se conserva la modalidad existente.",
                  );
                break;
              case "select":
                await ui.press(label("Taller"));
                expect(checked("Taller")).toBe(true);
                if (!category && es)
                  expect(ui.contents()).not.toContain(
                    "Se conserva la modalidad existente.",
                  );
                break;
              case "more":
                get.mockResolvedValueOnce(
                  Response.json({ ...empty, items: [second] }),
                );
                await ui.press(more);
                expect(get).toHaveBeenLastCalledWith(
                  endpoint + "/page/" + assignee,
                );
                expect(checked("Taller")).toBe(true);
                expect(checked("Visita")).toBe(false);
                expect(ui.button(more)).toBeUndefined();
                break;
              case "chooseAnother":
                await ui.press(label("Visita"));
                expect(checked("Visita")).toBe(true);
                expect(checked("Taller")).toBe(category);
                break;
              case "uncheck":
                await ui.press(label("Taller"));
                expect(checked("Taller")).toBe(false);
                expect(checked("Visita")).toBe(true);
                break;
              default:
                throw Error(action);
            }
          }
          expect(send).not.toHaveBeenCalled();
        },
      );
    }
  }
