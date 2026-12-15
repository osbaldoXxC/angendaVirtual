import { describe, expect, it, vi } from "vitest";
import {
  isFeedbackExpired,
  validateFeedbackCandidate,
} from "../src/nlu-feedback-candidate.js";

const scope = { actorId: "actor", sessionId: "session" };
const input = { responseId: "response", voluntary: true, rating: "positive" };

describe("ephemeral feedback candidate", () => {
  it("validates both voluntary ratings with an optional reason", async () => {
    const check = vi.fn().mockResolvedValue(true);
    expect(await validateFeedbackCandidate(scope, input, check)).toEqual({
      status: "accepted",
    });
    expect(
      await validateFeedbackCandidate(
        scope,
        { ...input, rating: "negative", reason: "optional" },
        check,
      ),
    ).toEqual({ status: "accepted" });
    expect(check).toHaveBeenCalledWith(scope, "response");
  });

  it("rejects implicit consent, invalid values and additional private material", async () => {
    const check = vi.fn().mockResolvedValue(true);
    for (const invalid of [
      { ...input, voluntary: false },
      { responseId: "response", rating: "positive" },
      { ...input, rating: "neutral" },
      { ...input, reason: null },
      { ...input, audio: "private" },
      { ...input, conversation: "private" },
      { ...input, transcription: "private" },
      { ...input, secret: "private" },
      { ...input, appointment: "private" },
    ])
      expect(await validateFeedbackCandidate(scope, invalid, check)).toEqual({
        status: "rejected",
      });
    expect(check).not.toHaveBeenCalled();
  });

  it("fails closed for foreign or stale responses and transaction errors", async () => {
    for (const check of [
      vi.fn().mockResolvedValue(false),
      vi.fn().mockRejectedValue(new Error("private")),
    ]) {
      expect(await validateFeedbackCandidate(scope, input, check)).toEqual({
        status: "rejected",
      });
    }
    const check = vi.fn();
    expect(
      await validateFeedbackCandidate(
        { ...scope, sessionId: "" },
        input,
        check,
      ),
    ).toEqual({ status: "rejected" });
    expect(check).not.toHaveBeenCalled();
  });

  it("expires at 30 days from server creation and fails closed on invalid clocks", () => {
    const created = 1_000;
    const limit = created + 30 * 24 * 60 * 60 * 1000;
    expect(isFeedbackExpired(created, limit - 1)).toBe(false);
    expect(isFeedbackExpired(created, limit)).toBe(true);
    expect(isFeedbackExpired(created, limit + 1)).toBe(true);
    expect(isFeedbackExpired(created, limit + 1)).toBe(true);
    expect(isFeedbackExpired(created, created - 1)).toBe(true);
    expect(isFeedbackExpired(NaN, limit)).toBe(true);
  });
});
