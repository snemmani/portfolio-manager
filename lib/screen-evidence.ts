export const SCREEN_MAX_AGE = 6 * 60 * 60 * 1000;

/** The discovery run's start date is a pagination timestamp. Use the evidence for this stock. */
export function screenEvidence(candidate: any, discovery: any, now = Date.now()) {
  const checkedAt = candidate.ruleAsOf ?? candidate.screenedAt ??
    (discovery?.criteriaVersion === 'jarvis-paginated-v2' ? null : discovery?.asOf);
  const age = now - Date.parse(checkedAt || '');
  return {
    checkedAt,
    fresh: !candidate.screenRefreshPending && candidate.assessmentState !== 'data_error' &&
      Number.isFinite(age) && age >= -60_000 && age <= SCREEN_MAX_AGE,
  };
}
