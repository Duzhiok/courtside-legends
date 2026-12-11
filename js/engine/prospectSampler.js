// B236: the generated-prospect sampler (generator v2). A latent-factor model of real debut rookies, fitted offline by
// scripts/measure/fit-prospect-model.mjs into js/data/prospectModel.js; this file only draws from it.
//
//   x = mean[position] + era[position](year) + spread[position](year) * (L[position] * z + noise)     z ~ N(0, I_K), scaled by tail.k for a share tail.p of "specials"
//
// x is the 14 ratings plus heightCm and weightKg (model.vars), so body and ability move together the way they do in real rookies.
// The era curve is a line, a bend and two knees (2012: the three-point climb starts; 2018: it levels off), per position; years outside the
// data use its nearest end.
// Pure and deterministic: every random number comes from the rng passed in.

/** The year on a -1..+1 scale; anything outside the fitted years stays at the nearest end. */
export function eraT(model, season) {
  const year = Math.max(model.eraFirst, Math.min(model.eraLast, season));
  return (year - model.eraMid) / 20;
}

/** The era basis the coefficients multiply: [line, bend, one ramp per knee] (a knee lets the curve change slope: up after 2012, flat after 2018). */
export function eraBasis(model, season) {
  const year = Math.max(model.eraFirst, Math.min(model.eraLast, season));
  const t = (year - model.eraMid) / 20;
  return [t, t * t, ...model.eraKnees.map((knee) => Math.max(0, year - knee) / (model.eraLast - knee))];
}

/** One standard normal draw (Box-Muller, two uniforms). */
export function gauss(rng) {
  return Math.sqrt(-2 * Math.log(1 - rng() * 0.999999)) * Math.cos(2 * Math.PI * rng());
}

/**
 * One draw: the rating + body vector (in model.vars order) of a prospect of `pos` whose first season is `season`.
 * `shift` moves every rating (not the body) by the same amount; `tail` overrides the model's specials ({ p, k } or null for none).
 */
export function sampleVector(model, pos, season, rng, { shift = 0, tail = model.tail } = {}) {
  const m = model.pos[pos];
  if (!m) throw new RangeError(`prospect model has no position ${pos}`);
  const f = eraBasis(model, season);
  const spread = tail && rng() < tail.p ? tail.k : 1;
  const z = Array.from({ length: model.factors }, () => gauss(rng) * spread);
  return model.vars.map((key, j) => {
    const mu = m.mean[j] + m.era[j].reduce((sum, c, a) => sum + c * f[a], 0);
    const x = mu + spreadAt(m.spread?.[j], f) * (m.L[j].reduce((sum, l, i) => sum + l * z[i], 0) + m.noise[j] * gauss(rng));
    return key === "heightCm" || key === "weightKg" ? x : softTop(x + shift, model.soft?.[j], model.top?.[j]);
  });
}

/** MIN_SPREAD: the era may narrow a variable's spread to a quarter of its average, never collapse it. */
const MIN_SPREAD = 0.25;
/** How wide this variable is in this era relative to its average (coefficients on [1, basis]); 1 without coefficients. */
export function spreadAt(coef, f) {
  if (!coef) return 1;
  return Math.max(MIN_SPREAD, coef[0] + coef.slice(1).reduce((sum, c, a) => sum + c * f[a], 0));
}

/**
 * Real rookie ratings saturate: above the real p97 (`soft`) a draw is compressed smoothly towards the real maximum (`top`) and never passes it,
 * so the long right tail stays a tail instead of piling up at the 99 clamp. Below `soft`, or without the two numbers, x is unchanged.
 */
export function softTop(x, soft, top) {
  if (!Number.isFinite(soft) || !Number.isFinite(top) || top <= soft || x <= soft) return x;
  return soft + (top - soft) * (1 - Math.exp(-(x - soft) / (top - soft)));
}
