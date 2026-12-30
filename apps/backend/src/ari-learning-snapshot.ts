import { createHmac, randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

export type AriLabSnapshot = {
  categories: {
    morning: number;
    afternoon: number;
    evening: number;
    in_person: number;
    virtual: number;
    phone: number;
    unclear: number;
  };
  version: string;
  proof: string;
  expiresAt: number;
};

/** Laboratory-only snapshots; not an authorization or publication fence.
 * A consumer must recheck immediately before use and must not publish models. */
export function createAriLabSnapshots(
  db: PrismaClient,
  clock: () => number = Date.now,
  laboratoryKey: Uint8Array = randomBytes(32),
) {
  if (laboratoryKey.length !== 32)
    throw new RangeError("Expected a 32 byte laboratory key");
  const key = Buffer.from(laboratoryKey);
  async function read() {
    const connection = process.env.DATABASE_URL;
    const expectedCluster = process.env.AGENDA_SYNTHETIC_CLUSTER_ID;
    if (
      process.env.AGENDA_ALLOW_SYNTHETIC_DB !== "1" ||
      process.env.AGENDA_TEST_PREPARED !== "1" ||
      !connection
    )
      throw new Error("Synthetic laboratory database required");
    const url = new URL(connection);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      url.hostname !== "127.0.0.1" ||
      !url.port ||
      url.pathname !== "/agenda_test" ||
      decodeURIComponent(url.username) !== "agenda_test" ||
      !!url.search ||
      !!url.hash
    )
      throw new Error("Synthetic laboratory database required");
    return db.$transaction(
      async (tx) => {
        const [identity] = await tx.$queryRaw<
          Array<{ db: string; id: string; role: string }>
        >`
        SELECT current_database() AS db, system_identifier::text AS id, current_user AS role FROM pg_control_system()
      `;
        if (
          identity?.db !== "agenda_test" ||
          identity.id !== expectedCluster ||
          identity.role !== "agenda_test"
        )
          throw new Error("Synthetic laboratory database required");
        const states = await tx.$queryRaw<
          Array<{
            account_id: string;
            generation: string;
            enabled: boolean;
            rebuild_required: boolean;
          }>
        >`
        SELECT account_id::text, generation::text, enabled, rebuild_required
        FROM ari_learning_preferences ORDER BY account_id FOR SHARE
      `;
        if (states.length > 10000)
          throw new Error("Laboratory snapshot limit exceeded");
        const groups = await tx.$queryRaw<
          Array<{
            account_id: string;
            hour: number;
            period: "am" | "pm";
            count: number;
            last_id: string;
          }>
        >`
        WITH latest AS (
          SELECT DISTINCT ON (s.account_id, s.hour) s.account_id, s.hour, s.period
          FROM ari_learning_signals s JOIN ari_learning_preferences p ON p.account_id = s.account_id
          WHERE p.enabled ORDER BY s.account_id, s.hour, s.id DESC
        ), boundary AS (
          SELECT latest.account_id, latest.hour, latest.period,
            COALESCE(MAX(s.id) FILTER (WHERE s.period <> latest.period), 0) AS last_opposite
          FROM latest JOIN ari_learning_signals s ON s.account_id = latest.account_id AND s.hour = latest.hour
          GROUP BY latest.account_id, latest.hour, latest.period
        )
        SELECT boundary.account_id::text, boundary.hour, boundary.period,
          COUNT(DISTINCT s.session_id)::int AS count, MAX(s.id)::text AS last_id
        FROM boundary JOIN ari_learning_signals s ON s.account_id = boundary.account_id
          AND s.hour = boundary.hour AND s.period = boundary.period AND s.id > boundary.last_opposite
        GROUP BY boundary.account_id, boundary.hour, boundary.period ORDER BY boundary.account_id, boundary.hour
      `;
        const categories = {
          morning: 0,
          afternoon: 0,
          evening: 0,
          in_person: 0,
          virtual: 0,
          phone: 0,
          unclear: 0,
        };
        for (const item of groups)
          categories[item.period === "am" ? "morning" : "afternoon"] +=
            item.count;
        const version = createHmac("sha256", key)
          .update(JSON.stringify({ states, groups }))
          .digest("hex");
        return { categories, version };
      },
      { isolationLevel: "RepeatableRead" },
    );
  }
  function bindVersion(fingerprint: string, expiresAt: number) {
    return createHmac("sha256", key)
      .update(`${fingerprint}:${expiresAt}`)
      .digest("hex");
  }
  return {
    async capture(): Promise<AriLabSnapshot> {
      const result = await read();
      const expiresAt = clock() + 5 * 60_000;
      return {
        categories: result.categories,
        version: result.version,
        proof: bindVersion(result.version, expiresAt),
        expiresAt,
      };
    },
    async isCurrent(snapshot: AriLabSnapshot): Promise<boolean> {
      if (
        !Number.isSafeInteger(snapshot.expiresAt) ||
        snapshot.expiresAt <= clock()
      )
        return false;
      try {
        const current = await read();
        return (
          current.version === snapshot.version &&
          bindVersion(current.version, snapshot.expiresAt) === snapshot.proof &&
          JSON.stringify(current.categories) ===
            JSON.stringify(snapshot.categories)
        );
      } catch {
        return false;
      }
    },
  };
}
