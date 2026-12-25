// B160 C5a: talk to the coach, ask for more minutes. The coach answers from real facts (trust, his last games against what his tier
// expects, the weeks he trained, the man ahead of him at his position), never from a dice roll, so every answer can be explained:
//   grant   the last games were clearly good  -> the next ASK_BOOST_GAMES games one tier up (the C4a mechanism: a chance, judged at his
//           real tier, not a promotion; trust keeps or loses it)
//   tryout  mixed games, or he trains but has no games to judge -> the coach arranges this week's tryout (C4a) without the DNP streak
//   refuse  clearly worse than his tier expects (and when a clearly stronger man stands ahead of him, that is said), trust too low, or
//           nothing to judge -> why, and what to do. A man ahead on paper never closes the tryout: nearly every bench hero has one.
//   wait    asked recently / a chance is still running / this week's tryout is taken     top: already a starter (C5b)
// An ask costs a cooldown whatever the answer; talking is free and says what the answer would be. No trust is ever handed out here.
import { rivalsFor } from "./competition.js";
import { rosterRows } from "./rosters.js";
import { overall } from "../data/players.js";
import { MIN_JUDGED_MINUTES, ROLE_LABEL, expectedGameScore, roleForTrust, trainingTrust } from "./trust.js";
import { askBoostLeft, chanceLeftOf } from "./tryoutRules.js";
import { reviewCooldown, reviewLeft } from "./review.js";

export const ASK_COOLDOWN_GAMES = 6;
export const ASK_BOOST_GAMES = 2;
export const RECENT_GAMES = 5;
export const JUDGED_NEEDED = 3;
// Game Score against what his tier expects. Up: a run this far above it earns a chance. Down: this far under it is "clearly worse".
// They are two numbers on purpose: measured over 32 rookies, the mean sits at or under the expectation at every tier (median -1.1 to 0.0)
// and the 90th percentile is +0.4 to +1.8, so +2 up was reached in 4% of weekly checks (13 of 32 heroes ever; 5 grants in 304 checks) while -2 down
// is where the real "poor" starts. +1 up: 9% of checks, 18 of 32 heroes, about 1.6 weeks a season.
export const GRANT_MARGIN = 1;
export const POOR_MARGIN = 2;
export const TRAINED_WEEKS_NEEDED = 2;
export const TRAINING_WINDOW_GAMES = 16; // four weeks
export const RIVAL_GAP = 10; // OVR points: "clearly stronger", and only ever a reason while he is also playing below his tier

const L = (zh, en, lang) => (lang === "en" ? en : zh);
const round1 = (v) => Math.round(v * 10) / 10;

export { askBoostLeft }; // the chance an ask granted that is still to be played (0 when none); it lives with the tryout's so both can be read without a cycle

/** Everything the coach looks at, from the run (and the man ahead of him at his position, when known). */
export function askFacts(reborn, { rival = null, heroOvr = null, year = null, week = null } = {}) {
  const log = reborn.player.seasonLog || [];
  const trust = reborn.player.coachTrust;
  const role = roleForTrust(trust);
  const judged = log.slice(-RECENT_GAMES).filter((g) => (g.min ?? 0) >= MIN_JUDGED_MINUTES && Number.isFinite(g.gs));
  const ask = reborn.player.ask;
  const since = ask && Number.isFinite(ask.atLog) ? log.length - ask.atLog : Infinity;
  const used = reborn.player.tryout;
  return {
    trust, role, expected: expectedGameScore(role), judged: judged.length,
    meanGs: judged.length ? round1(judged.reduce((s, g) => s + g.gs, 0) / judged.length) : null,
    trainedWeeks: log.slice(-TRAINING_WINDOW_GAMES).filter((g) => g.trained).length,
    rivalName: rival?.name || null, rivalGap: rival && Number.isFinite(heroOvr) ? rival.ovr - heroOvr : null,
    cooldownLeft: Math.max(0, ASK_COOLDOWN_GAMES - since),
    chanceLeft: chanceLeftOf(reborn),
    reviewLeft: reviewLeft(reborn), reviewCooldown: reviewCooldown(reborn), // C5b: a start review running / just closed
    tryoutUsed: !!(used && used.year === year && used.week === week),
  };
}

/** The coach's answer to an ask made now: { verdict, reason }. Pure; asking applies it (applyAsk), talking only reads it. */
export function assessAsk(f) {
  if (f.role === "starter") return { verdict: "top", reason: "starter" };
  if (f.reviewLeft > 0) return { verdict: "wait", reason: "review" }; // a review is judged on what he does at his own tier: no lifts on top
  if (f.cooldownLeft > 0) return { verdict: "wait", reason: "cooldown" };
  if (f.chanceLeft > 0) return { verdict: "wait", reason: "chance" };
  const tryout = (reason) => (f.tryoutUsed ? { verdict: "wait", reason: "tryout-used" } : { verdict: "tryout", reason });
  const rivalAhead = f.rivalGap != null && f.rivalGap >= RIVAL_GAP;
  if (f.judged >= JUDGED_NEEDED) {
    if (f.meanGs >= f.expected + GRANT_MARGIN) return { verdict: "grant", reason: "excellent" };
    if (f.meanGs < f.expected - POOR_MARGIN) return { verdict: "refuse", reason: rivalAhead ? "rival" : "poor" };
    return tryout("unstable"); // mixed games: he proves it himself, whoever stands ahead of him on paper
  }
  if (f.trainedWeeks >= TRAINED_WEEKS_NEEDED) return tryout("trained");
  return { verdict: "refuse", reason: f.role === "dnp" ? "low-trust" : "no-evidence" };
}

/** Ask now: the answer, and (for everything but wait/top) the cooldown and what the answer grants. Returns { reborn, result }; input untouched. */
export function applyAsk(reborn, { year, week, facts }) {
  const result = assessAsk(facts);
  if (result.verdict === "wait" || result.verdict === "top") return { reborn, result };
  const next = structuredClone(reborn);
  next.player.ask = {
    atLog: (reborn.player.seasonLog || []).length, year, week, verdict: result.verdict, reason: result.reason,
    boostLeft: result.verdict === "grant" ? ASK_BOOST_GAMES : 0,
    tryoutWeek: result.verdict === "tryout" ? { year, week } : null,
    facts: { ...facts, cooldownLeft: undefined, chanceLeft: undefined, reviewLeft: undefined, reviewCooldown: undefined },
  };
  return { reborn: next, result };
}

/** The facts for the run on the home screen: his card, his team's rows (the man ahead of him) and the week. */
export function askContext(reborn, { rows, year, week, card }) {
  const rival = rivalsFor(rosterRows(rows, reborn.player.teamId, year), { id: card.id, pos: card.pos })[0] || null;
  return askFacts(reborn, { rival, heroOvr: Math.round(overall(card)), year, week });
}

/** The coach's words. `talk`: what he would say if asked now (nothing happens); otherwise his answer; `bare`: the words without that lead. Every number is one he really used. */
export function describeAsk({ reason }, f, lang = "zh", { talk = false, bare = false } = {}) {
  const tier = Object.hasOwn(ROLE_LABEL, f.role) ? ROLE_LABEL[f.role] : ROLE_LABEL.bench; // B362: prototype keys are not tiers
  const lead = bare ? "" : talk ? L("如果你现在去问：", "If you asked now: ", lang) : L("教练的答复：", "The coach's answer: ", lang);
  const g = f.meanGs;
  const say = {
    excellent: L(`最近 ${f.judged} 场平均表现 ${g}，高于「${tier.zh}」的预期 ${f.expected}。接下来 ${ASK_BOOST_GAMES} 场给你提升一档的机会。这是机会，不是升职：能不能留下，还是看信任。`,
      `Your last ${f.judged} games averaged ${g}, above the ${f.expected} the "${tier.en}" tier is expected to give. Your next ${ASK_BOOST_GAMES} games are one tier up. It is a chance, not a promotion: trust decides whether you keep it.`, lang),
    unstable: L(`最近 ${f.judged} 场平均表现 ${g}（「${tier.zh}」的预期是 ${f.expected}），不稳定。本周安排一场试训，你在里面证明自己。`,
      `Your last ${f.judged} games averaged ${g} (the "${tier.en}" tier is expected to give ${f.expected}): not steady enough. A tryout is arranged this week; show it there.`, lang),
    trained: L(`比赛里能评价你的不到 ${JUDGED_NEEDED} 场，但你近四周训练了 ${f.trainedWeeks} 周。本周安排一场试训，让教练看到你。`,
      `Fewer than ${JUDGED_NEEDED} of your games gave the coach something to judge, but you trained ${f.trainedWeeks} of the last four weeks. A tryout is arranged this week so he can see you.`, lang),
    rival: L(`${f.rivalName || "你位置上的人"}比你高 ${f.rivalGap} OVR，而你最近 ${f.judged} 场平均 ${g}，低于预期 ${f.expected}。这次不给机会。用表现追上去，数据好了再来问。`,
      `${f.rivalName || "The man at your position"} is ${f.rivalGap} OVR above you and your last ${f.judged} games averaged ${g}, under the expected ${f.expected}. Not this time. Close the gap with production and ask again.`, lang),
    poor: L(`最近 ${f.judged} 场平均表现 ${g}，比「${tier.zh}」的预期 ${f.expected} 低了不少。先把场上的事做好（控制失误、打好你的角色），再来要机会。`,
      `Your last ${f.judged} games averaged ${g}, well under the ${f.expected} the "${tier.en}" tier is expected to give. Take care of the ball and play your role first, then ask.`, lang),
    "low-trust": L(`你现在的信任只有 ${f.trust}，教练还不会给你机会。先做好每周训练（信任 +${trainingTrust("dnp")}）和每周试训。`,
      `Your trust is only ${f.trust}; the coach will not hand out chances yet. Weekly training (trust +${trainingTrust("dnp")}) and the weekly tryout come first.`, lang),
    "no-evidence": L(`最近 ${RECENT_GAMES} 场里${f.judged ? `能评价你的只有 ${f.judged} 场` : "没有一场能让他评价你"}，训练也只有 ${f.trainedWeeks} 周（要 ${TRAINED_WEEKS_NEEDED} 周）。他手里没有东西可看：坚持每周训练，把拿到的分钟打好。`,
      `${f.judged ? `Only ${f.judged} of` : "None of"} your last ${RECENT_GAMES} games gave him something to judge and you trained ${f.trainedWeeks} week${f.trainedWeeks === 1 ? "" : "s"} (${TRAINED_WEEKS_NEEDED} needed). He has nothing to look at: train every week and use the minutes you get.`, lang),
    cooldown: L(`你刚问过，再打 ${f.cooldownLeft} 场之后才能再问。`, `You asked recently; ask again after ${f.cooldownLeft} more game${f.cooldownLeft === 1 ? "" : "s"}.`, lang),
    review: L(`一场首发考核正在进行（还剩 ${f.reviewLeft} 场），先把它打完。`, `A start review is running (${f.reviewLeft} game${f.reviewLeft === 1 ? "" : "s"} left). Finish it first.`, lang),
    chance: L(`已经有一个机会在路上（还有 ${f.chanceLeft} 场提升一档），先把它打好。`, `A chance is already on its way (${f.chanceLeft} more game${f.chanceLeft === 1 ? "" : "s"} one tier up). Use it first.`, lang),
    "tryout-used": L("本周的试训已经参加过了，下周再说。", "You have already taken this week's tryout; next week.", lang),
    starter: L("你已经是首发了。想争取的是别的（比如让首发更稳）。", "You already start. What is left to win is something else, such as holding the start.", lang),
  };
  return `${lead}${say[reason] || ""}`;
}
