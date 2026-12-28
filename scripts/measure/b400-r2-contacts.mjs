// B400-R2 calibration: what do after-game chats really give a manager over one real season?
// Read-only. A real season is played night by night with the game's own engine (createSeason / simScheduledGame). The manager follows eight rotation men from eight
// different CPU clubs from day one (the 3rd-7th best of each club: the kind of man a manager scouts), and five ways of using chats are compared on the SAME
// season and the SAME rolls (the roll is keyed on career + night + man + choice, so a policy that picks the same choice gets the same answer):
//   never  -- no chat: the baseline, only meetings
//   game   -- always talk about the game
//   touch  -- always ask to stay in touch
//   goals  -- ask about his goals when there is something to tell, else talk about the game
//   role   -- ask about his role when the game can say something, else talk about the game
// Reported per era and policy: bond points per man after the season, the bond level reached, how many chats there were and how many opened up, what he told
// you, and (for role) whether the men who really are buried open up more. Math.random is seeded per season, so a rerun prints the same numbers.
// The numbers in career/contactChat.js CHAT are UNMEASURED first values; this is the measurement the Owner asked for before anyone calls them tuned.
// Usage: node scripts/measure/b400-r2-contacts.mjs [seedsPerEra=3]
import { readFileSync } from "node:fs";
import { createMemoryStorage } from "../../tests/helpers/memoryStorage.js";
import { seededStream } from "../../js/core/seededRandom.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { seasonToCard, PLAYERS, overall } = await import("../../js/data/players.js");
const { buildCareerSpanIndex } = await import("../../js/data/careerArc.js");
const { createSeason, buildCpuTeamForYear, simScheduledGame } = await import("../../js/engine/season.js");
const { historicalSeason } = await import("../../js/data/historicalSeasons.js");
const { createLeagueCareer } = await import("../../js/modes/leagueCareer.js");
const { follow, recruitingBoard, recruitingState, settleRecruiting } = await import("../../js/modes/careerRecruiting.js");
const { chat, chatOpportunities, contactsBoard, roleOf } = await import("../../js/modes/careerContacts.js");
const { LEVEL_IDS } = await import("../../js/career/recruiting.js");

const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
buildCareerSpanIndex(ROWS);
const SEEDS = Number(process.argv[2] || 3);
const MEN = 8;
const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(0)}%` : "n/a");

const POLICIES = {
  never: () => null,
  game: () => "game",
  touch: () => "touch",
  goals: (choices) => (choices.find((c) => c.id === "future")?.enabled ? "future" : "game"),
  role: (choices) => (choices.find((c) => c.id === "role")?.enabled ? "role" : "game"),
};

for (const year of [1996, 2004, 2014]) {
  if (!PLAYERS.some((p) => p.season === year)) PLAYERS.push(...ROWS.filter((r) => r.season === year).map(seasonToCard));
  const total = Object.fromEntries(Object.keys(POLICIES).map((k) => [k, { men: 0, points: 0, levels: LEVEL_IDS.map(() => 0), chats: 0, opened: 0, told: 0, needsRead: 0 }]));
  const roleByState = { short: { n: 0, opened: 0 }, fair: { n: 0, opened: 0 }, more: { n: 0, opened: 0 } };
  let metMen = 0;
  let nights = 0;
  for (let s = 0; s < SEEDS; s += 1) {
    const real = Math.random;
    Math.random = seededStream(year * 100 + s);
    try {
      const meta = historicalSeason(year).teams[0];
      const st = createSeason({ userTeamId: meta.id, userTeamName: meta.name, userTeam: buildCpuTeamForYear(year, meta, new Set()), mode: "historical", year, seed: year * 100 + s });
      let base = createLeagueCareer({ kind: "franchise", careerId: `${year}-${s}`, season: st, contracts: true });
      const pick = seededStream(year * 7 + s);
      const clubs = st.league.teamIds.filter((id) => id !== st.userTeamId).sort(() => pick() - 0.5).slice(0, MEN);
      const men = clubs.map((id) => {
        const rotation = [...st.teams[id].players].sort((a, b) => overall(b) - overall(a)).slice(2, 7);
        return rotation[Math.floor(pick() * rotation.length)].bref;
      });
      for (const bref of men) base = follow(base, bref);
      const careers = Object.fromEntries(Object.keys(POLICIES).map((k) => [k, base]));
      const firstSeen = {};
      for (const night of st.schedule) {
        for (const game of night) if (!game.played) simScheduledGame(st, game);
        nights += 1;
        for (const [name, decide] of Object.entries(POLICIES)) {
          let career = settleRecruiting(careers[name]);
          const board = contactsBoard(career);
          for (const bref of chatOpportunities(career).keys()) {
            if (name === "never") { if (!firstSeen[bref]) { firstSeen[bref] = true; metMen += 1; } continue; }
            const choices = board.people[bref].chat.choices;
            const choice = decide(choices);
            // the man's TRUE role that night (whether or not he opens up): read before the chat, off the same season
            const clubId = st.league.teamIds.find((id) => st.teams[id].players.some((p) => p.bref === bref));
            const trueState = roleOf(st, clubId, st.teams[clubId].players.find((p) => p.bref === bref));
            career = chat(career, bref, choice);
            const record = recruitingState(career).chats.at(-1);
            total[name].chats += 1;
            if (record.open) total[name].opened += 1;
            if (choice === "future" && record.needs.length) total[name].told += 1;
            if (choice === "role" && trueState) { roleByState[trueState].n += 1; if (record.role) roleByState[trueState].opened += 1; }
          }
          careers[name] = career;
        }
      }
      for (const [name, career] of Object.entries(careers)) {
        const settled = settleRecruiting(career);
        for (const entry of recruitingBoard(settled).entries) {
          total[name].men += 1;
          total[name].points += (recruitingState(settled).bonds[entry.bref] ?? []).length;
          total[name].levels[entry.level] += 1;
          total[name].needsRead += entry.needs.length;
        }
      }
    } finally {
      Math.random = real;
    }
  }
  console.log(`\n== ${year}: ${SEEDS} seasons x ${MEN} men followed from day one (${total.never.men} men per policy), ${nights} nights ==`);
  console.log(`men whose club really played the user's at least once: ${pct(metMen, total.never.men)}`);
  console.log("policy | bond points/man | level reached (stranger/acq/familiar/trusted/partner) | chats/man | opened | told a need | needs read/man");
  for (const [name, t] of Object.entries(total)) {
    console.log(`${name.padEnd(6)} | ${f1(t.points / t.men)} | ${t.levels.map((n) => pct(n, t.men)).join(" / ")} | ${f1(t.chats / t.men)} | ${pct(t.opened, t.chats)} | ${pct(t.told, t.chats)} | ${f1(t.needsRead / t.men)}`);
  }
  console.log(`role chat, by the man's TRUE role that night: ${["short", "fair", "more"].map((k) => `${k} n=${roleByState[k].n} opened ${pct(roleByState[k].opened, roleByState[k].n)}`).join(", ")}`);
}
