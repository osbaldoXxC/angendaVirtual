import { act, mount, text } from "./coverage-mobile-controls";

import { test, expect, vi } from "vitest";

import { SessionManager } from "../src/SessionManager";
import { sessionMessages } from "../src/session-messages";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/sessions.json";

const read = vi.fn(),
  write = vi.fn();
const currentSessionId = "00000000-0000-4000-8000-000000000001",
  id = "00000000-0000-4000-8000-000000000002";
const current = {
  id: currentSessionId,
  deviceLabel: "Sample",
  createdAt: "2026-01-01T00:00:00Z",
  lastActivityAt: "invalid",
};
const other = { ...current, id, deviceLabel: null };
const list = { currentSessionId, sessions: [current, other] };
for (const locale of ["es-MX", "en-US"] as const)
  for (const [scenario, steps] of Object.entries(traces)) {
    const failures = ["401", "network", "server"];
    const reads = [
      "server",
      "network",
      "id",
      "label",
      "date",
      "shape",
      "null",
      "present",
    ];
    const variants: Record<string, string[]> = {
      Refreshed: reads.slice(0, -1),
      Uncertain: reads,
      InvalidLabel: ["long", "control"],
      Saved: ["clear", "trim"],
      Unsaved: failures,
      Unknown: failures,
      Unconfirmed: failures,
    };
    for (const variant of variants[scenario] ?? ["normal"])
      test([locale, scenario, variant].join(" "), async () => {
        const t = sessionMessages[locale],
          onUnauthorized = vi.fn(),
          pending = Promise.withResolvers<Response>();
        const ui = await mount(() =>
          SessionManager({
            locale,
            onUnauthorized,
            session: { read, write } as Parameters<
              typeof SessionManager
            >[0]["session"],
          }),
        );
        function badList() {
          if (variant === "network") {
            read.mockRejectedValueOnce(Error("offline"));
            return;
          }
          const row = {
            id: { ...other, id: "bad" },
            label: { ...other, deviceLabel: 22 },
            date: { ...other, createdAt: null },
            null: null,
            shape: "invalid",
          }[variant];
          read.mockResolvedValueOnce(
            Response.json(
              variant === "present"
                ? list
                : { currentSessionId, sessions: [row] },
              { status: variant === "server" ? 500 : 200 },
            ),
          );
        }
        function answer(success: boolean) {
          if (!success && variant === "network")
            write.mockRejectedValueOnce(Error("offline"));
          else
            write.mockResolvedValueOnce(
              new Response(null, {
                status: success ? 204 : variant === "401" ? 401 : 503,
              }),
            );
        }
        function uncertain() {
          if (variant === "401") expect(onUnauthorized).toHaveBeenCalledOnce();
          else {
            expect(ui.notice()).toEqual([t.uncertain]);
            expect(
              ui
                .tags("Text")
                .filter((p) => text(p.children).startsWith(t.created)),
            ).toHaveLength(0);
          }
        }
        for (const [action] of steps) {
          switch (action) {
            case "deny":
              read.mockResolvedValueOnce(new Response(null, { status: 401 }));
              await ui.press(t.show);
              expect(onUnauthorized).toHaveBeenCalledOnce();
              expect(
                ui
                  .tags("Text")
                  .filter((p) => text(p.children).startsWith(t.created)),
              ).toHaveLength(0);
              break;
            case "fail":
              badList();
              await ui.press(t.show);
              expect(ui.notice()).toEqual([t.error]);
              break;
            case "waitForList":
              read.mockReturnValueOnce(pending.promise);
              await ui.press(t.show);
              expect(ui.notice()).toEqual([t.loading]);
              break;
            case "close":
              await ui.press(t.hide);
              await act(async () => pending.resolve(Response.json(list)));
              expect(ui.contents()).not.toContain("Sample");
              expect(ui.button(t.show)).toBeDefined();
              break;
            case "load":
            case "refresh":
              read.mockResolvedValueOnce(Response.json(list));
              await ui.press(action === "load" ? t.show : t.refresh);
              expect(read).toHaveBeenLastCalledWith("/api/v1/auth/sessions");
              expect(
                ui
                  .tags("Text")
                  .filter((p) => text(p.children).startsWith(t.created)),
              ).toHaveLength(2);
              expect(ui.contents()).toContain(t.current);
              expect(ui.contents()).toContain(t.unnamed);
              expect(ui.contents()).toContain("—");
              break;
            case "edit":
              await ui.press(t.editLabel);
              expect(ui.field(t.deviceLabel).value).toBe("Sample");
              expect(ui.button(t.closeOther)?.disabled).toBe(true);
              break;
            case "invalid":
              await ui.change(
                t.deviceLabel,
                variant === "long" ? "X".repeat(101) : "a\u0001b",
              );
              await ui.press(t.saveLabel);
              expect(write).not.toHaveBeenCalled();
              expect(ui.notice()).toEqual([t.error]);
              break;
            case "save":
            case "saveFail": {
              const label = variant === "clear" ? null : "Tablet";
              await ui.change(t.deviceLabel, label ? "  Tablet  " : "  ");
              answer(action === "save");
              if (action === "save")
                read.mockResolvedValueOnce(
                  Response.json({
                    currentSessionId,
                    sessions: [{ ...current, deviceLabel: label }],
                  }),
                );
              await ui.press(t.saveLabel);
              expect(write).toHaveBeenCalledWith(
                "/api/v1/auth/sessions/current/label",
                { label },
              );
              if (action === "save") {
                expect(ui.contents()).toContain(label ?? t.unnamed);
                expect(ui.tags("TextInput")).toHaveLength(0);
              } else uncertain();
              break;
            }
            case "cancelEdit":
            case "cancelOne":
            case "cancelAll":
              await ui.press(t.cancel);
              expect(write).not.toHaveBeenCalled();
              expect(ui.button(t.closeOthers)).toBeDefined();
              expect(ui.button(t.cancel)).toBeUndefined();
              break;
            case "one":
            case "all":
              await ui.press(action === "one" ? t.closeOther : t.closeOthers);
              expect(ui.contents()).toContain(
                action === "one" ? t.confirmText : t.confirmOthersText,
              );
              expect(ui.button(t.confirm)).toBeDefined();
              expect(write).not.toHaveBeenCalled();
              break;
            case "bulk":
            case "bulkFail":
              answer(action === "bulk");
              await ui.press(t.confirm);
              expect(ui.button(t.confirm)).toBeUndefined();
              expect(write).toHaveBeenCalledWith(
                "/api/v1/auth/sessions/revoke-others",
                {},
              );
              expect(
                ui
                  .tags("Text")
                  .filter((p) => text(p.children).startsWith(t.created)),
              ).toHaveLength(0);
              if (action === "bulk")
                expect(ui.notice()).toEqual([t.othersRevoked]);
              else uncertain();
              break;
            case "revoke":
            case "recheck":
            case "revokeFail":
              answer(action !== "revokeFail");
              if (action === "recheck") badList();
              if (action === "revoke")
                read.mockResolvedValueOnce(
                  Response.json({ currentSessionId, sessions: [current] }),
                );
              await ui.press(t.confirm);
              expect(write).toHaveBeenCalledWith(
                "/api/v1/auth/sessions/" + id + "/revoke",
                {},
              );
              expect(ui.button(t.confirm)).toBeUndefined();
              if (action === "revokeFail") uncertain();
              else {
                expect(read).toHaveBeenCalledTimes(2);
                expect(ui.notice()).toEqual([
                  action === "revoke" ? t.absent : t.uncertain,
                ]);
                if (action === "revoke")
                  expect(ui.button(t.closeOther)).toBeUndefined();
              }
              break;
            default:
              throw Error(action);
          }
        }
      });
  }
