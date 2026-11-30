/** The offseason trade card: what it says in each state, in both languages, and that a click turns into the right call. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { nextSeasonCard } from "../js/reborn/contract.js";
import { tradeClick, tradeHtml } from "../js/ui/reborn/tradeView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;
const state = () => {
  const reborn = createRebornState("trade-view-1", ROWS);
  reborn.player.coachTrust = 55;
  const year = reborn.player.seasonYear;
  return { reborn, year, card: nextSeasonCard(reborn, { year: year + 1, players: ROWS }) };
};
const press = (selector, dataset) => ({ target: { closest: (sel) => (sel.includes(selector) ? { dataset } : null) } });

test("1. the card says what asking means, offers the three asks, and no team until one is chosen", () => {
  const { reborn, year, card } = state();
  const en = tradeHtml({ reborn, year, rows: ROWS, card, ui: { motive: null, pick: null }, lang: "en" });
  assert.match(en, /Seek a trade/);
  assert.match(en, /Asking is not a promise\. A new team does not promise you a start either/);
  assert.match(en, /One request an offseason/);
  for (const m of ["minutes", "fit", "contender"]) assert.match(en, new RegExp(`data-trade-motive="${m}"`));
  assert.doesNotMatch(en, /data-trade-pick|data-trade-ask/);
  assert.doesNotMatch(en, CJK, "no Chinese on the English card");
  assert.match(tradeHtml({ reborn, year, rows: ROWS, card, ui: { motive: null, pick: null }, lang: "zh" }), /申请不代表球队一定同意/);
});

test("2. a chosen ask shows three teams with a chance label and the fact behind each; the ask button waits for a pick", () => {
  const { reborn, year, card } = state();
  for (const motive of ["minutes", "fit", "contender"]) {
    const html = tradeHtml({ reborn, year, rows: ROWS, card, ui: { motive, pick: null }, lang: "en" });
    assert.equal((html.match(/data-trade-pick=/g) || []).length, 3, motive);
    assert.match(html, /(slim|fair|good) chance/i);
    assert.match(html, /Pick a team first/);
    assert.match(html, /data-trade-ask="1" disabled/);
    assert.doesNotMatch(html, CJK);
  }
  const first = /data-trade-pick="([A-Z]{3})"/.exec(tradeHtml({ reborn, year, rows: ROWS, card, ui: { motive: "minutes", pick: null }, lang: "en" }))[1];
  const picked = tradeHtml({ reborn, year, rows: ROWS, card, ui: { motive: "minutes", pick: first }, lang: "en" });
  assert.match(picked, new RegExp(`Ask ${first} for a trade`));
  assert.doesNotMatch(picked, /data-trade-ask="1" disabled/);
});

test("3. clicks: an ask is chosen, a team is picked, the request is made once and the card shows the answer", () => {
  const { reborn, year, card } = state();
  const ui = { motive: null, pick: null };
  const ctx = { reborn, year, rows: ROWS, card, ui };
  assert.equal(tradeClick({ target: { closest: () => null } }, ctx), null, "a click that is not ours is left alone");
  assert.deepEqual(tradeClick(press("data-trade-motive", { tradeMotive: "fit" }), ctx), { ui: true });
  assert.equal(ui.motive, "fit");
  const team = /data-trade-pick="([A-Z]{3})"/.exec(tradeHtml({ reborn, year, rows: ROWS, card, ui, lang: "en" }))[1];
  assert.deepEqual(tradeClick(press("data-trade-pick", { tradePick: team }), ctx), { ui: true });
  assert.equal(ui.pick, team);
  const out = tradeClick(press("data-trade-ask", {}), ctx);
  assert.ok(out.reborn.player.tradeRequest, "the request is in the new state");
  assert.equal(out.reborn.player.tradeRequest.to, team);
  assert.deepEqual([ui.motive, ui.pick], [null, null], "the card starts clean");
  const after = tradeHtml({ reborn: out.reborn, year, rows: ROWS, card, ui, lang: "en" });
  assert.match(after, /data-testid="trade-result"/);
  assert.match(after, out.reborn.player.tradeRequest.accepted ? /said yes\. You join them when the next season starts/ : /said no\. You stay with/);
  assert.doesNotMatch(after, /data-trade-motive|data-trade-ask/, "no second request this offseason");
  assert.deepEqual(tradeClick(press("data-trade-ask", {}), { ...ctx, reborn }), { ui: true }, "asking with nothing picked does nothing");
});

test("4. a team code from outside is escaped on the card", () => {
  const { reborn, year, card } = state();
  reborn.player.tradeRequest = { year, motive: "minutes", to: "<img src=x onerror=alert(1)>", accepted: false, p: 0.3 };
  const html = tradeHtml({ reborn, year, rows: ROWS, card, ui: { motive: null, pick: null }, lang: "zh" });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /没有同意/);
});

test("5. the 'more minutes' line names the man in his way (the rotation panel's reading), not a sum of minutes nobody can picture", () => {
  const { reborn, year, card } = state();
  const html = tradeHtml({ reborn, year, rows: ROWS, card, ui: { motive: "minutes", pick: null }, lang: "en" });
  assert.match(html, /Most used at your position: [^<(]+ \([A-Z]{1,2}, OVR \d+, [\d.]+ min a game\); \d+ rotation men at or next to it/);
  assert.doesNotMatch(html, /already take/);
  assert.match(tradeHtml({ reborn, year, rows: ROWS, card, ui: { motive: "minutes", pick: null }, lang: "zh" }), /你这个位置上最常上场的是 .+（.+，OVR \d+，场均 [\d.]+ 分钟）；该位置及相邻位置共有 \d+ 名轮换球员/);
});
