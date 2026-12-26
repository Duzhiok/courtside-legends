/**
 * E3: the personal-finance card (cash, salary, home, one-season investments). financeModel() is the
 * pure "what does the card show" function; the controller part runs the buy / invest clicks.
 * Split out of screen.js, which had grown past the size limit.
 */
import { ensureCoachProfile } from "../../career/coachProfile.js";
import { INVESTMENT_STAKE } from "../../career/balance.js";
import { netWorthLine, netWorthReadout } from "../../career/netWorth.js";
import { experimentOn } from "../../core/experiments.js";
import {
  availableAssetClasses, buyHouse, canAffordHouse, canAffordInvestment, currentCoachSalary, houseTiers,
  financeRng, investmentForecast, placeInvestment,
} from "../../career/finance.js";
import { ASSET_LABELS_EN, HOUSE_LABELS_EN } from "./copy.js";
import { $ } from "./dom.js";
import { paintFinance, paintKpis } from "./paint.js";
import { kpiModel } from "./viewModel.js";
import { TL } from "../../i18n.js";

// B445: corrupt-input guards. A forged/imported save must not throw the card
// or fabricate money: only real finite numbers are cash/stakes, only own-key
// tier ids have labels, and only a real `true` turns the estate readout on.
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const safe = (read, fallback) => { try { return read(); } catch { return fallback; } };
const finiteOr = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

/**
 * The pure "what does the card show" model. `opts.estate` (B115① S1,
 * ?exp=estate) adds the one-line derived net-worth readout — house +
 * furniture + coach cash, read-only; `opts.account` is the My Team account
 * the furniture leg is priced from (null reads as no furniture). Flag off:
 * `netWorth` is null and the card is exactly as it was.
 */
export function financeModel(root, l, opts = {}) {
  const { estate = false, account = null } = isRecord(opts) ? safe(() => ({ ...opts }), {}) : {};
  const coach = safe(() => ensureCoachProfile(root), ensureCoachProfile(null));
  const tiers = houseTiers();
  const divergence = safe(() => root.story?.timelineDivergence, undefined) ?? 0;
  const year = safe(() => root.leagueCareer?.season?.year, undefined);
  const cash = finiteOr(safe(() => coach.cash, undefined));
  const housing = safe(() => coach.housing, undefined);
  const pending = new Map();
  const positions = safe(() => coach.pendingInvestments, undefined);
  if (Array.isArray(positions)) {
    for (const position of positions.slice(0, 1024)) {
      if (!isRecord(position)) continue;
      const assetId = safe(() => position.assetId, undefined);
      const amount = safe(() => position.amount, undefined);
      if (typeof assetId === "string" && Number.isFinite(amount) && amount > 0) {
        pending.set(assetId, (pending.get(assetId) || 0) + amount);
      }
    }
  }
  // Sanitised coach view for the money helpers: corrupt cash/housing getters
  // or coerced values never reach affordability / net-worth as real money.
  const coachView = { cash, housing: typeof housing === "string" && Object.hasOwn(tiers, housing) ? housing : null };
  const houseName = (id) => (l === "en" && Object.hasOwn(HOUSE_LABELS_EN, id) ? HOUSE_LABELS_EN[id] : null) ?? tiers[id].label;
  const salary = safe(() => currentCoachSalary(root), safe(() => currentCoachSalary({ coach: coachView }), 0));
  return {
    cash: Math.round(cash),
    salary: finiteOr(salary),
    housingLabel: coachView.housing ? houseName(coachView.housing) : "",
    netWorth: estate === true ? safe(() => netWorthLine(netWorthReadout(coachView, account), l), null) : null,
    houses: Object.entries(tiers).map(([id, tier]) => ({
      id, label: houseName(id), cost: tier.cost, moodBonus: tier.moodBonus,
      owned: housing === id, affordable: canAffordHouse(coachView, id),
    })),
    investments: availableAssetClasses(year).map((asset) => ({
      id: asset.id,
      label: (l === "en" && Object.hasOwn(ASSET_LABELS_EN, asset.id) ? ASSET_LABELS_EN[asset.id] : null) ?? asset.label,
      forecast: investmentForecast(asset.id, divergence, safe(() => financeRng(root, "forecast", year, asset.id), financeRng(null, "forecast", year, asset.id))),
      stake: INVESTMENT_STAKE,
      pending: pending.get(asset.id) || 0,
      affordable: canAffordInvestment(coachView, INVESTMENT_STAKE),
    })),
  };
}

export function createFinanceCard(opts = {}) {
  const { lang, commit, currentRootState, getAccount = () => null } = isRecord(opts) ? safe(() => ({ ...opts }), {}) : {};
  const langOf = () => { const v = safe(() => (typeof lang === "function" ? lang() : undefined), undefined); return typeof v === "string" ? v : "zh"; };
  const rootOf = () => safe(() => (typeof currentRootState === "function" ? currentRootState() : undefined), undefined) ?? {};
  /** The card model for a root: the estate flag is asked here once and handed down, so the pure model stays testable. */
  const modelFor = (root) => financeModel(root, langOf(), {
    estate: safe(() => experimentOn("estate"), false),
    account: safe(() => (typeof getAccount === "function" ? getAccount() : null), null) ?? null,
  });

  function financeAction(build, failure) {
    try {
      const root = rootOf();
      if (typeof commit !== "function") throw new Error(failure);
      commit({ ...root, coach: build(ensureCoachProfile(root), root) }, failure, { full: false });
      paintFinance(modelFor(rootOf()), langOf());
      paintKpis(kpiModel(rootOf()), langOf());
    } catch (error) {
      const message = safe(() => error?.message, undefined);
      alert(typeof message === "string" && message ? message : failure);
    }
  }

  function render(root) {
    paintFinance(modelFor(root), langOf());
  }

  function wire() {
    const datasetId = (event, key) => {
      const id = safe(() => event?.target?.closest?.(`[data-${key}]`)?.dataset?.[key], undefined);
      return typeof id === "string" && id ? id : null;
    };
    safe(() => $("#time-travel-house-list")?.addEventListener("click", (event) => {
      const id = datasetId(event, "house");
      if (id) financeAction((coach) => buyHouse(coach, id), TL(langOf(), "无法买这套房子", "Couldn't buy that home"));
    }), undefined);
    safe(() => $("#time-travel-invest-list")?.addEventListener("click", (event) => {
      const id = datasetId(event, "asset");
      if (id) {
        financeAction(
          (coach, root) => placeInvestment(coach, id, INVESTMENT_STAKE, safe(() => root.leagueCareer?.season?.year, undefined)),
          TL(langOf(), "无法完成这笔投资", "Couldn't place that investment"),
        );
      }
    }), undefined);
  }

  return { render, wire };
}
