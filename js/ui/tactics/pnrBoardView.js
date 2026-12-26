// HTML for the pick-and-roll roles panel (model: pnrBoardModel.js). Events are plain `data-tb` buttons handled by tacticsBoardView.js.
import { esc } from "../../core/html.js";
import { TL } from "../../i18n.js";

const badge = (cls, text) => ` <small class="tb-badge tb-badge-${cls}">${esc(text)}</small>`;

function marks(o, lang) {
  return (o.recommended && !o.changed ? badge("rec", TL(lang, "推荐", "Suggested")) : "")
    + (o.changed ? badge("set", TL(lang, "已改", "Changed")) : "");
}

const button = (kind, o, label, lang, extra = "") =>
  `<button type="button" class="tb-action${o.selected ? " is-active" : ""}" data-tb="${kind}" data-id="${esc(o.id)}"${extra} aria-pressed="${o.selected}">${esc(label)}${marks(o, lang)}</button>`;

const group = (title, body, hint = "") =>
  `<div class="tb-pnr-group"><h4 class="tb-pnr-h">${esc(title)}</h4><div class="tb-actions">${body}</div>${hint ? `<p class="tb-pnr-hint">${esc(hint)}</p>` : ""}</div>`;

/**
 * Corrupt-input guards: the model always hands over a record with a handler name and four arrays of
 * chips/options whose text fields are real strings and whose flags are real booleans. Anything else is
 * not a panel (""), a corrupt entry drops on its own, flags count only when really true (so aria-pressed
 * can never carry injected text), duplicates collapse and one selection/recommendation/change per group
 * wins. Valid input renders byte-identical.
 */
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.length > 0;

function cleanEntries(list, clean) {
  const out = [];
  let length;
  try { length = list.length; } catch { return null; }
  for (let i = 0; i < length; i += 1) {
    try {
      const entry = clean(list[i]);
      if (entry) out.push(entry);
    } catch { /* one unreadable entry drops, the rest still render */ }
  }
  return out;
}

function settle(list) {
  const seen = new Set();
  const flagged = new Set();
  return list.filter((o) => {
    if (seen.has(o.id)) return false;
    seen.add(o.id);
    for (const flag of ["selected", "recommended", "changed"]) {
      if (o[flag] && flagged.has(flag)) o[flag] = false;
      else if (o[flag]) flagged.add(flag);
    }
    return true;
  });
}

const cleanChip = (p) => (isRecord(p) && isText(p.id) && isText(p.short) && isText(p.pos)
  ? { id: p.id, short: p.short, pos: p.pos, selected: p.selected === true, recommended: p.recommended === true, changed: p.changed === true }
  : null);

const cleanOption = (o) => (isRecord(o) && isText(o.id) && isText(o.label)
  ? {
    id: o.id, label: o.label, hint: typeof o.hint === "string" ? o.hint : "",
    selected: o.selected === true, recommended: o.recommended === true, changed: o.changed === true,
  }
  : null);

const cleanChoice = (c) => (isRecord(c) && isText(c.id) && isText(c.label)
  ? { id: c.id, label: c.label, selected: c.selected === true, recommended: c.recommended === true, changed: false }
  : null);

function cleanOffBall(p) {
  if (!isRecord(p) || !isText(p.id) || !isText(p.short) || !isText(p.pos) || !Array.isArray(p.choices)) return null;
  const choices = cleanEntries(p.choices, cleanChoice);
  if (!choices || !choices.length) return null;
  return { id: p.id, short: p.short, pos: p.pos, changed: p.changed === true, choices: settle(choices) };
}

function cleanPanel(pnr) {
  if (!isRecord(pnr)) return null;
  try {
    const { handlerName, screener, afterScreen, offBall, finish, anyChanged } = pnr;
    if (!isText(handlerName) || ![screener, afterScreen, offBall, finish].every(Array.isArray)) return null;
    const cleanScreener = cleanEntries(screener, cleanChip);
    const cleanAfter = cleanEntries(afterScreen, cleanOption);
    const cleanOff = cleanEntries(offBall, cleanOffBall);
    const cleanFinish = cleanEntries(finish, cleanOption);
    if (!cleanScreener || !cleanAfter || !cleanOff || !cleanFinish) return null;
    const seenOff = new Set();
    return {
      handlerName,
      screener: settle(cleanScreener),
      afterScreen: settle(cleanAfter),
      offBall: cleanOff.filter((p) => !seenOff.has(p.id) && seenOff.add(p.id)),
      finish: settle(cleanFinish),
      anyChanged: anyChanged === true,
    };
  } catch {
    return null;
  }
}

export function pnrPanelHtml(rawPnr, lang = "zh") {
  const pnr = cleanPanel(rawPnr);
  if (!pnr) return "";
  const screener = group(TL(lang, "掩护人", "Screener"), pnr.screener.map((p) => button("pnr-screener", p, `${p.short} · ${p.pos}`, lang)).join(""));
  const after = pnr.afterScreen.find((o) => o.selected);
  const afterScreen = group(TL(lang, "掩护之后", "After the screen"), pnr.afterScreen.map((o) => button("pnr-after", o, o.label, lang)).join(""), after?.hint);
  const offBall = `<div class="tb-pnr-group"><h4 class="tb-pnr-h">${esc(TL(lang, "其余球员", "Everyone else"))}</h4><ul class="tb-pnr-men">${pnr.offBall.map((p) => `<li class="tb-pnr-man"><span class="tb-pnr-name">${esc(p.short)} <small>${esc(p.pos)}</small></span><span class="tb-actions">${p.choices.map((c) => `<button type="button" class="tb-action${c.selected ? " is-active" : ""}" data-tb="pnr-off" data-id="${esc(p.id)}" data-val="${esc(c.id)}" aria-pressed="${c.selected}">${esc(c.label)}${c.selected && p.changed ? badge("set", TL(lang, "已改", "Changed")) : c.recommended && !p.changed ? badge("rec", TL(lang, "推荐", "Suggested")) : ""}</button>`).join("")}</span></li>`).join("")}</ul></div>`;
  const fin = pnr.finish.find((o) => o.selected);
  const finish = group(TL(lang, "持球人终结", "Handler finish"), pnr.finish.map((o) => button("pnr-finish", o, o.label, lang)).join(""), fin?.hint);
  const reset = pnr.anyChanged ? `<button type="button" class="btn ghost tb-pnr-reset" data-tb="pnr-reset">${esc(TL(lang, "全部恢复推荐", "Back to suggested"))}</button>` : "";
  return `<section class="tb-pnr" aria-label="${esc(TL(lang, "挡拆配合", "Pick-and-roll roles"))}">
    <h3 class="tb-h">${esc(TL(lang, "挡拆配合", "Pick-and-roll roles"))} <small>${esc(TL(lang, `${pnr.handlerName} 持球`, `${pnr.handlerName} has the ball`))}</small>${reset}</h3>
    ${screener}${afterScreen}${offBall}${finish}
  </section>`;
}
