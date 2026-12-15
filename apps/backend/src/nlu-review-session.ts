import type { bindRunningText } from "./nlu-running-job.js";
import type { NluProposalTurn } from "./nlu-proposal-turn.js";

const unavailable = { status: "unavailable" } as const;

/** One instance per authenticated connection and selected calendar.
 * The host invalidates it on disconnect or change of identity/scope.
 * Only the return values of prepare and click may cross the transport. */
export class NluReviewSession {
  #turn?: NluProposalTurn;
  #generation = 0;

  close() {
    ++this.#generation;
    this.#turn?.close();
    this.#turn = undefined;
  }

  async prepare(run: ReturnType<typeof bindRunningText>) {
    this.close();
    const generation = this.#generation;
    const response = await run();
    if (this.#generation !== generation) {
      if (response.status === "review") response.turn.close();
      return unavailable;
    }
    if (response.status !== "review") return response;
    this.#turn = response.turn;
    const result = { status: "review", views: response.views } as const;
    return response.answers.length
      ? { ...result, answers: response.answers }
      : result;
  }

  async click(currentToken: string, event: unknown) {
    const turn = this.#turn;
    if (!turn) return unavailable;
    try {
      const result = await turn.click(currentToken, event);
      if (turn !== this.#turn) return unavailable;
      if (result.status === "unauthorized") this.close();
      if (result.status === "overlap")
        return {
          status: result.status,
          confirmationToken: result.confirmationToken,
        };
      return { status: result.status };
    } catch {
      if (turn === this.#turn) this.close();
      return unavailable;
    }
  }
}
