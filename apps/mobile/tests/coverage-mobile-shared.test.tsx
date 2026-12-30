import { act, mount, text } from "./coverage-mobile-controls";

import { test, expect, vi } from "vitest";

import { SharedAgenda } from "../src/SharedAgenda";
import { sharedAgendaMessages } from "../src/shared-agenda-messages";
import { SharedAcknowledge } from "../src/SharedAcknowledge";
import { SharedComplete } from "../src/SharedComplete";
import { DelegatedCreate } from "../src/DelegatedCreate";
import { Comments } from "../src/Comments";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/shared.json";

const get = vi.fn();
const [id, ownerId, cursor, other, assignmentId] = [1, 2, 3, 4, 5].map(
  (n) => "00000000-0000-4000-8000-00000000000" + n,
);
const owner = { id, ownerId, role: "ASSISTANT" };
const date = "2026-01-02T12:00:00Z";
const item = {
  id,
  ownerId,
  title: "Sample",
  version: 3,
  startsAt: date,
  endsAt: null,
  completedAt: null,
  cancelledAt: null,
  reason: "Check",
  place: "Hall",
  phoneNumber: null,
  meetingLink: null,
  address: null,
};
const assignment = {
  id: assignmentId,
  completedAt: null,
  acknowledgment: "pending",
};
const page = (items: unknown[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
});
const root = "/api/v1/shared-agendas/" + ownerId + "/appointments",
  assigned = "/api/v1/assigned-appointments/owner/" + ownerId;
const errors = ["401", "403", "network", "invalid"];
for (const locale of ["es-MX", "en-US"] as const)
  for (const [scenario, steps] of Object.entries(traces)) {
    const variants: Record<string, string[]> = {
      Unavailable: [...errors, "role", "cursor"],
      Failed: [...errors, "cursor", "revision"],
      Rejected: [...errors, "owner", "revision", "address", "place"],
      Locked: ["unavailable", "cancelled", "completed", "missing", "invalidId"],
      Done: ["partial", "all"],
      AssignedDone: ["partial", "all"],
    };
    for (const variant of variants[scenario] ?? ["normal"])
      test([locale, scenario, variant].join(" "), async () => {
        const deny = vi.fn(),
          t = sharedAgendaMessages[locale];
        const ui = await mount(() =>
          SharedAgenda({
            session: { read: get } as Parameters<
              typeof SharedAgenda
            >[0]["session"],
            locale,
            onUnauthorized: deny,
          }),
        );
        const respond = (data: unknown) =>
          get.mockResolvedValueOnce(Response.json(data));
        function fail(data: unknown) {
          if (variant === "network")
            get.mockRejectedValueOnce(Error("offline"));
          else if (["401", "403"].includes(variant))
            get.mockResolvedValueOnce(
              new Response(null, { status: Number(variant) }),
            );
          else respond(data);
        }
        function denied() {
          if (variant === "401") expect(deny).toHaveBeenCalledOnce();
          else expect(ui.notice()).toContain(t.error);
          expect(
            ui
              .tags("Text")
              .filter((p) => p.selectable && text(p.children).includes(id)),
          ).toHaveLength(0);
          expect(
            ui
              .buttons()
              .filter((p) => /^(Sample|Next) ·/.test(text(p.children))),
          ).toHaveLength(0);
        }
        const open = async () =>
          ui.press(
            text(
              ui.buttons().find((b) => text(b.children).startsWith("Sample ·"))!
                .children,
            ),
          );
        for (const [action] of steps) {
          switch (action) {
            case "badOwners":
              fail(
                page(
                  [
                    {
                      ...owner,
                      ...(variant === "role"
                        ? { role: "other" }
                        : variant === "invalid"
                          ? { id: 1 }
                          : {}),
                    },
                  ],
                  variant === "cursor" ? "bad" : null,
                ),
              );
              await ui.press(t.owners);
              denied();
              break;
            case "none":
              respond(page([{ ...owner, role: "OWNER" }]));
              await ui.press(t.owners);
              expect(ui.contents()).toContain(t.noOwners);
              break;
            case "listOwners":
              respond(
                page(
                  [
                    owner,
                    { ...owner, id: other, role: "OWNER", ownerId: other },
                  ],
                  cursor,
                ),
              );
              await ui.press(t.owners);
              expect(ui.contents()).toContain(ownerId);
              expect(ui.contents()).not.toContain(other);
              break;
            case "moreOwners":
              respond(page([{ ...owner, id: other, ownerId: other }]));
              await ui.press(t.more);
              expect(get).toHaveBeenLastCalledWith(
                "/api/v1/assistant-links/page/" + cursor,
              );
              expect(ui.contents()).toContain(other);
              break;
            case "listError":
              fail(
                page(
                  [
                    {
                      ...item,
                      ...(variant === "invalid"
                        ? { ownerId: other }
                        : variant === "revision"
                          ? { version: null }
                          : {}),
                    },
                  ],
                  variant === "cursor" ? "bad" : null,
                ),
              );
              await ui.press(t.owner + ": " + ownerId);
              denied();
              break;
            case "select":
              respond(page([item], cursor));
              await ui.press(t.owner + ": " + ownerId);
              expect(get).toHaveBeenLastCalledWith(root);
              expect(
                ui
                  .buttons()
                  .filter((p) => /^(Sample|Next) ·/.test(text(p.children))),
              ).toHaveLength(1);
              break;
            case "paginate":
              respond(
                page([{ ...item, id: other, title: "Next", startsAt: "bad" }]),
              );
              await ui.press(t.more);
              expect(get).toHaveBeenLastCalledWith(root + "/page/" + cursor);
              expect(
                ui
                  .buttons()
                  .filter((p) => /^(Sample|Next) ·/.test(text(p.children))),
              ).toHaveLength(2);
              expect(ui.contents()).toContain("Next · —");
              break;
            case "switchAssigned":
              respond(page([item]));
              await ui.press(t.assigned);
              expect(get).toHaveBeenLastCalledWith(assigned);
              break;
            case "switchShared":
              respond(page([]));
              await ui.press(t.shared);
              expect(get).toHaveBeenLastCalledWith(root);
              expect(ui.contents()).toContain(t.empty);
              break;
            case "refresh":
              respond(page([]));
              await act(async () => ui.child(DelegatedCreate)!.onCreated());
              expect(ui.contents()).toContain(t.empty);
              break;
            case "invalidDetail":
              fail({
                ...item,
                ...({
                  owner: { ownerId: other },
                  revision: { version: 0 },
                  place: { place: null },
                  address: { address: false },
                }[variant] ?? { id: other }),
              });
              await open();
              denied();
              break;
            case "readOnly": {
              const extra = {
                unavailable: {
                  assignment: { ...assignment, acknowledgment: "unavailable" },
                },
                cancelled: { cancelledAt: date },
                completed: { completedAt: date },
                missing: { assignment: null },
                invalidId: { assignment: { ...assignment, id: "bad" } },
              }[variant];
              respond({ ...item, ...extra });
              await open();
              expect(ui.contents()).toContain(
                {
                  unavailable: t.unavailable,
                  cancelled: t.cancelled,
                  completed: t.completed,
                  missing: t.notAssigned,
                  invalidId: t.ackHint,
                }[variant]!,
              );
              expect(ui.child(SharedAcknowledge)).toBeUndefined();
              expect(ui.child(SharedComplete)).toBeUndefined();
              break;
            }
            case "inspect":
            case "openAssigned": {
              const flat = action === "openAssigned";
              respond({
                ...item,
                ...(flat
                  ? {
                      assignmentId,
                      assignmentCompletedAt: null,
                      acknowledgment: "pending",
                    }
                  : {
                      assignment,
                      customModalityName: "Consult",
                      meetingLink: "https://example.invalid",
                      address: "Room 1",
                      phoneNumber: "000",
                      endsAt: date,
                    }),
              });
              await open();
              expect(get).toHaveBeenLastCalledWith(
                flat ? assigned + "/appointment/" + id : root + "/" + id,
              );
              expect(ui.contents()).toContain(t.pending);
              expect(ui.child(SharedAcknowledge)).toMatchObject({
                revision: 3,
                assignmentId,
              });
              expect(ui.child(Comments)).toMatchObject({
                appointmentId: id,
                appointmentVersion: 3,
              });
              break;
            }
            case "acknowledge":
            case "acknowledgeAssigned": {
              const panel = ui.child(SharedAcknowledge)!;
              await act(async () => panel.onPendingChange(true));
              const count = get.mock.calls.length;
              await ui.press(t.owners);
              await ui.press(t.shared);
              expect(get).toHaveBeenCalledTimes(count);
              await act(async () => {
                panel.onPendingChange(false);
                panel.onAcknowledged();
              });
              expect(ui.contents()).toContain(t.acknowledged);
              expect(ui.child(SharedComplete)).toMatchObject({
                assignmentId,
                revision: 3,
              });
              break;
            }
            case "finish":
            case "completeAssigned":
              await act(async () =>
                ui.child(SharedComplete)!.onCompleted(date, variant === "all"),
              );
              expect(ui.child(SharedComplete)).toBeUndefined();
              expect(ui.contents()).toContain(
                locale === "es-MX"
                  ? "Tu asignación está finalizada."
                  : "Your assignment is complete.",
              );
              expect(ui.contents().includes(t.completed)).toBe(
                variant === "all",
              );
              break;
            case "loseAck":
            case "loseComplete":
            case "loseComment":
              await act(async () => {
                const panel =
                  action === "loseAck"
                    ? ui.child(SharedAcknowledge)
                    : action === "loseComplete"
                      ? ui.child(SharedComplete)
                      : ui.child(Comments);
                panel!.onScopeLost();
              });
              denied();
              break;
            default:
              throw Error(action);
          }
        }
      });
  }
