/** B400-R2: chats with men on other clubs, and the contact network (career/contactChat.js, modes/careerContacts.js). */
import test from "node:test";
import assert from "node:assert/strict";
import { CHAT, CHAT_CHOICES, openness, resolveChat, roll } from "../js/career/contactChat.js";
import { countedMeetings, levelOf } from "../js/career/recruiting.js";
import { chat, chatOpportunities, contactsBoard, roleOf } from "../js/modes/careerContacts.js";
import { follow, recruitInfo, recruitingBoard, recruitingState, settleRecruiting, unfollow } from "../js/modes/careerRecruiting.js";
import { ROLE_GAP, rankBaseline } from "../js/career/lockerRoom.js";
import { playerNeeds } from "../js/engine/playerNeeds.js";
import { overall } from "../js/data/players.js";
import { league } from "./helpers/freeAgencyFixture.js";
import { MAN, faceT0, playing, withBaseline } from "./helpers/recruitingFixture.js";

const followed = () => follow(league(), MAN);
/** Followed, and his club really played yours: the chat is open. */
const open = () => settleRecruiting(playing(followed(), faceT0));
const lastChat = (career) => recruitingState(career).chats.at(-1);
const manCard = (career) => career.season.teams.T0.players.find((p) => p.bref === MAN);
const focusOf = (career) => playerNeeds(manCard(career), { overall: overall(manCard(career)) }).focus;
const nights = (n, extra = {}) => ({ nights: Array.from({ length: n }, () => [["T3", "T0", true]]), rows: [["T0", MAN, n]], dayIndex: n, ...extra });

/** The same career under a careerId whose fixed roll gives (or refuses) what `choice` asks: the roll is per career, so this picks the case to test. */
function seeded(career, choice, wantOpen) {
  for (let i = 0; i < 500; i += 1) {
    const candidate = { ...career, careerId: `n${i}` };
    if (lastChat(chat(candidate, MAN, choice)).open === wantOpen) return candidate;
  }
  throw new Error(`no careerId gives open=${wantOpen} for ${choice}`);
}

test("no real game, no chat: nothing is made up", () => {
  assert.equal(chatOpportunities(followed()).size, 0, "followed, nothing played");
  const unplayed = playing(followed(), { nights: [[["T3", "T0", false]]], rows: [["T0", MAN, 1]] });
  assert.equal(chatOpportunities(unplayed).size, 0, "a game still to come");
  const other = playing(followed(), { nights: [[["T3", "T1", true]]], rows: [["T0", MAN, 1]] });
  assert.equal(chatOpportunities(other).size, 0, "his club did not play yours");
  const benched = playing(followed(), { nights: [[["T3", "T0", true]]], rows: [["T0", MAN, 0]] });
  assert.equal(chatOpportunities(benched).size, 0, "he never played for them");
  const early = playing(league(), { nights: [[["T3", "T0", true]]], dayIndex: 1 });
  const late = playing(follow(early, MAN), { nights: [[["T3", "T0", true]]], rows: [["T0", MAN, 1]], dayIndex: 1 });
  assert.equal(chatOpportunities(late).size, 0, "the only game was before you began following him");
  assert.throws(() => chat(followed(), MAN, "game"), /no chat open/);
  assert.equal(chatOpportunities(playing(league(), faceT0)).size, 0, "you only talk to the men you follow");
});

test("after a real game the chance is read off the schedule, names the club, and offers the four ways", () => {
  const career = open();
  const [opp] = [...chatOpportunities(career).values()];
  assert.deepEqual([opp.year, opp.night, opp.teamId, opp.teamName], [2031, 0, "T0", "Club T0"]);
  const board = contactsBoard(career).people[MAN].chat;
  assert.deepEqual(board.choices.map((one) => one.id), [...CHAT_CHOICES]);
  assert.equal(board.choices.find((one) => one.id === "role").why, "no-data", "no minutes baseline: he has no real role to describe, so it is not offered");
  assert.equal(board.choices.find((one) => one.id === "game").enabled, true);
  assert.equal(chatOpportunities(career).size, 1, "reading it twice changes nothing");
  assert.deepEqual(recruitingState(career).chats, [], "the chance itself is not stored");
});

test("skipping costs nothing: nothing is written and the chance is still there; a newer game replaces it", () => {
  const career = open();
  assert.deepEqual(recruitingState(career).chats, []);
  assert.equal(chatOpportunities(career).size, 1, "still there after a day of not answering");
  const later = playing(career, { nights: [[["T3", "T0", true]], [["T3", "T2", true]], [["T0", "T3", true]]], rows: [["T0", MAN, 2]], dayIndex: 3 });
  const [opp] = [...chatOpportunities(later).values()];
  assert.equal(opp.night, 2, "the chance is now about the latest night, not a pile of old ones");
  assert.equal(chatOpportunities(later).size, 1);
});

test("a chat uses its night once: no second try, no reroll, the same result however often it is asked", () => {
  const career = open();
  const done = chat(career, MAN, "game");
  assert.equal(chatOpportunities(done).size, 0);
  assert.throws(() => chat(done, MAN, "game"), /no chat open/, "the same night cannot be used again");
  assert.throws(() => chat(done, MAN, "touch"), /no chat open/, "not with another choice either");
  assert.deepEqual(lastChat(chat(career, MAN, "game")), lastChat(done), "again from the same career is the same result: a reload cannot reroll it");
  assert.equal(recruitingState(done).chats.length, 1);
  assert.deepEqual(recruitingState(career).chats, [], "the career you started from is untouched");
});

test("talking about the game: when he warms to it the bond grows by one real event; when he does not, nothing grows but the night is used", () => {
  const warm = chat(seeded(open(), "game", true), MAN, "game");
  assert.equal(lastChat(warm).gain, 1);
  assert.deepEqual(countedMeetings(recruitingState(warm).bonds[MAN]).map((e) => e.source), ["faced", "chat"]);
  assert.equal(recruitingBoard(warm).entries[0].levelId, "familiar", "a meeting plus a warm chat is two points");
  assert.deepEqual(recruitingBoard(warm).entries[0].metYears, [2031], "a chat is not a second meeting: the season is listed once");
  assert.equal(recruitingBoard(warm).entries[0].metThisYear, true);
  const onlyChat = structuredClone(warm);
  onlyChat.management.recruiting = { ...recruitingState(warm), bonds: { [MAN]: recruitingState(warm).bonds[MAN].filter((event) => event.source === "chat") } };
  assert.deepEqual([recruitingBoard(onlyChat).entries[0].metYears, recruitingBoard(onlyChat).entries[0].metThisYear], [[], false], "only a real meeting counts as having met");
  const cool = chat(seeded(open(), "game", false), MAN, "game");
  assert.equal(lastChat(cool).gain, 0);
  assert.deepEqual(countedMeetings(recruitingState(cool).bonds[MAN]).map((e) => e.source), ["faced"]);
  assert.equal(chatOpportunities(cool).size, 0, "a cool chat still used the night");
});

test("asking about his career goals: he names ONE thing you did not know, then the next, then nothing is left and it is not offered", () => {
  let career = open();
  const focus = focusOf(career);
  assert.equal(focus.length, 2);
  assert.deepEqual(recruitInfo(career, manCard(career)).needs, [focus[0]], "an acquaintance reads the first");
  career = chat(seeded(career, "future", true), MAN, "future");
  assert.deepEqual(lastChat(career).needs, [focus[1]], "he tells you the one you did not yet know");
  assert.deepEqual([...recruitInfo(career, manCard(career)).needs].sort(), [...focus].sort());
  assert.equal(recruitingBoard(career).entries[0].needsHidden, 0);
  const next = playing(career, nights(2));
  const choices = contactsBoard(next).people[MAN].chat.choices;
  assert.deepEqual(choices.find((one) => one.id === "future"), { id: "future", enabled: false, why: "nothing-new" }, "nothing left to tell: not offered, and the chance is not spent");
  assert.throws(() => chat(next, MAN, "future"), /nothing real to say/);
  assert.equal(chatOpportunities(next).size, 1);
});

test("a man who keeps it to himself tells you nothing, and it still uses the night", () => {
  const closed = chat(seeded(open(), "future", false), MAN, "future");
  assert.deepEqual(lastChat(closed).needs, []);
  assert.deepEqual(recruitingState(closed).known, {});
});

test("asking about his role: only with real minutes behind it, and what he says is what the numbers say", () => {
  const base = (minutes) => withBaseline(open(), { minutes });
  const roleAt = (minutes) => roleOf(base(minutes).season, "T0", manCard(base(minutes)));
  assert.deepEqual([roleAt(5), roleAt(30), roleAt(40)], ["short", "fair", "more"]);
  const line = ROLE_GAP.line;
  assert.deepEqual([roleAt(30 * line * 0.97), roleAt(30 * line * 1.03), roleAt(30 * 1.2), roleAt(30 * 1.3)], ["short", "fair", "fair", "more"], "the edges: the buried line is the locker room's, 'more' starts at a quarter above rank");
  const hurt = base(5);
  hurt.season.teams.T0.players[1].injuredGames = 3;
  assert.equal(roleOf(hurt.season, "T0", manCard(hurt)), null, "a hurt man is not buried");
  const few = base(5);
  few.season.playerSeason[`T0:${MAN}`].stats.gp = 4;
  assert.equal(roleOf(few.season, "T0", manCard(few)), null, "four games say nothing about minutes");
  assert.equal(roleOf(open().season, "T0", manCard(open())), null, "a league too small for a baseline has no role to read");
  assert.ok(rankBaseline(base(5).season)[1] > 0);

  const told = chat(seeded(base(5), "role", true), MAN, "role");
  assert.equal(lastChat(told).role, "short");
  assert.deepEqual(recruitingState(told).known[MAN].role, { year: 2031, state: "short" });
  assert.deepEqual(contactsBoard(told).people[MAN].role, { year: 2031, state: "short", live: false });
  const closed = chat(seeded(base(5), "role", false), MAN, "role");
  assert.equal(lastChat(closed).role, null);
  assert.equal(recruitingState(closed).known[MAN], undefined, "he did not say: you know nothing new");
  const again = playing(told, nights(2));
  const noData = contactsBoard(withBaseline(again, { minutes: 5 })).people[MAN].chat.choices.find((one) => one.id === "role");
  assert.deepEqual(noData, { id: "role", enabled: false, why: "asked" }, "once a season is enough");
});

test("a man who is buried opens up about his role far more readily than one who is not", () => {
  assert.ok(openness("role", 0, { ego: 50 }, true) - openness("role", 0, { ego: 50 }, false) >= CHAT.ventBonus - 1e-9);
  assert.ok(openness("role", 0, { ego: 90 }) > openness("role", 0, { ego: 10 }), "a proud man talks about it more");
});

test("once he trusts you the role is read live, not from an old chat", () => {
  const trusted = withBaseline(open(), { minutes: 5 });
  trusted.management.recruiting = { ...recruitingState(trusted), bonds: { [MAN]: [2028, 2029, 2030, 2031].map((year) => ({ year, source: "faced" })) } };
  assert.equal(levelOf(recruitingState(trusted).bonds[MAN]), 3);
  assert.deepEqual(contactsBoard(trusted).people[MAN].role, { state: "short", live: true, year: 2031 });
  assert.equal(contactsBoard(withBaseline(open(), { minutes: 5 })).people[MAN].role, null, "an acquaintance has not been told");
});

test("asking to stay in touch: a stranger rarely agrees, a man you know does", () => {
  assert.ok(openness("touch", 0, {}) < 0.2);
  assert.ok(openness("touch", 2, {}) > openness("touch", 0, {}) + 0.3);
  assert.ok(openness("touch", 0, { loyalty: 90, professionalism: 90 }) > openness("touch", 0, { loyalty: 10, professionalism: 10 }), "a loyal professional says yes more readily");
  assert.equal(lastChat(chat(seeded(open(), "touch", true), MAN, "touch")).gain, 1);
});

test("at most two points a season can come from chatting with one man; a new season opens it again", () => {
  let career = chat(seeded(open(), "game", true), MAN, "game");
  career = chat(seeded(playing(career, nights(2)), "game", true), MAN, "game");
  assert.equal(countedMeetings(recruitingState(career).bonds[MAN]).filter((e) => e.source === "chat").length, 2);
  assert.equal(chatOpportunities(playing(career, nights(3))).size, 0, "enough this season");
  const nextYear = playing(career, nights(1, { year: 2032 }));
  assert.equal(chatOpportunities(nextYear).size, 1, "a new season, a new chance");
  assert.equal(levelOf(recruitingState(nextYear).bonds[MAN]), 2, "and the two points you built are still there");
});

test("stopping to follow him keeps everything: the bond, what he told you, his name; but there are no more chats", () => {
  const talked = chat(seeded(open(), "future", true), MAN, "future");
  const stopped = unfollow(talked, MAN);
  assert.deepEqual(recruitingState(stopped).watch, []);
  assert.deepEqual(recruitingState(stopped).bonds, recruitingState(talked).bonds);
  assert.deepEqual(recruitingState(stopped).known, recruitingState(talked).known);
  assert.ok(recruitingState(stopped).people[MAN], "his name is kept");
  const board = contactsBoard(stopped);
  assert.equal(board.contacts.length, 1);
  assert.deepEqual([board.contacts[0].bref, board.contacts[0].levelId, board.contacts[0].status], [MAN, "acquaintance", "team"]);
  assert.deepEqual([...board.contacts[0].needs].sort(), [...focusOf(stopped)].sort(), "what he told you is still yours");
  assert.equal(chatOpportunities(playing(stopped, nights(2))).size, 0);
  const again = follow(stopped, MAN);
  assert.equal(recruitingBoard(again).entries[0].levelId, "acquaintance", "following him again picks the bond up where it was");
  assert.equal(contactsBoard(again).contacts.length, 0, "a man you follow is on his card, not twice");
});

test("an R1 save that has a bond but never stored his name: stopping to follow him stores it, so he can still be shown if he leaves the league", () => {
  const r1 = open();
  r1.management.recruiting = { watch: recruitingState(r1).watch, bonds: recruitingState(r1).bonds };
  const stopped = unfollow(r1, MAN);
  assert.ok(recruitingState(stopped).people[MAN]);
  stopped.season.teams.T0.players = stopped.season.teams.T0.players.filter((p) => p.bref !== MAN);
  assert.equal(contactsBoard(stopped).contacts[0].name, recruitingState(stopped).people[MAN]);
});

test("a contact outlives his club, his place on your list and his career; recruiting him stops being legal", () => {
  const talked = chat(seeded(open(), "game", true), MAN, "game");
  const moved = structuredClone(talked);
  moved.season.teams.T1.players.push(...moved.season.teams.T0.players.splice(1, 1));
  assert.equal(recruitingBoard(moved).entries[0].teamName, "Club T1", "he moved: the entry follows the man");
  assert.equal(recruitingBoard(moved).entries[0].levelId, "familiar", "and the bond stays");
  const unfollowed = unfollow(moved, MAN);
  assert.equal(contactsBoard(unfollowed).contacts[0].teamName, "Club T1");

  const mine = structuredClone(unfollowed);
  mine.season.teams.T3.players.push(...mine.season.teams.T1.players.splice(mine.season.teams.T1.players.findIndex((p) => p.bref === MAN), 1));
  assert.equal(contactsBoard(mine).contacts[0].status, "yours");
  assert.throws(() => follow(mine, MAN), /your own club/, "he is yours now: nothing to recruit");

  const retired = structuredClone(unfollowed);
  retired.season.teams.T1.players = retired.season.teams.T1.players.filter((p) => p.bref !== MAN);
  const [contact] = contactsBoard(retired).contacts;
  assert.deepEqual([contact.bref, contact.status, contact.levelId], [MAN, "gone", "familiar"], "he is still someone you know");
  assert.ok(contact.name, "his name was kept, so he can be shown without a card");
  assert.throws(() => follow(retired, MAN), /not a man you can follow/);

  const watchedGone = structuredClone(talked);
  watchedGone.season.teams.T0.players = watchedGone.season.teams.T0.players.filter((p) => p.bref !== MAN);
  const next = playing(watchedGone, nights(2));
  assert.equal(chatOpportunities(next).size, 0, "nobody to talk to");
  assert.throws(() => chat(next, MAN, "game"), /no chat open/);
});

test("a man who walks into the pool can still be talked to about the club he left, with nothing offered", () => {
  const pooled = structuredClone(open());
  pooled.season.freeAgents.push(...pooled.season.teams.T0.players.splice(1, 1));
  assert.equal(recruitingBoard(pooled).entries[0].status, "free");
  const done = chat(seeded(pooled, "game", true), MAN, "game");
  assert.equal(lastChat(done).gain, 1);
  assert.deepEqual(done.season, pooled.season, "a chat changes the league not at all");
});

test("a chat touches no rating, contract, roster or pool: only the career's recruiting state changes", () => {
  const before = open();
  const after = chat(seeded(before, "future", true), MAN, "future");
  assert.deepEqual(after.season, before.season);
  assert.deepEqual({ ...after.management, recruiting: null }, { ...before.management, recruiting: null });
});

test("an illegal or unknown choice is refused and changes nothing", () => {
  const career = open();
  assert.throws(() => chat(career, MAN, "bribe"), /unknown chat choice/);
  assert.throws(() => chat(career, "nobody", "game"), /no chat open/);
  assert.throws(() => chat({ ...career, management: {} }, MAN, "game"), /no chat open|no contracts rule/);
  assert.deepEqual(recruitingState(career).chats, []);
});

test("one career's chats are not another's: they live in that career, and the roll is per career", () => {
  const a = chat(seeded(open(), "game", true), MAN, "game");
  const b = open();
  assert.deepEqual(recruitingState(b).chats, []);
  assert.equal(recruitingState(a).chats.length, 1);
  assert.notEqual(roll("a|1"), roll("b|1"));
  assert.equal(roll("a|1"), roll("a|1"));
  assert.notEqual(a.careerId, b.careerId);
});

test("an R1 save, with no chats, known or people, still reads and chats; corrupt shapes never throw", () => {
  const r1 = open();
  r1.management.recruiting = { watch: recruitingState(r1).watch, bonds: recruitingState(r1).bonds };
  assert.deepEqual([recruitingState(r1).chats, recruitingState(r1).known, recruitingState(r1).people], [[], {}, {}]);
  assert.ok(contactsBoard(r1).people[MAN].chat);
  assert.equal(recruitingState(chat(r1, MAN, "game")).chats.length, 1);
  const shapes = [null, "x", 5, { watch: "no", bonds: [], chats: 7, known: "no", people: [] },
    { watch: [], chats: [null, { key: 3 }, { key: "k", bref: "b" }], known: { a: "x", b: { needs: ["nonsense", "loyalty"], role: { year: "y", state: 1 } } }, people: { a: 5, b: "Bee" } }];
  for (const bad of shapes) {
    const career = { ...r1, management: { ...r1.management, recruiting: bad } };
    assert.doesNotThrow(() => contactsBoard(career));
    assert.doesNotThrow(() => chatOpportunities(career));
  }
  const odd = recruitingState({ ...r1, management: { ...r1.management, recruiting: shapes[4] } });
  assert.deepEqual([odd.known.b.needs, odd.known.b.role, odd.people], [["loyalty"], null, { b: "Bee" }]);
});

test("only the last season's chats stay in the save, but what they gave is not lost", () => {
  const first = chat(seeded(open(), "future", true), MAN, "future");
  const told = recruitingState(first).known[MAN].needs;
  const second = chat(playing(first, nights(1, { year: 2032 })), MAN, "game");
  const third = chat(playing(second, nights(1, { year: 2033 })), MAN, "game");
  assert.deepEqual(recruitingState(third).chats.map((c) => c.year), [2032, 2033], "2031 was dropped, 2032 and 2033 kept");
  assert.deepEqual(recruitingState(third).known[MAN].needs, told);
});

test("pure rules: openness stays in 0.05..0.95 and rises with the bond; results are fixed by their seed", () => {
  for (const choice of CHAT_CHOICES) {
    for (let level = 0; level < 5; level += 1) {
      const value = openness(choice, level, { team: 0, ego: 0, development: 0, loyalty: 0, professionalism: 0 });
      assert.ok(value >= 0.05 && value <= 0.95);
    }
    assert.ok(openness(choice, 3, {}) > openness(choice, 0, {}), `${choice}: knowing him helps`);
  }
  assert.throws(() => resolveChat({ choice: "x", level: 0, traits: {}, seed: "s" }), /unknown chat choice/);
  const same = () => resolveChat({ choice: "future", level: 4, traits: {}, seed: "s", told: "loyalty" });
  assert.deepEqual(same(), same());
  assert.deepEqual(resolveChat({ choice: "future", level: 4, traits: {}, seed: "s", told: null }).needs, [], "nothing to tell, nothing told");
  const rolls = Array.from({ length: 2000 }, (_, i) => roll(`k${i}`));
  assert.ok(rolls.every((value) => value >= 0 && value < 1));
  const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
  assert.ok(mean > 0.45 && mean < 0.55, `the roll is spread evenly (mean ${mean})`);
});
