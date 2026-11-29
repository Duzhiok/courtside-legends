/**
 * Legends Cup views: pure HTML builders (no DOM access, no state), both languages.
 * What a player cares about is THEIR next game and opponent; every other result is folded away at the bottom.
 * The bracket tree is a later UI job and is not attempted here.
 */
import { esc } from "../core/html.js";
import {
  POOL, SIZES, defOf, teamLabel, seasonLabel, roundsFor, roundName, starsOf, resultsByRound, entrantNames,
} from "../modes/legendsCup.js";

const T = (lang, zh, en) => (lang === "en" ? en : zh);

const stars = (id) => starsOf(id).map(esc).join(" · ");

/** The "start a Legends Cup" panel: team, size, format, go. */
export function pickerHtml({ teamId, size }, lang = "zh") {
  const teams = POOL.map((d) => {
    const on = d.id === teamId;
    return `<button type="button" class="lc-team${on ? " is-selected" : ""}" data-lc-team="${esc(d.id)}" role="radio" aria-checked="${on}">
      <b>${esc(seasonLabel(d.year))}</b><span>${esc(teamLabel(d, lang).slice(seasonLabel(d.year).length + 1))}</span>${
        d.champion ? `<em>${T(lang, "总冠军", "Champions")}</em>` : ""
      }</button>`;
  }).join("");
  const sizes = SIZES.map((n) => {
    const on = n === size;
    return `<button type="button" class="lc-size${on ? " is-selected" : ""}" data-lc-size="${n}" role="radio" aria-checked="${on}">${T(lang, `${n} 队`, `${n} teams`)}</button>`;
  }).join("");
  const def = defOf(teamId);
  return `<section class="lc-card" aria-labelledby="lc-title">
    <p class="lc-kicker">COURTSIDE LEGENDS · ${T(lang, "单人", "SOLO")}</p>
    <h3 id="lc-title">${T(lang, "历史传奇杯", "Legends Cup")}</h3>
    <p class="tiny">${T(lang, "选择一支历史球队，与不同时代的强队争夺冠军。", "Pick a historical team and fight other eras' best for the title.")}</p>
    <h4>${T(lang, "选择你的球队", "Choose your team")}</h4>
    <div class="lc-teams" role="radiogroup" aria-label="${T(lang, "选择你的球队", "Choose your team")}">${teams}</div>
    <h4>${T(lang, "参赛规模", "Field size")}</h4>
    <div class="lc-sizes" role="radiogroup" aria-label="${T(lang, "参赛规模", "Field size")}">${sizes}</div>
    <p class="tiny lc-format">${T(lang, "赛制：单场淘汰（BO1）", "Format: single game (BO1)")} · ${T(lang, `夺冠需 ${roundsFor(size)} 轮`, `${roundsFor(size)} rounds to the title`)} · ${T(lang, `${size - 1} 支历史球队`, `${size - 1} historical teams`)}</p>
    <div class="actions"><button type="button" class="btn primary" data-lc-start>${T(lang, `开始传奇杯：${def ? teamLabel(def, lang) : ""}`, `Start the cup: ${def ? teamLabel(def, lang) : ""}`)}</button></div>
  </section>`;
}

const sideHtml = (id, lang, role) => `<div class="lc-side">
  <small>${role}</small><strong>${esc(teamLabel(defOf(id), lang))}</strong><span class="tiny">${stars(id)}</span></div>`;

/** The cup page: your next game up front, results folded below. `m` = pendingMatch(t) or null. */
export function hubHtml(t, { m, status, finished, champId, outRound }, lang = "zh") {
  const size = t.cup.size;
  const stage = m ? roundName(size, m.round, lang) : "";
  const head = `<p class="lc-kicker">COURTSIDE LEGENDS / ${T(lang, "传奇杯", "LEGENDS CUP")}</p>
    <h3>${T(lang, "传奇杯", "Legends Cup")}${stage ? ` · ${esc(stage)}` : ""}</h3>`;
  let main;
  if (m) {
    main = `<div class="lc-next"><p class="lc-lead">${T(lang, "你的下一场比赛", "Your next game")}</p>
      <div class="lc-vs">${sideHtml(t.userId, lang, T(lang, "你的球队", "Your team"))}<b class="lc-vs-mark">VS</b>${sideHtml(m.oppId, lang, T(lang, "电脑对手", "Opponent"))}</div>
      <div class="actions"><button type="button" class="btn primary" data-lc-play>${T(lang, "赛前准备", "Prepare for the game")}</button></div></div>`;
  } else if (finished) {
    const champ = teamLabel(defOf(champId), lang);
    main = `<div class="lc-next lc-done"><p class="lc-lead">${
      status === "champion"
        ? T(lang, `你的 ${esc(teamLabel(defOf(t.userId), lang))} 夺得传奇杯冠军！`, `Your ${esc(teamLabel(defOf(t.userId), lang))} won the Legends Cup!`)
        : T(lang, `止步于${esc(outRound || "")}。冠军：${esc(champ)}`, `Knocked out in the ${esc(outRound || "")}. Champion: ${esc(champ)}`)
    }</p><div class="actions"><button type="button" class="btn primary" data-lc-quit>${T(lang, "结束赛事", "Finish the cup")}</button></div></div>`;
  } else {
    main = "";
  }
  const rounds = resultsByRound(t, lang);
  const count = rounds.reduce((n, r) => n + r.games.length, 0);
  const names = entrantNames(lang);
  const rows = rounds
    .map(
      (r) => `<h4>${esc(r.roundName)}</h4><ul class="lc-results">${r.games
        .map((g) => {
          const a = esc(names(g.aId));
          const b = esc(names(g.bId));
          const win = (id, s) => (g.winnerId === id ? `<strong>${s}</strong>` : s);
          return `<li${g.yours ? ' class="is-yours"' : ""}>${win(g.aId, a)} <span class="lc-score">${esc(g.score)}</span> ${win(g.bId, b)}</li>`;
        })
        .join("")}</ul>`
    )
    .join("");
  const others = count
    ? `<details class="lc-others"><summary>${T(lang, `全部比赛结果（${count}）`, `All results (${count})`)}</summary>${rows}</details>`
    : "";
  return `<section class="lc-card">${head}${main}${others}</section>`;
}
