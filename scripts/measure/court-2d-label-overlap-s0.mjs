// B97(7b) 2D label overlap S0: how often do the ten 2D court name plates
// (.tok-name) actually collide, and what would each candidate fix buy?
//
// All positions come from REAL code, nothing re-implemented except the one
// place the browser owns (see the drift note):
//   - real GameSim games (driveGame-free manual loop: sim.step() is one
//     possession, same _quiet setup runFast() uses), real rosters via
//     realTeam(), tactics set through the real setTactic() entry point.
//   - token % positions through the REAL projection: lineupForSlots,
//     SETS, DEF_GAP, toCourtPct, handlerSlotIndex, shortName from
//     js/engine/court.js — the same functions CourtView._paint calls.
//   - the S4 avoider itself: placeLabels / platePriority from
//     js/engine/broadcast/labelLayout.js, run on the 2D boxes as-is.
//
// The replica: CourtView._paint (court.js:498-580) computes token centres
// as toCourtPct(slot, attackingUp, phase) + a live drift driven by
// performance.now() (offense: sin/cos, +-1.2%/+-1.0% at phase > 0.7,
// x0.35 before; defense: +-1.0%/+-0.9%). Node has no wall clock to
// replay, so the drift runs on a SEEDED pseudo-time cursor: one clock per
// game, starting U(0, 600)s, advancing 0.65s per sampled phase step
// (0.25 phase x 2.6s push) and 2.0s between possessions — the browser's
// performance.now() is one shared clock too, so drift must not teleport
// between phases. The 2.0s possession gap is an assumption (tick spacing
// at speed 3); drift is sinusoidal, so the exact gap barely matters.
// validateReplica() proves the projection itself: an
// independent inline re-implementation of toCourtPct's maths vs the
// imported function over every SETS slot x phase x direction — 0
// mismatches, else the S0 aborts (B115(8) soul-breakthrough-s0 precedent).
//
// Name-box geometry (CSS-verified, no font metrics in Node):
//   .tok-name (css/style.css:2115-2119): font-size .62rem (9.92px at a
//   16px root), margin-top 2px, max-width 56px, ellipsis, nowrap,
//   centred under a 38px avatar inside a 52px token (style.css:2093-2099,
//   translate(-50%,-50%)). So a name box is h=12px tall, its top edge
//   21px below the token centre (avatar half 19px + margin 2px), width
//   min(56, chars x CHAR_W) with CHAR_W = 5.2px/char (Latin average at
//   0.62rem); sensitivity re-runs at 4.2 / 6.2 px/char bound the error.
//   Court boxes from the layout rules, not guesses: desktop 1440x900 ->
//   #app max-width min(1680px, 98vw) = 1411.2, padding 20px -> 1371.2;
//   .court-wrap grid 0.95fr/1.3fr gap 12px -> left column
//   (1371.2-12) x 0.95/2.25 = 573.9 ~= 574px wide; .court height 300px
//   (style.css:15, 790, 814-819). Mobile 390x844 -> single column at
//   max-width 800px: court 350px wide (390-40), 260px tall
//   (style.css:3461-3473). Court-width sensitivity (+-20px) is reported.
//
// Sampling: 20 real games (5 matchups x 4 seeds), every possession,
// phases {0, .25, .5, .75, 1} — phase sweeps 0->1 over 2.6s per
// possession in the browser (court.js:517), so a uniform phase grid
// approximates what a viewer sees over a possession. Overlap = strict
// rect intersection of two name boxes (45 pairs per moment).
//
// Usage: node scripts/measure/court-2d-label-overlap-s0.mjs
// Deterministic: same run prints the same output (checksum at the end).
import { GameSim } from "../../js/engine/sim.js";
import {
  SETS,
  DEF_GAP,
  toCourtPct,
  lineupForSlots,
  handlerSlotIndex,
  shortName,
} from "../../js/engine/court.js";
import { placeLabels, platePriority } from "../../js/engine/broadcast/labelLayout.js";
import { hashSeed, seededStream } from "../../js/core/seededRandom.js";
import { realTeam } from "../../tests/helpers/realGame.js";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const MOD = 1000000007;

// ---- viewports (derived from css/style.css, see header) -----------------
const VIEWPORTS = {
  desktop: { label: "desktop 1440x900", courtW: 574, courtH: 300 },
  mobile: { label: "mobile 390x844", courtW: 350, courtH: 260 },
};
const CHAR_W = 5.2; // px per Latin char at .62rem; sensitivity at 4.2 / 6.2
const NAME_H = 12; // .62rem line-height ~12px
const NAME_TOP_OFF = 21; // avatar half (19px) + margin-top (2px)
const PHASES = [0, 0.25, 0.5, 0.75, 1];
const TACTIC_CYCLE = ["balanced", "twin_towers", "pnr_spam", "five_out", "post_up"];
const MATCHUPS = [
  ["CHI", 1996, "SEA", 1996],
  ["LAL", 2001, "PHI", 2001],
  ["GSW", 2017, "CLE", 2017],
  ["BOS", 1986, "HOU", 1986],
  ["SAS", 2014, "MIA", 2014],
];
const SEEDS = [0, 1, 2, 3];

// ---- replica validation: toCourtPct, independent re-implementation -------
function toCourtPctIndependent(slot, attackingUp, phase) {
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOut = (t) => 1 - (1 - t) * (1 - t);
  const startY = attackingUp ? 78 + slot.y * 0.12 : 22 - slot.y * 0.12;
  const endY = attackingUp ? 6 + (slot.y / 100) * 40 : 94 - (slot.y / 100) * 40;
  const y = lerp(startY, endY, easeOut(phase));
  const startX = 50 + (slot.x - 50) * 0.35;
  const x = lerp(startX, slot.x, easeOut(phase));
  return { x: clamp(x, 8, 92), y: clamp(y, 6, 94) };
}
let replicaChecked = 0;
let replicaMismatches = 0;
for (const set of Object.values(SETS)) {
  for (const slot of set) {
    for (const phase of [0, 0.25, 0.5, 0.75, 1]) {
      for (const up of [true, false]) {
        const a = toCourtPct(slot, up, phase);
        const b = toCourtPctIndependent(slot, up, phase);
        replicaChecked += 1;
        if (Math.abs(a.x - b.x) > 1e-9 || Math.abs(a.y - b.y) > 1e-9) replicaMismatches += 1;
      }
    }
  }
}
console.log(`replica check: ${replicaMismatches} mismatches / ${replicaChecked} projections (independent toCourtPct vs imported)`);
if (replicaMismatches) throw new Error("position replica diverged from toCourtPct — aborting S0");

// ---- position pipeline: line-for-line replica of CourtView._paint -------
// _paint (court.js:498-580): off slots SETS[tacticId] || balanced, def slots
// + DEF_GAP, phase+0.08 clamped to 1; drift formulas copied verbatim, with
// tau standing in for performance.now()/1000 (seeded, see header).
function positionsFor(snap, phase, tau) {
  const attackingUp = snap.possession === "home";
  const off = attackingUp ? snap.home : snap.away;
  const def = attackingUp ? snap.away : snap.home;
  const tacticId = off.tactic?.id || "balanced";
  const slots = SETS[tacticId] || SETS.balanced;
  const offOrdered = lineupForSlots(off.onCourt);
  const defOrdered = lineupForSlots(def.onCourt);
  const handlerIdx = handlerSlotIndex(offOrdered);
  const out = [];
  offOrdered.forEach((p, i) => {
    const slot = slots[i] || slots[slots.length - 1];
    const base = toCourtPct(slot, attackingUp, phase);
    const drift = phase > 0.7 ? 1 : 0.35;
    out.push({
      id: `${attackingUp ? "home" : "away"}-${p.id}`,
      name: shortName(p.name),
      isOff: true,
      isHandler: i === handlerIdx,
      x: base.x + Math.sin(tau * 1.4 + i) * 1.2 * drift,
      y: base.y + Math.cos(tau * 1.1 + i * 0.9) * 1.0 * drift,
    });
  });
  defOrdered.forEach((p, i) => {
    const slot = slots[i] || slots[slots.length - 1];
    const gap = DEF_GAP[i] || DEF_GAP[DEF_GAP.length - 1];
    const base = toCourtPct(
      { x: clamp(slot.x + gap.dx, 10, 90), y: clamp(slot.y + gap.dy, 5, 95) },
      attackingUp,
      Math.min(1, phase + 0.08),
    );
    out.push({
      id: `${attackingUp ? "away" : "home"}-${p.id}`,
      name: shortName(p.name),
      isOff: false,
      isHandler: false,
      x: base.x + Math.sin(tau * 1.2 + i + 2) * 1.0,
      y: base.y + Math.cos(tau * 1.35 + i) * 0.9,
    });
  });
  return { tokens: out, tacticId, attackingUp };
}

// ---- name boxes from token centres (CSS geometry, see header) ------------
function nameBoxes(tokens, courtW, courtH, charW = CHAR_W, nameH = NAME_H) {
  return tokens.map((t) => {
    const w = Math.min(56, Math.round(t.name.length * charW));
    const cx = (t.x / 100) * courtW;
    const top = (t.y / 100) * courtH + NAME_TOP_OFF;
    return { ...t, cx, cy: top + nameH / 2, w, h: nameH, x0: cx - w / 2, x1: cx + w / 2, y0: top, y1: top + nameH };
  });
}
const intersect = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function pairsOf(boxes) {
  const pairs = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (intersect(boxes[i], boxes[j])) pairs.push([boxes[i], boxes[j]]);
    }
  }
  return pairs;
}

// ---- zones: distance d from the attacking basket in court-% y ------------
// Measured on NAME-box centres (token centre + 27px down, converted back to
// court-%), because that is where the colliding boxes actually sit.
function zoneOf(xPct, nameYPct, attackingUp) {
  const d = attackingUp ? nameYPct : 100 - nameYPct; // 0 = under the attacking rim
  const lat = Math.abs(xPct - 50);
  if (lat <= 16 && d <= 26) return "paint";
  if (lat >= 36 && d <= 26) return "corner";
  if (lat <= 16 && d <= 42) return "arc-top";
  return "other";
}

// ---- stats accumulators ---------------------------------------------------
function newVpStats() {
  return {
    moments: 0,
    pairCounts: [],
    hist: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, "5+": 0 },
    byPhase: {},
    byType: { "off-off": 0, "def-def": 0, cross: 0 },
    handlerPairs: 0,
    totalPairs: 0,
    byZone: { paint: 0, corner: 0, "arc-top": 0, other: 0 },
    byTactic: {},
    // C1 S4 placeLabels direct
    c1: { residualPairs: 0, hidden: 0, shifted: 0, hiddenMoments: 0, dyAbs: [] },
    c1Jitter: [], // |Δdy| between consecutive moments, same token
    // C2 throttle: (a) recompute at possession boundaries only, measured
    // directly; (b) movement thresholds priced from measured token speeds
    c2: { boundary: { recomputes: 0, residualPairs: 0 }, disp: [], dispSettle: [] },
    // C3 hide-when-crowded
    c3: { hidden: 0, hiddenMoments: 0, cleanAfter: 0 },
    // C4a single 14px up-shift
    c4a: { residualPairs: 0 },
    // C4b mobile font shrink (mobile only)
    c4b: { residualPairs: 0, moments: 0 },
    // sensitivity: charW / courtW variants (pair totals only)
    sens: { charW42: 0, charW62: 0, courtWMinus20: 0, courtWPlus20: 0 },
  };
}
const stats = { desktop: newVpStats(), mobile: newVpStats() };
const prevDy = { desktop: new Map(), mobile: new Map() }; // C1 jitter
const c2state = {}; // per viewport per game: layout computed at the possession boundary (phase 0), applied to later phases
for (const vp of Object.keys(VIEWPORTS)) {
  c2state[vp] = { dy: new Map(), hidden: new Set() };
}

const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const pct = (n, d) => (d ? `${f1((n / d) * 100)}%` : "—");
const pctl = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0);

let gamesFinished = 0;
let possessionsSampled = 0;
const tacticCounts = {};
let checksum = 0;
const fold = (n) => { checksum = (checksum + Math.round(n * 1000)) % MOD; };

// ---- game loop ------------------------------------------------------------
for (let g = 0; g < MATCHUPS.length * SEEDS.length; g++) {
  const [hc, hs, ac, as] = MATCHUPS[g % MATCHUPS.length];
  const seed = `b97-7b-g${g}`;
  const rng = seededStream(hashSeed(seed));
  const home = realTeam(hc, hs);
  const away = realTeam(ac, as);
  if (home.players.length < 10 || away.players.length < 10) throw new Error(`short roster ${hc}${hs}/${ac}${as}`);
  const sim = new GameSim({ home, away, youSide: "home", injuries: false, speed: 3, rng, onEvent() {}, onTick() {}, onEnd() {} });
  // Autopilot OFF for offense/defense: managedOffense swaps tactics mid-game
  // (sim.js:2403), which would silently replace the forced tactic the court
  // renders and contaminate the per-tactic split. Rotation stays automatic
  // so benches still rotate and onCourt varies like a real game.
  Object.assign(sim, { autoOffense: false, autoDefense: false, autoRotation: true });
  sim.setTactic(TACTIC_CYCLE[g % TACTIC_CYCLE.length], "home");
  sim.setTactic(TACTIC_CYCLE[(g + 2) % TACTIC_CYCLE.length], "away");
  sim._quiet = true;
  sim.running = true;
  sim.paused = false;
  sim.breakReason = null;
  let guard = 0;
  // Seeded pseudo-time cursor: ONE clock per game, advancing continuously
  // (0.65s per sampled phase step = 0.25 phase x 2.6s push, +2.0s between
  // possessions) — the browser's performance.now() is one shared clock too,
  // so drift must not teleport between phases. The +2.0s gap is an
  // assumption (tick spacing at speed 3); drift is sinusoidal, so the exact
  // gap barely matters — continuity within a possession is what counts.
  let tau = rng() * 600;
  for (const vp of Object.keys(VIEWPORTS)) {
    c2state[vp] = { dy: new Map(), hidden: new Set() };
    prevDy[vp].clear();
  }
  while (sim.running && guard++ < 3000) {
    const snap = sim.snapshot();
    let prevTokens = null;
    tau += 2.0; // wall-clock gap to the next possession's push
    for (const [pi, phase] of PHASES.entries()) {
      const isBoundary = pi === 0; // first sampled phase of this possession
      const { tokens, tacticId, attackingUp } = positionsFor(snap, phase, tau);
      tau += 0.65; // 0.25 phase of the 2.6s push
      tacticCounts[tacticId] = (tacticCounts[tacticId] || 0) + 1;
      // Token speeds: displacement per 0.25-phase step (0.65s), in court-%.
      // The 0.75 -> 1.0 step is the settling tail (projection nearly done,
      // drift dominates) — kept apart for the throttle pricing.
      if (prevTokens) {
        const d = stats.desktop.c2.disp;
        const ds = stats.desktop.c2.dispSettle;
        for (const t of tokens) {
          const p = prevTokens.find((q) => q.id === t.id);
          if (!p) continue;
          const dd = Math.hypot(t.x - p.x, t.y - p.y);
          d.push(dd);
          if (phase === 1) ds.push(dd);
        }
      }
      prevTokens = tokens;
      const handler = tokens.find((t) => t.isHandler);
      for (const [vp, cfg] of Object.entries(VIEWPORTS)) {
        const st = stats[vp];
        const boxes = nameBoxes(tokens, cfg.courtW, cfg.courtH);
        const pairs = pairsOf(boxes);
        st.moments += 1;
        st.pairCounts.push(pairs.length);
        st.hist[pairs.length >= 5 ? "5+" : pairs.length] += 1;
        st.totalPairs += pairs.length;
        const ph = (st.byPhase[phase] ||= { moments: 0, pairs: 0, max: 0 });
        ph.moments += 1; ph.pairs += pairs.length; ph.max = Math.max(ph.max, pairs.length);
        const tb = (st.byTactic[tacticId] ||= { moments: 0, pairs: 0 });
        tb.moments += 1; tb.pairs += pairs.length;
        for (const [a, b] of pairs) {
          st.byType[a.isOff === b.isOff ? (a.isOff ? "off-off" : "def-def") : "cross"] += 1;
          if (a.isHandler || b.isHandler) st.handlerPairs += 1;
          const mx = (a.x + b.x) / 2;
          // zone on the NAME-box centre: token centre + 27px down, in court-%
          const my = (a.y + b.y) / 2 + ((NAME_TOP_OFF + NAME_H / 2) / cfg.courtH) * 100;
          st.byZone[zoneOf(mx, my, attackingUp)] += 1;
        }
        // sensitivity: char width and court width variants
        st.sens.charW42 += pairsOf(nameBoxes(tokens, cfg.courtW, cfg.courtH, 4.2)).length;
        st.sens.charW62 += pairsOf(nameBoxes(tokens, cfg.courtW, cfg.courtH, 6.2)).length;
        st.sens.courtWMinus20 += pairsOf(nameBoxes(tokens, cfg.courtW - 20, cfg.courtH)).length;
        st.sens.courtWPlus20 += pairsOf(nameBoxes(tokens, cfg.courtW + 20, cfg.courtH)).length;

        // ---- C1: S4 placeLabels straight onto the 2D boxes ---------------
        const items = boxes.map((b) => ({
          id: b.id,
          x: b.cx,
          y: b.cy,
          w: b.w,
          h: b.h,
          priority: platePriority({
            isFocus: b.isHandler,
            isOffense: b.isOff,
            distToFocus: handler ? Math.hypot(b.x - handler.x, b.y - handler.y) : Infinity,
          }),
        }));
        const placed = placeLabels(items);
        const moved = boxes.map((b) => {
          const r = placed.get(b.id);
          return { ...b, visible: r.visible, y0: b.y0 + r.dy, y1: b.y1 + r.dy, dy: r.dy };
        });
        const visible = moved.filter((b) => b.visible);
        const c1pairs = pairsOf(visible);
        st.c1.residualPairs += c1pairs.length;
        const hiddenN = moved.length - visible.length;
        st.c1.hidden += hiddenN;
        if (hiddenN) st.c1.hiddenMoments += 1;
        st.c1.shifted += moved.filter((b) => b.visible && b.dy !== 0).length;
        for (const b of moved) {
          if (!b.visible) continue;
          st.c1.dyAbs.push(Math.abs(b.dy));
          const prev = prevDy[vp].get(b.id);
          if (prev !== undefined) st.c1Jitter.push(Math.abs(b.dy - prev));
          prevDy[vp].set(b.id, b.dy);
        }

        // ---- C2a: recompute ONLY at possession boundaries -----------------
        // The layout from phase 0 is carried through phases .25-1; the
        // stale-layout residual prices the coarsest throttle directly.
        {
          const cs = c2state[vp];
          const c2 = st.c2.boundary;
          if (isBoundary) {
            c2.recomputes += 1;
            const pl = placeLabels(items);
            cs.dy = new Map([...pl.entries()].map(([id, r]) => [id, r.dy]));
            cs.hidden = new Set([...pl.entries()].filter(([, r]) => !r.visible).map(([id]) => id));
          }
          const stale = boxes
            .filter((b) => !cs.hidden.has(b.id))
            .map((b) => ({ ...b, y0: b.y0 + (cs.dy.get(b.id) || 0), y1: b.y1 + (cs.dy.get(b.id) || 0) }));
          c2.residualPairs += pairsOf(stale).length;
        }

        // ---- C3: hide lowest-priority names until clean -------------------
        {
          let live = [...boxes];
          let hidden = 0;
          for (;;) {
            const ps = pairsOf(live);
            if (!ps.length) break;
            // hide the lower-priority member of the first pair (ties: larger id)
            const [a, b] = ps[0];
            const pa = platePriority({ isFocus: a.isHandler, isOffense: a.isOff, distToFocus: handler ? Math.hypot(a.x - handler.x, a.y - handler.y) : Infinity });
            const pb = platePriority({ isFocus: b.isHandler, isOffense: b.isOff, distToFocus: handler ? Math.hypot(b.x - handler.x, b.y - handler.y) : Infinity });
            const drop = pa < pb || (pa === pb && a.id > b.id) ? a : b;
            live = live.filter((x) => x.id !== drop.id);
            hidden += 1;
            if (!live.length) break;
          }
          st.c3.hidden += hidden;
          if (hidden) st.c3.hiddenMoments += 1;
          if (pairsOf(live).length === 0) st.c3.cleanAfter += 1;
        }

        // ---- C4a: one static 14px up-shift, priority order, no JS --------
        {
          const order = [...boxes].sort((a, b) => {
            const pa = platePriority({ isFocus: a.isHandler, isOffense: a.isOff, distToFocus: handler ? Math.hypot(a.x - handler.x, a.y - handler.y) : Infinity });
            const pb = platePriority({ isFocus: b.isHandler, isOffense: b.isOff, distToFocus: handler ? Math.hypot(b.x - handler.x, b.y - handler.y) : Infinity });
            return pb - pa || String(a.id).localeCompare(String(b.id));
          });
          const placed2 = [];
          const shifted = [];
          for (const b of order) {
            let y0 = b.y0;
            let y1 = b.y1;
            if (placed2.some((p) => intersect({ ...b, y0, y1 }, p))) { y0 -= 14; y1 -= 14; }
            const nb = { ...b, y0, y1 };
            placed2.push(nb);
            shifted.push(nb);
          }
          st.c4a.residualPairs += pairsOf(shifted).length;
        }

        // ---- C4b: mobile font shrink .62 -> .55rem (width x0.887, h 11) ---
        if (vp === "mobile") {
          const shrunk = nameBoxes(tokens, cfg.courtW, cfg.courtH, CHAR_W * 0.887, 11);
          st.c4b.residualPairs += pairsOf(shrunk).length;
          st.c4b.moments += 1;
        }
      }
    }
    possessionsSampled += 1;
    sim.step();
  }
  if (sim.running) throw new Error(`game ${seed} did not finish within guard (${guard} steps)`);
  gamesFinished += 1;
}
console.log(`games: ${gamesFinished} finished (${MATCHUPS.length} matchups x ${SEEDS.length} seeds), possessions sampled ${possessionsSampled}, moments per viewport ${possessionsSampled * PHASES.length}`);
console.log(`tactics across sampled possessions: ${Object.entries(tacticCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`);

// ---- report ---------------------------------------------------------------
for (const [vp, cfg] of Object.entries(VIEWPORTS)) {
  const st = stats[vp];
  const sorted = [...st.pairCounts].sort((a, b) => a - b);
  const mean = st.totalPairs / st.moments;
  console.log(`\n== ${cfg.label} (court ${cfg.courtW}x${cfg.courtH}px) ==`);
  console.log(`moments ${st.moments}: mean ${f2(mean)} pairs/moment, p50 ${pctl(sorted, 0.5)}, p95 ${pctl(sorted, 0.95)}, max ${sorted[sorted.length - 1]}, clean moments ${pct(st.hist[0], st.moments)}`);
  console.log(`histogram (pairs -> moments): ${Object.entries(st.hist).map(([k, v]) => `${k}:${v}`).join(" ")}`);
  console.log(`by phase (mean/max pairs): ${PHASES.map((p) => { const b = st.byPhase[p]; return `p${p} ${f2(b.pairs / b.moments)}/${b.max}`; }).join("  ")}`);
  console.log(`pair types: off-off ${st.byType["off-off"]} (${pct(st.byType["off-off"], st.totalPairs)}), def-def ${st.byType["def-def"]} (${pct(st.byType["def-def"], st.totalPairs)}), cross ${st.byType.cross} (${pct(st.byType.cross, st.totalPairs)}); handler involved ${st.handlerPairs} (${pct(st.handlerPairs, st.totalPairs)})`);
  console.log(`pair zones (midpoint): ${Object.entries(st.byZone).map(([k, v]) => `${k} ${v} (${pct(v, st.totalPairs)})`).join(", ")}`);
  console.log(`by tactic (mean pairs/moment): ${Object.entries(st.byTactic).sort((a, b) => b[1].pairs / b[1].moments - a[1].pairs / a[1].moments).map(([k, b]) => `${k} ${f2(b.pairs / b.moments)} (n=${b.moments})`).join(", ")}`);
  const c1dy = [...st.c1.dyAbs].sort((a, b) => a - b);
  const jit = [...st.c1Jitter].sort((a, b) => a - b);
  console.log(`C1 S4 placeLabels direct: residual ${f2(st.c1.residualPairs / st.moments)} pairs/moment (vs ${f2(mean)} raw, 0 by construction — placeLabels hides what still collides), hidden ${st.c1.hidden} names in ${st.c1.hiddenMoments} moments (${pct(st.c1.hiddenMoments, st.moments)}), shifted ${st.c1.shifted} labels, |dy| p95 ${f1(pctl(c1dy, 0.95))}px max ${f1(c1dy[c1dy.length - 1] || 0)}px; jitter |Δdy| between consecutive moments p50 ${f1(pctl(jit, 0.5))}px p95 ${f1(pctl(jit, 0.95))}px max ${f1(jit[jit.length - 1] || 0)}px`);
  {
    const c2 = st.c2.boundary;
    console.log(`C2a throttle (recompute at possession boundaries only): recomputes ${c2.recomputes} (${f2(c2.recomputes / gamesFinished)} per game, vs ${possessionsSampled * PHASES.length / gamesFinished} sampled moments/game), stale-layout residual ${f2(c2.residualPairs / st.moments)} pairs/moment (vs ${f2(mean)} raw)`);
  }
  console.log(`C3 hide-low-priority-when-crowded: hidden ${st.c3.hidden} names (${f2(st.c3.hidden / st.moments)} per moment), moments needing a hide ${st.c3.hiddenMoments} (${pct(st.c3.hiddenMoments, st.moments)}), moments clean after hiding ${pct(st.c3.cleanAfter, st.moments)}`);
  console.log(`C4a CSS single 14px up-shift: residual ${f2(st.c4a.residualPairs / st.moments)} pairs/moment (vs ${f2(mean)} raw)`);
  if (vp === "mobile") console.log(`C4b mobile font .62->.55rem: residual ${f2(st.c4b.residualPairs / st.c4b.moments)} pairs/moment (vs ${f2(mean)} raw)`);
  console.log(`sensitivity (mean pairs/moment): charW 4.2px ${f2(st.sens.charW42 / st.moments)}, 5.2px ${f2(mean)}, 6.2px ${f2(st.sens.charW62 / st.moments)}; courtW ${cfg.courtW - 20}px ${f2(st.sens.courtWMinus20 / st.moments)}, ${cfg.courtW + 20}px ${f2(st.sens.courtWPlus20 / st.moments)}`);
  fold(st.totalPairs); fold(st.hist[0]); fold(sorted[sorted.length - 1]);
  fold(st.c1.residualPairs); fold(st.c1.hidden); fold(st.c2.boundary.recomputes); fold(st.c2.boundary.residualPairs);
  fold(st.c3.hidden); fold(st.c4a.residualPairs);
}
// ---- C2b: movement-threshold pricing from measured token speeds ----------
{
  const d = [...stats.desktop.c2.disp].sort((a, b) => a - b);
  const ds = [...stats.desktop.c2.dispSettle].sort((a, b) => a - b);
  // One sampled step = 0.25 phase = 0.65s of the 2.6s push, so speed (%/s) =
  // displacement / 0.65. A movement threshold T (court-%) then fires every
  // T / speed seconds; at 60fps that is interval x 60 frames. Settled
  // (phase 1) tokens only drift: analytic max ~2%/s (offense drift
  // 1.2% x 1.4 rad/s, defense 1.0% x 1.2 rad/s — court.js:551-575).
  const iv = (T, speed) => `${f2(T / speed)}s (~${Math.max(1, Math.round((T / speed) * 60))} frames @60fps)`;
  console.log(`\nC2b token speeds (court-% per 0.65s step): push median ${f2(pctl(d, 0.5))} p95 ${f2(pctl(d, 0.95))} max ${f2(d[d.length - 1])}; settling tail (0.75->1.0) median ${f2(pctl(ds, 0.5))} p95 ${f2(pctl(ds, 0.95))}`);
  console.log(`C2b implied recompute interval during the push (median speed ${f2(pctl(d, 0.5) / 0.65)}%/s): T=2% ${iv(2, pctl(d, 0.5) / 0.65)}, T=4% ${iv(4, pctl(d, 0.5) / 0.65)}; at p95 speed ${f2(pctl(d, 0.95) / 0.65)}%/s: T=2% ${iv(2, pctl(d, 0.95) / 0.65)}; settled (drift only, max ~2%/s): T=2% >= ${iv(2, 2)} between recomputes`);
  fold(d.length); fold(Math.round(pctl(d, 0.5) * 1000)); fold(Math.round(pctl(ds, 0.5) * 1000));
}
fold(gamesFinished); fold(possessionsSampled);
console.log(`\nchecksum ${checksum} (same run => same checksum)`);
