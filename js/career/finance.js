/**
 * E3 of docs/CAREER_LIFE_ROADMAP.md: the time-travel coach's personal money -- salary income,
 * buying a home, and placing a modest seasonal bet on an era-appropriate investment. Pure
 * functions only, same contract as coachProfile.js: every function takes a coach/root and
 * returns a new one, never mutates its input.
 *
 * Deliberately scoped down from the full roadmap prose: house purchases pay out a recurring
 * mood bump (a real, testable effect wired into an existing stat) rather than inventing a new
 * "family satisfaction" field that nothing else in the game reads yet -- same reasoning A1 used
 * to leave coachProfile.js fields unwired until a phase actually needs them. Investments are
 * single-season bets (cash out, resolve next settlement, done) rather than a compounding
 * multi-year portfolio, to keep the state shape -- and the tests -- simple.
 */
import {
  COACH_BASE_SALARY,
  HOUSE_TIERS,
  INVESTMENT_ASSET_CLASSES,
  INVESTMENT_FORECAST_DIVERGENCE_FALLOFF,
  INVESTMENT_FORECAST_MIN_ACCURACY,
} from "./balance.js";
import { clamp, hashSeed, seededStream } from "../core/seededRandom.js";
import { ensureCoachProfile } from "./coachProfile.js";
import { negotiationSalaryBonus } from "./coachPerks.js";

function assetClassById(assetId) {
  return Object.values(INVESTMENT_ASSET_CLASSES)
    .flat()
    .find((assetClass) => assetClass.id === assetId);
}

/**
 * The annual salary currently in effect: whatever the last accepted B3 renewal offer pays, or a
 * flat base salary before any renewal has ever happened. The initial five-year hire
 * (timeTravelCareer.js's OFFER_DETAILS) negotiates authority/trust/pressure but never a dollar
 * figure, so there is no archetype-specific number to read for those years. The negotiator perk
 * (C5) rides on top of either.
 */
export function currentCoachSalary(root) {
  const offered = root?.story?.employment?.offer?.salary;
  // A corrupt/imported save may carry a non-number salary: a string would
  // concatenate with the perk bonus ("20" + 0 = "200"), NaN would poison cash
  // (which ensureCoachProfile then reads as 0, wiping the savings), Infinity
  // would mint money, and a negative would drain cash every season. Only a
  // finite non-negative number is a salary; anything else is no offer (B323).
  const base = Number.isFinite(offered) && offered >= 0 ? offered : COACH_BASE_SALARY;
  return base + negotiationSalaryBonus(ensureCoachProfile(root));
}

/** House tiers available to buy, id -> { label, cost, moodBonus }. */
export function houseTiers() {
  return HOUSE_TIERS;
}

// Own-key lookup: HOUSE_TIERS["constructor"] is the inherited Object
// constructor (truthy, cost undefined), not a tier (B324).
const houseTier = (tierId) => (Object.hasOwn(HOUSE_TIERS, tierId) ? HOUSE_TIERS[tierId] : undefined);

export function canAffordHouse(coach, tierId) {
  const tier = houseTier(tierId);
  // Corrupt cash (string/Infinity/NaN) is not money: it cannot buy a house.
  return !!tier && Number.isFinite(coach?.cash) && coach.cash >= tier.cost;
}

/**
 * Buy a house tier outright. Upgrading later just pays the new tier's full cost -- there is no
 * trade-in credit for whatever you owned before, same as the game doesn't model selling a
 * player's old house in real life either. Downgrading makes no sense (you'd pay to move into
 * something worse) so it isn't blocked, just pointless; the UI shouldn't offer it.
 */
export function buyHouse(coach, tierId) {
  const tier = houseTier(tierId);
  if (!tier) throw new RangeError(`unknown house tier: ${tierId}`);
  if (!canAffordHouse(coach, tierId)) throw new Error("not enough cash for this house");
  return { ...coach, cash: coach.cash - tier.cost, housing: tierId };
}

/** Investment asset classes unlocked by the in-story year -- an era can't invest in something
 * that doesn't exist yet (no crypto in 1960). */
export function availableAssetClasses(year) {
  // A corrupt Infinity year would unlock every era's assets at once, and a
  // string year ("2020") is not a year either (B337): only a finite number.
  if (!Number.isFinite(year)) return [];
  return Object.entries(INVESTMENT_ASSET_CLASSES)
    .filter(([unlockYear]) => year >= Number(unlockYear))
    .flatMap(([, classes]) => classes);
}

/**
 * How reliable investmentForecast()'s hint is: 1 at zero divergence, decaying toward
 * INVESTMENT_FORECAST_MIN_ACCURACY as the timeline the coach has changed drifts further from the
 * history they actually remember. This never affects the real roll (rollInvestmentReturn) --
 * divergence punishes the coach's ability to predict the market, not the market itself.
 */
export function investmentForecastAccuracy(divergence) {
  // NaN divergence used to read as 0 divergence: accuracy 1, a noiseless
  // forecast leaking the true return; -Infinity clamped to the same perfect
  // 1 and a string divergence was coerced (B337). Unknown divergence is
  // least reliable.
  if (!Number.isFinite(divergence)) return INVESTMENT_FORECAST_MIN_ACCURACY;
  return clamp(1 - divergence / INVESTMENT_FORECAST_DIVERGENCE_FALLOFF, INVESTMENT_FORECAST_MIN_ACCURACY, 1);
}

/** The season this settlement is for: the one just PLAYED (last history entry -- the same key
 * reputation settles on), or the live season for a save with no history yet. */
const settledSeasonYear = (root) =>
  root?.leagueCareer?.management?.seasonHistory?.at?.(-1)?.year ?? root?.leagueCareer?.season?.year;

/**
 * A random stream that is a pure function of (story, scope, year, asset). Math.random here meant a
 * reload rerolled the market, and the finance card's forecast noise changed on every repaint (so
 * averaging a few repaints gave away the true return the divergence noise is there to hide).
 * Scopes keep the forecast and the real payout independent of each other.
 */
export function financeRng(root, scope, year, assetId) {
  return seededStream(hashSeed([root?.story?.storyId ?? "", scope, year ?? "", assetId ?? ""].join("|")));
}

/** A preview shown before investing: the asset's advertised return, blurred by how much the
 * timeline has diverged from what the coach remembers. Never used to resolve an actual payout. */
// An injected rng returning NaN/Infinity/a string (or not a function at all)
// must not poison the forecast/payout; internal callers pass a trusted
// stream, so valid draws are untouched (B337).
const rngDraw = (rng) => {
  const draw = typeof rng === "function" ? rng() : NaN;
  return Number.isFinite(draw) ? clamp(draw, 0, 1) : null;
};

export function investmentForecast(assetId, divergence, rng = Math.random) {
  const assetClass = assetClassById(assetId);
  if (!assetClass) throw new RangeError(`unknown asset class: ${assetId}`);
  const accuracy = investmentForecastAccuracy(divergence);
  const draw = rngDraw(rng);
  const noise = draw === null ? 0 : (draw * 2 - 1) * assetClass.volatility * (1 - accuracy);
  return assetClass.baseReturn + noise;
}

/** The real, divergence-independent return for one settlement. Always rolled fresh -- never
 * derived from investmentForecast() above, so a confident forecast can still lose money. */
export function rollInvestmentReturn(assetId, rng = Math.random) {
  const assetClass = assetClassById(assetId);
  if (!assetClass) throw new RangeError(`unknown asset class: ${assetId}`);
  const draw = rngDraw(rng);
  // Corrupt draw: roll 0, the same no-gain-no-loss fallback settleCoachFinances
  // uses for an unknown asset -- never an invented payout.
  if (draw === null) return 0;
  return assetClass.baseReturn + (draw * 2 - 1) * assetClass.volatility;
}

export function canAffordInvestment(coach, amount) {
  // Same corrupt-cash rule as canAffordHouse: string/Infinity/NaN cash is
  // not money. Infinity cash used to afford every bet forever (cash stayed
  // Infinity after placing, settlement paid proceeds on top -- money from
  // nothing), and string cash was silently coerced (B336).
  return Number.isFinite(amount) && amount > 0 && Number.isFinite(coach?.cash) && coach.cash >= amount;
}

/**
 * Place a bet: cash leaves immediately, the position resolves at the next
 * settleCoachFinances() call (one season later). Positions never compound across multiple
 * seasons -- each is a fresh, re-decided-every-year choice, not a portfolio to track forever.
 */
export function placeInvestment(coach, assetId, amount, year) {
  if (!assetClassById(assetId)) throw new RangeError(`unknown asset class: ${assetId}`);
  if (!canAffordInvestment(coach, amount)) throw new Error("not enough cash for this investment");
  return {
    ...coach,
    cash: coach.cash - amount,
    pendingInvestments: [...(Array.isArray(coach.pendingInvestments) ? coach.pendingInvestments : []), { assetId, amount, placedYear: year }],
  };
}

/**
 * One season's financial settlement: pay the current salary, resolve every pending investment
 * (win or lose, independent of divergence), and credit the recurring mood bump for whatever
 * house tier is currently owned. Meant to be called once per season transition, alongside (but
 * independent of) careerContract.js's advanceSeasonGoal() -- finance never touches
 * frontOfficeTrust, goals never touch cash, and the caller composes both.
 */
export function settleCoachFinances(root, rng) {
  // No root, no settlement: return it untouched like the already-settled
  // path below, instead of throwing on root.story (B337).
  if (!root || typeof root !== "object" || Array.isArray(root)) return root;
  const year = settledSeasonYear(root);
  // A season pays once. (The log entry was always written; nothing ever read it.)
  const eventLog = Array.isArray(root?.story?.eventLog) ? root.story.eventLog : [];
  if (eventLog.some((e) => e?.type === "finances-settled" && e.seasonYear === year)) return root;
  const coach = ensureCoachProfile(root);
  const salary = currentCoachSalary(root);
  const pending = Array.isArray(coach.pendingInvestments) ? coach.pendingInvestments : [];
  // Corrupt cash is not money (same rule as canAffordHouse): a string would
  // concatenate with the salary, Infinity would mint (B337).
  let cash = (Number.isFinite(coach.cash) ? coach.cash : 0) + salary;
  const settledInvestments = [];
  for (const position of pending) {
    // A corrupt position (null, string/Infinity amount) has no principal to
    // refund or pay out on: skip it rather than throw or fabricate proceeds.
    if (!position || typeof position !== "object" || !Number.isFinite(position.amount) || position.amount <= 0) continue;
    // ensureCoachProfile shape-checks pendingInvestments only, so a corrupt
    // save can hold an assetId no class matches. Throwing here would soft-lock
    // every season's settlement (salary included); refund the principal at
    // roll 0 instead -- no invented gain or loss (B323).
    const roll = assetClassById(position.assetId)
      ? rollInvestmentReturn(position.assetId, rng ?? financeRng(root, "roll", year, `${position.assetId}#${settledInvestments.length}`))
      : 0;
    const proceeds = position.amount * (1 + roll);
    cash += proceeds;
    settledInvestments.push({ assetId: position.assetId, amount: position.amount, roll, proceeds });
  }
  const ownedTier = houseTier(coach.housing);
  const mood = clamp((Number.isFinite(coach.mood) ? coach.mood : 0) + (ownedTier?.moodBonus || 0), 0, 100);
  return {
    ...root,
    coach: { ...coach, cash, mood, pendingInvestments: [] },
    story: {
      ...(root.story && typeof root.story === "object" && !Array.isArray(root.story) ? root.story : {}),
      eventLog: [
        ...eventLog,
        {
          type: "finances-settled",
          year: root.leagueCareer?.season?.year,
          seasonYear: year,
          salary,
          settledInvestments,
          houseMoodBonus: ownedTier?.moodBonus || 0,
          at: Date.now(),
        },
      ],
    },
  };
}
