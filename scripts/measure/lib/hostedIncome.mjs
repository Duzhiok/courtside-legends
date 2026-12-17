// Shared by the Academy D1 measurements: what the REAL settleHosted() pays per day at a given win rate
// (real taper + real weekly paid-game cap; the match result is faked with probability `winRate`).
import { createMemoryStorage } from "../../../tests/helpers/memoryStorage.js";

globalThis.localStorage = globalThis.localStorage || createMemoryStorage();
const { settleHosted, setHostedPlan, MAX_CATCH_UP_DAYS } = await import("../../../js/data/hostedLeague.js");
const { seededStream } = await import("../../../js/core/seededRandom.js");

const DAY = 86400000;
const T0 = Date.UTC(2026, 10, 23, 12, 0); // a Monday noon UTC, same anchor the hosted tests use
const noSave = () => {};
const CARD = { id: "c0", bref: "c0", season: 2000, name: "c0", pos: "SF", age: 27, heightCm: 201, skills: [] };

/** Gold per week for each of `weeks` consecutive weekly settles of one account. */
function hostedWeeks(winRate, accountNo, weeks) {
  const account = { id: `d1-${accountNo}`, playerIds: ["c0"], cardMods: {}, gold: 0 };
  setHostedPlan(account, { playerId: "c0", attr: "three" }, { now: T0, save: noSave });
  const playGame = ({ seed }) => ({ won: seededStream(`${seed}|win`)() < winRate });
  const out = [];
  for (let week = 1; week <= weeks; week += 1) {
    const before = account.gold;
    settleHosted(account, { now: T0 + (week * MAX_CATCH_UP_DAYS + 1) * DAY, playGame, pool: [CARD], save: noSave });
    out.push(account.gold - before);
  }
  return out;
}

/** Mean hosted gold per day over `accounts` x `weeks`. */
export function hostedGoldPerDay(winRate, { accounts = 200, weeks = 8 } = {}) {
  const all = Array.from({ length: accounts }, (_, n) => hostedWeeks(winRate, n, weeks)).flat();
  return all.reduce((a, b) => a + b, 0) / all.length / 7;
}
