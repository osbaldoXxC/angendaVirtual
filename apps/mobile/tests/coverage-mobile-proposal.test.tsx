import { it, expect } from "vitest";
import { mount } from "./coverage-mobile-controls";
import { ReassignmentProposal } from "../src/ReassignmentProposal";
import traces from "../../../docs/operacion/evidencias/I02/T-030c/proposal.json";
const assignmentId = "11111111-1111-4111-8111-111111111111",
  targetAssigneeId = "22222222-2222-4222-8222-222222222222";
const pair = { assignmentId, targetAssigneeId };
const invalid: unknown[] = [
  null,
  42,
  [],
  {},
  { reassignment: null },
  { reassignment: 1 },
  { reassignment: [] },
  { reassignment: { assignmentId } },
  { reassignment: { targetAssigneeId } },
];
for (const locale of ["es-MX", "en-US"] as const) {
  for (const [key, steps] of Object.entries(traces)) {
    for (const [index, patch] of (key === "Shown"
      ? [{ reassignment: pair }]
      : invalid
    ).entries()) {
      it([locale, key, index].join(" "), async () => {
        let ui: Awaited<ReturnType<typeof mount>> | undefined;
        for (const [action] of steps) {
          switch (action) {
            case "receivePair":
            case "receiveMalformed":
              ui = await mount(() => ReassignmentProposal({ patch, locale }));
              break;
            case "show":
              expect(ui!.tags("Text")).toHaveLength(3);
              expect(ui!.contents()).toContain(
                locale === "es-MX"
                  ? "Reasignación propuesta"
                  : "Proposed reassignment",
              );
              expect(ui!.contents()).toContain(
                (locale === "es-MX" ? "Asignación: " : "Assignment: ") +
                  assignmentId,
              );
              expect(ui!.contents()).toContain(
                (locale === "es-MX"
                  ? "Colaborador de destino: "
                  : "Destination collaborator: ") + targetAssigneeId,
              );
              break;
            case "omit":
              expect(ui!.contents()).toBe("");
              expect(ui!.tags("View")).toHaveLength(0);
              break;
            default:
              throw Error(action);
          }
        }
      });
    }
  }
}
