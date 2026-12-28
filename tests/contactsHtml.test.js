/** B400-R2: the chat block, the role line and the contacts panel (ui/contactsHtml.js). */
import test from "node:test";
import assert from "node:assert/strict";
import { chat, contactsBoard } from "../js/modes/careerContacts.js";
import { follow, recruitingBoard, settleRecruiting, unfollow } from "../js/modes/careerRecruiting.js";
import { chatBlockHtml, contactsHtml, entryExtraHtml, roleLineHtml } from "../js/ui/contactsHtml.js";
import { recruitingHtml } from "../js/ui/recruitingHtml.js";
import { league } from "./helpers/freeAgencyFixture.js";
import { MAN, faceT0, playing, withBaseline } from "./helpers/recruitingFixture.js";

const open = () => settleRecruiting(playing(follow(league(), MAN), faceT0));
const person = (career) => contactsBoard(career).people[MAN];
const BAD = /undefined|NaN|\[object|nothing-new|no-data|\basked\b|null/;
const CJK = /[\u3000-\u9fff\uff00-\uffef]/;

function done(choice, wantOpen, base = open()) {
  for (let i = 0; i < 500; i += 1) {
    const career = chat({ ...base, careerId: `u${i}` }, MAN, choice);
    if (career.management.recruiting.chats.at(-1).open === wantOpen) return career;
  }
  throw new Error("no seed");
}

test("an open chat shows the club, the day, and four real buttons that name the man and the choice; a role with no data is disabled with its reason", () => {
  for (const lang of ["zh", "en"]) {
    const html = chatBlockHtml(MAN, person(open()), lang);
    assert.match(html, /data-chat-open="T0-p1"/);
    const buttons = [...html.matchAll(/<button[^>]*data-action="recruit-chat"[^>]*data-bref="T0-p1" data-choice="(\w+)"([^>]*)>/g)];
    assert.deepEqual(buttons.map((m) => m[1]), ["game", "role", "future", "touch"]);
    assert.deepEqual(buttons.filter((m) => m[2].includes("disabled")).map((m) => m[1]), ["role"]);
    assert.match(html, lang === "en" ? /Club T0/ : /Club T0/);
    assert.doesNotMatch(html, BAD);
    if (lang === "en") assert.doesNotMatch(html.replace(/<[^>]*>/g, ""), CJK, "English has no Chinese text or full-width punctuation");
    assert.match(html, lang === "en" ? /You may skip it/ : /不聊也行/);
  }
});

test("a role chat is offered once there is a real baseline, and the disabled reasons read as sentences", () => {
  const base = withBaseline(open(), { minutes: 5 });
  const html = chatBlockHtml(MAN, person(base), "en");
  assert.equal([...html.matchAll(/data-choice="role"([^>]*)>/g)][0][1].includes("disabled"), false);
  const next = withBaseline(playing(done("role", true, base), { nights: [[["T3", "T0", true]], [["T3", "T0", true]]], rows: [["T0", MAN, 2]], dayIndex: 2 }), { minutes: 5 });
  assert.match(chatBlockHtml(MAN, person(next), "en"), /already asked about his role this season/);
  assert.match(chatBlockHtml(MAN, person(next), "zh"), /你已经问过他的角色/);
});

test("every kind of finished chat says what happened, in both languages, and never claims more than it did", () => {
  const base = withBaseline(open(), { minutes: 5 });
  const cases = [["game", true, /got on well/, /聊得很投机/], ["game", false, /did not change/, /没有变化/], ["touch", true, /agreed to stay in touch/, /答应保持联系/], ["touch", false, /not ready/, /不太想/],
    ["role", true, /minutes are well below/, /明显少于/], ["role", false, /did not want to talk about his role/, /不想谈自己的角色/],
    ["future", true, /told you what he wants/, /他愿意谈他想要的/], ["future", false, /did not say much/, /没有多说/]];
  for (const [choice, wantOpen, en, zh] of cases) {
    const career = done(choice, wantOpen, base);
    const after = playing(career, { nights: [[["T3", "T0", true]], [["T3", "T1", true]]], rows: [["T0", MAN, 1]], dayIndex: 2 });
    assert.match(chatBlockHtml(MAN, person(after), "en"), en, `${choice}/${wantOpen} en`);
    assert.match(chatBlockHtml(MAN, person(after), "zh"), zh, `${choice}/${wantOpen} zh`);
    assert.doesNotMatch(chatBlockHtml(MAN, person(after), "en"), BAD);
    assert.doesNotMatch(chatBlockHtml(MAN, person(after), "en").replace(/<[^>]*>/g, ""), CJK);
    assert.doesNotMatch(chatBlockHtml(MAN, person(after), "zh"), BAD);
  }
});

test("with nothing to offer or show the block is empty; garbage input never throws or prints a raw value", () => {
  assert.equal(chatBlockHtml(MAN, null, "en"), "");
  assert.equal(chatBlockHtml(MAN, { chat: null, last: null }, "zh"), "");
  assert.equal(roleLineHtml(null, "en"), "");
  assert.equal(entryExtraHtml(MAN, undefined, "en"), "");
  assert.doesNotMatch(chatBlockHtml('a"><img src=x>', { chat: { night: 0, teamName: "<b>Bad</b>", choices: [{ id: "game", enabled: true, why: null }] }, last: null }, "en"), /<img|<b>Bad/);
});

test("the role line is live once he trusts you and otherwise only what he told you, with the year and a warning that it may have changed", () => {
  assert.match(roleLineHtml({ state: "short", live: true, year: 2031 }, "en"), /right now \(from this season's real minutes\): his minutes are well below/);
  assert.match(roleLineHtml({ state: "fair", live: false, year: 2030 }, "en"), /In 2030 he told you: .*it may have changed/);
  assert.match(roleLineHtml({ state: "more", live: false, year: 2030 }, "zh"), /2030 赛季他告诉你/);
  assert.doesNotMatch(roleLineHtml({ state: "short", live: true, year: 2031 }, "en"), CJK);
});

test("the watch-list card carries the chat block and the panel note mentions chatting", () => {
  const career = open();
  const html = recruitingHtml(recruitingBoard(career), { lang: "en", extra: (entry) => entryExtraHtml(entry.bref, person(career), "en") });
  assert.match(html, /data-chat-open="T0-p1"/);
  assert.match(html, /you may also have a word with him/);
  assert.doesNotMatch(recruitingHtml(recruitingBoard(career), { lang: "en" }), /data-chat-open/, "without the callback R1's panel is unchanged");
});

test("the contacts panel: kept bonds with names, status, what he told you; follow-again only where recruiting is still legal and there is room", () => {
  const talked = done("future", true);
  const stopped = unfollow(talked, MAN);
  const board = contactsBoard(stopped);
  const html = contactsHtml(board.contacts, recruitingBoard(stopped), "en");
  assert.match(html, /data-contact="T0-p1"/);
  assert.match(html, /Bond: Familiar|Bond: Acquaintance/);
  assert.match(html, /Follow again/);
  assert.match(html, /does not use its 8 places/);
  assert.doesNotMatch(html, BAD);
  assert.doesNotMatch(html.replace(/<[^>]*>/g, ""), CJK);
  assert.match(contactsHtml(board.contacts, recruitingBoard(stopped), "zh"), /重新关注/);

  const gone = structuredClone(stopped);
  gone.season.teams.T0.players = gone.season.teams.T0.players.filter((p) => p.bref !== MAN);
  const goneHtml = contactsHtml(contactsBoard(gone).contacts, recruitingBoard(gone), "en");
  assert.match(goneHtml, /retired or out of the league/);
  assert.doesNotMatch(goneHtml, /Follow again/, "a man who is gone cannot be recruited");

  const full = ["T0-p0", "T0-p2", "T0-p3", "T1-p0", "T1-p1", "T1-p2", "T1-p3", "T2-p0"].reduce(follow, stopped);
  assert.doesNotMatch(contactsHtml(contactsBoard(full).contacts, recruitingBoard(full), "en"), /Follow again/, "a full list has no room");
  assert.equal(contactsHtml([], recruitingBoard(stopped), "en"), "");
});

test("a contact's name cannot inject markup", () => {
  const html = contactsHtml([{ bref: 'x"><i>', name: "<script>alert(1)</script>", level: 1, levelId: "acquaintance", status: "free", teamName: null, lastYear: 2031, needs: [] }], { full: false }, "en");
  assert.doesNotMatch(html, /<script>|<i>/);
  assert.match(html, /You do not know what he wants/);
});
