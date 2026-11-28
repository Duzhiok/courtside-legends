/**
 * Critical Moments — the last-possession decision inside a normal live game (2026-11-26 product direction:
 * the standalone Clutch Challenge becomes a mechanism of every game, not a separate mode).
 *
 * Two families, plugged into the match-event engine (js/engine/matchEvents.js) so they share its state,
 * save field, single pending slot and auto-resolve rules:
 *   clutchOffense  — your ball, Q4 or overtime, <= 24 s left, score within 3
 *   clutchDefense  — their ball, same window
 *
 * The player names a CORE (any healthy player on the floor) and a PLAN, never an outcome. Each `plan@player` maps to
 * existing GameSim calls. Offense:
 *   three / attack -> submitDecision({kind:"clutch_shooter", actionHint})   (M2b-1 decision contract; he is made to shoot)
 *   iso / pnr      -> setOffenseFocus(core, {action:"iso"|"pnr"})            (he starts it, the engine runs its own iso / pick-and-roll)
 *   read           -> setOffenseFocus(core)                                  (he starts it, the players pick the play)
 *   slow           -> setOffenseFocus(core) + setFocusPlay("slow_pace")
 * Defense: deny / double / bump -> setDefenseScheme("focus" | "double" | "bump", target); keep -> nothing.
 * `ignore` is the default and does nothing, so auto-resolve and fast sim never change a game.
 * Moves GameSim cannot play out as a single possession (a designed pick-and-roll, a deliberate foul when
 * leading) are deliberately not offered.
 *
 * Pure. `ctx.ratings` (id -> {three, paint, scoring}) comes from the live roster because the public
 * snapshot does not carry the three/paint ratings; without it the picks fall back to `scoring`.
 */
export const CRITICAL_TUNING = Object.freeze({
  /** One possession: the final shot clock of the game, not two-minute strategy (that is the takeover window). */
  clockMax: 24,
  margin: 3,
  /** Hard cap per game (each possession inside the window can ask once; a crazy back-and-forth ends here). */
  maxPerGame: 6,
});

export const CRITICAL_FAMILIES = Object.freeze(["clutchOffense", "clutchDefense"]);

const pair = (zh, en) => ({ zh, en });
const sideOf = (snap) => (snap?.youSide === "away" ? "away" : "home");
const otherSide = (side) => (side === "home" ? "away" : "home");
const healthy = (p) => !(p?.injuredGames > 0);

/** True inside the crunch window, whoever has the ball (regular events stay quiet here). */
export function inCrunchWindow(snap, tuning = CRITICAL_TUNING) {
  if (!snap) return false;
  const q = Number(snap.quarter) || 0;
  const clock = Number(snap.clock);
  if (q < 4 || !(clock > 0) || clock > tuning.clockMax) return false;
  const mine = snap.score?.[sideOf(snap)] ?? 0;
  const theirs = snap.score?.[otherSide(sideOf(snap))] ?? 0;
  return Math.abs(mine - theirs) <= tuning.margin;
}

/** 0 = tied, >0 = you lead by that much, <0 = you trail. */
export const margin = (snap) => (snap?.score?.[sideOf(snap)] ?? 0) - (snap?.score?.[otherSide(sideOf(snap))] ?? 0);

/**
 * At most one candidate: offense when the next possession is yours, defense otherwise. Managed (auto)
 * offense / defense means "the coach AI handles it": no question on that end.
 */
export function criticalCandidates(snap, { boundary = 0, tuning = CRITICAL_TUNING } = {}) {
  if (!inCrunchWindow(snap, tuning)) return [];
  const yours = sideOf(snap);
  const offense = snap.possession === yours;
  if (offense ? snap.autoOffense : snap.autoDefense) return [];
  const team = snap[offense ? yours : otherSide(yours)];
  const floor = (team?.onCourt || []).filter(healthy);
  if (!floor.length) return [];
  const family = offense ? "clutchOffense" : "clutchDefense";
  return [{ family, id: `${family}:b${boundary}`, critical: true, floor }];
}

const rate = (ctx, p, key) => Number(ctx?.ratings?.[p.id]?.[key] ?? (key === "scoring" ? p.scoring : NaN)) || 0;
const best = (players, score) => [...players].sort((a, b) => score(b) - score(a) || String(a.id).localeCompare(String(b.id)));
const shooterScore = (ctx) => (p) => (ctx?.ratings?.[p.id] ? 0.7 * rate(ctx, p, "three") + 0.3 * rate(ctx, p, "scoring") : rate(ctx, p, "scoring"));

function situationLine(snap) {
  const m = margin(snap);
  const sec = Math.ceil(Number(snap.clock) || 0);
  const when = pair(`还剩 ${sec} 秒`, `${sec}s left`);
  if (m === 0) return pair(`平局，${when.zh}`, `Tied, ${when.en}`);
  return m > 0 ? pair(`领先 ${m} 分，${when.zh}`, `Up ${m}, ${when.en}`) : pair(`落后 ${-m} 分，${when.zh}`, `Down ${-m}, ${when.en}`);
}

/** The id a composed choice travels under: `<plan>@<player id>` (the UI builds it with this too). */
export const composeChoiceId = (planId, playerId) => `${planId}@${playerId}`;

const ATTRS = [["scoring", "单打", "ISO"], ["three", "三分", "3PT"], ["paint", "内线", "Inside"]];
/** "Jordan SG · ISO 99": the player's strongest of the three ways to score, from the live ratings. */
function coreChip(p, ctx) {
  const have = !!ctx?.ratings?.[p.id];
  const [key, zh, en] = (have ? ATTRS : ATTRS.slice(0, 1)).reduce((a, b) => (rate(ctx, p, b[0]) > rate(ctx, a[0]) ? b : a));
  const v = Math.round(rate(ctx, p, key));
  return { id: p.id, name: p.name, pos: p.pos || p.playPos || "", tag: pair(`${zh} ${v}`, `${en} ${v}`) };
}

/** Every legal on-court player x every plan: one effect list per combination, so the card just sends `plan@player`. */
function composed({ cores, plans, effectOf }) {
  const effects = {};
  for (const plan of plans) for (const core of cores) effects[composeChoiceId(plan.id, core.id)] = effectOf(plan.id, core);
  return effects;
}

function buildOffense(c, snap, ctx) {
  const m = margin(snap);
  const ranked = best(c.floor, shooterScore(ctx));
  const sit = situationLine(snap);
  const plans = [
    { id: "iso", label: pair("拉开单打", "Clear-out iso"), hint: pair("清空一侧，让他单打最弱的防守人", "Clear a side and let him attack the weakest defender") },
    { id: "three", label: pair("外线三分", "Perimeter three"),
      hint: m === -3 ? pair("唯一能直接追平的出手", "The only shot that ties it") : m < 0 ? pair("命中直接反超", "A make wins it") : pair("把握大于风险时才投", "Only when the look is worth it") },
    { id: "pnr", label: pair("挡拆进攻", "Pick-and-roll"), hint: pair("他持球叫掩护：杀筐、中投或分球，由防守反应决定", "He calls the screen: finish, pull up or kick out — the defense decides") },
    { id: "attack", label: pair("冲击篮筐", "Attack the rim"),
      hint: m === -3 ? pair("两分追不平，只能争取打成 2+1", "A two can't tie it — only an and-one") : m === -2 ? pair("命中追平，进入加时", "A make ties it and forces overtime") : pair("篮下命中率更高，也更容易造犯规", "Higher-percentage look, more fouls drawn") },
    { id: "read", label: pair("阅读防守，自由处理", "Read the defense"), hint: pair("他持球发起，打法由场上球员自己判断", "He starts it; the players pick the play") },
    ...(m > 0 ? [{ id: "slow", label: pair("消耗时间", "Run the clock"), hint: pair("他持球，咬死进攻时间，少给对手机会", "He holds it, burn the shot clock, leave them less time") }] : []),
  ];
  const cores = ranked.map((p) => coreChip(p, ctx));
  const shot = (p, actionHint) => [{ kind: "submitDecision", shooterId: p.id, actionHint }];
  const lead = (p, action) => [{ kind: "setOffenseFocus", playerId: p.id, call: true, ...(action ? { action } : {}) }];
  const effects = composed({
    cores, plans,
    effectOf: (plan, core) => {
      if (plan === "three" || plan === "attack") return shot(core, plan);
      if (plan === "slow") return [...lead(core), { kind: "setFocusPlay", focusId: "slow_pace" }];
      return lead(core, plan === "iso" || plan === "pnr" ? plan : null);
    },
  });
  effects.ignore = [];
  return {
    title: pair("关键时刻 · 最后一攻", "Critical moment · last possession"),
    body: pair(`${sit.zh}，球权在你。指定进攻核心并选战术，实际出手和结果由比赛模拟决定。`, `${sit.en}, your ball. Name the core and the play — who takes the shot and the result are up to the game.`),
    player: ranked[0],
    choices: [{ id: "ignore", label: pair("交给球员自行处理", "Let them play"), hint: pair("按现有战术打", "Run the current system") }],
    composer: {
      coreLabel: pair("指定进攻核心", "Offensive core"), planLabel: pair("选择战术", "Play"),
      goLabel: pair("执行最后一攻", "Run the last play"),
      note: pair("选择核心不保证他一定出手，防守的反应会改变结果。", "Naming a core does not guarantee he shoots — the defense gets a say."),
      cores, plans, defaultCore: cores[0].id, defaultPlan: "read",
    },
    effects,
  };
}

function buildDefense(c, snap, ctx) {
  const m = margin(snap);
  // Up 3, they need a three: the most dangerous target is the best shooter. Otherwise whoever scores most.
  const ranked = best(c.floor, m === 3 ? shooterScore(ctx) : (p) => rate(ctx, p, "scoring"));
  const sit = situationLine(snap);
  const plans = [
    { id: "deny", label: pair("重点盯防核心", "Shadow the core"), hint: m === 3 ? pair("不给他三分出手空间", "Take away his three") : pair("让最危险的人很难接球", "Make their best scorer work to touch it") },
    { id: "double", label: pair("包夹持球人", "Double the ball"), hint: pair("逼他出球，但会放出空位", "Force the ball out — someone else gets open") },
    { id: "bump", label: pair("顶防低位", "Deny the post"), hint: pair("顶住他的下盘，对低位要球的壮硕内线最有用", "Bump him off the block — best against a post scorer") },
    { id: "keep", label: pair("保持原防守", "Keep the defense"), hint: pair("不临时改变阵型，避免失位", "No new look, nobody out of position") },
  ];
  const cores = ranked.map((p) => coreChip(p, ctx));
  const effects = composed({
    cores, plans,
    effectOf: (plan, core) => (plan === "keep" ? [] : [{ kind: "setDefenseScheme", scheme: plan === "deny" ? "focus" : plan, targetId: core.id }]),
  });
  effects.ignore = [];
  return {
    title: pair("关键时刻 · 最后一防", "Critical moment · final defense"),
    body: pair(`${sit.zh}，对手持球。选择防守对象和策略，结果由比赛模拟决定。`, `${sit.en}, their ball. Pick the target and the scheme — the game decides the result.`),
    player: ranked[0],
    choices: [{ id: "ignore", label: pair("正常防守", "Play straight up"), hint: pair("保持现有防守", "Keep the current defense") }],
    composer: {
      coreLabel: pair("防守对象", "Defensive target"), planLabel: pair("防守策略", "Scheme"),
      goLabel: pair("执行最后一防", "Run the last stop"),
      note: pair("防守策略只改变对位和协防，不保证防住。", "A scheme changes matchups and help, it does not guarantee a stop."),
      cores, plans, defaultCore: cores[0].id, defaultPlan: "keep",
    },
    effects,
  };
}

/** Build one family's decision body (title/body/choices/effects/player); matchEvents.js wraps it. */
export function buildCritical(candidate, snap, ctx = null) {
  return candidate.family === "clutchOffense" ? buildOffense(candidate, snap, ctx) : buildDefense(candidate, snap, ctx);
}

/** Ratings the snapshot leaves out, read from the live sim's on-court players (read only). */
export function ratingsFromSim(sim) {
  const out = {};
  for (const team of [sim?.home, sim?.away]) {
    for (const p of team?.onCourt || []) out[p.id] = { three: Number(p.three) || 0, paint: Number(p.paint) || 0, scoring: Number(p.scoring) || 0 };
  }
  return out;
}
