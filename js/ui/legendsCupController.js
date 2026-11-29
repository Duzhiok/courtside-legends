/**
 * Legends Cup controller: the DOM wiring between the knockout screen and the cup (js/modes/legendsCup.js).
 * Everything stateful the cup needs lives in `state.tournament` ({ kind: "legends", ... }); this module only paints it,
 * starts/plays/ends it and asks the app to save. app.js stays a thin host (it passes in what it owns).
 */
import {
  DEFAULT_SIZE, DEFAULT_TEAM_ID, newLegendsCup, pendingMatch, applyGame, statusOf, finished, championId, outRoundName, teamOf, isLegends,
} from "../modes/legendsCup.js";
import { pickerHtml, hubHtml } from "./legendsCupView.js";
import { isPlayersReady, playersReady } from "../data/players.js";

/**
 * @param {object} deps
 * @param {(sel: string) => HTMLElement} deps.$
 * @param {{ tournament: any, mode: string }} deps.state
 * @param {() => string} deps.getLang
 * @param {(home: any, away: any, youSide: string) => void} deps.openSetup
 * @param {(screen: string) => void} deps.show
 * @param {() => void} deps.save         persist the cup (silent)
 * @param {() => void} deps.clearSave    drop the cup's save (the cup is over)
 */
export function createLegendsCupController({ $, state, getLang, openSetup, show, save, clearSave }) {
  const pick = { teamId: DEFAULT_TEAM_ID, size: DEFAULT_SIZE };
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
    el.innerHTML = t
      ? hubHtml(t, { m: pendingMatch(t), status: statusOf(t), finished: finished(t), champId: championId(t), outRound: outRoundName(t, lang) }, lang)
      : pickerHtml(pick, lang);
  }

  function start() {
    state.tournament = newLegendsCup({ userId: pick.teamId, size: pick.size, seed: `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}` });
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
      if (b.dataset.lcTeam) { pick.teamId = b.dataset.lcTeam; paint(); }
      else if (b.dataset.lcSize) { pick.size = Number(b.dataset.lcSize); paint(); }
      else if ("lcStart" in b.dataset) start();
      else if ("lcPlay" in b.dataset) play();
      else if ("lcQuit" in b.dataset) quit();
    });
  }

  return { paint, bind, onResult };
}
