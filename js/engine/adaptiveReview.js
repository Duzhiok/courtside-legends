/**
 * Coach Personality 3.0, AC9 (B240): suggestions / postgame review from
 * recorded facts only.
 *
 * Information only. This module reads what AC2-AC8 already recorded — the
 * per-side tally counts (adaptive possessions, cross-match possessions /
 * picks / honoured picks / set changes, plan tactic changes and pacing
 * suppressions, PnR coverage possessions and changes, targeted subs by
 * kind), the read-only adaptation state (held cross-match channels, applied
 * usage shifts, held coverage, AC6 style labels), the score, and box-score
 * production already tracked — and turns those facts into review lines and
 * next-game suggestions. Every line carries the fact it came from
 * (`fact`), so a reader can trace each sentence back to a recorded count.
 *
 * Hard limits, by design:
 * - No causal claim about the result. The review says what was adjusted and
 *   how often; it never says an adjustment decided anything.
 * - No invented fields. A count that was not recorded is not estimated, and
 *   a game with few or no recorded adaptations gets a plain thin/empty
 *   statement instead of a fabricated narrative.
 * - Nothing feeds back: no sim, market or growth input is read or written,
 *   no engine parameter moves, no dice are drawn. Pure and deterministic:
 *   the same facts always build the same review.
 * - Control boundaries are stated truthfully: a manual side was not
 *   auto-adjusted, and the review then describes what the opposing coach
 *   did instead. Player names are never printed, so a custom player's name
 *   cannot leak one language into the other.
 */
import { coachName } from "../data/coaches.js";

const CHANNEL = {
  perimeter: ["外线单打", "perimeter creation"], interior: ["内线进攻", "interior scoring"],
  speed: ["速度差", "speed edge"], height: ["身高差", "height edge"], strength: ["力量差", "strength edge"],
  spacing: ["投射空间", "shooting space"], rim: ["冲击篮筐", "rim pressure"],
  defenderQuality: ["对方防守弱点", "weak defender"], fatigue: ["体能差", "fatigue edge"], foulRisk: ["犯规风险", "foul risk"],
};
const COVERAGE = {
  switch: ["换防", "switch"], drop: ["沉退护框", "drop"], hedge: ["上抢延误", "hedge"], blitz: ["夹击持球人", "blitz"],
};
const CHANNEL_NAME = {
  usage: ["自适应球权", "adaptive usage"], defense: ["错位主防", "cross-match defence"],
  tactics: ["对手感知体系", "opponent-aware system"], coverage: ["挡拆覆盖", "pick-and-roll coverage"],
  rotation: ["定向换人", "targeted rotation"],
};
const STYLE = {
  speed: { fast: ["调整快", "adjusts fast"], patient: ["调整耐心", "adjusts patiently"], measured: ["调整节奏适中", "adjusts at a measured pace"] },
  magnitude: { big: ["球权偏移大", "big usage shifts"], small: ["球权偏移小", "small usage shifts"], standard: ["球权偏移适中", "standard usage shifts"] },
  cross: { eager: ["乐于错位主防", "eager to cross-match"], reluctant: ["不轻易错位主防", "reluctant to cross-match"], selective: ["选择性错位主防", "selective cross-matching"] },
  stickiness: { sticky: ["体系黏性强", "sticks with his system"], restless: ["体系换得勤", "restless with systems"], balanced: ["体系黏性适中", "balanced system stickiness"] },
};

const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
const counts = (obj) => Object.fromEntries(Object.entries(obj || {}).filter(([, v]) => n(v) > 0).map(([k, v]) => [k, n(v)]));
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** One side's recorded adaptation counts, detached and sanitised (unknown/absent counts read as 0, never estimated). */
function tallyFacts(t) {
  return {
    poss: n(t?.poss), adaptivePoss: n(t?.adaptivePoss),
    crossMatchPoss: n(t?.crossMatchPoss), crossTargetPicks: n(t?.crossTargetPicks),
    crossHonoured: n(t?.crossHonoured), crossMatchChanges: n(t?.crossMatchChanges),
    planTacticChanges: n(t?.planTacticChanges), planTacticSuppressed: n(t?.planTacticSuppressed),
    coveragePoss: counts(t?.coveragePoss), coverageChanges: n(t?.coverageChanges),
    targetedSubs: n(t?.targetedSubs), targetedSubKinds: counts(t?.targetedSubKinds),
    doubles: n(t?.doubles),
  };
}

function stateFacts(state) {
  if (!state) return { heldChannels: [], usageShifted: 0, coverageHeld: null, style: null };
  return {
    heldChannels: (state.crossHeld || []).map((c) => c?.channel).filter((c) => CHANNEL[c]),
    usageShifted: Object.values(state.usageApplied || {}).filter((m) => Math.abs(Number(m) - 1) >= 0.03).length,
    coverageHeld: COVERAGE[state.coverageHeld?.coverage] ? state.coverageHeld.coverage : null,
    style: state.personality && typeof state.personality === "object" ? { ...state.personality } : null,
  };
}

const controlOf = (sim, side) => ({
  usage: !!sim.adaptiveOffenseEnabled?.(side),
  defense: !!sim.adaptiveDefenseEnabled?.(side),
  tactics: !!sim.adaptiveTacticsEnabled?.(side),
  coverage: !!sim.adaptiveCoverageEnabled?.(side),
  rotation: !!sim.adaptiveRotationEnabled?.(side),
});

const topPts = (team) => Math.max(0, ...(team?.roster || []).map((p) => n(p?.stats?.pts)));

/**
 * The recorded facts for one side of a finished (or running) game, or null
 * when nothing was counted — the same honesty rule as `styleOfSide`: a
 * partial tally (resumed from a save that carried none) speaks for nobody.
 * A detached plain object: safe to keep on a result snapshot.
 */
export function adaptiveReviewFactsOf(sim, side = "home") {
  if (!sim?.tally || sim.tallyPartial) return null;
  const mine = side === "away" ? "away" : "home";
  const theirs = mine === "home" ? "away" : "home";
  const myTally = tallyFacts(sim.tally[mine]);
  if (!(myTally.poss > 0)) return null;
  const coach = sim[mine]?.coach;
  const oppCoach = sim[theirs]?.coach;
  return {
    side: mine,
    score: { mine: n(sim.score?.[mine]), theirs: n(sim.score?.[theirs]) },
    control: controlOf(sim, mine),
    oppControl: controlOf(sim, theirs),
    mine: myTally,
    theirs: tallyFacts(sim.tally[theirs]),
    state: stateFacts(sim.adaptationStateFor?.(mine)),
    oppState: stateFacts(sim.adaptationStateFor?.(theirs)),
    topPts: { mine: topPts(sim[mine]), theirs: topPts(sim[theirs]) },
    coach: coach ? { zh: coachName(coach, "zh"), en: coachName(coach, "en") } : null,
    oppCoach: oppCoach ? { zh: coachName(oppCoach, "zh"), en: coachName(oppCoach, "en") } : null,
  };
}

const adjustmentsOf = (t) => t.crossMatchChanges + t.coverageChanges + t.planTacticChanges + t.targetedSubs;

/**
 * Build the review from recorded facts. Returns null for no facts, else
 * `{ lines, suggestions, thin, recorded }` where each entry is
 * `{ kind, fact, text }` — `fact` holds the recorded values the text was
 * built from. `thin` marks a short sample or a game with no recorded
 * adjustment on either side; the lines say so plainly.
 */
export function buildAdaptiveReview(facts, lang = "zh") {
  if (!facts?.mine || !facts?.theirs) return null;
  const en = lang === "en";
  const L = (zh, enText) => (en ? enText : zh);
  const pick = (pair) => (en ? pair[1] : pair[0]);
  const join = (parts) => parts.join(en ? ", " : "、");
  // English count + noun with the right number ("1 time", "2 times"). The Chinese lines need no plural.
  const cnt = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  const { mine, theirs, control, oppControl } = facts;
  const lines = [];
  const suggestions = [];
  const line = (kind, fact, zh, enText) => lines.push({ kind, fact, text: L(zh, enText) });
  const suggest = (kind, fact, zh, enText) => suggestions.push({ kind, fact, text: L(zh, enText) });

  const myChannels = Object.keys(CHANNEL_NAME).filter((k) => control[k]);
  const oppChannels = Object.keys(CHANNEL_NAME).filter((k) => oppControl[k]);
  const recorded = adjustmentsOf(mine) + adjustmentsOf(theirs)
    + (mine.adaptivePoss > 0 ? 1 : 0) + (theirs.adaptivePoss > 0 ? 1 : 0)
    + (mine.crossMatchPoss > 0 ? 1 : 0) + (theirs.crossMatchPoss > 0 ? 1 : 0);
  const thin = mine.poss < 40 || recorded === 0;

  // Control boundary first: who was allowed to auto-adjust at all.
  if (!myChannels.length && !oppChannels.length) {
    line("boundary", { myChannels, oppChannels },
      "本场两边都没有启用自动调整（手动指挥或双人对局），下面只记录实际发生的对位与产出，不补写教练叙事。",
      "Neither side had auto-adjustment on in this game (manual coaching or a two-human game), so this review only records the matchups and production that actually happened.");
  } else if (!myChannels.length) {
    line("boundary", { myChannels, oppChannels },
      `你这一边是手动指挥，进攻、防守、体系与轮换都没有被自动改写；复盘记录的是对方教练的调整（${join(oppChannels.map((k) => pick(CHANNEL_NAME[k])))}）。`,
      `Your side was coached manually: offence, defence, system and rotation were never auto-adjusted. This review records the opposing coach's adjustments (${join(oppChannels.map((k) => pick(CHANNEL_NAME[k])))}).`);
  } else {
    const manual = Object.keys(CHANNEL_NAME).filter((k) => !control[k]);
    line("boundary", { myChannels, manual },
      `你这一边由教练托管的通道：${join(myChannels.map((k) => pick(CHANNEL_NAME[k])))}${manual.length ? `；其余（${join(manual.map((k) => pick(CHANNEL_NAME[k])))}）保持手动，未被自动改写` : ""}。`,
      `Coach-managed channels on your side: ${join(myChannels.map((k) => pick(CHANNEL_NAME[k])))}${manual.length ? `; the rest (${join(manual.map((k) => pick(CHANNEL_NAME[k])))}) stayed manual and were never auto-adjusted` : ""}.`);
  }

  if (mine.poss < 40) {
    line("thin", { poss: mine.poss },
      `本场只记录了 ${mine.poss} 个进攻回合，样本太薄，下面的计数只作记录、不作结论。`,
      `Only ${mine.poss} offensive possessions were recorded, too thin a sample for conclusions; the counts below are a record, nothing more.`);
  } else if (recorded === 0) {
    line("thin", { recorded },
      "本场没有记录到任何自动调整：没有错位主防、覆盖变更、体系切换或定向换人。",
      "No auto-adjustment was recorded in this game: no cross-match, coverage change, system switch or targeted sub.");
  }

  // Usage (AC2): share of possessions the matchup plan re-weighted touches.
  if (control.usage && mine.adaptivePoss > 0) {
    const share = pct(mine.adaptivePoss, mine.poss);
    line("usage", { adaptivePoss: mine.adaptivePoss, poss: mine.poss, share, usageShifted: facts.state.usageShifted },
      `自适应球权在 ${mine.adaptivePoss}/${mine.poss} 个进攻回合（${share}%）按对位重新分配了球权权重${facts.state.usageShifted ? `，终场时仍有 ${facts.state.usageShifted} 人的权重偏移达到 3% 以上` : ""}；命中率没有被直接加成。`,
      `Adaptive usage re-weighted touches by matchup on ${mine.adaptivePoss}/${mine.poss} offensive possessions (${share}%)${facts.state.usageShifted ? `, with ${cnt(facts.state.usageShifted, "player")} still shifted by 3% or more at the end` : ""}; make probability got no direct bonus.`);
  }

  // Cross-match (AC3) + pacing (AC5): live share, set changes, honoured picks.
  if (mine.crossMatchPoss > 0 || mine.crossMatchChanges > 0) {
    const share = pct(mine.crossMatchPoss, theirs.poss);
    const held = facts.state.heldChannels.map((c) => pick(CHANNEL[c]));
    line("crossMatch", {
      crossMatchPoss: mine.crossMatchPoss, oppPoss: theirs.poss, share,
      crossMatchChanges: mine.crossMatchChanges, crossTargetPicks: mine.crossTargetPicks,
      crossHonoured: mine.crossHonoured, heldChannels: facts.state.heldChannels,
    },
      `错位主防覆盖了对方 ${mine.crossMatchPoss}/${theirs.poss} 个进攻回合（${share}%），对位集合调整 ${mine.crossMatchChanges} 次${mine.crossTargetPicks ? `，主防人在 ${mine.crossHonoured}/${mine.crossTargetPicks} 次选人中被兑现` : ""}${held.length ? `；终场仍持有：${join(held)}` : ""}。`,
      `A cross-match was live on ${mine.crossMatchPoss}/${theirs.poss} opponent possessions (${share}%), the assignment set changed ${cnt(mine.crossMatchChanges, "time")}${mine.crossTargetPicks ? `, and the planned primary defender was honoured on ${mine.crossHonoured}/${mine.crossTargetPicks} picks` : ""}${held.length ? `; still held at the end: ${join(held)}` : ""}.`);
  }

  // PnR coverage (AC7): which coverages were actually set, and how often.
  const coverageEntries = Object.entries(mine.coveragePoss).filter(([k]) => COVERAGE[k]).sort((a, b) => b[1] - a[1]);
  if (coverageEntries.length || mine.coverageChanges > 0) {
    const total = coverageEntries.reduce((s, [, v]) => s + v, 0);
    const split = join(coverageEntries.map(([k, v]) => `${pick(COVERAGE[k])} ${v}`));
    // The coverage choice can change without a single possession ever running under a set coverage; say exactly
    // that instead of printing an empty "()" after "0 possessions".
    line("coverage", { coveragePoss: mine.coveragePoss, coverageChanges: mine.coverageChanges, total },
      total > 0
        ? `挡拆覆盖共设定 ${total} 个防守回合（${split}），覆盖选择变更 ${mine.coverageChanges} 次。`
        : `覆盖选择变更了 ${mine.coverageChanges} 次，但没有任何防守回合处于设定的挡拆覆盖之下。`,
      total > 0
        ? `A set pick-and-roll coverage was live for ${cnt(total, "defensive possession")} (${split}), changing ${cnt(mine.coverageChanges, "time")}.`
        : `The coverage choice changed ${cnt(mine.coverageChanges, "time")}, but no defensive possession ran under a set pick-and-roll coverage.`);
  }

  // Opponent-aware system (AC4) + pacing suppressions (AC5).
  if (mine.planTacticChanges > 0 || mine.planTacticSuppressed > 0) {
    line("tactics", { planTacticChanges: mine.planTacticChanges, planTacticSuppressed: mine.planTacticSuppressed },
      `教练按对方阵容与比分切换站位体系 ${mine.planTacticChanges} 次${mine.planTacticSuppressed ? `，另有 ${mine.planTacticSuppressed} 次轻检切换被调整纪律（证据/冷却）拦下` : ""}。`,
      `The coach switched the standing system against the opposing lineup and score ${cnt(mine.planTacticChanges, "time")}${mine.planTacticSuppressed ? `, and pacing discipline (evidence/cooldown) held back ${cnt(mine.planTacticSuppressed, "further light-check switch", "further light-check switches")}` : ""}.`);
  }

  // Targeted rotation (AC8), by kind.
  if (mine.targetedSubs > 0) {
    const kinds = Object.entries(mine.targetedSubKinds).map(([k, v]) => (k === "shooting"
      ? L(`破沉退射手 ${v}`, `spacing shooter ${v}`) : L(`对位防守人 ${v}`, `matchup defender ${v}`)));
    line("rotation", { targetedSubs: mine.targetedSubs, targetedSubKinds: mine.targetedSubKinds },
      `定向换人 ${mine.targetedSubs} 次（${join(kinds)}），其余换人仍由疲劳/犯规/分钟轮换决定。`,
      `${cnt(mine.targetedSubs, "targeted substitution")} (${join(kinds)}); every other sub still came from the fatigue/foul/minute rotation.`);
  }

  // What the opposing coach did — the main content for a manual side.
  const oppParts = [];
  if (theirs.crossMatchPoss > 0) oppParts.push(L(`错位主防覆盖我方 ${theirs.crossMatchPoss}/${mine.poss} 个进攻回合（${pct(theirs.crossMatchPoss, mine.poss)}%）`, `cross-matched on ${theirs.crossMatchPoss}/${mine.poss} of our possessions (${pct(theirs.crossMatchPoss, mine.poss)}%)`));
  const oppCoverage = Object.entries(theirs.coveragePoss).filter(([k]) => COVERAGE[k]).sort((a, b) => b[1] - a[1]);
  if (oppCoverage.length) oppParts.push(L(`挡拆覆盖 ${join(oppCoverage.map(([k, v]) => `${pick(COVERAGE[k])} ${v}`))}`, `set coverage ${join(oppCoverage.map(([k, v]) => `${pick(COVERAGE[k])} ${v}`))}`));
  if (theirs.planTacticChanges > 0) oppParts.push(L(`切换体系 ${theirs.planTacticChanges} 次`, `switched system ${cnt(theirs.planTacticChanges, "time")}`));
  if (theirs.targetedSubs > 0) oppParts.push(L(`定向换人 ${theirs.targetedSubs} 次`, `${cnt(theirs.targetedSubs, "targeted substitution")}`));
  if (theirs.adaptivePoss > 0) oppParts.push(L(`自适应球权 ${theirs.adaptivePoss}/${theirs.poss} 个回合`, `adaptive usage on ${theirs.adaptivePoss}/${theirs.poss} possessions`));
  if (oppParts.length) {
    const style = facts.oppState.style;
    const styleText = style ? join([
      pick(STYLE.speed[style.speed] || STYLE.speed.measured),
      pick(STYLE.magnitude[style.magnitude] || STYLE.magnitude.standard),
      pick(STYLE.cross[style.cross] || STYLE.cross.selective),
      pick(STYLE.stickiness[style.stickiness] || STYLE.stickiness.balanced),
    ]) : "";
    line("opponent", {
      crossMatchPoss: theirs.crossMatchPoss, coveragePoss: theirs.coveragePoss,
      planTacticChanges: theirs.planTacticChanges, targetedSubs: theirs.targetedSubs,
      adaptivePoss: theirs.adaptivePoss, style,
    },
      `对方教练的调整记录：${join(oppParts)}${styleText ? `（适应风格：${styleText}）` : ""}。`,
      `The opposing coach's recorded adjustments: ${join(oppParts)}${styleText ? ` (adaptive style: ${styleText})` : ""}.`);
  }

  // Production fact, stated as production only.
  if (facts.topPts.theirs >= 25) {
    line("production", { topOppPts: facts.topPts.theirs, crossMatchPoss: mine.crossMatchPoss, oppPoss: theirs.poss },
      `对方最高得分 ${facts.topPts.theirs} 分；本场错位主防覆盖对方 ${mine.crossMatchPoss}/${theirs.poss} 个进攻回合。`,
      `Their top scorer finished with ${facts.topPts.theirs} points; a cross-match was live on ${mine.crossMatchPoss}/${theirs.poss} of their possessions.`);
  }

  // Next-game suggestions: each gated on a recorded fact, each naming it.
  const oppCrossShare = pct(theirs.crossMatchPoss, mine.poss);
  if (theirs.crossMatchPoss > 0 && oppCrossShare >= 25) {
    suggest("vsCrossMatch", { crossMatchPoss: theirs.crossMatchPoss, poss: mine.poss, share: oppCrossShare },
      `对方错位主防覆盖了我方 ${oppCrossShare}% 的进攻回合：下一场可预备第二持球点或弱侧接应，让被错位盯防的进攻点不必每回合自己解决问题。`,
      `They cross-matched on ${oppCrossShare}% of our possessions: next game, prepare a second ball-handler or weak-side release so the cross-matched scorer does not have to solve it alone every trip.`);
  }
  const oppBlitz = n(theirs.coveragePoss.blitz);
  if (oppBlitz > 0 && pct(oppBlitz, mine.poss) >= 10) {
    suggest("vsBlitz", { blitzPoss: oppBlitz, poss: mine.poss, share: pct(oppBlitz, mine.poss) },
      `对方夹击持球人用了 ${oppBlitz} 个回合（我方进攻的 ${pct(oppBlitz, mine.poss)}%）：下一场可预备短顺下或中路接应，提前把出球点站好。`,
      `They blitzed the ball-handler on ${oppBlitz} possessions (${pct(oppBlitz, mine.poss)}% of our offence): next game, prepare a short-roll or middle release and station the outlet early.`);
  }
  const oppDrop = n(theirs.coveragePoss.drop);
  if (oppDrop > 0 && pct(oppDrop, mine.poss) >= 15) {
    suggest("vsDrop", { dropPoss: oppDrop, poss: mine.poss, share: pct(oppDrop, mine.poss) },
      `对方沉退护框用了 ${oppDrop} 个回合（我方进攻的 ${pct(oppDrop, mine.poss)}%）：下一场可多备外线投射点，惩罚沉退留下的空间。`,
      `They dropped to the rim on ${oppDrop} possessions (${pct(oppDrop, mine.poss)}% of our offence): next game, carry extra shooting to punish the space a drop leaves.`);
  }
  if (theirs.targetedSubs >= 2) {
    suggest("vsTargetedSub", { targetedSubs: theirs.targetedSubs },
      `对方本场定向换人 ${theirs.targetedSubs} 次：下一场板凳上可留一个对位答案，专门接他换上来的对位人。`,
      `They spent ${theirs.targetedSubs} targeted substitutions: next game, keep a bench answer ready for the matchup man they check in.`);
  }
  if (facts.topPts.theirs >= 30 && pct(mine.crossMatchPoss, theirs.poss) < 15) {
    suggest("answerTopScorer", { topOppPts: facts.topPts.theirs, crossMatchPoss: mine.crossMatchPoss, oppPoss: theirs.poss },
      `对方最高得分 ${facts.topPts.theirs} 分，而错位主防只覆盖对方 ${pct(mine.crossMatchPoss, theirs.poss)}% 的进攻回合：下一场可更早准备错位主防或包夹方案。`,
      `Their top scorer had ${facts.topPts.theirs} points while a cross-match covered only ${pct(mine.crossMatchPoss, theirs.poss)}% of their possessions: next game, prepare the cross-match or double-team plan earlier.`);
  }
  if (mine.planTacticSuppressed >= 2) {
    suggest("pacingHeld", { planTacticSuppressed: mine.planTacticSuppressed },
      `调整纪律拦下了 ${mine.planTacticSuppressed} 次体系切换：若想更早换体系，下一场可手动下令，手动指令不受冷却限制。`,
      `Pacing discipline held back ${mine.planTacticSuppressed} system switches: to change system earlier next game, call it manually — a manual order is not bound by the cooldown.`);
  }
  if (mine.crossMatchChanges >= 6) {
    suggest("crossChurn", { crossMatchChanges: mine.crossMatchChanges },
      `错位主防集合调整了 ${mine.crossMatchChanges} 次：下一场可赛前先定一个主对位，减少局内来回更换。`,
      `The cross-match set changed ${mine.crossMatchChanges} times: next game, settle the primary matchup before tip-off to cut the in-game churn.`);
  }
  if (!suggestions.length && recorded > 0 && mine.poss >= 40) {
    line("noSuggestion", { recorded },
      "记录到的调整没有触发具体的下一场建议：计数都在常规范围内。",
      "Nothing in the recorded adjustments triggers a specific next-game suggestion: every count sits in its usual range.");
  }

  return { lines, suggestions, thin, recorded };
}
