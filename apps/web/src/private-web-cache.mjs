import { createRevalidatedCache } from "../../../packages/shared/src/revalidated-cache.mjs";
import { createPrivateWebTransport } from "./private-web-transport.mjs";

/** Private data stays in memory; callers must clear on logout, session change,
 * revocation or loss of authorization. Backend authorization remains mandatory. */
export function createPrivateWebCache({ baseUrl, fetchImpl, maxEntries }) {
  return createRevalidatedCache({
    request: createPrivateWebTransport({ baseUrl, fetchImpl }),
    maxEntries,
  });
}
