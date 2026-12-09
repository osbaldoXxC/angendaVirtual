// A deliberately non-locking coordinator: this exercises independent publications
// only; it does not model PostgreSQL coordination or prove exclusion.
import { ClosureIntentJournal } from "../../apps/backend/src/closure-intent-journal.ts";
const options = JSON.parse(process.env.JOURNAL_TEST_OPTIONS);
const opened = await ClosureIntentJournal.openExisting({
  ...options,
  coordinator: {
    async withExclusiveLock(fn) {
      const result = await fn({
        async isIntentCommitted() {
          return false;
        },
      });
      if (result.status === "ok") {
        // Signal publication to the test while the caller is still awaiting it.
        process.stdout.write(`${result.value.id}\n`);
        await new Promise(() => setInterval(() => {}, 1000));
      }
      return result;
    },
  },
});
if (opened.status !== "ok") process.exit(2);
const result = await opened.value.recordAuthorizedIntent({
  id: options.id,
  sessionId: options.sessionId,
  action: "LOGOUT",
  occurredAt: "2026-12-08T00:00:00.000Z",
  actorUserId: null,
  actorSessionId: null,
});
if (result.status !== "ok") process.exit(3);
