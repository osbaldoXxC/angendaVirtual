// Inputs must already belong to the same owner, event, revision and recipient.
// Instants are UTC epoch milliseconds calculated by the authorized temporal layer.
// This helper does not authorize, schedule, persist or deliver reminders.
export function effectiveReminderInstants(general, specific) {
  if (!Array.isArray(general) || !Array.isArray(specific)) {
    throw new TypeError('Reminder instants must be arrays');
  }

  const instants = new Set();
  for (const group of [general, specific]) {
    for (const instant of group) {
      if (!Number.isSafeInteger(instant)) {
        throw new TypeError('Reminder instant must be an integer timestamp');
      }
      instants.add(instant);
      if (instants.size > 20) {
        throw new RangeError('Too many effective reminder instants');
      }
    }
  }

  return [...instants].sort((a, b) => a - b);
}
