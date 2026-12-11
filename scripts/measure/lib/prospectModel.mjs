// B236: FITTING the latent-factor prospect model from real rookies (offline). The sampler that draws from a fitted model is production code:
// js/engine/prospectSampler.js (generator v2); scripts/measure/fit-prospect-model.mjs writes the fitted model to js/data/prospectModel.js.
//
//   x = mean[position] + era[position](year) + L[position] * z + noise          z ~ N(0, I_K)   (K shared factors: "a shooter", "a big", "an athlete"...)
//
// Variables: the 14 Reborn attributes + heightCm + weightKg, so body and ability move together the way they do in real rookies.
// Era moves the MEANS (a 1980s rookie shoots fewer threes) and the spreads: a line, a bend and knees at 2012 and 2018, fitted per position; the factor structure is pooled
// across eras. Years after the data (2025+) keep the 2024 shape.
// Types are not written down: a "sniper" or a "rim protector" is a region of factor space. The existing ARCHETYPES (js/reborn/customPlayer.js)
// are only used to NAME what comes out (see archetypeOf), so there is still one set of archetype definitions.
import { CUSTOM_ATTRIBUTES, ARCHETYPES } from "../../../js/reborn/customPlayer.js";
import { seededStream } from "../../../js/core/seededRandom.js";
import { eraBasis, sampleVector } from "../../../js/engine/prospectSampler.js";

export const VARS = [...CUSTOM_ATTRIBUTES, "heightCm", "weightKg"];
export const ERA = Object.freeze({ eraFirst: 1986, eraLast: 2024, eraMid: 2005, eraKnees: [2012, 2018] });   // see eraBasis in js/engine/prospectSampler.js
/** Solve the small normal equations A x = b by Gaussian elimination. */
function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}
const POSITIONS = ["PG", "SG", "SF", "PF", "C"];

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);

/** Jacobi eigen-decomposition of a small symmetric matrix: { values, vectors } (vectors[i] = i-th eigenvector), sorted by value, descending. */
export function eigen(matrix) {
  const n = matrix.length;
  const a = matrix.map((r) => [...r]);
  const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
    if (off < 1e-12) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
        for (let k = 0; k < n; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
      }
    }
  }
  const order = [...Array(n).keys()].sort((i, j) => a[j][j] - a[i][i]);
  return { values: order.map((i) => a[i][i]), vectors: order.map((i) => v.map((row) => row[i])) };
}

/**
 * Fit from real rookies. `rookies`: [{ pos, season, card }]. K = shared factors kept per position.
 * Returns a plain JSON-able object in the shape js/engine/prospectSampler.js reads. `tail` = the specials ({ p, k }) stored with it.
 */
export function fitModel(rookies, { factors = 5, tail = null } = {}) {
  const model = { vars: VARS, ...ERA, factors, tail, pos: {} };
  const row = (r) => VARS.map((k) => (Number.isFinite(r.card[k]) ? r.card[k] : 50));
  // 1. position means
  const posMean = {};
  for (const pos of POSITIONS) { const own = rookies.filter((r) => r.pos === pos); posMean[pos] = VARS.map((_, j) => mean(own.map((r) => row(r)[j]))); }
  // 2. the era curve, PER POSITION (a pooled curve overshot: guards shoot far more threes than bigs after 2012, bigs the other way before): x - positionMean ~ basis(year) . coef,
  //    ordinary least squares WITH an intercept (without one the curve is forced through the all-years mean at 2005 and bends wrong at the ends),
  //    one small system per variable per position; the intercept is absorbed into the position mean below (the residual mean)
  const K = eraBasis(model, 2000).length;
  const coefOf = (pos) => VARS.map((_, j) => {
    const A = Array.from({ length: K + 1 }, () => Array(K + 1).fill(0)), b = Array(K + 1).fill(0);
    for (const r of rookies.filter((q) => q.pos === pos)) {
      const f = [1, ...eraBasis(model, r.season)], x = row(r)[j] - posMean[pos][j];
      for (let a = 0; a <= K; a++) { b[a] += x * f[a]; for (let c = 0; c <= K; c++) A[a][c] += f[a] * f[c]; }
    }
    return solve(A, b).slice(1);
  });
  const coefByPos = Object.fromEntries(POSITIONS.map((pos) => [pos, coefOf(pos)]));
  for (const pos of POSITIONS) {
    const own = rookies.filter((r) => r.pos === pos);
    const eraShift = (season) => { const f = eraBasis(model, season); return VARS.map((_, j) => coefByPos[pos][j].reduce((sum, c, a) => sum + c * f[a], 0)); };
    const res = own.map((r) => { const sh = eraShift(r.season); return row(r).map((x, j) => x - posMean[pos][j] - sh[j]); });
    const n = res.length;
    const resMean = VARS.map((_, j) => mean(res.map((r) => r[j])));
    const cov = VARS.map((_, a) => VARS.map((__, b) => res.reduce((s, r) => s + (r[a] - resMean[a]) * (r[b] - resMean[b]), 0) / n));
    const { values, vectors } = eigen(cov);
    const L = VARS.map((_, j) => vectors.slice(0, factors).map((vec, k) => vec[j] * Math.sqrt(Math.max(0, values[k]))));
    const noise = VARS.map((_, j) => Math.sqrt(Math.max(1, cov[j][j] - L[j].reduce((s, l) => s + l * l, 0))));
    const total = values.reduce((s, x) => s + Math.max(0, x), 0);
    // 3b. the spread moves with the era too (every modern guard can shoot: real three-point sd 6-7 in the 2020s against 15 in the 1990s), so the
    //     absolute residual of each variable is regressed on [1, basis(year)] (robust: a squared one extrapolates below zero at the ends);
    //     the sampler scales that variable's deviation by spread(year) / average spread.
    const spread = VARS.map((_, j) => {
      const A = Array.from({ length: K + 1 }, () => Array(K + 1).fill(0)), b = Array(K + 1).fill(0);
      for (let i = 0; i < n; i++) {
        const f = [1, ...eraBasis(model, own[i].season)], y = Math.abs(res[i][j] - resMean[j]);
        for (let u = 0; u <= K; u++) { b[u] += y * f[u]; for (let w = 0; w <= K; w++) A[u][w] += f[u] * f[w]; }
      }
      const meanAbs = mean(res.map((r) => Math.abs(r[j] - resMean[j])));
      return solve(A, b).map((c) => c / Math.max(1e-9, meanAbs));   // in units of the pooled mean absolute deviation: 1 = the average spread
    });
    model.pos[pos] = { n, explained: values.slice(0, factors).reduce((s, x) => s + x, 0) / total, mean: posMean[pos].map((m, j) => m + resMean[j]), era: coefByPos[pos], spread, L, noise };
  }
  // 4. the top of each rating: real rookie ratings saturate well below 99 (a Gaussian draw plus the era shift and the specials does not), so the
  //    sampler compresses anything above the real p97 smoothly towards the real maximum, never past it (rank order kept, no pile at the clamp).
  const quant = (xs, q) => { const sorted = [...xs].sort((x, y) => x - y); return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]; };
  model.soft = VARS.map((k, j) => (k === "heightCm" || k === "weightKg" ? null : quant(rookies.map((r) => row(r)[j]), 0.97)));
  model.top = VARS.map((k, j) => (k === "heightCm" || k === "weightKg" ? null : Math.max(...rookies.map((r) => row(r)[j]))));
  return model;
}

/** Name what came out with the project's own archetypes: the one whose weight vector best matches the man's deviation from a reference mean. */
export function archetypeOf(card, referenceMean) {
  const dev = CUSTOM_ATTRIBUTES.map((k) => (Number.isFinite(card[k]) ? card[k] : 50) - referenceMean[k]);
  const norm = (v) => Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  let best = null;
  for (const [id, def] of Object.entries(ARCHETYPES)) {
    if (id === "allround") continue;
    const w = CUSTOM_ATTRIBUTES.map((k) => (def.weights[k] ?? 0));
    const wm = mean(w);
    const wc = w.map((x) => x - wm); // centre the weights too: "cares about it more than the other attributes"
    const score = dev.reduce((s, d, i) => s + d * wc[i], 0) / (norm(dev) * norm(wc));
    if (!best || score > best.score) best = { id, score };
  }
  // a profile that matches nothing well is an all-rounder
  return best.score < 0.35 ? "allround" : best.id;
}

export { seededStream, sampleVector };
