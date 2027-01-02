/**
 * B459 slice 6: the salary limits a season plays by, in ONE place. Everything that asks "what is the soft cap, the hard cap, the CPU line?" asks `salaryLimits(st)`.
 *
 * Two policies, chosen once per season object:
 *  - no `salaryPolicy` (My Team, the plain season mode, every save made before B459, Gold Challenge, Reborn): the constants the game has always shipped, untouched;
 *  - `salaryPolicy: "era"` (a Career GM franchise, stamped by createLeagueCareer): the soft cap follows the season year, so a 1996 league and a 2023 league are
 *    held to a cap that fits their own prices. The hard cap and the CPU line keep the shipped proportions, so at a cap of 2000 they come out as exactly 2300 / 2350.
 *
 * Calibration (scripts/measure/b459-era-cap-candidates.mjs, real freshly built leagues): the cap is the year's median 15-man club payroll divided by TARGET, read off at
 * three bands. TARGET 1.05 is the Owner's first calibration value, not a final balance number; at 1.00 / 1.10 the bands are 2270/2430/2940 and 2060/2210/2670.
 */
export const SALARY_POLICY_ERA = "era";

/** What the game shipped before era caps. Re-exported by seasonMarket.js as SEASON_SALARY_CAP / SEASON_APRON / CPU_PAYROLL_LINE. */
export const LEGACY_SALARY_LIMITS = Object.freeze({ cap: 2000, apron: 2300, cpuLine: 2350 });

/** The hard cap is this many times the soft cap, and a CPU club may sit this share of the soft cap above the hard cap (2300/2000 and 50/2000). */
export const APRON_RATIO = LEGACY_SALARY_LIMITS.apron / LEGACY_SALARY_LIMITS.cap;
export const CPU_SLACK_RATIO = (LEGACY_SALARY_LIMITS.cpuLine - LEGACY_SALARY_LIMITS.apron) / LEGACY_SALARY_LIMITS.cap;

export const ERA_CAP_TARGET = 1.05;
/** The soft cap for every season year `< before`, first band that fits. Median 15-man club / cap is 1.01-1.09 across 1980-2023 at the target. */
export const ERA_CAP_BANDS = Object.freeze([
  Object.freeze({ before: 1995, cap: 2160 }),
  Object.freeze({ before: 2018, cap: 2320 }),
  Object.freeze({ before: Infinity, cap: 2800 }),
]);

/** The largest deal a club that is already over the soft cap may still sign. */
export const MINIMUM_DEAL = 90;

/**
 * Why a club with this payroll cannot take a contract of this size, or null. The ONE signing rule (the user's free-agent signing, the market's buttons and the
 * career free-agency desk all ask this): never past the hard cap; and once at or over the soft cap only a minimum deal.
 * @returns {"apron"|"cap"|null}
 */
export function signingRefusal(payroll, salary, limits = LEGACY_SALARY_LIMITS) {
  if (payroll + salary > limits.apron) return "apron";
  if (payroll >= limits.cap && salary > MINIMUM_DEAL) return "cap";
  return null;
}

/**
 * The direction rule of every trade (two-team, three-team, and the offers the CPU makes), so an offer can never pass one check and fail another.
 *
 * Only a trade that makes the club's payroll go UP and leaves it above the line is blocked. A trade that cuts or holds the payroll is never refused on cap
 * grounds: it is not making the problem worse, and in a freshly built league every CPU club starts far over the line (payrolls of 2500-5500 against 2350), so
 * "refuse anything that ends above the line" made every trade impossible, even a swap of two equal second-round picks.
 * Directions are from the club's own side: `takesIn` is the salary it receives, `sendsOut` what it gives up.
 */
export function capBlocksTrade(payroll, takesIn, sendsOut, line) {
  return takesIn > sendsOut && payroll - sendsOut + takesIn > line;
}
/** The user is held to the hard cap ... */
export const userCapBlocksTrade = (payroll, takesIn, sendsOut, limits = LEGACY_SALARY_LIMITS) => capBlocksTrade(payroll, takesIn, sendsOut, limits.apron);
/** ... a CPU club to its own line, 50 above it (see CPU_SLACK_RATIO). */
export const cpuCapBlocksTrade = (payroll, takesOn, sendsOut, limits = LEGACY_SALARY_LIMITS) => capBlocksTrade(payroll, takesOn, sendsOut, limits.cpuLine);

const limitsFor = (cap) => {
  const apron = Math.round(cap * APRON_RATIO);
  return Object.freeze({ cap, apron, cpuLine: apron + Math.round(cap * CPU_SLACK_RATIO) });
};

/** The limits of a season. A season that is not on the era policy, or has no usable year, gets the shipped constants. */
export function salaryLimits(st) {
  const year = Number(st?.year);
  if (st?.salaryPolicy !== SALARY_POLICY_ERA || !Number.isFinite(year)) return LEGACY_SALARY_LIMITS;
  return limitsFor(ERA_CAP_BANDS.find((band) => year < band.before).cap);
}
