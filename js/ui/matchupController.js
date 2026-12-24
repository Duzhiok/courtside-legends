/**
 * Season hub wiring for opponent scouting. Reads the season, previews plans, and -- only on "Apply plan" --
 * calls the injected `commit(team)` (which saves). Plan choice lives in this closure; nothing is stored until applied.
 */
import { liveTeam, nextUserGame, nextUserPlayoffGame } from "../engine/season.js";
import { assumedStarters, scoutOpponent } from "../myteam/opponentScouting.js";
import { counterStrategies } from "../myteam/counterStrategy.js";
import { applyCounterPlan, clearMatchupPlan } from "../myteam/applyPlan.js";
import { matchupPlanHtml } from "./matchupPlanView.js";
import { adaptivePreferences, analyzeLineupMatchups, planCrossMatch, planPnrCoverage, planTargetedRotation } from "../engine/adaptiveCoaching.js";
import { coverageOf } from "../engine/defenseCoverage.js";
import { coachStyleFor } from "../data/coachStyle.js";
import { AUTOPILOT_SWAPPABLE_GROUPS, neutralTacticChoice } from "../engine/tacticChoice.js";
import { lineupFit } from "../engine/chemistry.js";
import { coachTactics, TACTICS } from "../data/coaches.js";

function nextOpponentId(st) {
  const g = st.phase === "regular" ? nextUserGame(st)?.game : st.phase === "playoffs" ? nextUserPlayoffGame(st) : null;
  if (!g) return null;
  return g.homeId === st.userTeamId ? g.awayId : g.awayId === st.userTeamId ? g.homeId : null;
}

// Playoff series context for the panel: which game, the series score, home/away.
// Null in the regular season. The label key mirrors playoffSeriesLabel in app.js;
// the view renders it, so the controller stays free of UI strings.
function seriesContext(st) {
  if (st.phase !== "playoffs") return null;
  const info = nextUserPlayoffGame(st);
  if (!info) return null;
  const { series, gameIndex, homeId } = info;
  const youAreHigh = series.high?.id === st.userTeamId;
  const conf = series === st.playoffs?.finals ? "finals" : st.playoffs?.east?.series?.includes(series) ? "east" : st.playoffs?.west?.series?.includes(series) ? "west" : "playoffs";
  return {
    conf,
    round: series.round || 1,
    gameNumber: gameIndex + 1,
    myWins: youAreHigh ? series.winsHigh : series.winsLow,
    theirWins: youAreHigh ? series.winsLow : series.winsHigh,
    atHome: homeId === st.userTeamId,
  };
}

export function createMatchupController({ box, getLang, allow = () => true, commit }) {
  let selected = null;
  let applied = false;
  let cache = null; // keyed by opponent + saved five + tactic: re-picking a tab must not redo the 792-lineup search

  /** The cache key of what is on screen right now (null when there is no next opponent). Cheap: no analysis. */
  function keyOf(st) {
    const oppId = nextOpponentId(st);
    if (!oppId || !st.teams[oppId]) return null;
    const mine = liveTeam(st, st.userTeamId);
    const you = st.teams[st.userTeamId];
    const series = seriesContext(st);
    // The series state is part of the key: after a playoff game the opponent
    // and starters may be unchanged, but the game number and series score move.
    const seriesKey = series ? [series.gameNumber, series.myWins, series.theirWins].join(":") : "";
    return { oppId, mine, you, series, key: [oppId, (you.starterIds || []).join(), you.coach?.id, you.coach?.specialTactics?.[0], st.teams[oppId].coach?.id, mine.players.length, seriesKey].join("|") };
  }

  function compute(st) {
    const k = keyOf(st);
    if (!k) return null;
    if (cache?.key === k.key) return cache.value;
    const { oppId, mine, you, series } = k;
    const opp = liveTeam(st, oppId);
    const scout = scoutOpponent({ players: opp.players, starterIds: st.teams[oppId].starterIds, coach: opp.coach, name: opp.name });
    const strategy = scout && mine.coach
      ? counterStrategies({ coach: mine.coach, roster: mine.players.filter((p) => !(p.injuredGames > 0)), opponent: scout, currentIds: you.starterIds || [], currentTacticId: you.coach?.specialTactics?.[0] || null })
      : null;
    // AC1/AC2 read-out for the saved five vs their starters: the same pure analysis
    // GameSim runs when the coach controls offence. Display only here; applying a
    // counter-plan above still sets starters/system and nothing else.
    // Only the user's club has a saved five (My Team writes it at season start). CPU clubs never do -- the engine
    // picks their top five at tip-off -- and a Franchise user who never opened Lineups has none either. Without a
    // fallback every read-out below needed "both fives" and silently vanished in every real season, so use the same
    // five the engine would start (assumedStarters) whenever there is no complete saved one.
    const fiveOf = (players, ids) => {
      const saved = (ids || []).map((id) => players.find((p) => p.id === id)).filter(Boolean).slice(0, 5);
      return saved.length === 5 ? saved : assumedStarters(players);
    };
    // AC6: each coach's adaptive preferences from his 2.0 profile, so the
    // read-outs below are the plans the engine would actually run (our
    // usage/cross-match shaped by our coach, their opening system and style
    // by theirs). No profile = the neutral baseline.
    const myPrefs = adaptivePreferences(coachStyleFor(mine.coach));
    const oppPrefs = adaptivePreferences(coachStyleFor(opp.coach));
    const myFive = fiveOf(mine.players, you.starterIds);
    const oppFive = fiveOf(opp.players, st.teams[oppId].starterIds);
    const adaptive = myFive.length === 5 && oppFive.length === 5
      ? analyzeLineupMatchups(myFive, oppFive, { protectedIds: new Set(myFive.filter((p) => p.ordersManual).map((p) => p.id)), usageScale: myPrefs.usageScale }).rows
        .map((row) => ({
          ...row,
          attackerName: myFive.find((p) => p.id === row.attackerId)?.name || row.attackerId,
          defenderName: oppFive.find((p) => p.id === row.defenderId)?.name || row.defenderId,
        }))
      : [];
    // AC3 read-out: the cross-match our coach would plan with the saved five
    // defending their starters (same pure planner GameSim runs per possession).
    // Display only; it takes effect when defence is coach-run, never manual.
    const crossMatch = myFive.length === 5 && oppFive.length === 5
      ? planCrossMatch(oppFive, myFive, { crossPrefs: myPrefs.cross }).crossMatches.map((c) => ({
          ...c,
          attackerName: oppFive.find((p) => p.id === c.attackerId)?.name || c.attackerId,
          defenderName: myFive.find((p) => p.id === c.defenderId)?.name || c.defenderId,
          nominalDefenderName: myFive.find((p) => p.id === c.nominalDefenderId)?.name || c.nominalDefenderId,
          displacedAttackerName: oppFive.find((p) => p.id === c.displacedAttackerId)?.name || c.displacedAttackerId,
        }))
      : [];
    // AC4 read-out: the system their coach opens with against our saved five
    // — the same neutral-score choice GameSim.offensePlanFor makes at the
    // first dead ball, B34 included (a defence/stance signature is his call
    // and is never swapped away, so he simply stays in it).
    let oppOpening = null;
    if (myFive.length === 5 && oppFive.length === 5 && opp.coach) {
      const pool = new Set(coachTactics(opp.coach).map((t) => t.id));
      const current = opp.coach.specialTactics?.[0] || "balanced";
      const want = neutralTacticChoice({
        pool, coach: opp.coach, five: oppFive, oppFive: myFive, current,
        fitOf: (id) => lineupFit(oppFive, opp.coach, TACTICS[id] || TACTICS.balanced, {}),
        stayBonus: oppPrefs.tacticStayBonus,
      });
      const curGroup = TACTICS[current]?.group;
      oppOpening = { tacticId: want === current || (curGroup && AUTOPILOT_SWAPPABLE_GROUPS.has(curGroup)) ? want : current, signatureId: current };
    }
    // AC7 read-out: the PnR coverage their coach would choose against our
    // saved five (same pure planner GameSim runs per possession, his AC6
    // willingness included). A standing switch/drop system of his stands
    // instead of a chosen coverage, exactly as in the engine.
    let oppCoverage = null;
    if (myFive.length === 5 && oppFive.length === 5) {
      const planned = planPnrCoverage(myFive, oppFive, { prefs: oppPrefs });
      oppCoverage = {
        coverage: coverageOf(oppOpening?.tacticId) || planned.coverage,
        fromTactic: !!coverageOf(oppOpening?.tacticId),
        handlerName: myFive.find((p) => p.id === planned.handlerId)?.name || null,
        screenerName: myFive.find((p) => p.id === planned.screenerId)?.name || null,
      };
    }
    // AC8 read-out: the targeted substitution their coach would spend
    // against our saved five (same pure planner GameSim runs in-game, his
    // AC6 willingness included; a shooter answer only if our opening
    // system drops). Display only; in-game it waits for evidence and a
    // cooldown, and a manual rotation is never rewritten.
    let oppRotation = null;
    if (myFive.length === 5 && oppFive.length === 5) {
      const oppFiveIds = new Set(oppFive.map((p) => p.id));
      const oppBench = opp.players.filter((p) => !oppFiveIds.has(p.id) && !(p.injuredGames > 0));
      const planned = planTargetedRotation(oppFive, oppBench, myFive, {
        oppCoverage: coverageOf(mine.coach?.specialTactics?.[0]) === "drop" ? "drop" : null,
        prefs: oppPrefs,
      });
      if (planned) {
        const nameOf = (list, id) => list.find((p) => p.id === id)?.name || id;
        oppRotation = {
          kind: planned.kind, channel: planned.channel,
          inName: nameOf(opp.players, planned.inId),
          outName: nameOf(opp.players, planned.outId),
          threatName: planned.threatId ? nameOf(myFive, planned.threatId) : null,
        };
      }
    }
    const value = scout && strategy ? { scout, strategy, cards: mine.players, series, adaptive, crossMatch, oppOpening, oppStyle: oppPrefs.style, oppCoverage, oppRotation } : null;
    cache = { key: k.key, value };
    return value;
  }

  function paint(st) {
    if (!box) return;
    const data = st ? compute(st) : null;
    box.innerHTML = data ? matchupPlanHtml({ ...data, selected, lang: getLang(), applied }) : "";
    box.hidden = !data;
  }

  // The first analysis of a new opponent searches ~800 lineups (about a fifth of a second, a second on a phone) and the player has not
  // asked for it yet: the season hub paints first, the panel fills in when the browser is idle. A repeat of something already analysed
  // paints at once.
  let pending = null;
  const later = (fn) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60));
  const cancel = (id) => (typeof cancelIdleCallback === "function" ? cancelIdleCallback(id) : clearTimeout(id));
  function paintLater(st) {
    if (!box) return;
    const k = st ? keyOf(st) : null;
    if (!k || cache?.key === k.key) { paint(st); return; }
    if (pending != null) cancel(pending);
    box.hidden = true; // the previous opponent's panel must not stay up while this one is worked out
    pending = later(() => {
      pending = null;
      paint(box._season?.() || st);
    });
  }

  box?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn || !box.contains(btn)) return;
    const st = box._season?.();
    const act = btn.dataset.act;
    if (act === "scout-plan") { selected = btn.dataset.plan; applied = false; paint(st); box.querySelector("details")?.setAttribute("open", ""); return; }
    if (act === "scout-keep") {
      selected = null; applied = false;
      // "Keep current" also clears a previously-applied matchup plan for this opponent -- the saved default resumes.
      const team = st?.teams[st.userTeamId];
      if (team && clearMatchupPlan(team) && allow()) commit(st);
      cache = null; paint(st); return;
    }
    if (act === "scout-apply") {
      const data = st && compute(st);
      const plan = data?.strategy.plans.find((p) => p.id === (selected || data.strategy.recommended));
      const oppId = nextOpponentId(st);
      if (!plan || !oppId || !allow()) return;
      const team = st.teams[st.userTeamId];
      if (applyCounterPlan(team, plan, oppId) && commit(st)) { applied = true; cache = null; paint(st); box.querySelector("details")?.setAttribute("open", ""); }
    }
  });
  return { paint, paintLater, bind: (getSeason) => { if (box) box._season = getSeason; } };
}
