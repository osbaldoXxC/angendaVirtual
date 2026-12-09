import type { Prisma, PrismaClient } from "@prisma/client";
import {
  withExperimentalGeneration,
  type ExperimentalGenerationIdentity,
} from "./experimental-generation-fence.js";
import {
  parseClosureIntent,
  type AuthorizedClosureIntent,
  type ClosureIntent,
} from "./closure-intent-journal.js";
import {
  durableExperimentalClosure,
  lookupClosureIntent,
  reconcileExperimentalClosures,
} from "./durable-experimental-closure.js";
import { ExperimentalAdmissionInterlock } from "./experimental-admission-interlock.js";
import { ExperimentalAdmissionSupervisor } from "./experimental-admission-supervisor.js";
import { authenticateAccessToken } from "./session-tokens.js";
import { digestOpaqueToken } from "./opaque-token.js";

type Store = {
  prisma: PrismaClient;
  directory: string;
  expectedStoreId: string;
  expectedDbEpoch: string;
  generation: ExperimentalGenerationIdentity;
};
type Result = {
  status: "committed" | "declined" | "busy" | "unavailable" | "indeterminate";
};

/** Isolated experiment; callers cannot provide executable work or database callbacks. */
export class ExperimentalSupervisedClosure {
  private constructor(
    private readonly supervisor: ExperimentalAdmissionSupervisor,
    private readonly store: Store,
  ) {}

  static async start(options: {
    journal: Store;
    interlock: {
      directory: string;
      expectedStoreId: string;
      expectedDbEpoch: string;
    };
  }): Promise<
    | { status: "serving"; value: ExperimentalSupervisedClosure }
    | { status: "unavailable" }
  > {
    const opened = await ExperimentalAdmissionInterlock.openExisting(
      options.interlock,
    );
    if (opened.status !== "ok") return { status: "unavailable" };
    const supervisor = new ExperimentalAdmissionSupervisor(opened.value);
    if ((await supervisor.start()).status !== "serving")
      return { status: "unavailable" };
    const service = new ExperimentalSupervisedClosure(supervisor, {
      ...options.journal,
      generation: Object.freeze({ ...options.journal.generation }),
    });
    const check = await supervisor.run(async () =>
      (await reconcileExperimentalClosures(service.store)).status === "clear"
        ? { status: "clear", value: null }
        : { status: "uncertain" },
    );
    if (check.status !== "ok") {
      await supervisor.stop();
      return { status: "unavailable" };
    }
    return { status: "serving", value: service };
  }

  stop(): Promise<void> {
    return this.supervisor.stop();
  }

  async revokeRemote(input: {
    intent: AuthorizedClosureIntent;
    accessToken: string;
  }): Promise<Result> {
    return this.close(input, "REMOTE_REVOKE");
  }

  async logoutCurrent(input: {
    intent: AuthorizedClosureIntent;
    accessToken: string;
  }): Promise<Result> {
    return this.close(input, "LOGOUT");
  }

  private async close(
    input: {
      intent: AuthorizedClosureIntent;
      accessToken: string;
    },
    action: "LOGOUT" | "REMOTE_REVOKE",
  ): Promise<Result> {
    let intent: Readonly<ClosureIntent>;
    try {
      intent = Object.freeze(parseClosureIntent(input.intent));
      if (
        intent.action !== action ||
        !intent.actorUserId ||
        !intent.actorSessionId ||
        (action === "LOGOUT") !==
          (intent.actorSessionId === intent.sessionId) ||
        new Date(intent.occurredAt).toISOString() !== intent.occurredAt
      )
        return { status: "declined" };
    } catch {
      return { status: "declined" };
    }
    const token = input.accessToken;
    const result = await this.supervisor.run(async () => {
      // Even an idempotent durable retry must authenticate: the underlying
      // primitive deliberately bypasses its authorization callback on replay.
      const authenticate = async (
        tx: Prisma.TransactionClient,
      ): Promise<boolean> => {
        // Match session management: account, actor session, then target.
        const account = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM users WHERE id = ${intent.actorUserId}::uuid FOR UPDATE`;
        if (account.length !== 1) return false;
        const actor = await authenticateAccessToken(
          tx,
          token,
          () => new Date(),
        );
        if (
          !actor ||
          actor.userId !== intent.actorUserId ||
          actor.sessionId !== intent.actorSessionId
        )
          return false;
        const target = await tx.$queryRaw<
          Array<{ user_id: string }>
        >`SELECT user_id FROM auth_sessions WHERE id = ${intent.sessionId}::uuid FOR UPDATE`;
        if (target.length !== 1 || target[0]?.user_id !== actor.userId)
          return false;
        // The actor may have expired while this transaction waited for target.
        const current = await authenticateAccessToken(
          tx,
          token,
          () => new Date(),
        );
        return (
          current?.userId === actor.userId &&
          current.sessionId === actor.sessionId
        );
      };
      if ((await reconcileExperimentalClosures(this.store)).status !== "clear")
        return { status: "uncertain" };
      const initial = await withExperimentalGeneration({
        prisma: this.store.prisma,
        identity: this.store.generation,
        work: authenticate,
      });
      if (initial.status !== "ok") return { status: "uncertain" };
      if (!initial.value)
        return { status: "clear", value: "declined" as const };
      const closure = await durableExperimentalClosure({
        ...this.store,
        intent,
        actorAccessTokenDigest: digestOpaqueToken(token),
        authorize: async (tx, _item, owner) =>
          owner === intent.actorUserId && (await authenticate(tx)),
        apply: (revokeTarget) => {
          revokeTarget();
        },
      });
      if (closure.status !== "committed" && closure.status !== "declined")
        return { status: "uncertain" };
      if ((await reconcileExperimentalClosures(this.store)).status !== "clear")
        return { status: "uncertain" };
      // A committed self-closure cannot authenticate again. Verify the exact
      // durable operation and token binding under the generation fence instead.
      const final = await withExperimentalGeneration({
        prisma: this.store.prisma,
        identity: this.store.generation,
        work:
          action === "LOGOUT" && closure.status === "committed"
            ? async (tx) => {
                const rows = await tx.$queryRaw<Array<{ id: string }>>`
                SELECT id FROM auth_sessions WHERE id = ${intent.sessionId}::uuid
                  AND user_id = ${intent.actorUserId}::uuid
                  AND access_token_digest = ${digestOpaqueToken(token)}`;
                return (
                  rows.length === 1 &&
                  (await lookupClosureIntent(tx, intent)) === "committed"
                );
              }
            : authenticate,
      });
      if (final.status !== "ok" || !final.value) return { status: "uncertain" };
      return { status: "clear", value: closure.status };
    });
    return result.status === "ok"
      ? { status: result.value ?? "indeterminate" }
      : { status: result.status };
  }
}
