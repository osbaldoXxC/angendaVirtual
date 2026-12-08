// Arithmetic only; callers must establish completeness, current prices, and
// independent capacity/security approvals before making operational decisions.
const AWS_MONTHLY_LIMIT_CENTS = 1_800;

/** Inputs are separately aggregated AWS USD cents, with no duplicate charges. */
export function calculateAwsBudget(recurringCents, temporaryTestsCents, taxCents) {
  const amounts = [recurringCents, temporaryTestsCents, taxCents];
  if (amounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0)) {
    return { status: "unverifiable" };
  }
  const totalCents = recurringCents + temporaryTestsCents + taxCents;
  if (!Number.isSafeInteger(totalCents)) return { status: "unverifiable" };
  return {
    status: totalCents > AWS_MONTHLY_LIMIT_CENTS ? "over-limit" : "within-limit",
    totalCents,
  };
}
