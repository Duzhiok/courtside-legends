/**
 * GM4-S1 (B278): the contracts panel's HTML. Pure string builders over contractBoard(); leagueManagementView.js mounts it next to the locker room.
 * It says only what the season's numbers say: who is up, what each would answer and why, and what happened at the last offseason. The look is the
 * locker room's own (same cards), and a man's answer is always WORDS first, never only a colour.
 */
import { esc as escapeHtml } from "../core/html.js";
import { CONTRACT_TUNING } from "../career/contracts.js";
import { foldedNoteHtml } from "./foldedNote.js";
import { needsLineHtml } from "./needsLine.js";

const say = (lang, zh, en) => (lang === "en" ? en : zh);
const one = (value) => (Math.round(value * 10) / 10).toFixed(1);
const money = (n) => `¤${Math.round(n)}`;
const years = (n, lang) => say(lang, `${n} 年`, `${n} year${n === 1 ? "" : "s"}`);
const pct = (factor) => Math.round(Math.abs(factor - 1) * 100);

/** What his reason means in plain words, with the real numbers behind it. */
function reasonLine(reason, lang) {
  if (reason.code === "broken") {
    return say(
      lang,
      `你没兑现对他的${reason.kind === "reinforce" ? "补强" : "上场时间"}承诺，他不再信你。`,
      `You broke your promise to him (${reason.kind === "reinforce" ? "a reinforcement" : "playing time"}) and he no longer trusts you.`,
    );
  }
  if (reason.code === "losing") {
    return say(
      lang,
      `他是冲着冠军来的，而球队目前 <b class="nowrap">${reason.w} 胜 ${reason.l} 负</b>（胜率低于 ${Math.round(CONTRACT_TUNING.losingPct * 100)}%）。`,
      `He is here to win titles and the team is <b class="nowrap">${reason.w}-${reason.l}</b> (under .${Math.round(CONTRACT_TUNING.losingPct * 1000)}).`,
    );
  }
  return say(
    lang,
    `他想成长，却场均只打 <b class="nowrap">${one(reason.actual)} 分钟</b>（同排名的球员场均约 ${Math.round(reason.wanted)} 分钟）。`,
    `He wants to grow but averages only <b class="nowrap">${one(reason.actual)} min</b> (men at his rank average about ${Math.round(reason.wanted)}).`,
  );
}

/** What you can still do about it, per reason: every one of them is a real action in the game, never a button that buys his answer. */
function remedyLine(reason, lang) {
  if (reason.code === "broken") {
    return say(lang, "之后再兑现一次对他的承诺，可以挽回。", "Keeping a later promise to him makes it good.");
  }
  if (reason.code === "losing") {
    return say(lang, "把球队的胜率拉回 45% 以上，或兑现一次补强承诺（整队一起算）。", "Lift the team back to .450 or better, or keep a reinforcement promise (it counts for the whole club).");
  }
  return say(lang, "让他多打球，或兑现一次对他的上场时间承诺。", "Play him more, or keep a playing-time promise to him.");
}

/** His answer in one line (the state is also on the card as data-contract-state, for tests and styling). */
function answer(entry, lang, hardCap) {
  const { stance } = entry;
  // B459 slice 4: a fact about the club's payroll, not about his mood, so it is said first (before "too early to tell").
  if (stance.tags.includes("payroll")) {
    return {
      state: "payroll",
      label: say(
        lang,
        `续约他会让球队工资超过硬工资帽（${money(hardCap)}）：赛季结束他会离队，进入自由球员市场`,
        `Re-signing him would take the payroll past the hard cap (${money(hardCap)}): he leaves for free agency when the season ends`,
      ),
    };
  }
  if (stance.early) return { state: "early", label: say(lang, "态度还看不出来", "Too early to tell") };
  if (stance.tags.includes("reluctant")) {
    return {
      state: "reluctant",
      label: say(
        lang,
        `本想离开，但名单已到最低人数，他勉强留下（要价高约 ${pct(CONTRACT_TUNING.reluctantMarkup)}%）`,
        `He would walk, but the roster is at its minimum, so he stays reluctantly (asking about ${pct(CONTRACT_TUNING.reluctantMarkup)}% more)`,
      ),
    };
  }
  if (!stance.stays) return { state: "leaves", label: say(lang, "不愿续约：赛季结束他会离队，进入自由球员市场", "Will not re-sign: he leaves for free agency when the season ends") };
  const word = stance.tags.includes("wary")
    ? say(lang, `（已含：他还记着你的违约，约 +${pct(CONTRACT_TUNING.waryMarkup)}%）`, ` (included: he still holds your broken promises against you, about ${pct(CONTRACT_TUNING.waryMarkup)}% more)`)
    : stance.tags.includes("trusting") ? say(lang, `（已含：信得过你，约 ${pct(CONTRACT_TUNING.trustingDiscount)}% 的折扣）`, ` (included: he trusts your word, about ${pct(CONTRACT_TUNING.trustingDiscount)}% off)`)
      : stance.tags.includes("reputed") ? say(lang, `（已含：你球队言出必行的名声，约 ${pct(CONTRACT_TUNING.reputedDiscount)}% 的折扣）`, ` (included: your club's name for keeping its word, about ${pct(CONTRACT_TUNING.reputedDiscount)}% off)`) : "";
  if (stance.tags.includes("financial")) {
    return { state: "costly", label: say(lang, `愿意续约，但会多要约 ${pct(stance.markup)}%（金钱导向）`, `Willing to re-sign, asking about ${pct(stance.markup)}% more (money-minded)`) + word };
  }
  if (stance.tags.includes("loyal")) {
    return { state: "cheap", label: say(lang, `愿意续约，给你约 ${pct(stance.markup)}% 的折扣（忠诚）`, `Willing to re-sign, about ${pct(stance.markup)}% off (loyal)`) + word };
  }
  return { state: "stays", label: say(lang, "愿意续约", "Willing to re-sign") + word };
}

function expiringCard(entry, lang, hardCap) {
  const { state, label } = answer(entry, lang, hardCap);
  const { stance } = entry;
  const price = stance.early || !stance.stays
    ? ""
    : `<p class="tiny">${say(lang, `预计新合同约 <b class="nowrap">${money(entry.ask)} × ${years(entry.years, lang)}</b>（按今年表现估算，赛季结束、他长了一岁后才定价）`, `Expected new deal about <b class="nowrap">${money(entry.ask)} for ${years(entry.years, lang)}</b> (estimated on this season's numbers; priced when the season ends and he is a year older)`)}</p>`;
  const why = stance.reasons.length && !stance.early
    ? `<ul>${stance.reasons.map((reason) => `<li class="locker-reason">${reasonLine(reason, lang)}</li>`).join("")}</ul>${stance.stays ? "" : `<p class="tiny">${say(lang, "你能做的：", "What you can do: ")}${stance.reasons.map((reason) => remedyLine(reason, lang)).join(" ")}</p>`}`
    : "";
  const fix = state === "payroll"
    ? `<p class="tiny">${say(lang, "你能做的：在赛季结束前，通过交易或裁人腾出工资空间，他就会留下（按他自己的要价续约）。", "What you can do: before the season ends, clear payroll room by trading or waiving someone, and he stays (at the price he asks).")}</p>`
    : "";
  return `<article class="locker-card" data-contract-card="${escapeHtml(entry.bref)}" data-contract-state="${state}">
    <strong>${escapeHtml(entry.name)}</strong>
    <p class="tiny">${say(lang, `OVR ${entry.overall} · ${entry.age} 岁 · 现薪 ${money(entry.salary)} · 合同本赛季到期`, `OVR ${entry.overall} · age ${entry.age} · now ${money(entry.salary)} · contract ends this season`)}</p>
    <p class="tiny"><b>${label}</b></p>
    ${price}${why}${fix}
    <p class="tiny">${needsLineHtml(entry.focus, lang)}</p>
  </article>`;
}

function lastLine(note, lang) {
  const tags = note.tags.includes("financial") ? say(lang, "（金钱导向，加价）", " (money-minded, asked more)")
    : note.tags.includes("loyal") ? say(lang, "（忠诚，折扣）", " (loyal, discount)")
      : note.tags.includes("reluctant") ? say(lang, "（勉强留下）", " (stayed reluctantly)") : "";
  const word = note.tags.includes("wary") ? say(lang, "（记着你的违约，加价）", " (held your broken promises against you, asked more)")
    : note.tags.includes("trusting") ? say(lang, "（信得过你，折扣）", " (trusted your word, discount)")
      : note.tags.includes("reputed") ? say(lang, "（球队言出必行的名声，折扣）", " (the club's name for keeping its word, discount)") : "";
  if (note.outcome === "resigned") {
    return `<li data-contract-last="${escapeHtml(note.bref)}"><strong>${escapeHtml(note.name)}</strong>: ${say(lang, `续约 ${money(note.salary)} × ${years(note.years, lang)}`, `re-signed at ${money(note.salary)} for ${years(note.years, lang)}`)}${tags}${word}</li>`;
  }
  return `<li data-contract-last="${escapeHtml(note.bref)}"><strong>${escapeHtml(note.name)}</strong>: ${say(lang, `离队，进入自由球员市场（他的要价约 ${money(note.salary)}）`, `left for free agency (he would have asked about ${money(note.salary)})`)}<br>${note.tags.includes("payroll") ? `<span class="tiny">${say(lang, "续约会超过硬工资帽。", "Re-signing him would have passed the hard cap.")}</span>` : ""}${note.reasons.map((reason) => `<span class="tiny">${reasonLine(reason, lang)}</span>`).join(" ")}</li>`;
}

/** The whole panel, or "" when the career does not play by the contract rule. */
export function contractsHtml(board, { lang = "zh" } = {}) {
  if (!board) return "";
  const early = !board.ready
    ? `<p class="tiny">${say(lang, `赛季刚开始（至少打满 ${board.needGames} 场才看得出他们的态度）。`, `The season is young (attitudes only read after ${board.needGames} games).`)}</p>`
    : "";
  const cards = board.expiring.length
    ? board.expiring.map((entry) => expiringCard(entry, lang, board.hardCap)).join("")
    : `<p class="tiny">${say(lang, "本赛季没有合同到期的球员。", "Nobody's contract ends this season.")}</p>`;
  const last = board.last?.notes?.length
    ? `<h5>${say(lang, `上个休赛期的合同结果（${board.last.year}）`, `Last offseason's deals (${board.last.year})`)}</h5><ul>${board.last.notes.map((note) => lastLine(note, lang)).join("")}</ul>`
    : "";
  return `<section class="locker-room-panel" data-contracts>
    <header><h4>${say(lang, "合同", "Contracts")}</h4>
      ${foldedNoteHtml(say(lang, "这是怎么判断的", "How this is decided"), say(lang, "合同在赛季结束时到期的球员会自己决定去留：愿意的人按市价自动续约，不愿意的人进入自由球员市场（下个赛季开打前有一轮竞价：你可以出价，别的球队也会，他按自己的性格在报价之间选择；没选中的人留在市场上，之后仍可签下，但要有薪资空间）。他的态度来自真实数据：你对他的承诺有没有兑现、球队的战绩、想成长的年轻人有没有机会上场。这里没有「买下他的答案」的按钮：要改变结果，就得真的去做。", "A player whose contract ends with the season decides for himself: willing men re-sign automatically at market price, the others go to free agency (before the next season starts there is a round of bidding: you can make an offer, so will other clubs, and he chooses by his own character; whoever nobody wins stays on the market and can still be signed later, if you have the room). His answer comes from real numbers: whether you kept your word to him, the team's record, and whether a young man who wants to grow is getting playing time. There is no button that buys his answer: to change it you have to actually do something."))}
      ${early}</header>
    <div class="locker-asked">${cards}</div>${last}
  </section>`;
}
