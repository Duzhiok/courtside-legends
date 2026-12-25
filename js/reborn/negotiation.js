// #9 contract negotiation, first playable slice (?exp=negotiate): in the offseason, haggle over an offer —
// or over staying — about the two things that exist to negotiate over (design: contract-negotiation-design.md,
// owner APPROVED WITH DECISIONS 2026-12-02, P1). The shape mirrors C5a ask.js (facts -> assess -> apply) and the
// ADR-011 two-round step rule: one tier up is one step, two tiers is two steps, at most two rounds per offer,
// each round re-checks eligibility, and no new dice anywhere — the only randomness in the room is the team's
// `p`, already computed by C5c. A failed round keeps the base offer (Q4, NOT ADR-011's close-the-offer rule)
// and never spends the one-move offseason slot by itself (owner clarification 2026-12-02: only the signing
// spends it); the two-round cap is the anti-re-roll control. S0 priced the levers: a role ask is cheap (it
// buys minutes, not outcomes — end-of-season trust converges within a point either way) and a security ask
// is dear (it buys an outcome: 1 in 3 measured seasons ends in a cut regardless of start).
//
// The two levers (Q2): (1) starting role — a negotiated starting-trust floor, exactly the ladder's tier floor
// (50 rotation / 75 starter) and nothing else (Q9: a chance, not a promotion — the ladder still rules
// afterwards, like an ask.js grant); (2) contract security — a negotiated cut line for next season (cut only
// below 20, not 30). No money, no years, no agent entity in v1 (Q6/Q7). No mid-season negotiation (Q1).
import { overall } from "../data/players.js";
import { seasonSummary } from "./contract.js";
import { rosterRows } from "./rosters.js";
import { carriedTrust, interestOf, skillOf, teamFacts, tradeBlocker } from "./teamchange.js";
import { offerCandidates, seasonPerformance } from "./teamOffers.js";
import { ROLE_LABEL, expectedGameScore, nextTier, roleForTrust, roleRank, tierFloor, MIN_JUDGED_MINUTES } from "./trust.js";
import { tryoutType } from "./tryoutRules.js";

/** ADR-011: one tier up is one step, and at most two rounds per offer. */
export const NEGOTIATION_STEP = 1;
export const NEGOTIATION_CAP = 2;
/** Role asks are cheap (S0): the team's `p` clears the C5c "fair" line, the same floor #10 uses for an offer. */
export const NEGOTIATION_P_ROLE = 0.4;
/** Security asks are dear (S0: they buy an outcome): the team's `p` clears the "good" line. */
export const NEGOTIATION_P_SECURITY = 0.65;
/** A granted security ask: cut only below 20 next season, not 30. */
export const NEGOTIATION_CUT_LINE = 20;
/** Season proof, the same line #10 uses: ten games is a season's proof, not a hot week. */
export const NEGOTIATION_MIN_GAMES = 10;
export const NEGOTIATION_MIN_PRODUCTION = 6;
/**
 * Evidence for a role ask, ask.js-style: his judged games over the season just played clear the asked tier's
 * expectation, within one Game Score point below it (he played at that level). Unlike ask.js's last-five-games
 * window, a negotiation judges the whole season — the contract is the season's verdict, not the week's.
 */
export const NEGOTIATION_GS_MARGIN = 1;

const round1 = (v) => Math.round(v * 10) / 10;
const L = (zh, en, lang) => (lang === "en" ? en : zh);
/** His rating at his kind, the number the fit line quotes (the same `skillOf` C5c and #10 read). */
const skillOfType = (type, card) => Math.round(skillOf(type, card));

/**
 * Why he cannot negotiate now: the one-move offseason slot is spent — a trade was requested, an offer
 * accepted, or a negotiation struck. Trying to negotiate never spends it; only the signing does.
 */
export function negotiationBlocker(reborn, { year }) {
  if (tradeBlocker(reborn, { year })) return "used";
  if (reborn?.player?.teamOffer?.year === Number(year)) return "used";
  const neg = reborn?.player?.negotiation;
  if (neg?.outcome === "struck" && neg.year === Number(year)) return "used";
  return null;
}

/** A negotiation already struck this offseason (a re-sign has no transfer to read, so the record is the lock). */
export const struckNegotiation = (reborn, { year }) => {
  const neg = reborn?.player?.negotiation;
  return !!(neg?.outcome === "struck" && neg.year === Number(year));
};

/**
 * Everything the team looks at, from the run: their `p` for him, his season evidence, the tier asked, and
 * where the negotiation with them stands. `to` is the team negotiated with — his own team for a re-sign,
 * an offering team for an offer. The baseline is where he would start without negotiating: his trust now
 * when staying, the carried trust when moving.
 */
export function negotiationFacts(reborn, { players, year, card, to, ask }) {
  const y = Number(year);
  const trust = reborn.player.coachTrust;
  const staying = to === reborn.player.teamId;
  const baselineTrust = staying ? trust : carriedTrust(trust);
  const baselineRole = roleForTrust(baselineTrust);
  const type = tryoutType(card);
  const heroSkill = skillOfType(type, card);
  const heroOvr = overall(card);
  const freeAgent = reborn?.player?.freeAgency?.status === "tryout";
  const facts = teamFacts(rosterRows(players, to, y + 1), card, type);
  const p = facts ? interestOf(heroOvr, facts, { freeAgent }) : null;
  const summary = seasonSummary(reborn, y);
  const perf = seasonPerformance(reborn, y);
  // Judged games of the season just played: real minutes and a Game Score to judge (sitting is not evidence).
  const judgedLog = (reborn?.player?.seasonLog || []).filter((g) => g.year === y && !g.po && (g.min ?? 0) >= MIN_JUDGED_MINUTES && Number.isFinite(g.gs));
  const judged = judgedLog.length;
  const meanGs = judged ? round1(judgedLog.reduce((s, g) => s + g.gs, 0) / judged) : null;
  const existing = reborn.player.negotiation;
  const same = existing && existing.year === y && existing.to === to;
  const roundsByTeam = same ? existing.roundsByTeam || {} : {};
  const roundsUsed = roundsByTeam[to] ?? (same ? existing.rounds ?? 0 : 0);
  // An interim grant belongs to the ask it was granted for; a different ask starts from the baseline again.
  const sameAsk = same && existing.ask?.kind === ask?.kind && (ask?.kind !== "role" || existing.ask?.tier === ask?.tier);
  const grantedTier = same && sameAsk && existing.outcome !== "struck" ? existing.grantedTier ?? null : null;
  const fromRole = grantedTier ?? baselineRole;
  const steps = ask?.kind === "role" && ask.tier ? Math.max(0, roleRank(ask.tier) - roleRank(fromRole)) : ask?.kind === "security" ? 1 : 0;
  const stepRole = ask?.kind === "role" && steps > 0 ? nextTier(tierFloor(fromRole))?.role ?? null : null;
  return {
    to, ask: ask ?? null, staying, trust, baselineTrust, baselineRole, fromRole, grantedTier,
    steps, nextTier: stepRole, type, heroSkill, heroOvr, p, facts, summary, perf, judged, meanGs,
    roundsUsed, slotUsed: negotiationBlocker(reborn, { year: y }) != null,
    contractStatus: reborn.player.contractStatus ?? null,
  };
}

/** The role-ask evidence for this round: a season's proof, and judged games at the next tier's level. */
function roleEvidenceOk(f) {
  return f.perf.played >= NEGOTIATION_MIN_GAMES
    && f.judged >= NEGOTIATION_MIN_GAMES
    && f.meanGs != null
    && f.nextTier
    && f.meanGs >= expectedGameScore(f.nextTier) - NEGOTIATION_GS_MARGIN;
}

/**
 * The team's answer to an ask made now: { verdict, reason?, ... }. Pure; asking applies it
 * (applyNegotiation), talking only reads it. No dice: the answer is the team's `p` plus his season
 * evidence, re-checked every round. A grant or a refusal spends a round; asking for what he already has,
 * for a tier two rounds cannot reach, or after the slot is spent costs no round — there is nothing to
 * negotiate there.
 */
export function assessNegotiation(f) {
  if (!f.ask) return { verdict: "refuse", reason: "no-ask" };
  if (f.slotUsed) return { verdict: "slot", reason: "used" };
  // A re-sign is only on the table when the team kept him (settleContract said resign / minimum).
  if (f.staying && f.contractStatus !== "resign" && f.contractStatus !== "minimum") return { verdict: "refuse", reason: "no-contract" };
  if (f.ask.kind === "role") {
    if (f.steps <= 0) return { verdict: "top", reason: "top" };
    if (f.steps > NEGOTIATION_CAP) return { verdict: "refuse", reason: "too-far" };
  }
  if (f.roundsUsed >= NEGOTIATION_CAP) return { verdict: "cap", reason: "cap" };
  if (f.p == null) return { verdict: "refuse", reason: "no-team" };
  if (f.ask.kind === "role") {
    if (f.p < NEGOTIATION_P_ROLE) return { verdict: "refuse", reason: "p" };
    if (!roleEvidenceOk(f)) return { verdict: "refuse", reason: "evidence" };
    return { verdict: "grant", reason: "eligible", tier: f.nextTier, done: f.steps === 1 };
  }
  if (f.p < NEGOTIATION_P_SECURITY) return { verdict: "refuse", reason: "p" };
  if (f.perf.played < NEGOTIATION_MIN_GAMES || f.perf.production < NEGOTIATION_MIN_PRODUCTION) return { verdict: "refuse", reason: "evidence" };
  return { verdict: "grant", reason: "eligible", cutLine: NEGOTIATION_CUT_LINE, done: true };
}

/**
 * Strike the deal: the record, and the move when the deal is on an offer. A deal on an offer is an
 * acceptance with better terms, so it writes the same records acceptOffer writes (`player.teamOffer`,
 * `player.transfer`, the `offer_accepted` timeline event — never a `trade` event, so it never settles a
 * "trade me" promise). A re-sign writes no transfer: he stays, and the rollover reads the record.
 */
function strikeDeal(next, { year, to, ask, p, negotiatedTrust, cutLine, grantedTier, rounds, roundsByTeam }) {
  const staying = to === next.player.teamId;
  next.player.negotiation = {
    year, to, ask: { kind: ask.kind, ...(ask.kind === "role" ? { tier: ask.tier } : {}) },
    rounds, roundsByTeam, outcome: "struck", grantedTier: grantedTier ?? null,
    ...(negotiatedTrust != null ? { negotiatedTrust } : {}),
    ...(cutLine != null ? { cutLine } : {}),
  };
  if (!staying) {
    const from = next.player.teamId;
    next.player.teamOffer = { year, to, p };
    next.player.transfer = { year, from, to, motive: "offer" };
    next.timeline = { ...(next.timeline || {}), events: [...(next.timeline?.events || []), { year, event: "offer_accepted", from, to, motive: "offer" }] };
  }
  return next;
}

/**
 * Ask now (action "ask"), or take the interim grant (action "take"): the answer, and the record it leaves.
 * Returns { reborn, result }; input untouched. A grant that completes the ask strikes the deal; a grant
 * one step short leaves the negotiation open at the interim tier (take it, or push one more round); a
 * refused round spends the round and nothing else — the base offer stands, the slot stays open.
 */
export function applyNegotiation(reborn, { players, year, card, to, ask, action = "ask" }) {
  const y = Number(year);
  if (action === "take") {
    const existing = reborn.player.negotiation;
    const same = existing && existing.year === y && existing.to === to && existing.outcome !== "struck";
    const sameAsk = same && existing.ask?.kind === ask?.kind && (ask?.kind !== "role" || existing.ask?.tier === ask?.tier);
    if (!same || !sameAsk || !existing.grantedTier) return { reborn, result: { verdict: "refuse", reason: "no-grant" } };
    const facts = negotiationFacts(reborn, { players, year: y, card, to, ask });
    if (facts.slotUsed) return { reborn, result: { verdict: "slot", reason: "used" } };
    const next = structuredClone(reborn);
    strikeDeal(next, {
      year: y, to, ask, p: facts.p, negotiatedTrust: tierFloor(existing.grantedTier),
      grantedTier: existing.grantedTier, rounds: existing.rounds ?? 0, roundsByTeam: existing.roundsByTeam || {},
    });
    return { reborn: next, result: { verdict: "grant", reason: "taken", tier: existing.grantedTier, done: true } };
  }
  const facts = negotiationFacts(reborn, { players, year: y, card, to, ask });
  const result = assessNegotiation(facts);
  // Only a grant or a real refusal spends a round: asking for what he already has, for a tier two
  // rounds cannot reach, with no contract to renegotiate, or with no team to read is not a round —
  // there is nothing to negotiate there, so nothing is recorded.
  const spendsRound = result.verdict === "grant"
    || (result.verdict === "refuse" && (result.reason === "p" || result.reason === "evidence"));
  if (!spendsRound) return { reborn, result };
  // A deal on an offer is only on the table when the team actually offered (the view only lists offering
  // teams; this is the backstop, the same check acceptOffer makes).
  if (result.verdict === "grant" && result.done && !facts.staying
    && !offerCandidates(reborn, { players, year: y, card }).some((t) => t.teamId === to)) {
    throw new Error(`${to} is not one of the teams that offered`);
  }
  const next = structuredClone(reborn);
  const existing = next.player.negotiation;
  const same = existing && existing.year === y && existing.to === to;
  const roundsByTeam = { ...(same ? existing.roundsByTeam || {} : {}) };
  const roundsUsed = (same ? roundsByTeam[to] ?? existing.rounds ?? 0 : 0) + 1;
  roundsByTeam[to] = roundsUsed;
  const sameAsk = same && existing.ask?.kind === ask.kind && (ask.kind !== "role" || existing.ask?.tier === ask.tier);
  const grantedTier = result.verdict === "grant"
    ? result.tier
    : sameAsk ? existing.grantedTier ?? null : null;
  if (result.verdict === "grant" && result.done) {
    strikeDeal(next, {
      year: y, to, ask, p: facts.p,
      negotiatedTrust: ask.kind === "role" ? tierFloor(result.tier) : undefined,
      cutLine: ask.kind === "security" ? result.cutLine : undefined,
      grantedTier, rounds: roundsUsed, roundsByTeam,
    });
    return { reborn: next, result };
  }
  next.player.negotiation = {
    year: y, to, ask: { kind: ask.kind, ...(ask.kind === "role" ? { tier: ask.tier } : {}) },
    rounds: roundsUsed, roundsByTeam,
    outcome: roundsUsed >= NEGOTIATION_CAP ? "closed" : "open",
    grantedTier: grantedTier ?? null,
  };
  return { reborn: next, result };
}

/** The team's words. `talk`: what they would say if asked now (nothing happens); otherwise their answer; `bare`: the words without that lead. */
export function describeNegotiation(result, f, lang = "zh", { talk = false, bare = false } = {}) {
  const tierName = (tier) => (Object.hasOwn(ROLE_LABEL, tier) ? ROLE_LABEL[tier] : ROLE_LABEL.bench)[lang === "en" ? "en" : "zh"]; // B362: own-key only
  const lead = bare ? "" : talk ? L("如果你现在去问：", "If you asked now: ", lang) : L("对方的答复：", "Their answer: ", lang);
  const target = f.ask?.kind === "role" && f.ask.tier ? tierName(f.ask.tier) : null;
  const say = {
    eligible: f.ask?.kind === "security"
      ? (result.done
        ? L(`他们愿意把下赛季的被裁线降到信任 ${NEGOTIATION_CUT_LINE}——不到 ${NEGOTIATION_CUT_LINE} 才被裁。`, `They would cut you next season only below trust ${NEGOTIATION_CUT_LINE}.`, lang)
        : "")
      : (result.done
        ? L(`他们愿意让你下赛季从「${tierName(result.tier)}」（信任 ${tierFloor(result.tier)}）起步。问就是一轮，谈成就是签约。`, `They would start you next season at "${tierName(result.tier)}" (trust ${tierFloor(result.tier)}). Asking spends a round; a yes signs the deal.`, lang)
        : L(`他们愿意先让你上到「${tierName(result.tier)}」（信任 ${tierFloor(result.tier)}），再谈一轮才能到「${target}」。`, `They would meet you at "${tierName(result.tier)}" (trust ${tierFloor(result.tier)}) this round — one more round to reach "${target}".`, lang)),
    taken: L(`谈成了：下赛季你从「${tierName(result.tier)}」（信任 ${tierFloor(result.tier)}）起步——这是机会，不是升职，打得不好还是会掉下来。`, `Done: next season you start at "${tierName(result.tier)}" (trust ${tierFloor(result.tier)}) — a chance, not a promotion: play badly and you still fall.`, lang),
    p: L(`他们对你的兴趣只有 ${f.p ?? "—"}（谈这个要 ${f.ask?.kind === "security" ? NEGOTIATION_P_SECURITY : NEGOTIATION_P_ROLE} 才够），不会为这件事让步。先打出表现。`, `Their interest in you is only ${f.p ?? "—"} (they need ${f.ask?.kind === "security" ? NEGOTIATION_P_SECURITY : NEGOTIATION_P_ROLE} to talk). Prove it on court first.`, lang),
    evidence: f.ask?.kind === "security"
      ? L(`你这个赛季出战 ${f.perf.played} 场、场均得分+篮板+助攻 ${Math.round(f.perf.production * 10) / 10}（要 ${NEGOTIATION_MIN_GAMES} 场、${NEGOTIATION_MIN_PRODUCTION}），还不够让他们给你保障。`, `You played ${f.perf.played} games at ${Math.round(f.perf.production * 10) / 10} points + rebounds + assists a game (${NEGOTIATION_MIN_GAMES} games and ${NEGOTIATION_MIN_PRODUCTION} needed) — not enough for them to guarantee you.`, lang)
      : L(`你这个赛季能评价的比赛平均表现 ${f.meanGs ?? "—"}，还够不上「${tierName(f.nextTier)}」的预期 ${f.nextTier ? expectedGameScore(f.nextTier) : "—"}。先把那个档位的表现打出来。`, `Your judged games this season averaged ${f.meanGs ?? "—"}, short of the ${f.nextTier ? expectedGameScore(f.nextTier) : "—"} a "${tierName(f.nextTier)}" is expected to give. Play at that level first.`, lang),
    "too-far": L(`「${target}」离你现在的位置有 ${f.steps} 档，一个休赛期谈不下来。先谈一档。`, `"${target}" is ${f.steps} tiers above where you would start — no team agrees to that in one offseason. Ask one tier at a time.`, lang),
    "no-contract": L("他们已经裁了你——没有合同可谈。去谈那些给你报价的球队。", "They cut you — there is no contract to renegotiate. Talk to the teams that offered.", lang),
    "no-team": L("这支球队下赛季的名册数据里找不到可谈的位置。", "No position to talk about can be read from this team's next-season roster.", lang),
    "no-grant": L("他们还没有让到任何一档——没什么可签的。", "They have not met you at any tier yet — there is nothing to sign.", lang),
    cap: L(`你跟他们已经谈了 ${NEGOTIATION_CAP} 轮——这个休赛期没轮次了，原报价还在。`, `You have used your ${NEGOTIATION_CAP} rounds with them — no rounds left this offseason, and the base offer still stands.`, lang),
    top: L(`你已经是「${tierName(f.ask?.tier)}」了，没什么可谈的。`, `You already start as a "${tierName(f.ask?.tier)}" — nothing to ask for.`, lang),
    used: L("这个休赛期你已经动过了——谈判、接受报价、申请交易共用一次机会。", "You already made your move this offseason — negotiating, accepting an offer and asking for a trade share one slot.", lang),
  };
  // A granted ask, as an answer rather than a preview: the deal (or the interim step) in plain words.
  if (!talk && result.verdict === "grant" && result.reason === "eligible") {
    if (f.ask?.kind === "security") {
      return `${lead}${L(`谈成了。下赛季信任不到 ${NEGOTIATION_CUT_LINE} 不会被裁——但这只保你不被裁，不保你上场。`, `Done. Next season you will not be cut above trust ${NEGOTIATION_CUT_LINE} — but that only saves you from the cut, not from the bench.`, lang)}`;
    }
    if (result.done) {
      return `${lead}${L(`谈成了。下赛季你从「${tierName(result.tier)}」（信任 ${tierFloor(result.tier)}）起步——这是机会，不是升职，打得不好还是会掉下来。`, `Done. Next season you start at "${tierName(result.tier)}" (trust ${tierFloor(result.tier)}) — a chance, not a promotion: play badly and you still fall.`, lang)}`;
    }
    return `${lead}${L(`他们先让到「${tierName(result.tier)}」（信任 ${tierFloor(result.tier)}）。可以就这么签下来，或者再谈一轮要「${target}」（还剩 ${NEGOTIATION_CAP - f.roundsUsed - 1} 轮）。`, `They meet you at "${tierName(result.tier)}" (trust ${tierFloor(result.tier)}). Take it, or push one more round for "${target}" (${NEGOTIATION_CAP - f.roundsUsed - 1} round${NEGOTIATION_CAP - f.roundsUsed - 1 === 1 ? "" : "s"} left).`, lang)}`;
  }
  if (!talk && result.verdict === "refuse") {
    return `${lead}${say[result.reason] || ""}`;
  }
  return `${lead}${say[result.reason] || say.eligible || ""}`;
}
