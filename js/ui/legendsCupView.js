/**
 * Legends Cup views: pure HTML builders (no DOM access, no state), both languages.
 * What a player cares about is THEIR next game and opponent; every other result is folded away at the bottom.
 * Under it: your own road, then the full bracket (the shared bracket view), folded by default.
 */
import { esc } from "../core/html.js";
import { bracketTreeHtml, pathHtml } from "./bracketTree.js";
import {
  POOL, MODES, DEFAULT_MODE, teamsFor, sizesFor, setupError, defOf, teamLabel, seasonLabel, roundsFor, roundName, starsOf, bracketRounds, pathSteps, entrantNames,
} from "../modes/legendsCup.js";

const T = (lang, zh, en) => (lang === "en" ? en : zh);

const stars = (id) => starsOf(id).map(esc).join(" · ");

const MODE_TEXT = {
  random: { zh: ["随机传奇杯", "随机抽取历史强队，挑战不同年代的对手。"], en: ["Random cup", "Draw historical teams at random and fight other eras' best."] },
  champions: { zh: ["冠军之战", "只有历史总冠军球队可以参赛。"], en: ["Champions only", "Only teams that won the title can enter."] },
  custom: { zh: ["自定义杯赛", "亲自选择每一支参赛球队，创造跨时代对决。"], en: ["Custom cup", "Pick every team yourself for a cross-era showdown."] },
};

/** One team as a toggle button: `attr` is its data attribute (data-lc-team / data-lc-rival), `role` radio or checkbox. */
function teamButton(d, attr, on, role, lang) {
  return `<button type="button" class="lc-team${on ? " is-selected" : ""}" ${attr}="${esc(d.id)}" role="${role}" aria-checked="${on}">
      <b>${esc(seasonLabel(d.year))}</b><span>${esc(teamLabel(d, lang).slice(seasonLabel(d.year).length + 1))}</span>${
        d.champion ? `<em>${T(lang, "总冠军", "Champions")}</em>` : ""
      }</button>`;
}

/** The "start a Legends Cup" panel: how the field is filled, team, size, (opponents), go. `pick` = { teamId, size, mode, rivals }. */
export function pickerHtml({ teamId, size, mode = DEFAULT_MODE, rivals = [] }, lang = "zh") {
  const L = (k) => MODE_TEXT[k][lang === "en" ? "en" : "zh"];
  const modes = MODES.map((k) => {
    const on = k === mode;
    return `<button type="button" class="lc-mode${on ? " is-selected" : ""}" data-lc-mode="${k}" role="radio" aria-checked="${on}">${esc(L(k)[0])}</button>`;
  }).join("");
  const teams = teamsFor(mode).map((d) => teamButton(d, "data-lc-team", d.id === teamId, "radio", lang)).join("");
  const sizes = sizesFor(mode).map((n) => {
    const on = n === size;
    return `<button type="button" class="lc-size${on ? " is-selected" : ""}" data-lc-size="${n}" role="radio" aria-checked="${on}">${T(lang, `${n} 队`, `${n} teams`)}</button>`;
  }).join("");
  const def = defOf(teamId);
  const need = size - 1;
  const rivalBlock = mode === "custom"
    ? `<h4>${T(lang, "选择对手", "Choose the opponents")} <span class="lc-count" data-lc-count>${rivals.length} / ${need}</span></h4>
    <div class="lc-teams" role="group" aria-label="${T(lang, "选择对手", "Choose the opponents")}">${POOL.filter((d) => d.id !== teamId)
      .map((d) => teamButton(d, "data-lc-rival", rivals.includes(d.id), "checkbox", lang)).join("")}</div>`
    : "";
  const limit = mode === "champions" ? `<p class="tiny">${T(lang, `历史上只收录了 ${teamsFor(mode).length} 支总冠军球队，所以最多 ${sizesFor(mode).at(-1)} 队，不会重复或用非冠军球队凑数。`, `Only ${teamsFor(mode).length} champion teams are on file, so the field tops out at ${sizesFor(mode).at(-1)}: no repeats and no non-champions to pad it.`)}</p>` : "";
  const blocked = setupError({ userId: teamId, size, mode, rivals });
  const go = `${T(lang, "开始传奇杯", "Start the cup")}${def ? `：${teamLabel(def, lang)}` : ""}`;
  return `<section class="lc-card" aria-labelledby="lc-title">
    <p class="lc-kicker">COURTSIDE LEGENDS · ${T(lang, "单人", "SOLO")}</p>
    <h3 id="lc-title">${T(lang, "历史传奇杯", "Legends Cup")}</h3>
    <div class="lc-modes" role="radiogroup" aria-label="${T(lang, "参赛方式", "How teams enter")}">${modes}</div>
    <p class="tiny">${esc(L(mode)[1])}</p>
    <h4>${T(lang, "选择你的球队", "Choose your team")}</h4>
    <div class="lc-teams" role="radiogroup" aria-label="${T(lang, "选择你的球队", "Choose your team")}">${teams}</div>
    <h4>${T(lang, "参赛规模", "Field size")}</h4>
    <div class="lc-sizes" role="radiogroup" aria-label="${T(lang, "参赛规模", "Field size")}">${sizes}</div>${limit}
    ${rivalBlock}
    <p class="tiny lc-format">${T(lang, "赛制：单场淘汰（BO1）", "Format: single game (BO1)")} · ${T(lang, `夺冠需 ${roundsFor(size)} 轮`, `${roundsFor(size)} rounds to the title`)} · ${T(lang, `${need} 支历史球队`, `${need} historical teams`)}</p>
    <div class="actions"><button type="button" class="btn primary" data-lc-start${blocked ? " disabled" : ""}>${esc(go)}</button></div>
  </section>`;
}

const sideHtml = (id, lang, role) => `<div class="lc-side">
  <small>${role}</small><strong>${esc(teamLabel(defOf(id), lang))}</strong><span class="tiny">${stars(id)}</span></div>`;

/** The cup page: your next game up front, results folded below. `m` = pendingMatch(t) or null. */
export function hubHtml(t, { m, status, finished, champId, outRound, rewardNote = "" }, lang = "zh") {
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
    }</p>${rewardNote ? `<p class="tiny lc-reward">${esc(rewardNote)}</p>` : ""}<div class="actions"><button type="button" class="btn primary" data-lc-quit>${T(lang, "结束赛事", "Finish the cup")}</button></div></div>`;
  } else {
    main = "";
  }
  const road = pathHtml({ steps: pathSteps(t, lang), lang });
  const tree = `<details class="lc-tree"><summary>${T(lang, `完整对阵树（${size} 队）`, `Full bracket (${size} teams)`)}</summary>${bracketTreeHtml({
    rounds: bracketRounds(t, lang),
    youId: t.userId,
    label: entrantNames(lang),
    lang,
  })}</details>`;
  return `<section class="lc-card">${head}${main}${road}${tree}</section>`;
}
