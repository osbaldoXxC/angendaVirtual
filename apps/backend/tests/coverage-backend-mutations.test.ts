import { expect, it } from "vitest";
import {
  id,
  other,
  token,
  post,
  clock,
} from "./coverage-backend-http.fixture.js";
import traces from "../../../docs/operacion/evidencias/I02/T-030d/mutations.json";
import { vi } from "vitest";
import * as service0 from "../src/civil-appointment-service.js";
import * as service1 from "../src/timed-appointment-service.js";
import * as service2 from "../src/delegated-civil-create.js";
import * as service3 from "../src/delegated-appointment-create.js";
import * as service4 from "../src/civil-appointment-edit.js";
import * as service5 from "../src/civil-cancellation.js";
import * as service6 from "../src/civil-appointment-dates.js";
import * as service7 from "../src/civil-completion.js";
import * as service8 from "../src/civil-historical-correction.js";
import * as service9 from "../src/historical-correction.js";
import * as service10 from "../src/appointment-assignments.js";
import * as service11 from "../src/appointment-assignment-removal.js";
import * as service12 from "../src/appointment-completion.js";
import * as service13 from "../src/appointment-privacy.js";
import * as service14 from "../src/appointment-soft-delete.js";
import * as service15 from "../src/civil-appointment-deletion.js";
import * as service16 from "../src/timed-appointment-mutation.js";
import * as service17 from "../src/civil-appointment-privacy.js";
// Exercise the transport boundary independently of PostgreSQL. A service result
// must never leak internal fields, even on a replay or rejected transition.
const commands = [
  {
    path: "civil",
    spy: () => vi.spyOn(service0, "createOwnedCivilAppointment"),
    ok: "created",
    reason: "",
    operation: "",
  },
  {
    path: "",
    spy: () => vi.spyOn(service1, "createOwnedTimedAppointment"),
    ok: "created",
    reason: "",
    operation: "",
  },
  {
    path: "delegated-civil/:id",
    spy: () => vi.spyOn(service2, "createDelegatedCivilAppointment"),
    ok: "created",
    reason: "",
    operation: "",
  },
  {
    path: "delegated/:id",
    spy: () => vi.spyOn(service3, "createDelegatedAppointment"),
    ok: "created",
    reason: "",
    operation: "",
  },
  {
    path: "civil/:id/edit",
    spy: () => vi.spyOn(service4, "editOwnedCivilAppointment"),
    ok: "applied",
    reason: "",
    operation: "",
  },
  {
    path: "civil/:id/cancel",
    spy: () => vi.spyOn(service5, "cancelCivil"),
    ok: "applied",
    reason: "",
    operation: "",
  },
  {
    path: "civil/:id/dates",
    spy: () => vi.spyOn(service6, "changeCivilDates"),
    ok: "applied",
    reason: "",
    operation: "",
  },
  {
    path: "civil/:id/complete",
    spy: () => vi.spyOn(service7, "completeCivil"),
    ok: "applied",
    reason: "",
    operation: "",
  },
  {
    path: "civil/:id/historical-corrections",
    spy: () => vi.spyOn(service8, "correctPastCivil"),
    ok: "applied",
    reason: "",
    operation: "",
  },
  {
    path: ":id/historical-corrections",
    spy: () => vi.spyOn(service9, "correctCompletedAppointment"),
    ok: "applied",
    reason: "",
    operation: "",
  },
  {
    path: ":id/assign",
    spy: () => vi.spyOn(service10, "assignAppointment"),
    ok: "assigned",
    reason: "ASSIGNMENT",
    operation: "",
  },
  {
    path: ":id/assignments/:other/remove",
    spy: () => vi.spyOn(service11, "removeAppointmentAssignment"),
    ok: "removed",
    reason: "ASSIGNMENT_REMOVAL",
    operation: "",
  },
  {
    path: ":id/complete",
    spy: () => vi.spyOn(service12, "completeUnassignedAppointment"),
    ok: "completed",
    reason: "COMPLETION",
    operation: "",
  },
  {
    path: ":id/privatize",
    spy: () => vi.spyOn(service13, "privatizeAppointment"),
    ok: "applied",
    reason: "PRIVATIZATION",
    operation: "",
  },
  {
    path: ":id/share",
    spy: () => vi.spyOn(service13, "shareAppointment"),
    ok: "applied",
    reason: "SHARING",
    operation: "",
  },
  {
    path: ":id/delete",
    spy: () => vi.spyOn(service14, "changeAppointmentDeletion"),
    ok: "applied",
    reason: "TRANSITION",
    operation: "DELETE",
  },
  {
    path: "civil/:id/delete",
    spy: () => vi.spyOn(service15, "changeCivilDeletion"),
    ok: "applied",
    reason: "",
    operation: "DELETE",
  },
  {
    path: ":id/restore",
    spy: () => vi.spyOn(service14, "changeAppointmentDeletion"),
    ok: "applied",
    reason: "TRANSITION",
    operation: "RESTORE",
  },
  {
    path: "civil/:id/restore",
    spy: () => vi.spyOn(service15, "changeCivilDeletion"),
    ok: "applied",
    reason: "",
    operation: "RESTORE",
  },
  {
    path: ":id/edit",
    spy: () => vi.spyOn(service16, "mutateOwnedTimedAppointment"),
    ok: "applied",
    reason: "",
    operation: "EDIT",
  },
  {
    path: ":id/cancel",
    spy: () => vi.spyOn(service16, "mutateOwnedTimedAppointment"),
    ok: "applied",
    reason: "",
    operation: "CANCEL",
  },
  {
    path: "civil/:id/share",
    spy: () => vi.spyOn(service17, "changeCivilVisibility"),
    ok: "applied",
    reason: "",
    operation: "SHARED",
  },
  {
    path: "civil/:id/privatize",
    spy: () => vi.spyOn(service17, "changeCivilVisibility"),
    ok: "applied",
    reason: "",
    operation: "PRIVATE",
  },
];
for (const { path, spy, ok, reason, operation } of commands) {
  const create = ok === "created",
    delegated = path.startsWith("delegated"),
    civil = path.startsWith("civil") || path.startsWith("delegated-civil"),
    detail = !civil && !create && !path.endsWith("historical-corrections");
  const results: Record<string, [string, number, unknown]> = {
    invalid: ["invalid", 400, null],
    unauthorized: ["unauthorized", 401, null],
    missing: [
      create && path !== "delegated-civil/:id"
        ? "calendar-not-found"
        : "not-found",
      404,
      null,
    ],
    unavailable: [
      "unavailable",
      503,
      reason ? { code: reason + "_UNAVAILABLE" } : null,
    ],
    keyConflict: [
      "idempotency-conflict",
      409,
      detail || (create && !delegated)
        ? { code: "IDEMPOTENCY_CONFLICT" }
        : null,
    ],
    failed: ["exception", 503, null],
  };
  if (create && path !== "delegated-civil/:id")
    results.noCategory = ["category-not-found", 404, null];
  if (!create) {
    results.stale = ["version-conflict", 412, null];
    if (path !== "civil/:id/edit")
      results.conflict = [
        "state-conflict",
        409,
        detail ? { code: "STATE_CONFLICT" } : null,
      ];
  }
  if (path === ":id/privatize")
    results.impact = ["impact-changed", 409, { code: "IMPACT_CHANGED" }];
  if ((create && !civil) || operation === "RESTORE" || operation === "EDIT")
    results.overlap = [
      "overlap",
      409,
      { code: "OVERLAP_CONFIRMATION_REQUIRED", confirmationToken: "proof" },
    ];
  const success = create
    ? { id }
    : path.endsWith("historical-corrections")
      ? { historicalRevision: 3 }
      : ok === "completed"
        ? { version: 2, completionRevision: 1 }
        : { version: 2 };
  results.saved = [ok, create ? 201 : 200, success];
  results.replay = ["replayed", 200, success];
  for (const [name, trace] of Object.entries(traces)) {
    if (!results[trace.at(-1)![1]]) continue;
    it(name + " POST appointments/" + path, async () => {
      const service: import("vitest").MockInstance = spy();
      try {
        for (const [, state] of trace) {
          const [status, code, publicBody] = results[state];
          const input = {
            requestKey: other,
            ...(create ? {} : { baseVersion: 1 }),
            title: state === "keyConflict" ? "Cambio" : "Consulta",
          };
          if (state === "failed")
            service.mockRejectedValueOnce(Error("private failure"));
          else
            service.mockResolvedValueOnce({
              status,
              appointmentId: id,
              version: 2,
              completionRevision: 1,
              historicalRevision: 3,
              confirmationToken: "proof",
              privateNote: "secret",
            } as never);
          const res = await post(
            "appointments/" + path.replace(":id", id).replace(":other", other),
            input,
          );
          const args = service.mock.lastCall!;
          expect(args[1]).toBe(token);
          expect(args.slice(2, args.indexOf(clock as never))).toEqual([
            ...(path.includes(":id") ? [id] : []),
            ...(path.includes(":other") ? [other] : []),
            ...(operation ? [operation] : []),
            input,
          ]);
          expect(res.status).toBe(code);
          expect(res.headers.get("cache-control")).toBe("no-store");
          if (publicBody) expect(await res.json()).toEqual(publicBody);
          else expect(await res.text()).toBe("");
        }
        expect(service).toHaveBeenCalledTimes(trace.length);
      } finally {
        service.mockRestore();
      }
    });
  }
}
