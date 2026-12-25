/**
 * Player Reborn — simulate to the next meaningful event (integration sprint,
 * workstream A).
 *
 * An 82-game season is the season length, never a demand to play 82 games
 * by hand. fastForward plays games one at a time through the existing
 * playGame driver and stops at the first meaningful event:
 *
 *   - training: the next week starts and no focus is chosen for it (the
 *     player picks a focus, then resumes — the run never sims past a
 *     training choice the player has not made, except for the week the run
 *     starts in, whose choice is already on screen);
 *   - key-game: the next game is against a team with a superstar (best
 *     card OVR >= KEY_GAME_STAR_OVR) — the player plays that one;
 *   - takeover: a clutch moment just happened in the game played;
 *   - reveal: the trust-40 identity reveal just happened;
 *   - role / starter: trust crossed a role tier (starter is its own event);
 *   - season-end: the schedule is done — go settle the contract.
 *
 * The driver never invents outcomes: every game is a real playGame, the
 * takeover hook is the real one (the dialog appears mid-run and the sim
 * waits for the player's pick), and the stop rules are pure given the
 * reports. nextFastForwardTarget predicts the nearest *predictable* event
 * (training / key-game / season-end) without simming, for the button label;
 * the driver may stop earlier on an unpredictable one (takeover / reveal /
 * role). Tests inject a stub playOne — nothing here asserts on random game
 * results.
 */
import { clubCode } from "./clubLabel.js";
import { isWeekBoundary, GAMES_PER_WEEK } from "../career/calendar.js";
import { ROLE_LABEL } from "./trust.js";
import { playGame, rosterCards } from "./season.js";
import { rivalryLedger, rivalsOnRoster } from "./rivalry.js";
import { overall } from "../data/players.js";
import { esc } from "../core/html.js";

const indexOr = (value, fallback) => (Number.isInteger(value) && value >= 0 ? value : fallback);
const textOr = (value) => (typeof value === "string" ? value : "");
const detailOr = (value) => (value && typeof value === "object" ? value : {});
const weekOrNull = (value) => (Number.isInteger(value) && value > 0 ? value : null);

/** An opponent whose best card is at least this OVR counts as a key game. */
export const KEY_GAME_STAR_OVR = 85;

/** Week number (1-based) for a 0-based game index. Mirrors the view. */
export function weekForGameIndex(index) {
  return Math.floor(indexOr(index, 0) / GAMES_PER_WEEK) + 1;
}

/** The opponent's best card (rosterCards sorts best first) — the star you face. */
export function opponentStar(players, teamId, season) {
  const cards = rosterCards(players, teamId, season);
  return cards.length ? cards[0] : null;
}

/** Is this game a key game — the opponent has a superstar? */
export function isKeyGame(players, game, myTeamId, season) {
  if (!game || typeof game !== "object") return false;
  const oppId = game.homeId === myTeamId ? game.awayId : game.homeId;
  const star = opponentStar(players, oppId, season);
  return star ? overall(star) >= KEY_GAME_STAR_OVR : false;
}

function keyGameDetail(players, game, myTeamId, season) {
  const oppId = game.homeId === myTeamId ? game.awayId : game.homeId;
  const star = opponentStar(players, oppId, season);
  return { opp: oppId, oppLabel: clubCode(oppId, season), star: star?.name || null, starOvr: star ? overall(star) : null };
}

/**
 * The before-game stop for one game, or null: a rival on the other side
 * first (play your rivalry yourself), then a superstar key game.
 */
export function gameStop(reborn, players, game, season) {
  if (!game || typeof game !== "object" || !season || typeof season !== "object") return null;
  const teamId = reborn?.player?.teamId;
  const oppId = game.homeId === teamId ? game.awayId : game.homeId;
  const rivals = rivalsOnRoster(rivalryLedger(reborn), rosterCards(players, oppId, season.year));
  if (rivals.length) return { type: "rivalry", detail: { opp: oppId, oppLabel: clubCode(oppId, season.year), rival: rivals[0].name, rivalEn: rivals[0].nameEn } };
  if (isKeyGame(players, game, teamId, season.year)) return { type: "key-game", detail: keyGameDetail(players, game, teamId, season.year) };
  return null;
}

/**
 * The next predictable event, without simming. Returns
 * { type, gameIndex, detail } — gameIndex is the 0-based index the event
 * sits at (the game to play for training / key-game, the schedule length
 * for season-end). Training is only predicted after the run's first game:
 * the week the run starts in already shows its training choice on screen.
 */
export function nextFastForwardTarget(reborn, season, players) {
  const games = season && typeof season === "object" && Array.isArray(season.games) ? season.games : null;
  // No schedule on record is not a finished schedule: predict nothing.
  if (!games) return { type: "exhausted", gameIndex: 0, detail: null };
  const start = indexOr(season.index, 0);
  if (start >= games.length) {
    return { type: "season-end", gameIndex: games.length, detail: null };
  }
  for (let i = start; i < games.length; i++) {
    if (i > start && isWeekBoundary(i, GAMES_PER_WEEK)) {
      const week = weekForGameIndex(i);
      if (reborn?.player?.training?.week !== week) {
        return { type: "training", gameIndex: i, detail: { week } };
      }
    }
    // The game on screen is already the next one: only stop BEFORE a later game.
    const stop = i > start ? gameStop(reborn, players, games[i], season) : null;
    if (stop) return { ...stop, gameIndex: i };
  }
  return { type: "season-end", gameIndex: games.length, detail: null };
}

/** Button label for the next predictable event. */
export function describeFastForwardTarget(target, lang = "zh") {
  const zh = lang !== "en";
  if (!target || typeof target !== "object") return null;
  const detail = detailOr(target.detail);
  if (target.type === "training") {
    const week = weekOrNull(detail.week);
    if (week === null) return null;
    return zh ? `模拟到第 ${week} 周训练` : `Sim to week ${week} training`;
  }
  if (target.type === "rivalry") {
    const rival = zh ? textOr(detail.rival) : textOr(detail.rivalEn) || textOr(detail.rival);
    if (!rival) return null;
    return zh ? `模拟到宿敌对决（vs ${esc(rival)}）` : `Sim to the rivalry game (vs ${esc(rival)})`;
  }
  if (target.type === "key-game") {
    const opp = textOr(detail.oppLabel) || textOr(detail.opp);
    if (!opp) return null;
    return zh ? `模拟到硬仗（vs ${opp}）` : `Sim to the key game (vs ${opp})`;
  }
  if (target.type === "season-end") {
    return zh ? "模拟到赛季结束" : "Sim to season end";
  }
  return null;
}

/** One line for the event the run stopped at. */
export function describeFastForwardEvent(event, lang = "zh") {
  const zh = lang !== "en";
  if (!event || typeof event !== "object") return null;
  const d = detailOr(event.detail);
  const opp = textOr(d.oppLabel) || textOr(d.opp);
  const rival = zh ? textOr(d.rival) : textOr(d.rivalEn) || textOr(d.rival);
  switch (event.type) {
    case "training": {
      const week = weekOrNull(d.week);
      if (week === null) return null;
      return zh
        ? `第 ${week} 周训练时间到了，选一个训练方向再继续。`
        : `Week ${week} training is here — pick a focus to continue.`;
    }
    case "rivalry":
      if (!opp || !rival) return null;
      return zh
        ? `下一场对阵 ${opp}，你的宿敌 ${esc(rival)} 在对面——亲自打这场吧。`
        : `Next up: ${opp}, and your rival ${esc(rival)} is on the other side — play this one yourself.`;
    case "rivalry-formed":
      if (!rival) return null;
      return zh
        ? `一段宿敌关系诞生了：${esc(rival)}。`
        : `A rivalry is born: ${esc(rival)}.`;
    case "key-game":
      if (!opp) return null;
      return zh
        ? `下一场是硬仗，对阵 ${opp}${textOr(d.star) ? `（${esc(d.star)} 在对面）` : ""}——亲自打这场吧。`
        : `Next up is a key game vs ${opp}${textOr(d.star) ? ` (${esc(d.star)} on the other side)` : ""} — play this one yourself.`;
    case "takeover":
      return zh ? "关键回合你接管了比赛，看看结果。" : "You took over the clutch moment — see how it went.";
    case "reveal":
      return zh ? "你的真实身份揭示了。" : "Your real identity is revealed.";
    case "starter":
      return zh ? "你进首发了！" : "You're a starter now!";
    case "role": {
      if (!textOr(d.roleAfter)) return null;
      const label = Object.hasOwn(ROLE_LABEL, d.roleAfter) ? ROLE_LABEL[d.roleAfter] : null;
      return zh
        ? `教练信任跨过了一个档位：你现在是${label?.zh || d.roleAfter}。`
        : `Your role changed: you're ${label?.en || d.roleAfter} now.`;
    }
    case "season-end":
      return zh ? "赛季打完了，去结算合同。" : "Season over — settle your contract.";
    default:
      return null;
  }
}

/**
 * Simulate forward until the next meaningful event. `playOne` defaults to
 * the real playGame and must behave like it (advance season.index, return
 * { reborn, report } or null when the schedule is exhausted). `onGame`
 * fires after every simmed game (progress). Returns
 * { reborn, reports, stoppedAt }.
 */
export async function fastForward(
  reborn,
  season,
  players,
  opts = {},
) {
  const { playOne = playGame, onTakeover = null, onGame = null, participation = null, surge = null, activeSkills = false, skillTree = false, milestones = false, status = false, glue = false, rivalry = false } = opts && typeof opts === "object" ? opts : {};
  let current = reborn;
  const reports = [];
  const games = season && typeof season === "object" && Array.isArray(season.games) ? season.games : null;
  // No schedule, or a corrupt position in it, is not a finished season:
  // refuse to sim rather than fabricate a season end (B345口径).
  if (!games || indexOr(season.index, null) === null) {
    return { reborn: current, reports, stoppedAt: { type: "exhausted", gameIndex: 0, detail: null } };
  }
  const startIndex = season.index;
  let lastIndex = startIndex;
  let stoppedAt = null;
  while (season.index < games.length) {
    const i = season.index;
    const week = weekForGameIndex(i);
    // Before-game stops: a new week's training (not the run's first game —
    // that week's choice is already on screen), then a key game.
    if (i > startIndex && isWeekBoundary(i, GAMES_PER_WEEK)) {
      if (current?.player?.training?.week !== week) {
        stoppedAt = { type: "training", gameIndex: i, detail: { week } };
        break;
      }
    }
    const game = games[i];
    const stop = i > startIndex ? gameStop(current, players, game, season) : null;
    if (stop) {
      stoppedAt = { ...stop, gameIndex: i };
      break;
    }
    const out = await playOne(current, season, players, {
      onTakeover,
      // Fast play: the mode can still silence the clutch ask (auto), but it never asks the everyday questions.
      participation: participation ? { ...participation, fastSimulation: true } : null,
      trainingDone: current?.player?.training?.week === week,
      // Star Surge (experimental): fast play asks nothing, so a full meter is used by the automatic rule (surge.js wantsSurge), never by a dialog.
      surge: surge ? { ...surge, onSurge: null } : null,
      activeSkills,
      skillTree,
      milestones,
      status,
      glue,
      rivalry,
    });
    if (!out || typeof out !== "object" || !out.report || typeof out.report !== "object") break;
    if (out.reborn && typeof out.reborn === "object") current = out.reborn;
    reports.push(out.report);
    if (Number.isInteger(season.index) && season.index >= 0) lastIndex = season.index;
    // Signature Awakening (workstream D): the second arg is the reborn state
    // after this game, so the view can record evidence live with the right
    // card (an awakening fired here is on the card from the next game on).
    if (typeof onGame === "function") onGame(out.report, current);
    // After-game stops, in priority order: the moment you lived, then the
    // reveal, then a role change (starter is its own event).
    if (out.report.takeover && typeof out.report.takeover === "object") {
      stoppedAt = { type: "takeover", gameIndex: i, detail: { option: out.report.takeover.option } };
      break;
    }
    if (out.report.revealedNow === true) {
      stoppedAt = { type: "reveal", gameIndex: i, detail: null };
      break;
    }
    const born = Array.isArray(out.report.rivalry?.formed) ? out.report.rivalry.formed[0] : null;
    if (born && typeof born === "object") {
      stoppedAt = { type: "rivalry-formed", gameIndex: i, detail: { rival: born.name, rivalEn: born.nameEn, origin: born.origin } };
      break;
    }
    if (typeof out.report.roleAfter === "string" && out.report.roleAfter && out.report.roleAfter !== out.report.roleBefore) {
      const starter = out.report.roleAfter === "starter";
      stoppedAt = {
        type: starter ? "starter" : "role",
        gameIndex: i,
        detail: {
          roleBefore: out.report.roleBefore,
          roleAfter: out.report.roleAfter,
          trust: out.report.trustAfter,
        },
      };
      break;
    }
    // A driver that did not advance the schedule cannot loop forever.
    if (!(season.index > i)) break;
  }
  if (!stoppedAt) {
    // Season end only when the schedule was actually finished: a driver
    // that exhausts early fabricates no season end.
    stoppedAt = Number.isInteger(season.index) && season.index >= games.length
      ? { type: "season-end", gameIndex: games.length, detail: null }
      : { type: "exhausted", gameIndex: indexOr(season.index, lastIndex), detail: null };
  }
  return { reborn: current, reports, stoppedAt };
}
