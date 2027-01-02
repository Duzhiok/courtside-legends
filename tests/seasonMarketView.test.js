// B61 step 9: the season market tab's markup is a pure function of the season (js/ui/seasonMarketView.js). These tests build a real
// season and assert what the tab says and which buttons it enables; renderSeasonMarket in app.js only prepares the season, deals the
// offers, writes this onto the page and wires the buttons.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PLAYERS, seasonToCard } from "../js/data/players.js";
import { buildCareerSpanIndex } from "../js/data/careerArc.js";
import { historicalSeason } from "../js/data/historicalSeasons.js";
import { setLang } from "../js/i18n.js";
import { buildCpuTeamForYear, createSeason } from "../js/engine/season.js";
import { SEASON_APRON, SEASON_MAX_ROSTER, payrollSummary, signFreeAgent } from "../js/engine/seasonMarket.js";
import { LISTING_PREFERENCES, setListingPref } from "../js/engine/tradeListing.js";
import { listPlayerForTrade } from "../js/engine/tradeProposals.js";
import { marketHtml } from "../js/ui/seasonMarketView.js";

const YEAR = 2004;
const ROWS = JSON.parse(readFileSync(new URL("../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
if (!PLAYERS.some((p) => p.season === YEAR)) PLAYERS.push(...ROWS.filter((r) => r.season === YEAR).map(seasonToCard));

function freshSeason() {
  const meta = historicalSeason(YEAR).teams[0];
  return createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(YEAR, meta, new Set()), mode: "historical", year: YEAR, seed: 11 });
}
const nobody = () => [];
const render = (st, over = {}) => {
  const you = st.teams[st.userTeamId];
  return marketHtml(st, { you, pay: payrollSummary(you), proposals: [], managed: false, learnedOf: nobody, ...over });
};
// Scale the user's payroll to `target` so the signing rules are the only thing that varies.
function atPayroll(st, target) {
  const you = st.teams[st.userTeamId];
  const k = target / payrollSummary(you).payroll;
  for (const p of you.players) p.salary = Math.max(1, (Number(p.salary) || 8) * k);
  return st;
}
const signButtons = (html) => [...html.matchAll(/<button[^>]*data-sign="[^"]*"[^>]*>/g)].map((m) => m[0]);
const enabled = (buttons) => buttons.filter((b) => !/\sdisabled\b/.test(b)).length;

test("the tab has its five sections, the cap card reads the real roster, and the free agents are capped at 48", () => {
  setLang("zh");
  const st = freshSeason();
  const html = render(st);
  const n = st.teams[st.userTeamId].players.length;
  assert.match(html, new RegExp(`名单 <strong>${n}</strong>/${SEASON_MAX_ROSTER}`));
  for (const marker of ["sm-cap-card", "sm-staff", "我的阵容 · 裁人", "球员自由市场 · 签约", "收到的交易请求", "sm-trade"]) assert.ok(html.includes(marker), marker);
  assert.ok(signButtons(html).length > 0, "free agents are listed");
  const deep = freshSeason();
  for (let i = 0; deep.freeAgents.length < 60; i += 1) deep.freeAgents.push({ ...deep.freeAgents[i % deep.freeAgents.length], id: `extra-${i}` });
  assert.equal(signButtons(render(deep)).length, 48, "a deep free-agent pool shows its best 48");
  assert.equal([...html.matchAll(/data-cut="/g)].length, n, "one cut button per rostered player");
});

test("a signing is possible only with a roster spot and cap room (the roster limit is the one varying here)", () => {
  setLang("zh");
  const roomy = atPayroll(freshSeason(), 60);
  assert.ok(enabled(signButtons(render(roomy))) > 0, "cheap payroll + free spot: signings are open");
  const full = atPayroll(freshSeason(), 60);
  const you = full.teams[full.userTeamId];
  while (you.players.length < SEASON_MAX_ROSTER && full.freeAgents.length) { const fa = full.freeAgents.shift(); fa.salary = 1; you.players.push(fa); }
  assert.equal(you.players.length, SEASON_MAX_ROSTER);
  assert.equal(enabled(signButtons(render(full))), 0, "a full roster closes every Sign button");
  const broke = atPayroll(freshSeason(), SEASON_APRON + 50);
  assert.equal(enabled(signButtons(render(broke))), 0, "over the hard cap nothing can be signed");
});

test("a listed player shows the chip, the unlist button and the sale preference; an unmet preference earns a note", () => {
  setLang("zh");
  const st = freshSeason();
  const [first, second] = st.teams[st.userTeamId].players;
  assert.doesNotMatch(render(st), /已挂牌|sm-list-pref/);
  listPlayerForTrade(st, first.id, "zh");
  const html = render(st);
  assert.match(html, /已挂牌/);
  assert.match(html, new RegExp(`data-list-trade="${first.id}"[^>]*>取消挂牌`));
  assert.match(html, new RegExp(`data-list-pref="${first.id}"`));
  assert.doesNotMatch(html, /unmet-listing/, "the default preference never complains");
  listPlayerForTrade(st, second.id, "zh");
  const picky = Object.keys(LISTING_PREFERENCES).find((k) => k !== "any");
  setListingPref(st, second.id, picky, "zh");
  assert.match(render(st, { proposals: [] }), /unmet-listing/, "a preference with no offer answering it is said out loud");
  const answered = render(st, { proposals: [{ id: "p1", giveIds: [second.id], fromTeamName: "X", targetName: "Y", reason: "r", receivePlayers: [], offerPicks: [] }] });
  assert.doesNotMatch(answered, /unmet-listing/, "...and not when a proposal already covers him");
});

test("pick swaps only show for a managed career; learned skills come from the caller", () => {
  setLang("zh");
  const st = freshSeason();
  assert.doesNotMatch(render(st, { managed: false }), /sm-picks/);
  assert.match(render(st, { managed: true }), /sm-picks/);
  assert.doesNotMatch(render(st), /learned-badge/);
  assert.match(render(st, { learnedOf: (p) => (p === st.teams[st.userTeamId].players[0] ? ["x"] : []) }), /learned-badge/);
});

test("proposals render as cards with their actions, and a second-round offer cannot be countered", () => {
  setLang("zh");
  const st = freshSeason();
  const offer = (id, round) => ({ id, round, giveIds: [], fromTeamName: "Rivals", targetName: "Star", reason: "needs a star", receivePlayers: [], offerPicks: [] });
  const html = render(st, { proposals: [offer("a", 1), offer("b", 2)] });
  assert.equal([...html.matchAll(/class="trade-proposal-card"/g)].length, 2);
  assert.match(html, /2 份待处理/);
  assert.equal([...html.matchAll(/data-trade-proposal-action="counter"/g)].length, 1, "only the first-round offer has a Counter button");
  assert.match(render(st), /暂无新报价/);
});

test("coach and opponent-team names are escaped, and the English page says it in English", () => {
  setLang("zh");
  const st = freshSeason();
  st.teams[st.userTeamId].coach = { id: "c1", name: "<b>Coach</b>", season: 2004 };
  const rival = Object.keys(st.teams).find((id) => id !== st.userTeamId);
  st.teams[rival].name = "<i>Rivals</i>";
  const html = render(st);
  assert.ok(!html.includes("<b>Coach</b>") && html.includes("&lt;b&gt;Coach&lt;/b&gt;"), "coach name escaped");
  assert.ok(!html.includes("<i>Rivals</i>") && html.includes("&lt;i&gt;Rivals&lt;/i&gt;"), "opponent team name escaped");
  setLang("en");
  const en = render(freshSeason());
  setLang("zh");
  assert.match(en, /Salary cap/);
  assert.match(en, /Trade offers received/);
  assert.doesNotMatch(en, /工资帽|收到的交易请求/);
});

test("S-P1-1: the trade-market team dropdown escapes the name and the id of the opposing teams", () => {
  setLang("zh");
  const st = freshSeason();
  const rival = Object.keys(st.teams).find((id) => id !== st.userTeamId);
  st.teams[rival].name = "<img src=x onerror=1>";
  st.teams['x"><script>1</script>'] = st.teams[rival]; // the dropdown's value is the team's key in the season
  delete st.teams[rival];
  const html = render(st);
  assert.ok(!html.includes("<script>1</script>") && !html.includes("<img src=x"), "nothing from the imported save reaches the page as markup");
  assert.ok(html.includes("&lt;img src=x onerror=1&gt;"), "the name is there, escaped");
  assert.ok(html.includes("&quot;&gt;&lt;script&gt;"), "the id is escaped inside the attribute");
});

test("a free agent from a crafted save cannot put markup on the page (name, positions, the market line and the upside text)", () => {
  setLang("zh");
  const st = freshSeason();
  const evil = "<img src=x onerror=1>";
  Object.assign(st.freeAgents[0], { name: evil, pos: "<b>PG</b>", market: { salaryEst: 5e6, leagueAvg: 5e6, salaryMult: "<u>9</u>" } });
  const you = st.teams[st.userTeamId];
  Object.assign(you.players[0], { name: evil, playPos: "<i>C</i>" });
  const html = render(st);
  for (const raw of ["<img src=x", "<b>PG</b>", "<u>9</u>", "<i>C</i>"]) assert.ok(!html.includes(raw), `${raw} did not reach the page raw`);
  assert.ok(html.includes("&lt;img src=x onerror=1&gt;"), "the name is still shown, escaped");
});

// B93 (Muse): 6576ab63 escaped the free agent's market line but not the roster row's (salaryLine runs the same marketMeta), and the ids that sit
// inside data-* attributes, the season fields and the day were never escaped (st.year too, but a non-integer year makes picksOwnedBy throw before the page is drawn). Each hostile value gets its OWN custom tag (no real page
// ever has an <x-...> element), so a miss names the field and cannot be mistaken for markup the page legitimately contains.
test("B93: every save-controlled value on the market tab is escaped -- roster salary line, ids inside attributes, seasons and the day", () => {
  setLang("zh");
  const st = freshSeason();
  const you = st.teams[st.userTeamId];
  const mark = (name) => `<x-${name}>`;
  const asAttr = (name) => `q"><x-${name}>`; // an id that tries to close its attribute and open a tag
  Object.assign(you.players[0], { season: mark("roster-season"), id: asAttr("roster-id"), market: { salaryEst: 5e6, leagueAvg: 5e6, salaryMult: mark("roster-salary") } });
  listPlayerForTrade(st, you.players[0].id); // a listed player also gets the sale-preference select, which carries the id too
  Object.assign(st.freeAgents[0], { season: mark("fa-season"), id: asAttr("fa-id") });
  st.staffMarket = { coaches: [{ id: asAttr("coach-id"), name: "Coach", season: mark("coach-season") }], assistants: [{ id: asAttr("asst-id"), name: "Asst", season: mark("asst-season") }] };
  st.dayIndex = mark("day");
  const offer = { id: asAttr("proposal-id"), round: 1, giveIds: [], fromTeamName: "Rivals", targetName: "Star", reason: "r", receivePlayers: [], offerPicks: [] };
  const html = render(st, { proposals: [offer], managed: true });
  const names = ["roster-season", "roster-id", "roster-salary", "fa-season", "fa-id", "coach-id", "coach-season", "asst-id", "asst-season", "day", "proposal-id"];
  for (const n of names) {
    assert.ok(!html.includes(`<x-${n}>`), `${n}: did not reach the page as a tag`);
    assert.ok(html.includes(`&lt;x-${n}&gt;`), `${n}: is still shown, escaped`);
  }
  assert.doesNotMatch(html, /<x-/, "no hostile tag of any kind");
  // and an id with a quote cannot close its own attribute: the button still carries the whole id
  assert.match(html, /data-cut="q&quot;&gt;&lt;x-roster-id&gt;"/);
  assert.match(html, /data-list-pref="q&quot;&gt;&lt;x-roster-id&gt;"/);
});

test("B93: the pick swap section also escapes the owner team's name when a pick came from another team", () => {
  setLang("zh");
  const st = freshSeason();
  const other = Object.keys(st.teams).find((id) => id !== st.userTeamId);
  st.teams[other].name = "<x-pick-owner>";
  st.pickOwnership = { [st.year]: { [other]: st.userTeamId } }; // the user holds that team's first-rounder, as after a pick swap
  const html = render(st, { managed: true });
  assert.ok(html.includes("&lt;x-pick-owner&gt;"), "the owner is named, escaped");
  assert.doesNotMatch(html, /<x-pick-owner>/);
});

test("B459 slice 6: a sign button is enabled exactly when the market would accept that signing (one rule, asked by the screen and by the engine)", () => {
  setLang("en");
  let open = 0;
  let shut = 0;
  for (const target of [60, 1900, 2150, 2290, 2400]) {
    const st = atPayroll(freshSeason(), target);
    const you = st.teams[st.userTeamId];
    while (you.players.length >= SEASON_MAX_ROSTER) you.players.pop(); // the roster limit is not what varies here
    const buttons = signButtons(render(st));
    assert.ok(buttons.length > 0);
    for (const button of buttons) {
      const id = button.match(/data-sign="([^"]*)"/)[1];
      const accepted = signFreeAgent(structuredClone(st), id, "en").ok;
      assert.equal(!/\sdisabled\b/.test(button), accepted, `payroll ~${target}, free agent ${id}`);
      if (accepted) open += 1; else shut += 1;
    }
  }
  assert.ok(open > 0 && shut > 0, `the payroll sweep shows both states (${open} open, ${shut} shut)`);
});
