// Pure policy helpers only. Callers must independently authenticate and revalidate
// current access; these functions neither store context nor authorize operations.
const CONTEXT_MS = 30 * 60 * 1000;
const PROPOSAL_MS = 5 * 60 * 1000;

function withinWindow(start, now, duration) {
  return Number.isSafeInteger(start) && Number.isSafeInteger(now) &&
    start >= 0 && now >= start && now - start < duration;
}

function sameIdentity(stored, current) {
  if (!stored || !current) return false;
  return ['actor', 'session', 'dialogue', 'owner', 'scope'].every((key) =>
    typeof stored[key] === 'string' && stored[key].length > 0 &&
    stored[key] === current[key]);
}

export function canReuseContext({ identity, currentIdentity, lastValidInteraction, now, accessRevalidated, deleted }) {
  return accessRevalidated === true && deleted === false &&
    sameIdentity(identity, currentIdentity) &&
    withinWindow(lastValidInteraction, now, CONTEXT_MS);
}

export function isProposalWithinWindow({ createdAt, now }) {
  return withinWindow(createdAt, now, PROPOSAL_MS);
}
