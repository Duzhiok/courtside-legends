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

/**
 * The pure "what does the card show" model. `opts.estate` (B115① S1,
 * ?exp=estate) adds the one-line derived net-worth readout — house +
 * furniture + coach cash, read-only; `opts.account` is the My Team account
 * the furniture leg is priced from (null reads as no furniture). Flag off:
 * `netWorth` is null and the card is exactly as it was.
 */
export function financeModel(root, l, { estate = false, account = null } = {}) {
  const coach = ensureCoachProfile(root);
  const tiers = houseTiers();
  const divergence = root.story?.timelineDivergence ?? 0;
  const pending = new Map();
  for (const position of coach.pendingInvestments || []) {
    pending.set(position.assetId, (pending.get(position.assetId) || 0) + position.amount);
  }
  const houseName = (id) => (l === "en" ? HOUSE_LABELS_EN[id] : null) ?? tiers[id].label;
  return {
    cash: Math.round(coach.cash ?? 0),
    salary: currentCoachSalary(root),
    housingLabel: tiers[coach.housing] ? houseName(coach.housing) : "",
    netWorth: estate ? netWorthLine(netWorthReadout(coach, account), l) : null,
    houses: Object.entries(tiers).map(([id, tier]) => ({
      id, label: houseName(id), cost: tier.cost, moodBonus: tier.moodBonus,
      owned: coach.housing === id, affordable: canAffordHouse(coach, id),
    })),
    investments: availableAssetClasses(root.leagueCareer?.season?.year).map((asset) => ({
      id: asset.id,
      label: (l === "en" ? ASSET_LABELS_EN[asset.id] : null) ?? asset.label,
      forecast: investmentForecast(asset.id, divergence, financeRng(root, "forecast", root.leagueCareer?.season?.year, asset.id)),
      stake: INVESTMENT_STAKE,
      pending: pending.get(asset.id) || 0,
      affordable: canAffordInvestment(coach, INVESTMENT_STAKE),
    })),
  };
}

export function createFinanceCard({ lang, commit, currentRootState, getAccount = () => null }) {
  /** The card model for a root: the estate flag is asked here once and handed down, so the pure model stays testable. */
  const modelFor = (root) => financeModel(root, lang(), { estate: experimentOn("estate"), account: getAccount?.() ?? null });

  function financeAction(build, failure) {
    try {
      const root = currentRootState();
      commit({ ...root, coach: build(ensureCoachProfile(root), root) }, failure, { full: false });
      paintFinance(modelFor(currentRootState()), lang());
      paintKpis(kpiModel(currentRootState()), lang());
    } catch (error) {
      alert(error?.message || failure);
    }
  }

  function render(root) {
    paintFinance(modelFor(root), lang());
  }

  function wire() {
    $("#time-travel-house-list")?.addEventListener("click", (event) => {
      const id = event.target.closest("[data-house]")?.dataset.house;
      if (id) financeAction((coach) => buyHouse(coach, id), TL(lang(), "无法买这套房子", "Couldn't buy that home"));
    });
    $("#time-travel-invest-list")?.addEventListener("click", (event) => {
      const id = event.target.closest("[data-asset]")?.dataset.asset;
      if (id) {
        financeAction(
          (coach, root) => placeInvestment(coach, id, INVESTMENT_STAKE, root.leagueCareer?.season?.year),
          TL(lang(), "无法完成这笔投资", "Couldn't place that investment"),
        );
      }
    });
  }

  return { render, wire };
}
