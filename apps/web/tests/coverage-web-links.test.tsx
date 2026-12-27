import { renderToStaticMarkup } from "react-dom/server";
import { act } from "react";
import { it, expect, vi } from "vitest";
import { mount } from "./coverage-web-controls";
import { CollaborationLists } from "../src/CollaborationLists";
import { ApproveChangeRequest } from "../src/ApproveChangeRequest";
import { ReassignmentProposal } from "../src/ReassignmentProposal";
import { collaborationListMessages } from "../src/collaboration-list-messages";
import { getWithSession } from "../src/http";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/links.json";
vi.mock("../src/http", () => ({ getWithSession: vi.fn() }));
const get = vi.mocked(getWithSession);
const id = "11111111-1111-4111-8111-111111111111",
  ownerId = "22222222-2222-4222-8222-222222222222",
  assistantId = "33333333-3333-4333-8333-333333333333",
  cursor = "44444444-4444-4444-8444-444444444444";
const link = { alias: "Luna", id, ownerId, assistantId, role: "OWNER" };
const request = {
  id,
  appointmentId: ownerId,
  role: "OWNER",
  status: "PENDING",
  expiresAt: "2030-01-01T00:00:00Z",
};
const reassignment = {
  assignmentId: ownerId,
  targetAssigneeId: assistantId,
  targetLinkRevision: 2,
};
const current = { title: "Cita", reason: "Control", place: "Sala", version: 3 };
const detail = {
  ...request,
  targetAlias: "Sol",
  current,
  versionMatches: true,
  patch: { title: "Revisión", reassignment },
};
const status = (code: number) => new Response(null, { status: code });
type Variant = {
  links?: boolean;
  es?: boolean;
  failure?: Response | Error;
  requester?: boolean;
  override?: Record<string, unknown>;
};
async function replay(
  key: keyof typeof traces,
  {
    links = false,
    es = false,
    failure,
    requester = false,
    override = {},
  }: Variant = {},
) {
  const locale = es ? "es-MX" : "en-US",
    t = collaborationListMessages[locale];
  const onUseLink = vi.fn(),
    onUseRequest = vi.fn(),
    onUnauthorized = vi.fn();
  const ui = await mount(() =>
    CollaborationLists({ locale, onUseLink, onUseRequest, onUnauthorized }),
  );
  const base = links ? "/api/v1/assistant-links/" : "/api/v1/change-requests/";
  const role = requester ? "REQUESTER" : "OWNER";
  const use = requester
    ? es
      ? "Retirar solicitud"
      : "Withdraw request"
    : es
      ? "Rechazar solicitud"
      : "Reject request";
  const list = Promise.withResolvers<Response>(),
    read = Promise.withResolvers<Response>();
  for (const [action] of traces[key]) {
    switch (action) {
      case "lookup":
        get.mockReturnValueOnce(list.promise);
        await ui.press(links ? t.links : t.requests);
        expect(get).toHaveBeenCalledExactlyOnceWith(base);
        expect(ui.notice()).toEqual([t.loading]);
        break;
      case "failed":
      case "missing": {
        const target = action === "failed" ? list : read;
        await act(async () =>
          failure instanceof Error
            ? target.reject(failure)
            : target.resolve(failure!),
        );
        expect(ui.notice()).toEqual([t.error]);
        expect(ui.tags("li")).toHaveLength(0);
        expect(ui.child(ApproveChangeRequest)).toBeUndefined();
        break;
      }
      case "deny":
      case "expired":
        await act(async () =>
          (action === "deny" ? list : read).resolve(status(401)),
        );
        expect(onUnauthorized).toHaveBeenCalledOnce();
        break;
      case "empty":
        await act(async () =>
          list.resolve(Response.json({ items: [], nextCursor: null })),
        );
        expect(ui.contents()).toContain(t.empty);
        break;
      case "first":
        await act(async () =>
          list.resolve(
            Response.json({
              items: [links ? link : { ...request, role }],
              nextCursor: cursor,
            }),
          ),
        );
        expect(ui.tags("li")).toHaveLength(1);
        expect(ui.button(t.more)).toBeDefined();
        break;
      case "nextPage":
        get.mockResolvedValueOnce(
          Response.json({
            items: [
              links
                ? { ...link, id: cursor, role: "ASSISTANT" }
                : { ...request, id: cursor, status: "ARCHIVED" },
            ],
            nextCursor: null,
          }),
        );
        await ui.press(t.more);
        expect(get).toHaveBeenLastCalledWith(base + "page/" + cursor);
        expect(ui.tags("li")).toHaveLength(2);
        expect(ui.contents()).toContain(links ? "Luna" : "ARCHIVED");
        break;
      case "use":
        if (links) {
          await ui.press(t.useId);
          expect(onUseLink).toHaveBeenCalledExactlyOnceWith(
            assistantId,
            "Luna",
          );
        } else {
          expect(ui.button(use)).toBeUndefined();
          expect(onUseRequest).not.toHaveBeenCalled();
        }
        break;
      case "detail":
        get.mockReturnValueOnce(read.promise);
        await ui.press(t.details);
        expect(get).toHaveBeenLastCalledWith(base + id);
        expect(ui.tags("li")).toHaveLength(0);
        break;
      case "inspect":
      case "allowed": {
        const value = { ...detail, role, ...override };
        await act(async () => read.resolve(Response.json(value)));
        const proposal = ui.child(ReassignmentProposal)!;
        expect(proposal.patch).toEqual(value.patch);
        const markup = renderToStaticMarkup(ReassignmentProposal(proposal));
        if (action === "allowed") {
          expect(markup).not.toContain(ownerId);
          expect(markup).not.toContain(assistantId);
          expect(markup).toContain("Sol");
        }
        if (
          !("reassignment" in value.patch) ||
          !value.patch.reassignment ||
          typeof value.patch.reassignment !== "object" ||
          Array.isArray(value.patch.reassignment)
        )
          expect(markup).toBe("");
        if (!value.versionMatches)
          expect(ui.notice()[0]).toContain(
            es ? "La cita cambió" : "The appointment changed",
          );
        if (action === "inspect") {
          expect(ui.child(ApproveChangeRequest)).toBeUndefined();
          if (value.status === "PENDING") {
            await ui.press(use);
            expect(onUseRequest).toHaveBeenCalledExactlyOnceWith(
              id,
              requester ? "withdraw" : "reject",
              "Cita",
            );
          } else expect(ui.button(use)).toBeUndefined();
        } else {
          expect(ui.contents()).toContain(
            es ? "Actual: Cita" : "Current: Cita",
          );
          expect(ui.contents()).toContain(
            es ? "Propuesto: Revisión" : "Proposed: Revisión",
          );
          expect(ui.child(ApproveChangeRequest)?.requestId).toBe(id);
        }
        break;
      }
      case "begin":
        await act(async () =>
          ui.child(ApproveChangeRequest)!.onLockChange(true),
        );
        expect(ui.button(t.links)?.disabled).toBe(true);
        expect(ui.button(t.requests)?.disabled).toBe(true);
        expect(ui.button(use)?.disabled).toBe(true);
        break;
      case "applied":
        await act(async () => ui.child(ApproveChangeRequest)!.onApplied());
        expect(ui.contents()).toContain(t.applied);
        expect(ui.button(t.links)?.disabled).toBe(false);
        expect(ui.child(ApproveChangeRequest)).toBeUndefined();
        expect(ui.button(use)).toBeUndefined();
        break;
      default:
        throw Error(action);
    }
  }
}
for (const es of [true, false]) {
  const label = es ? "es " : "en ";
  for (const key of ["Empty", "Expired", "Denied", "Done"] as const)
    it(label + key, () => replay(key, { es }));
  it(label + "use link", () => replay("Used", { es, links: true }));
  for (const requester of [true, false]) {
    it(label + "use request " + requester, () =>
      replay("Used", { es, requester }),
    );
    it(label + "view request " + requester, () =>
      replay("View", {
        es,
        requester,
        override: { versionMatches: requester },
      }),
    );
  }
  it(label + "closed", () =>
    replay("View", { es, override: { status: "APPLIED" } }),
  );
  for (const key of ["Failed", "Error"] as const) {
    it(label + key + " timeout", () =>
      replay(key, { es, failure: new Error("timeout") }),
    );
    it(label + key + " missing", () =>
      replay(key, { es, failure: status(404) }),
    );
  }
}
for (const links of [true, false]) {
  const bad = [
    { id: 1 },
    { id: "bad" },
    { role: "OTHER" },
    ...(links
      ? [
          { assistantId: 1 },
          { assistantId: "bad" },
          { ownerId: 1 },
          { ownerId: "bad" },
        ]
      : [
          { appointmentId: 1 },
          { appointmentId: "bad" },
          { status: 2 },
          { expiresAt: 2 },
        ]),
  ];
  for (const [i, v] of [
    { items: null },
    { nextCursor: 2 },
    { nextCursor: "bad" },
    ...bad.map((p) => ({ items: [{ ...(links ? link : request), ...p }] })),
  ].entries())
    it("invalid page " + links + " " + i, () =>
      replay("Error", {
        links,
        failure: Response.json({ items: [], nextCursor: null, ...v }),
      }),
    );
}
for (const [i, p] of [
  { id: 1 },
  { id: cursor },
  { role: "OTHER" },
  { status: 1 },
  { expiresAt: 1 },
  { patch: null },
  { patch: 3 },
  { patch: [] },
  { current: null },
  { versionMatches: 1 },
  ...Object.keys(current).map((k) => ({ current: { ...current, [k]: null } })),
].entries())
  it("malformed detail " + i, () =>
    replay("Failed", { failure: Response.json({ ...detail, ...p }) }),
  );
for (const [i, patch] of [
  {},
  { title: " " },
  { place: 3 },
  { unknown: "bad" },
  { reassignment: null },
  { reassignment: "bad" },
  { reassignment: [] },
  ...[
    { extra: 1 },
    { assignmentId: 2 },
    { assignmentId: "bad" },
    { targetAssigneeId: 2 },
    { targetAssigneeId: "bad" },
    { targetLinkRevision: 0 },
    { targetLinkRevision: 1.5 },
  ].map((p) => ({ reassignment: { ...reassignment, ...p } })),
].entries())
  it("prevent approval " + i, () => replay("View", { override: { patch } }));
