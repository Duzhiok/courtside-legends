// Final R1 decision only. Replay the recorded regular-game ledger, including its two-award cap.
// node scripts/measure/fragment-final-replay.mjs /tmp/fcorp /tmp/fcorp2
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { earnFromGame } from '../../js/reborn/fragments.js';
const groups = 'scorer playmaker defender rebounder allround sniper rimProtector inside hist-shooter hist-bench'.split(' ');
const dirs = process.argv.slice(2);
assert.equal(dirs.length, 2, 'supply both archive directories');
for (const dir of dirs) {
  const rows = groups.flatMap(group => JSON.parse(readFileSync(`${dir}/${group}.json`, 'utf8')));
  let before = 0, after = 0;
  const summary = {};
  for (const { paid, gs, line, role, build } of rows) {
    const { reasons } = earnFromGame(undefined, { gameId: 'replay', min: line.min, gameScore: gs, role, build,
      rivalryWon: paid.includes('rivalry-win'), duelWon: paid.includes('duel-win') });
    assert.ok(paid.every(r => reasons.includes(r)), 'no lost payouts');
    const extra = reasons.filter(r => !paid.includes(r));
    assert.ok(!extra.length || (extra.length === 1 && extra[0] === 'standout' && ['scorer', 'shooter'].includes(build)));
    before += paid.length; after += reasons.length;
    const cell = summary[build] ??= { games: 0, oldStandouts: 0, newStandouts: 0 };
    cell.games++; cell.oldStandouts += Number(paid.includes('standout')); cell.newStandouts += Number(reasons.includes('standout'));
  }
  console.log(dir, rows.length, { before, after }, summary);
  assert.ok(after > before && after <= before * 1.02, 'final calibration budget: at most +2% recorded fragments per corpus');
  for (const build of ['scorer', 'shooter']) assert.ok(summary[build].newStandouts > summary[build].oldStandouts);
}
