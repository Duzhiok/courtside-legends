// B401 (GM2 slice) measurement of the SHIPPED talk -> answer -> promise -> real minutes -> contract loop, on real seeded seasons (the engine plays; nothing is invented).
// Every club takes a turn as "mine" (st.userTeamId = club) and its manager answers what its men ask, by a policy:
//   decline = turn every ask down      keep = promise, then really give him the minutes (targetMinutes = floor + 3)
//   break = promise, change nothing    explain = explain his role honestly
// Scenarios (the held-back man is the club's young development-minded top-8 man; the engine only half obeys targetMinutes, see below):
//   control   nobody held back: the false-alarm rate and the noise level
//   s1-*      held back (target 4) all season, four ways of answering
//   s2        normal for 40 games, then held back
//   s3        held back for 40 games, then released
//   s4        normal, then hurt for the rest of the season at game 40
// A healthy man cannot be made to DNP in this engine, so full DNP is covered by unit tests, not here. Morale effects of an answer are not fed back into the live
// season (the actions work on a copy); only the rotation is. Read-only otherwise.
// Usage: node scripts/measure/gm-role-talk.mjs <year> [seeds=3] [scenarioIds,comma,separated]
import { startSeason } from "./lib/simulateSeason.mjs";

const { lockerBoard, lockerRoomState, makePromise, explainRole, declineTalk, settleLockerRoom } = await import("../../js/modes/careerLockerRoom.js");
const { rankBaseline, roleGap, rankedRoster, ROLE_GAP } = await import("../../js/career/lockerRoom.js");
const { contractStance } = await import("../../js/career/contracts.js");
const { resolvedAge } = await import("../../js/data/playerAge.js");
const { standsOutFor } = await import("../../js/engine/playerNeeds.js");

const YEAR = Number(process.argv[2] || 1996);
const SEEDS = Number(process.argv[3] || 3);
const ONLY = process.argv[4]?.split(",");
const CHECKPOINTS = Array.from({ length: 13 }, (_, i) => 20 + 5 * i); // 20, 25 ... 80
const HURT_OR_CUT_AT = 40;
const LINES = [0.55, 0.6, 0.65, 0.7, 0.75]; // candidate talk lines: who would EVER read short at a checkpoint (persistence and a late start were measured and cut nobody: 5.5/5.5/5.5%)
const pct = (x, n) => (n ? `${((100 * x) / n).toFixed(1)}%` : "n/a");
const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
const mpgOf = (st, id, p) => { const s = st.playerSeason?.[`${id}:${p.id}`]?.stats; return s?.gp ? s.min / s.gp : 0; };

const SCENARIOS = [
  { id: "control", targets: [null], policy: "decline" },
  { id: "control-explain", targets: [null], policy: "explain" },
  { id: "s1-decline", targets: [4], policy: "decline" },
  { id: "s1-keep", targets: [4], policy: "keep" },
  { id: "s1-break", targets: [4], policy: "break" },
  { id: "s1-explain", targets: [4], policy: "explain" },
  { id: "s2-cut", targets: [null], policy: "decline", at40: (p) => { p.targetMinutes = 4; } },
  { id: "s3-release", targets: [4], policy: "decline", at40: (p) => { delete p.targetMinutes; } },
  { id: "s4-hurt", targets: [null], policy: "decline", at40: (p) => { p.injuredGames = 999; } },
];

/** One club-manager's answer to what was asked at this checkpoint; returns the events it caused. */
function answerAsks(live, club, game, policy, st) {
  const events = [];
  const board = lockerBoard(club);
  for (const ask of board.asked.filter((a) => a.kind === "minutes")) {
    st.userTeamId = club.clubId;
    const man = st.teams[club.clubId].players.find((p) => p.bref === ask.bref);
    const ev = { key: `${club.clubId}:${man.id}`, bref: ask.bref, game, kid: ask.kid, policy };
    try {
      let next;
      if (policy === "decline") next = declineTalk(club, ask.bref);
      else if (policy === "explain") next = explainRole(club, ask.bref);
      else {
        next = makePromise(club, ask.bref);
        if (policy === "keep") {
          const floor = lockerRoomState(next).promises.at(-1).check.minMpg;
          man.targetMinutes = Math.min(48, floor + 3);
        }
      }
      live.set(club.clubId, next.management.lockerRoom);
      if (policy === "explain") ev.accepted = lockerRoomState(next).answers.at(-1).accepted;
    } catch (error) { ev.refused = String(error.message); }
    events.push(ev);
  }
  return events;
}

function runScenario(scenario) {
  const out = { asks: [], steeredEnd: [], judged: 0, flagged: 0, flaggedNeverAsked: 0, askedMen: new Set(), askCounts: new Map(), kidsJudged: 0, vetsJudged: 0, kidsAsked: 0, vetsAsked: 0, watchSizes: [], clubSeasons: 0, repeated: 0, rules: { judgedControl: 0, steered: 0, controlHit: Object.fromEntries(LINES.map((l) => [l, 0])), steeredHit: Object.fromEntries(LINES.map((l) => [l, 0])) }, byGame: {} };
  for (let seed = 0; seed < SEEDS; seed += 1) {
    const run = startSeason({ year: YEAR, seed, targets: scenario.targets });
    const { st, steered } = run;
    const shortAt = new Map(); // man -> the lines against which he read short at some checkpoint
    const rooms = new Map(); // club -> its locker-room state, kept apart from the live season (actions work on a copy)
    const wrap = (id) => ({ role: "GM_COACH", clubId: id, season: st, management: { lockerRoom: rooms.get(id) } });
    for (const game of CHECKPOINTS) {
      run.playTo(game);
      if (game - 5 < HURT_OR_CUT_AT && game >= HURT_OR_CUT_AT && scenario.at40) {
        for (const key of Object.keys(steered)) {
          const [id, pid] = key.split(/:(.+)/);
          scenario.at40(st.teams[id].players.find((p) => p.id === pid));
        }
      }
      const baselineNow = rankBaseline(st);
      for (const id of st.league.teamIds) {
        st.userTeamId = id;
        rankedRoster(st.teams[id].players).forEach((p, rank) => {
          const key = `${id}:${p.id}`;
          for (const line of LINES) {
            if (roleGap(st, p, rank, baselineNow, line)?.short) shortAt.set(key, new Set([...(shortAt.get(key) || []), line]));
          }
        });
      }
      for (const id of st.league.teamIds) {
        st.userTeamId = id;
        const live = rooms;
        let club = wrap(id);
        if (lockerRoomState(club).promises.some((p) => p.status === "open")) {
          const settled = settleLockerRoom(club);
          rooms.set(id, settled.management.lockerRoom);
          club = wrap(id);
        }
        for (const ev of answerAsks(live, club, game, scenario.policy, st)) {
          out.asks.push({ seed, ...ev, steered: ev.key in steered });
          if (!(ev.key in steered)) out.byGame[game] = (out.byGame[game] || 0) + 1;
        }
        if (game === CHECKPOINTS.at(-1)) out.watchSizes.push(lockerBoard(wrap(id)).watching.length);
      }
    }
    run.playTo(82);
    // End of season: the contract reads the same signal.
    const baseline = rankBaseline(st);
    for (const id of st.league.teamIds) {
      st.userTeamId = id;
      let club = wrap(id);
      if (lockerRoomState(club).promises.some((p) => p.status === "open")) { rooms.set(id, settleLockerRoom(club).management.lockerRoom); club = wrap(id); }
      const roster = st.teams[id].players;
      const promises = lockerRoomState(club).promises.filter((p) => p.status !== "open");
      out.clubSeasons += 1;
      rankedRoster(roster).forEach((p, rank) => {
        const key = `${id}:${p.id}`;
        const watchGap = roleGap(st, p, rank, baseline, ROLE_GAP.watchLine);
        const asked = out.asks.filter((a) => a.seed === seed && a.key === key).length;
        const lines = shortAt.get(key) || new Set();
        const hit = Object.fromEntries(LINES.map((l) => [l, lines.has(l)]));
        if (key in steered) {
          out.rules.steered += 1;
          for (const rule of Object.keys(hit)) out.rules.steeredHit[rule] += hit[rule] ? 1 : 0;
          const stance = contractStance({ season: st, player: p, roster, promises });
          out.steeredEnd.push({ seed, key, mpg: mpgOf(st, id, p), asked, injured: p.injuredGames > 0, stays: stance.stays, benched: stance.reasons.some((r) => r.code === "benched"), broken: stance.reasons.some((r) => r.code === "broken"), mine: promises.filter((x) => x.bref === p.bref).map((x) => x.status) });
          return;
        }
        if (!watchGap) return;
        out.judged += 1;
        out.rules.judgedControl += 1;
        for (const rule of Object.keys(hit)) out.rules.controlHit[rule] += hit[rule] ? 1 : 0;
        const kid = resolvedAge(p) <= 22 && standsOutFor(p, "development");
        if (kid) out.kidsJudged += 1; else if (resolvedAge(p) >= 30) out.vetsJudged += 1;
        if (asked) { out.kidsAsked += kid ? 1 : 0; out.vetsAsked += !kid && resolvedAge(p) >= 30 ? 1 : 0; out.askedMen.add(`${seed}:${key}`); }
        if (asked >= 2) out.repeated += 1;
        const contract = roleGap(st, p, rank, baseline, ROLE_GAP.line);
        if (contract?.short && !p.injuredGames) { out.flagged += 1; if (!asked) out.flaggedNeverAsked += 1; }
      });
    }
  }
  return out;
}

function report(scenario, o) {
  const label = scenario.id.padEnd(11);
  const r = o.rules;
  const rules = (hits, n) => Object.entries(hits).map(([k, v]) => `<${k}: ${pct(v, n)}`).join("  ");
  console.log(`${label} LINE SWEEP  share ever short at a checkpoint. untouched men (${r.judgedControl} judged): ${rules(r.controlHit, r.judgedControl)} | held-back men (${r.steered}): ${rules(r.steeredHit, r.steered)}`);
  if (scenario.id === "control") console.log(`${label} ask events by checkpoint game (untouched men): ${Object.entries(o.byGame).map(([g, n]) => `${g}:${n}`).join(" ")}`);
  if (scenario.id === "control-explain") {
    const mine = o.asks.filter((a) => a.accepted !== undefined);
    const split = (kid) => { const xs = mine.filter((a) => !!a.kid === kid); return `${xs.filter((a) => a.accepted).length}/${xs.length}`; };
    console.log(`${label} explanations taken: young growth-minded ${split(true)}, everyone else ${split(false)} | ask events ${o.asks.length} = ${(o.asks.length / o.clubSeasons).toFixed(2)} per club-season`);
    return;
  }
  if (scenario.id === "control") {
    const events = o.asks.filter((a) => !a.refused).length;
    console.log(`${label} judged ${o.judged} | asked at least once ${o.askedMen.size} (${pct(o.askedMen.size, o.judged)}): kids ${o.kidsAsked}/${o.kidsJudged}, vets 30+ ${o.vetsAsked}/${o.vetsJudged} | ask events ${events} = ${(events / o.clubSeasons).toFixed(2)} per club-season | asked twice+ ${o.repeated} | contract-flagged ${o.flagged} (${pct(o.flagged, o.judged)}), of them never asked ${o.flaggedNeverAsked} | mean slipping-list size ${(o.watchSizes.reduce((a, b) => a + b, 0) / o.watchSizes.length).toFixed(2)}`);
    return;
  }
  const n = o.steeredEnd.length;
  const mine = o.asks.filter((a) => a.steered);
  const askedMen = o.steeredEnd.filter((s) => s.asked > 0).length;
  const first = [];
  for (const s of o.steeredEnd) { const g = mine.filter((a) => a.seed === s.seed && a.key === s.key).map((a) => a.game); if (g.length) first.push(Math.min(...g)); }
  const after = mine.filter((a) => a.game > HURT_OR_CUT_AT).length;
  const promised = o.steeredEnd.flatMap((s) => s.mine);
  const accepted = mine.filter((a) => a.accepted !== undefined);
  console.log(`${label} steered ${n} | asked ${askedMen} (${pct(askedMen, n)}), first ask at game median ${median(first)} | asks per man ${(mine.length / n).toFixed(2)}, after game ${HURT_OR_CUT_AT}: ${after} | promises kept ${promised.filter((x) => x === "fulfilled").length} broken ${promised.filter((x) => x === "broken").length} | explanations taken ${accepted.filter((a) => a.accepted).length}/${accepted.length} | refused answers ${mine.filter((a) => a.refused).length} | season mpg median ${median(o.steeredEnd.map((s) => s.mpg)).toFixed(1)} | hurt ${o.steeredEnd.filter((s) => s.injured).length} | at renewal: leaves ${o.steeredEnd.filter((s) => !s.stays).length} (benched ${o.steeredEnd.filter((s) => s.benched).length}, broken word ${o.steeredEnd.filter((s) => s.broken).length})`);
}

console.log(`# GM2 role talk, ${YEAR}, ${SEEDS} seeds, 82 games, checkpoints every 5 games from 20. line (talk and contract) ${ROLE_GAP.line}, watchLine ${ROLE_GAP.watchLine}, minSample ${ROLE_GAP.minSample}`);
for (const scenario of SCENARIOS.filter((x) => !ONLY || ONLY.includes(x.id))) report(scenario, runScenario(scenario));
