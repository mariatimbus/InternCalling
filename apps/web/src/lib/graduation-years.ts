/** Years offered for a graduation year: from six years back (alumni) to eight ahead (a first-year student in a long programme). */
export const GRADUATION_YEARS_BACK = 6;
export const GRADUATION_YEARS_AHEAD = 8;

/**
 * The years to list, ascending, for the current year. A saved or CV value outside that range stays in the list
 * (in order when it is a year), so opening the form never loses it; the existing validation still decides if it is accepted.
 */
export function graduationYearOptions(currentYear: number, value = ""): string[] {
  const years = Array.from({ length: GRADUATION_YEARS_BACK + GRADUATION_YEARS_AHEAD + 1 }, (_, index) => String(currentYear - GRADUATION_YEARS_BACK + index));
  const kept = value.trim();
  if (!kept || years.includes(kept)) return years;
  if (!/^\d+$/.test(kept)) return [kept, ...years];
  return [...years, kept].sort((a, b) => Number(a) - Number(b));
}
