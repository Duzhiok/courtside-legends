/**
 * Legends Cup controller: the DOM wiring between the knockout screen and the cup (js/modes/legendsCup.js).
 * Everything stateful the cup needs lives in `state.tournament` ({ kind: "legends", ... }); this module only paints it,
 * starts/plays/ends it and asks the app to save. app.js stays a thin host (it passes in what it owns).
 */
import {
  DEFAULT_SIZE, DEFAULT_TEAM_ID, DEFAULT_MODE, teamsFor, sizesFor, defOf, setupError, newLegendsCup, pendingMatch, applyGame, statusOf, finished, championId, outRoundName, teamOf, isLegends,
} from "../modes/legendsCup.js";
import { pickerHtml, hubHtml } from "./legendsCupView.js";
import { isPlayersReady, playersReady } from "../data/players.js";
import { challengeRewardNote } from "../data/challengeRewards.js";

/**
 * @param {object} deps
 * @param {(sel: string) => HTMLElement} deps.$
 * @param {{ tournament: any, mode: string }} deps.state
 * @param {() => string} deps.getLang
 * @param {(home: any, away: any, youSide: string) => void} deps.openSetup
 * @param {(screen: string) => void} deps.show
 * @param {() => void} deps.save         persist the cup (silent)
 * @param {() => void} deps.clearSave    drop the cup's save (the cup is over)
 * @param {(t: any) => any} [deps.settleReward]  B239: settle a finished cup's progress rewards
 *        through the shared challenge module (app owns the account); idempotent, returns the
 *        settlement result or null while the cup is still being played
 */
export function createLegendsCupController({ $, state, getLang, openSetup, show, save, clearSave, confirmStart, settleReward }) {
  const pick = { teamId: DEFAULT_TEAM_ID, size: DEFAULT_SIZE, mode: DEFAULT_MODE, rivals: [] };
  /** After any change: keep the pick inside what the mode can really field (a champions cup only has champions and 4 teams). */
  function settle() {
    if (!teamsFor(pick.mode).some((d) => d.id === pick.teamId)) pick.teamId = teamsFor(pick.mode)[0].id;
    if (!sizesFor(pick.mode).includes(pick.size)) pick.size = sizesFor(pick.mode).at(-1);
    pick.rivals = pick.rivals.filter((id) => id !== pick.teamId && defOf(id)).slice(0, pick.size - 1);
  }
  const host = () => $("#legends-body");
  const legends = () => (isLegends(state.tournament) ? state.tournament : null);
  /** The multi-player panel and this one share a screen: whichever cup is in progress owns it. */
  const showsPicker = () => !state.tournament || (!isLegends(state.tournament) && state.tournament.phase === "done");

  function paint() {
    const el = host();
    if (!el) return;
    const t = legends();
    $("#tour-multi").hidden = !!t;
    el.hidden = !t && !showsPicker();
    if (el.hidden) return;
    if (!isPlayersReady()) {
      // the rosters are still being built after a cold boot: stars/teams need them
      el.innerHTML = `<p class="tiny">${getLang() === "en" ? "Loading rosters…" : "正在加载球员数据…"}</p>`;
      playersReady().then(paint);
      return;
    }
    const lang = getLang();
    // B239: a finished cup settles its progress rewards here too, so a cup restored already
    // finished (or one whose result-screen settlement failed to save) still pays exactly once;
    // the shared ledger makes every later paint a duplicate read, never a second payout.
    const reward = t && settleReward ? settleReward(t) : null;
    el.innerHTML = t
      ? hubHtml(t, { m: pendingMatch(t), status: statusOf(t), finished: finished(t), champId: championId(t), outRound: outRoundName(t, lang), rewardNote: reward ? challengeRewardNote(reward, lang) : "" }, lang)
      : pickerHtml(pick, lang);
  }

  async function start() {
    const setup = { userId: pick.teamId, size: pick.size, mode: pick.mode, rivals: pick.rivals };
    if (setupError(setup)) return; // the button is disabled then; this is the same rule for anything else that calls it
    if (confirmStart && !(await confirmStart())) return; // B230 A4: a new cup replaces the unfinished cup save
    state.tournament = newLegendsCup({ ...setup, seed: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}` });
    save();
    paint();
  }

  function play() {
    const t = legends();
    const m = t && pendingMatch(t);
    if (!m) return;
    state.mode = "tournament";
    const lang = getLang();
    openSetup(teamOf(m.homeId, lang), teamOf(m.awayId, lang), m.youSide);
  }

  function quit() {
    const t = legends();
    // B239: never drop a finished cup whose rewards could not be saved; the same button retries.
    if (t && settleReward) {
      const reward = settleReward(t);
      if (reward && !reward.ok) { paint(); return; }
    }
    state.tournament = null;
    clearSave();
    paint();
  }

  /** A game of the cup ended (called from the result flow). Settles once, plays what that unlocked, saves, re-points "continue". */
  function onResult(snap) {
    const t = legends();
    const m = t && pendingMatch(t);
    if (!m) return;
    const r = applyGame(t, m.id, snap);
    if (!r.settled) return;
    state.tournament = r.t;
    // B239: the game that ends the cup (title or elimination) settles progress rewards on the
    // result screen itself, like the Gold ladder; paint() below re-reads the same record.
    const reward = settleReward ? settleReward(r.t) : null;
    if (reward) {
      const summary = $("#result-summary");
      if (summary) summary.textContent += ` ${challengeRewardNote(reward, getLang())}`;
    }
    paint();
    save();
    const lang = getLang();
    const cont = $("#btn-result-continue");
    cont.hidden = false;
    cont.textContent = finished(r.t) ? (lang === "en" ? "See the cup result" : "查看杯赛结果") : lang === "en" ? "Continue the cup" : "继续传奇杯";
    cont.onclick = () => show("tournament");
  }

  /** One delegated listener: the panel is re-rendered on every change. */
  function bind() {
    host().addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.lcMode) { pick.mode = b.dataset.lcMode; settle(); paint(); }
      else if (b.dataset.lcTeam) { pick.teamId = b.dataset.lcTeam; settle(); paint(); }
      else if (b.dataset.lcSize) { pick.size = Number(b.dataset.lcSize); settle(); paint(); }
      else if (b.dataset.lcRival) {
        const id = b.dataset.lcRival;
        if (pick.rivals.includes(id)) pick.rivals = pick.rivals.filter((x) => x !== id);
        else if (pick.rivals.length < pick.size - 1) pick.rivals = [...pick.rivals, id];
        paint();
      }
      else if ("lcStart" in b.dataset) start();
      else if ("lcPlay" in b.dataset) play();
      else if ("lcQuit" in b.dataset) quit();
    });
  }

  return { paint, bind, onResult };
}
