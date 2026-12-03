/** The negotiation card: what it says in each state, in both languages, and that a click turns into the right call. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRebornState } from "../js/reborn/identity.js";
import { nextSeasonCard, settleContract } from "../js/reborn/contract.js";
import { EXP_KEY, experimentOn } from "../js/core/experiments.js";
import { offerCandidates } from "../js/reborn/teamOffers.js";
import { requestTrade, tradeCandidates } from "../js/reborn/teamchange.js";
import { negotiationClick, negotiationHtml } from "../js/ui/reborn/negotiationView.js";
import { offersHtml } from "../js/ui/reborn/offersView.js";
import { tradeHtml } from "../js/ui/reborn/tradeView.js";

const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
const CJK = /[\u4e00-\u9fff\uff0c\uff1a\uff08\uff09\u3001\u3002\u300c\u300d]/;
const memory = (initial) => {
  const map = new Map(initial === undefined ? [] : [[EXP_KEY, initial]]);
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

/** A season log, game by game, for the year just played — with a Game Score, the role-ask evidence. */
const log = (year, games, per) => Array.from({ length: games }, (_, i) => ({
  year, game: i + 1, min: per.min, pts: per.pts, reb: per.reb ?? 0, ast: per.ast ?? 0, gs: per.gs ?? 8, stl: 0, blk: 0, started: false, won: false,
}));
const SCORER = { min: 25, pts: 12, reb: 4, ast: 3, gs: 8 };
const STAR = { min: 32, pts: 18, reb: 6, ast: 5, gs: 11 };

const hero = (seed, trust = 40, per = SCORER) => {
  const reborn = createRebornState(seed, ROWS);
  reborn.player.coachTrust = trust;
  const year = reborn.player.seasonYear;
  reborn.player.seasonLog = log(year, 82, per);
  const card = nextSeasonCard(reborn, { year: year + 1, players: ROWS });
  return { reborn, year, card };
};
/** A hero with at least one offer (roster luck varies by seed, so search — the assertions are on the hero found). */
function withOffers(per = SCORER) {
  for (let i = 0; i < 40; i++) {
    const h = hero(`neg-view-${per.gs}-${i}`);
    const list = offerCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card });
    if (list.length >= 1) return { ...h, list };
  }
  throw new Error("no hero with offers in 40 tries");
}
const settled = (h) => ({ ...h, reborn: settleContract(h.reborn, { year: h.year }).reborn });
const press = (selector, dataset) => ({ target: { closest: (sel) => (sel.includes(selector) ? { dataset } : null) } });
const ui = () => ({ ask: "role:rotation", last: null });
const html = (h, u = ui(), lang = "en", offersOn = true) => negotiationHtml({ reborn: h.reborn, year: h.year, rows: ROWS, card: h.card, ui: u, offersOn, lang });
const click = (h, u, event) => negotiationClick(event, { reborn: h.reborn, year: h.year, rows: ROWS, card: h.card, ui: u });

test("1. the card says what is on the table, and the talk line is free: each row says what the team would say", () => {
  const h = settled(withOffers());
  const en = html(h);
  assert.match(en, /Negotiate your contract/);
  assert.match(en, /starting trust and the cut line/);
  assert.match(en, /not money or years/);
  assert.match(en, /two rounds per team/);
  assert.match(en, /failed ask leaves the base offer standing/);
  assert.match(en, /only signing spends this offseason/);
  assert.match(en, /Start at Rotation \(trust 50\)/);
  assert.match(en, /Start at Starter \(trust 75\)/);
  assert.match(en, /cut only below trust 20/);
  assert.match(en, /data-neg-ask-now=/, "each row has an ask button for the picked ask");
  assert.match(en, /If you asked now:/, "the talk line is visible without asking");
  assert.match(en, /Their best at .* there is \d+; you are \d+/, "the fit fact, in tradeView's wording");
  assert.doesNotMatch(en, CJK, "no Chinese on the English card");
  const zh = html(h, ui(), "zh");
  assert.match(zh, /谈判合同/);
  assert.match(zh, /起步轮换（信任 50）/);
  assert.match(zh, /如果你现在去问/);
});

test("2. a settled hero with no offers still has a row to negotiate on: his own team", () => {
  const h = settled(hero("neg-view-resign-1"));
  const en = html(h, ui(), "en", false); // offers off: only the re-sign row
  assert.match(en, /data-neg-ask-now=/);
  assert.doesNotMatch(en, /Nobody to negotiate with/);
  const cut = settled(hero("neg-view-cut-1", 10));
  const cutHtml = html(cut, ui(), "en", false);
  assert.match(cutHtml, /Nobody to negotiate with/, "cut and no offers: nobody to talk to, honestly said");
  assert.doesNotMatch(cutHtml, /data-neg-ask-now=/);
});

test("3. clicks: the picker switches the ask, and asking strikes a one-step deal — the record, the move, the words", () => {
  const h = settled(withOffers());
  const u = ui();
  const ctx = { reborn: h.reborn, year: h.year, rows: ROWS, card: h.card, ui: u };
  assert.equal(negotiationClick({ target: { closest: () => null } }, ctx), null, "a click that is not ours is left alone");
  const picked = negotiationClick(press("data-neg-ask", { negAsk: "security" }), ctx);
  assert.deepEqual(picked, { ui: true });
  assert.equal(u.ask, "security");
  assert.equal(u.last, null, "switching the ask clears the last answer");
  u.ask = "role:rotation";
  const to = h.list[0].teamId;
  const asked = click(h, u, press("data-neg-ask-now", { negAskNow: to }));
  assert.equal(asked.reborn.player.negotiation.outcome, "struck");
  assert.equal(asked.reborn.player.negotiation.negotiatedTrust, 50);
  assert.equal(asked.reborn.player.negotiation.rounds, 1);
  assert.deepEqual(asked.reborn.player.transfer, { year: h.year, from: h.reborn.player.teamId, to, motive: "offer" });
  assert.equal(u.last.to, to);
  assert.equal(u.last.result.verdict, "grant");
  const after = html({ ...h, reborn: asked.reborn }, u);
  assert.match(after, /data-testid="negotiation-result"/, "the struck deal is shown on the card");
  assert.match(after, /start at &quot;Rotation&quot; \(trust 50\)/);
  assert.match(after, /a chance, not a promotion/);
  assert.doesNotMatch(after, /data-neg-ask-now=/, "no more asking once the deal is struck");
});

test("4. two steps: the first ask leaves the deal open with a take button, and taking strikes at the interim tier", () => {
  const h = settled(withOffers(STAR));
  const u = ui();
  u.ask = "role:starter";
  const to = h.list[0].teamId;
  const first = click(h, u, press("data-neg-ask-now", { negAskNow: to }));
  assert.equal(first.reborn.player.negotiation.outcome, "open");
  assert.equal(first.reborn.player.negotiation.grantedTier, "rotation");
  assert.match(html({ ...h, reborn: first.reborn }, u), /data-neg-take=/, "the interim grant can be taken");
  assert.match(html({ ...h, reborn: first.reborn }, u), /Take the &quot;Rotation&quot; deal/);
  const taken = negotiationClick(press("data-neg-take", { negTake: to }), { reborn: first.reborn, year: h.year, rows: ROWS, card: h.card, ui: u });
  assert.equal(taken.reborn.player.negotiation.outcome, "struck");
  assert.equal(taken.reborn.player.negotiation.negotiatedTrust, 50);
  assert.equal(taken.reborn.player.negotiation.rounds, 1, "taking spends no round");
});

test("5. the slot locks the card both ways: after a trade request, and after striking a re-sign", () => {
  const h = settled(withOffers());
  const [pick] = tradeCandidates(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes" });
  const asked = requestTrade(h.reborn, { players: ROWS, year: h.year, card: h.card, motive: "minutes", to: pick.teamId });
  const askedHtml = html({ ...h, reborn: asked.reborn });
  assert.match(askedHtml, /data-testid="negotiation-result"/);
  assert.match(askedHtml, /cannot negotiate this offseason/);
  assert.doesNotMatch(askedHtml, /data-neg-ask-now=/);
  // And a struck re-sign locks the offers and trade cards the same way.
  const struck = negotiationClick(
    press("data-neg-ask-now", { negAskNow: h.reborn.player.teamId }),
    { reborn: h.reborn, year: h.year, rows: ROWS, card: h.card, ui: ui() },
  );
  assert.equal(struck.reborn.player.negotiation.outcome, "struck");
  const lockedOffers = offersHtml({ reborn: struck.reborn, year: h.year, rows: ROWS, card: h.card, lang: "en" });
  assert.match(lockedOffers, /data-testid="offers-result"/);
  assert.match(lockedOffers, /struck a negotiated deal/);
  assert.doesNotMatch(lockedOffers, /data-offer-accept/);
  const lockedTrade = tradeHtml({ reborn: struck.reborn, year: h.year, rows: ROWS, card: h.card, ui: { motive: null, pick: null }, lang: "en" });
  assert.match(lockedTrade, /data-testid="trade-result"/);
  assert.match(lockedTrade, /struck a negotiated deal/);
  assert.doesNotMatch(lockedTrade, /data-trade-motive/);
});

test("6. old saves show nothing: no negotiation field, no struck line; a last-year deal is history", () => {
  const h = withOffers();
  assert.equal(h.reborn.player.negotiation, undefined);
  assert.doesNotMatch(html(h), /negotiation-result/);
  const stale = structuredClone(h.reborn);
  stale.player.negotiation = { year: h.year - 1, to: h.list[0].teamId, ask: { kind: "role", tier: "rotation" }, rounds: 1, roundsByTeam: { [h.list[0].teamId]: 1 }, outcome: "struck", grantedTier: "rotation", negotiatedTrust: 50 };
  assert.doesNotMatch(html({ ...h, reborn: stale }), /negotiation-result/);
});

test("7. the experiment registers: ?exp=negotiate turns it on, ?exp=off clears it, an unknown name never does, default is off", () => {
  assert.equal(experimentOn("negotiate", { search: "", storage: memory() }), false, "default path: off");
  assert.equal(experimentOn("negotiate", { search: "?exp=negotiate", storage: memory() }), true);
  assert.equal(experimentOn("negotiate", { search: "?exp=off", storage: memory('["negotiate"]') }), false);
  assert.equal(experimentOn("negotiate", { search: "?exp=typo", storage: memory() }), false);
});

test("8. accepting an offer on negotiated terms is still an offer, not a trade — it never settles a 'trade me' promise", () => {
  const h = settled(withOffers());
  const to = h.list[0].teamId;
  const out = click(h, ui(), press("data-neg-ask-now", { negAskNow: to }));
  assert.equal(out.reborn.timeline.events.at(-1).event, "offer_accepted");
  assert.equal(out.reborn.timeline.events.filter((e) => e.event === "trade").length, 0);
});
