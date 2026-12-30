import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { expect, it } from "vitest";
import { NluProposalTurn } from "../src/nlu-proposal-turn.js";
import { issueAuthenticatedSession } from "../src/session-tokens.js";
import { withSyntheticCustody } from "./collaboration-custody-fixture.js";

const directory = process.env.AGENDA_ARI_EVAL;
const versions = (process.env.AGENDA_ARI_VERSIONS ?? "").split(",");
const final = process.env.AGENDA_ARI_FINAL === "1";
type Example = {
  text: string;
  expected: Record<string, unknown>;
  kind: string;
  result: { status: string; candidate?: unknown };
};

it.runIf(process.env.AGENDA_TEST_PREPARED === "1" && !!directory)(
  "checks independent Ari creation predictions against the authenticated host without confirming",
  async () => {
    if (!directory || !versions.every((v) => /^v[1-9]\d*$/.test(v)))
      throw new Error("Missing local evaluation");
    await withSyntheticCustody(async (db) => {
      const ownerId = randomUUID();
      const otherId = randomUUID();
      const clock = () => new Date();
      const turn = new NluProposalTurn(db, clock);
      try {
        const { accessToken } = await db.$transaction(async (tx) => {
          await tx.user.create({
            data: { id: ownerId, calendar: { create: { id: randomUUID() } } },
          });
          await tx.user.create({
            data: { id: otherId, calendar: { create: { id: randomUUID() } } },
          });
          return issueAuthenticatedSession(tx, ownerId, null, clock());
        });
        for (const version of versions) {
          const folder = join(directory, version);
          const name = final ? "proposals-final" : "proposals";
          const data: Example[] = JSON.parse(
            await readFile(join(folder, name + ".json"), "utf8"),
          );
          expect(data.length).toBe(final ? 120 : 45);
          expect(new Set(data.map((x) => x.text)).size).toBe(data.length);
          const errors: { index: number; reason: string }[] = [];
          let rejected = 0;
          for (const [index, row] of data.entries()) {
            expect([
              "clarification_required",
              "unsupported",
              "candidate",
              "unavailable",
              "split_required",
              "multiple",
            ]).toContain(row.result.status);
            if (row.result.status !== "candidate") {
              errors.push({ index, reason: row.result.status });
              continue;
            }
            const controls = { timeZone: "UTC", visibility: "PRIVATE" };
            const prediction = row.result.candidate;
            const view = await turn.creation(
              accessToken,
              ownerId,
              row.text,
              prediction,
              controls,
            );
            if (!view) {
              errors.push({ index, reason: "host-rejected" });
              continue;
            }
            expect(view.ownerId).toBe(ownerId);
            expect(view.delegated).toBe(false);
            if (!isDeepStrictEqual(view.fields, row.expected))
              errors.push({ index, reason: "fields" });
            expect(
              await turn.click(accessToken, {
                action: "discard",
                proposalId: view.proposalId,
              }),
            ).toMatchObject({ status: "discarded" });
            expect(
              await turn.click(accessToken, {
                action: "confirm",
                proposalId: view.proposalId,
              }),
            ).toMatchObject({ status: "invalid" });
            expect(
              await turn.creation(
                "invalid",
                ownerId,
                row.text,
                prediction,
                controls,
              ),
            ).toBeNull();
            expect(
              await turn.creation(accessToken, otherId, row.text, prediction, {
                ...controls,
                visibility: "SHARED",
              }),
            ).toBeNull();
            expect(
              await turn.creation(
                accessToken,
                ownerId,
                "No " + row.text,
                prediction,
                controls,
              ),
            ).toBeNull();
            rejected += 4;
          }
          expect(await db.civilAppointment.count({ where: { ownerId } })).toBe(
            0,
          );
          expect(await db.timedAppointment.count({ where: { ownerId } })).toBe(
            0,
          );
          expect(
            await db.civilAppointment.count({ where: { ownerId: otherId } }),
          ).toBe(0);
          expect(
            await db.timedAppointment.count({ where: { ownerId: otherId } }),
          ).toBe(0);
          const report = {
            total: data.length,
            correct: data.length - errors.length,
            rejected,
            errors,
          };
          await writeFile(
            join(folder, name + "-host.json"),
            JSON.stringify(report, null, 2),
          );
          console.log(version, report.correct, report.total, rejected);
          if (final)
            expect(report.correct / report.total).toBeGreaterThanOrEqual(0.8);
        }
      } finally {
        turn.close();
        await db.$transaction([
          db.refreshToken.deleteMany({
            where: { session: { userId: ownerId } },
          }),
          db.authSession.deleteMany({ where: { userId: ownerId } }),
          db.calendar.deleteMany({
            where: { ownerId: { in: [ownerId, otherId] } },
          }),
          db.user.deleteMany({ where: { id: { in: [ownerId, otherId] } } }),
        ]);
      }
    }, 240000);
  },
  240000,
);
