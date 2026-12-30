import { act, mount } from "./coverage-mobile-controls";

import { it, expect, vi } from "vitest";

import { Collaboration } from "../src/Collaboration";
import { CollaborationLists } from "../src/CollaborationLists";
import { SelectAssignedForRequest } from "../src/SelectAssignedForRequest";
import { ReassignmentProposal } from "../src/ReassignmentProposal";
import { collaborationMessages } from "../src/collaboration-messages";

import traces from "../../../docs/operacion/evidencias/I02/T-030c/collaboration.json";

vi.mock("expo-crypto", () => ({
  randomUUID: () => globalThis.crypto.randomUUID(),
}));
const write = vi.fn();
const id = "11111111-1111-4111-8111-111111111111";
const assignmentId = "22222222-2222-4222-8222-222222222222";
const targetAssigneeId = "33333333-3333-4333-8333-333333333333";
const requestId = "44444444-4444-4444-8444-444444444444";
const email = "demo@example.test",
  token = "A".repeat(43);
const status = (code: number) => new Response(null, { status: code });
const paths = {
  invite: "assistant-invitations/",
  accept: "assistant-invitations/accept",
  revoke: "assistant-links/" + id + "/revoke",
  create: "change-requests/",
  reject: "change-requests/" + requestId + "/reject",
  withdraw: "change-requests/" + requestId + "/withdraw",
};
type Mode = keyof typeof paths;
async function replay(
  key: keyof typeof traces,
  mode: Mode,
  es: boolean,
  failure?: Response | Error,
  variant = "",
) {
  const onUnauthorized = vi.fn();
  const locale = es ? "es-MX" : "en-US",
    t = collaborationMessages[locale];
  const ui = await mount(() =>
    Collaboration({
      session: { write } as Parameters<typeof Collaboration>[0]["session"],
      locale,
      onUnauthorized,
    }),
  );
  const invalid = key === "Invalid";
  const success = () =>
    mode === "create"
      ? Response.json(
          { id: requestId, expiresAt: "2030-01-01T00:00:00Z" },
          { status: es ? 201 : 200 },
        )
      : status(mode === "invite" ? 202 : 204);
  const accepted =
    mode === "create"
      ? t.created
      : mode === "invite"
        ? t.genericInvite
        : t.success;
  const submission = Promise.withResolvers<Response>();
  const patch = {
    ...(variant === "only"
      ? {}
      : { title: "Nuevo", reason: "Control", place: "Sala" }),
    ...(variant === "plain"
      ? {}
      : { reassignment: { assignmentId, targetAssigneeId } }),
  };
  const bodies = {
    invite: { email },
    accept: { token },
    revoke: {},
    reject: { reason: "Duplicada" },
    withdraw: {},
    create: {
      appointmentId: id,
      baseVersion: 3,
      requestKey: expect.stringMatching(/^[a-f0-9-]{36}$/),
      patch,
    },
  };
  for (const [action] of traces[key]) {
    switch (action) {
      case "enter":
        await ui.press(t[mode]);
        if (mode === "invite")
          await ui.change(t.email, invalid ? " " : " " + email + " ");
        if (mode === "accept")
          await ui.change(t.token, invalid ? "short" : token);
        if (mode === "revoke") {
          if (es && !invalid)
            await act(async () => ui.child(CollaborationLists)!.onUseLink(id));
          else await ui.change(t.assistantId, invalid ? "bad" : id);
        }
        if (mode === "withdraw" || mode === "reject") {
          if (es && !invalid)
            await act(async () =>
              ui.child(CollaborationLists)!.onUseRequest(requestId, mode),
            );
          else await ui.change(t.requestId, invalid ? "bad" : requestId);
          await ui.change(
            t.resolutionReason,
            mode === "reject" ? " Duplicada " : " ",
          );
        }
        if (mode === "create") {
          await ui.change(t.appointmentId, variant === "badId" ? "bad" : id);
          await ui.change(
            t.baseVersion,
            variant === "version"
              ? "0"
              : variant === "unsafe"
                ? "9007199254740992"
                : "3",
          );
          if (variant !== "only" && variant !== "empty") {
            await ui.change(t.titleField, " Nuevo ");
            await ui.change(t.reasonField, " Control ");
            await ui.change(t.placeField, " Sala ");
          }
          if (variant === "only")
            await act(async () =>
              ui
                .child(SelectAssignedForRequest)!
                .onSelect({ appointmentId: id, assignmentId, version: 3 }),
            );
          else if (variant !== "plain" && variant !== "empty")
            await ui.change(
              es ? "ID de asignación" : "Assignment ID",
              assignmentId,
            );
          if (!["plain", "empty", "partial"].includes(variant))
            await ui.change(
              es
                ? "ID del colaborador de destino"
                : "Destination collaborator ID",
              targetAssigneeId,
            );
        }
        expect(write).not.toHaveBeenCalled();
        break;
      case "rejectInput":
        await ui.press(t.review);
        expect(ui.notice()).toEqual([t.invalid]);
        expect(write).not.toHaveBeenCalled();
        break;
      case "prepare":
        await ui.press(t.review);
        expect(ui.contents()).toContain(t.warning);
        expect(ui.button(t.confirm)).toBeDefined();
        expect(ui.child(CollaborationLists)).toBeUndefined();
        if (mode === "create")
          expect(ui.child(ReassignmentProposal)?.patch).toEqual(patch);
        if (mode === "accept") expect(ui.contents()).not.toContain(token);
        expect(write).not.toHaveBeenCalled();
        break;
      case "back":
        await ui.press(t.back);
        expect(ui.button(t[mode])?.accessibilityState?.selected).toBe(true);
        expect(write).not.toHaveBeenCalled();
        break;
      case "confirm":
        write.mockReturnValueOnce(submission.promise);
        await ui.press(t.confirm);
        expect(write).toHaveBeenCalledExactlyOnceWith(
          "/api/v1/" + paths[mode],
          bodies[mode],
        );
        expect(ui.button(t.sending)?.disabled).toBe(true);
        break;
      case "expired":
        await act(async () => submission.resolve(status(401)));
        expect(onUnauthorized).toHaveBeenCalledOnce();
        expect(ui.button(t.confirm)).toBeUndefined();
        break;
      case "refused": {
        const response = failure as Response;
        await act(async () => submission.resolve(response));
        expect(ui.notice()).toEqual([
          response.status === 400
            ? t.invalid
            : response.status === 403 || response.status === 404
              ? t.denied
              : t.conflict,
        ]);
        expect(ui.button(t.retry)).toBeUndefined();
        expect(ui.child(CollaborationLists)).toBeDefined();
        break;
      }
      case "success":
        await act(async () => submission.resolve(success()));
        expect(ui.notice()).toEqual([accepted]);
        if (mode === "create") expect(ui.contents()).toContain(requestId);
        break;
      case "clear":
        await ui.press(t.close);
        expect(ui.notice()).toEqual([]);
        expect(ui.child(CollaborationLists)).toBeDefined();
        expect(ui.contents()).not.toContain(requestId);
        expect(ui.tags("TextInput").every((x) => x.value === "")).toBe(true);
        break;
      case "unsafe":
      case "uncertain":
        await act(async () =>
          failure instanceof Error
            ? submission.reject(failure)
            : submission.resolve(failure!),
        );
        expect(ui.notice()).toEqual([
          failure instanceof Response && failure.status === 503
            ? t.unavailable
            : t.uncertain,
        ]);
        expect(!!ui.button(t.retry)).toBe(action === "uncertain");
        expect(write).toHaveBeenCalledTimes(1);
        break;
      case "retry":
        write.mockResolvedValueOnce(success());
        await ui.press(t.retry);
        expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
        expect(ui.notice()).toEqual([accepted]);
        break;
      default:
        throw Error(action);
    }
  }
}
for (const mode of Object.keys(paths) as Mode[]) {
  for (const es of [true, false]) {
    const label = mode + (es ? " es " : " en ");
    for (const key of ["Back", "Expired", "Cleared"] as const)
      it(label + key, () => replay(key, mode, es));
    if (mode !== "create")
      it(label + "invalid", () => replay("Invalid", mode, es));
    for (const code of [400, 403, 404, 409, 412])
      it(label + code, () => replay("Refused", mode, es, status(code)));
    for (const [i, failure] of [
      status(503),
      status(500),
      new Error("timeout"),
    ].entries())
      it(label + "uncertain " + i, () =>
        replay(
          mode === "invite" || mode === "accept" ? "Locked" : "Resolved",
          mode,
          es,
          failure,
        ),
      );
  }
}
for (const variant of ["badId", "version", "unsafe", "partial", "empty"])
  it("reject " + variant, () =>
    replay("Invalid", "create", false, undefined, variant),
  );
for (const variant of ["plain", "only"])
  it("create " + variant, () =>
    replay("Cleared", "create", false, undefined, variant),
  );
for (const [i, receipt] of [
  { id: 1 },
  { id: requestId, expiresAt: 1 },
].entries())
  it("bad receipt " + i, () =>
    replay("Resolved", "create", false, Response.json(receipt)),
  );
