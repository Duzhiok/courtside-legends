/** B400-R1: the watch-list panel and the line it adds to the free-agent window. */
import test from "node:test";
import assert from "node:assert/strict";
import { freeAgencyBoard } from "../js/modes/careerFreeAgency.js";
import { follow, recruitingBoard, settleRecruiting } from "../js/modes/careerRecruiting.js";
import { freeAgencyHtml } from "../js/ui/freeAgencyHtml.js";
import { recruitingHtml } from "../js/ui/recruitingHtml.js";
import { league, titleChaser, windowOpen } from "./helpers/freeAgencyFixture.js";

const MAN = "T0-p1";
const render = (career, lang) => recruitingHtml(recruitingBoard(career), { lang });
const met = (career) => {
  const next = structuredClone(career);
  next.season.schedule = [[{ homeId: "T3", awayId: "T0", played: true }]];
  next.season.dayIndex = 1;
  next.season.playerSeason = { [`T0:${MAN}`]: { teamId: "T0", bref: MAN, stats: { gp: 1, min: 20, pts: 10, reb: 4, ast: 2 } } };
  return settleRecruiting(next);
};

test("an empty list says so, offers a picker, and never offers to buy anyone", () => {
  for (const lang of ["zh", "en"]) {
    const html = render(league(), lang);
    assert.match(html, /data-recruiting/);
    assert.match(html, /data-action="recruit-follow"/);
    assert.doesNotMatch(html, /data-action="(fa-offer|sign|buy|trade)/, "a list you watch, not a market");
    assert.doesNotMatch(html, /undefined|NaN|\[object/);
  }
  assert.match(render(league(), "en"), /not following anyone/);
  assert.match(render(league(), "zh"), /还没有关注/);
});

test("a followed man shows his club, his deal, his form, the bond and only what the bond lets you know", () => {
  const watching = follow(league(), MAN);
  const stranger = render(watching, "en");
  assert.match(stranger, /data-recruit-card="T0-p1"/);
  assert.match(stranger, /Bond: Stranger/);
  assert.match(stranger, /do not know yet what he wants/);
  assert.match(stranger, /data-action="recruit-unfollow"/);
  const acquainted = render(met(watching), "en");
  assert.match(acquainted, /Bond: Acquaintance; seasons you met: 2031/);
  assert.match(acquainted, /Character \(game inference\)/, "one thing about him is now yours to read");
  assert.match(acquainted, /You have already met this season/);
  assert.match(acquainted, /10\.0 pts, 4\.0 reb, 2\.0 ast in 20\.0 min/);
  assert.match(render(met(watching), "zh"), /关系：认识，见过面的赛季：2031/);
});

test("a man who left the league, or joined you, ends the recruiting and says so", () => {
  const watching = follow(league(), MAN);
  const gone = structuredClone(watching);
  gone.season.teams.T0.players = gone.season.teams.T0.players.filter((card) => card.bref !== MAN);
  assert.match(render(gone, "en"), /recruiting him is over/);
  assert.match(render(gone, "zh"), /招募结束/);
  assert.match(render(gone, "en"), /data-status="gone"/);
  const card = render(gone, "en").match(/<article[^>]*data-status="gone"[\s\S]*?<\/article>/)[0];
  assert.doesNotMatch(card, /OVR|Character \(game/, "nothing about him is offered once he is gone");

  const yours = structuredClone(watching);
  const [signed] = yours.season.teams.T0.players.splice(1, 1);
  yours.season.teams.T3.players.push(signed);
  assert.match(render(yours, "en"), /nothing left to recruit/);
  assert.match(render(yours, "zh"), /没有什么可招募的了/);
});

test("a full list disables the picker and says why; names are escaped", () => {
  const career = structuredClone(league());
  career.season.teams.T0.players[1].name = '<img src=x onerror="boom()">';
  const names = ["T0-p0", "T0-p1", "T0-p2", "T0-p3", "T1-p0", "T1-p1", "T1-p2", "T1-p3"];
  const html = render(names.reduce(follow, career), "en");
  assert.match(html, /select class="recruit-pick" disabled/);
  assert.match(html, /full: stop following someone first/);
  assert.doesNotMatch(html, /<img src=x/);
});

test("in the free-agent window, a man you follow carries what you learned; a man you do not follow carries nothing extra", () => {
  const chaser = { ...titleChaser("star"), bref: "star" };
  const other = { ...titleChaser("other"), bref: "other" };
  const career = windowOpen([chaser, other]);
  const plain = freeAgencyHtml(freeAgencyBoard(career), { lang: "en" });
  assert.doesNotMatch(plain, /data-fa-recruit/);
  const watching = follow(career, "star");
  watching.management.recruiting.bonds.star = [{ year: 2030, source: "faced" }, { year: 2031, source: "faced" }];
  const html = freeAgencyHtml(freeAgencyBoard(watching), { lang: "en" });
  assert.equal((html.match(/data-fa-recruit/g) || []).length, 1, "only for the one you follow");
  assert.match(html, /You have been following him \(bond: Familiar\)/);
  assert.match(freeAgencyHtml(freeAgencyBoard(watching), { lang: "zh" }), /你早已关注他（关系：熟悉）/);
  assert.equal(freeAgencyBoard(watching).men.length, freeAgencyBoard(career).men.length);
});
