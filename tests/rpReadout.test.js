// B115④ reputation points (RP), S1 first slice (?exp=rp): a pure derived
// readout — account level + title, coach legacy tier, gold-challenge titles,
// finished Reborn careers — on the account page. No new field, no settle,
// no RP total, no engine change; a fresh account shows Lv.1 plus honest
// "no record" lines, never a fabricated history.
import test from "node:test";
import assert from "node:assert/strict";
import { experimentOn } from "../js/core/experiments.js";
import { levelSnapshot } from "../js/data/accountLevel.js";
import { rpLine, rpReadout } from "../js/reborn/reputationPoints.js";
import { myWorldHtml } from "../js/ui/myWorldView.js";

const CJK = /[\u4e00-\u9fff]/;

const memory = (json = "[]") => {
  let value = json;
  return { getItem: () => value, setItem: (_, v) => { value = v; }, removeItem: () => { value = "[]"; } };
};

/** A level snapshot for `totalXp` (the same snapshot the account page renders). */
const snap = (totalXp) => levelSnapshot({ axp: { totalXp } }, "zh");

/** A coach stint line, as buildLegacy reads it. */
const stint = ({ seasons, wins, losses, championships, startYear = 1995, teamId = "CHI" }) =>
  ({ seasons, wins, losses, championships, startYear, teamId });

/** A hall-of-fame coach: 7 titles, .700, 30 seasons, reputation 100 → score 144. */
const hofCoach = { reputation: 100, stints: [stint({ seasons: 30, wins: 574, losses: 246, championships: 7 })] };
/** A solid coach: 3 titles, .610, 10 seasons → score 52. */
const solidCoach = { reputation: 0, stints: [stint({ seasons: 10, wins: 500, losses: 320, championships: 3, startYear: 2015, teamId: "LAL" })] };
/** A hire poached before opening night: no finished season, no legacy at all. */
const noSeasonCoach = { reputation: 0, stints: [stint({ seasons: 0, wins: 0, losses: 0, championships: 0, startYear: 2020 })] };

/** A finished gold-challenge run's archive entry (only kind/outcome are read here). */
const title = (tier = "gold") => ({ kind: "career", tier, outcome: "champion", finishedAt: 1 });
const eliminated = () => ({ kind: "career", tier: "gold", outcome: "eliminated", finishedAt: 2 });
const duel = () => ({ kind: "duel", tier: "duel", outcome: "duel", finishedAt: 3 });

const FULL = {
  level: snap(237650), // Lv.50 累计 237,650 XP → 名人堂候选
  account: { rebornLegends: [{ id: "a" }] },
  archive: [title(), title("playoff15"), eliminated(), duel()],
  coach: hofCoach,
};

test("the experiment registers: ?exp=rp turns it on, ?exp=off clears it, an unknown name never does", () => {
  assert.equal(experimentOn("rp", { search: "?exp=rp", storage: memory() }), true);
  assert.equal(experimentOn("rp", { search: "?exp=off", storage: memory('["rp"]') }), false);
  assert.equal(experimentOn("rp", { search: "?exp=typo", storage: memory() }), false);
});

test("all five facts assemble into one line, in both languages", () => {
  const r = rpReadout(FULL);
  assert.deepEqual(r.level, { level: 50, title: "名人堂候选", titleEn: "Hall of Fame Candidate" });
  assert.deepEqual(r.coachLegacy, { score: 144, tier: "hall-of-fame" });
  assert.equal(r.goldTitles, 2, "both ladder tiers count; the eliminated run and the duel do not");
  assert.equal(r.rebornEnds, 1);
  assert.equal(
    rpLine(r, "zh"),
    "殿堂积分读数：Lv.50 名人堂候选 · 教练生涯：名人堂级教头 · 金币挑战赛夺冠 ×2 · Reborn 生涯终结 ×1",
  );
  assert.equal(
    rpLine(r, "en"),
    "Hall Points readout: Lv.50 Hall of Fame Candidate · Coaching legacy: Hall of Fame Coach · Gold Challenge titles ×2 · Reborn careers ended ×1",
  );
  assert.equal(CJK.test(rpLine(r, "en")), false, "no Chinese residue in the English line");
});

test("the coach tier is the legacyScore tier, not a new RP grade — a solid coach reads solid", () => {
  const r = rpReadout({ ...FULL, coach: solidCoach });
  assert.deepEqual(r.coachLegacy, { score: 52, tier: "solid" });
  assert.match(rpLine(r, "zh"), /教练生涯：稳健的主教练/);
  assert.match(rpLine(r, "en"), /Coaching legacy: A Solid Head Coach/);
});

test("a fresh account is honest: Lv.1 plus three no-record lines, never a fabricated history", () => {
  const r = rpReadout({ level: snap(0), account: {}, archive: [], coach: null });
  assert.deepEqual(r.level, { level: 1, title: "新秀", titleEn: "Rookie" });
  assert.equal(r.coachLegacy, null);
  assert.equal(r.goldTitles, null, "an empty archive is no record, not zero titles");
  assert.equal(r.rebornEnds, null, "no rebornLegends field is no record, not zero careers");
  assert.equal(
    rpLine(r, "zh"),
    "殿堂积分读数：Lv.1 新秀 · 教练生涯：无记录 · 金币挑战赛夺冠：无记录 · Reborn 生涯终结：无记录",
  );
  assert.equal(
    rpLine(r, "en"),
    "Hall Points readout: Lv.1 Rookie · Coaching legacy: No record · Gold Challenge titles: No record · Reborn careers ended: No record",
  );
});

test("old saves without the fields read as no record, never a crash", () => {
  const r = rpReadout({ level: null, account: {}, archive: undefined, coach: null });
  assert.equal(r.level, null);
  assert.equal(r.coachLegacy, null);
  assert.equal(r.goldTitles, null);
  assert.equal(r.rebornEnds, null);
  assert.match(rpLine(r, "zh"), /账号等级：无记录/);
  assert.equal(rpLine(undefined, "zh"), "殿堂积分读数：账号等级：无记录 · 教练生涯：无记录 · 金币挑战赛夺冠：无记录 · Reborn 生涯终结：无记录");
  assert.equal(rpLine(undefined, "en"), "Hall Points readout: Account level: No record · Coaching legacy: No record · Gold Challenge titles: No record · Reborn careers ended: No record");
});

test("a non-empty archive with no champions is an honest zero, not no-record", () => {
  const r = rpReadout({ level: snap(0), account: {}, archive: [eliminated(), duel()], coach: null });
  assert.equal(r.goldTitles, 0, "finished runs are on record; none of them won");
  assert.match(rpLine(r, "zh"), /金币挑战赛夺冠 ×0/);
});

test("a coach with no finished season has no legacy — never the brief tier for a career that never happened", () => {
  const r = rpReadout({ level: snap(0), account: {}, archive: [], coach: noSeasonCoach });
  assert.equal(r.coachLegacy, null, "buildLegacy alone would say brief at score 0; the readout suppresses it");
  assert.match(rpLine(r, "zh"), /教练生涯：无记录/);
  assert.doesNotMatch(rpLine(r, "zh"), /昙花一现/);
});

test("an account with the legends field but no retirements yet reads zero", () => {
  const r = rpReadout({ level: snap(0), account: { rebornLegends: [] }, archive: [], coach: null });
  assert.equal(r.rebornEnds, 0);
  assert.match(rpLine(r, "zh"), /Reborn 生涯终结 ×0/);
});

test("no RP total, no currency: the readout carries no number that could be mistaken for a balance", () => {
  const r = rpReadout(FULL);
  assert.equal(r.total, undefined, "no rp.total in S1");
  assert.equal(rpLine(r, "zh").includes("¤"), false, "no gold sign in the line");
  assert.doesNotMatch(rpLine(r, "zh"), /RP\s*\d|积分\s*\d/, "no RP number of its own — only counts of events");
});

const PAGE = (rp) => myWorldHtml(
  { identity: { name: "Z", hometown: "", bio: "", guest: false }, legacy: null, frames: [], level: snap(237650), rp },
  "zh",
);

test("default-path fingerprint: flag off is bit-for-bit the old render; flag on adds only the readout line", () => {
  const off = PAGE(null);
  const on = PAGE(rpLine(rpReadout(FULL), "zh"));
  assert.equal(off.includes("rp-readout"), false, "no readout without the flag");
  assert.equal(off.includes("殿堂积分"), false);
  assert.ok(on.includes('data-testid="rp-readout"'), "the line is mounted");
  assert.ok(on.includes("殿堂积分读数：Lv.50 名人堂候选"), "zh line, all five facts");
  const strip = (html) => html.replace(/<p class="mw-rp" data-testid="rp-readout">.*?<\/p>/, "");
  assert.equal(strip(on), off, "on minus the one added line is bit-for-bit the off render");
});
