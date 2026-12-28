import type { PrismaClient } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { holdRpoWriteAuthority } from "./rpo-write-authority.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { createOwnedTimedAppointment } from "./timed-appointment-service.js";

vi.mock("./rpo-write-authority.js", () => ({
  holdRpoWriteAuthority: vi.fn(),
}));
vi.mock("./session-tokens.js", () => ({
  authenticateAccessToken: vi.fn(),
}));

const calendarId = "10000000-0000-4000-8000-000000000001";
const actor = {
  userId: "10000000-0000-4000-8000-000000000002",
  sessionId: "10000000-0000-4000-8000-000000000003",
};
const conflict = {
  id: "10000000-0000-4000-8000-000000000004",
  version: 1,
};
const request = {
  calendarId,
  requestKey: "10000000-0000-4000-8000-000000000005",
  title: "Revisión de prueba",
  reason: "Prueba",
  place: "Sala virtual",
  modality: "VIRTUAL",
  visibility: "PRIVATE",
  timeZone: "UTC",
  startsAt: "2028-05-20T15:00:00Z",
};
const clock = () => new Date("2028-05-19T12:00:00Z");

function fixture(overlaps: () => (typeof conflict)[]) {
  const lookupOverlaps =
    vi.fn<(...parameters: unknown[]) => (typeof conflict)[]>(overlaps);
  const tx = {
    $queryRaw: vi.fn(
      (query: TemplateStringsArray, ...parameters: unknown[]) => {
        const sql = query.join("?");
        if (sql.includes("FROM calendars")) return [{ id: calendarId }];
        if (sql.includes("FROM timed_appointment_requests")) return [];
        if (sql.includes("FROM timed_appointments")) {
          return lookupOverlaps(...parameters);
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
    ),
    $executeRaw: vi.fn().mockResolvedValue(1),
  };
  const database = {
    $transaction: (run: (client: typeof tx) => unknown) => run(tx),
  } as unknown as PrismaClient;
  const create = (body: unknown) =>
    createOwnedTimedAppointment(database, "synthetic-access", body, clock);
  return { create, lookupOverlaps, write: tx.$executeRaw };
}

describe("timed appointment overlap confirmation", () => {
  beforeEach(() => {
    vi.mocked(authenticateAccessToken).mockResolvedValue(actor);
    vi.mocked(holdRpoWriteAuthority).mockResolvedValue(true);
  });

  it("accepts an unspecified place and in-person address", async () => {
    const { create, write } = fixture(() => []);
    const { place: _place, ...withoutPlace } = request;
    await expect(
      create({ ...withoutPlace, modality: "IN_PERSON" }),
    ).resolves.toMatchObject({ status: "created" });
    expect(write).toHaveBeenCalled();
  });

  it("checks a start-only appointment without inventing an end and saves when there are no conflicts", async () => {
    const { create, lookupOverlaps, write } = fixture(() => []);

    await expect(create(request)).resolves.toMatchObject({ status: "created" });
    const start = new Date(request.startsAt);
    expect(lookupOverlaps).toHaveBeenCalledWith(
      actor.userId,
      null,
      start,
      null,
      start,
      null,
      null,
      start,
      start,
      null,
      null,
      start,
    );
    expect(write).toHaveBeenCalled();
  });

  it("returns a warning before writing and saves only after confirming the current conflict", async () => {
    const { create, write } = fixture(() => [conflict]);
    const input = { ...request, endsAt: "2028-05-20T16:00:00Z" };

    const warning = await create(input);
    expect(warning.status).toBe("overlap");
    expect(write).not.toHaveBeenCalled();
    if (warning.status !== "overlap") return;

    await expect(
      create({ ...input, overlapConfirmation: warning.confirmationToken }),
    ).resolves.toMatchObject({ status: "created" });
    expect(write).toHaveBeenCalled();
  });

  it("issues a new warning when a conflicting appointment changes version", async () => {
    let version = conflict.version;
    const { create, write } = fixture(() => [{ ...conflict, version }]);

    const warning = await create(request);
    expect(warning.status).toBe("overlap");
    if (warning.status !== "overlap") return;

    version += 1;
    const renewed = await create({
      ...request,
      overlapConfirmation: warning.confirmationToken,
    });
    expect(renewed).toMatchObject({
      status: "overlap",
      confirmationToken: expect.not.stringMatching(warning.confirmationToken),
    });
    expect(write).not.toHaveBeenCalled();
  });
});
