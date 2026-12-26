// B236: the generated-prospect sampler (generator v2). A latent-factor model of real debut rookies, fitted offline by
// scripts/measure/fit-prospect-model.mjs into js/data/prospectModel.js; this file only draws from it.
//
//   x = mean[position] + era[position](year) + spread[position](year) * (L[position] * z + noise)     z ~ N(0, I_K), scaled by tail.k for a share tail.p of "specials"
//
// x is the 14 ratings plus heightCm and weightKg (model.vars), so body and ability move together the way they do in real rookies.
// The era curve is a line, a bend and two knees (2012: the three-point climb starts; 2018: it levels off), per position; years outside the
// data use its nearest end.
// Pure and deterministic: every random number comes from the rng passed in.

// B448: corrupt-input guards. Only real finite numbers / own-key positions
// count; a corrupt season reads as the era midpoint, a corrupt draw as the
// neutral uniform, and no corrupt input fabricates a prospect value or NaNs.
const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const field = (obj, key) => { try { return isRecord(obj) ? obj[key] : undefined; } catch { return undefined; } };
const eraOf = (model) => {
  const first = field(model, "eraFirst");
  const last = field(model, "eraLast");
  const mid = field(model, "eraMid");
  return Number.isFinite(first) && Number.isFinite(last) && Number.isFinite(mid) && first <= last ? { first, last, mid } : null;
};
const eraYear = (model, season) => {
  const era = eraOf(model);
  if (!era) return null;
  return Number.isFinite(season) ? Math.max(era.first, Math.min(era.last, season)) : era.mid;
};

/** The year on a -1..+1 scale; anything outside the fitted years stays at the nearest end. */
export function eraT(model, season) {
  const year = eraYear(model, season);
  return year === null ? 0 : (year - eraOf(model).mid) / 20;
}

/** The era basis the coefficients multiply: [line, bend, one ramp per knee] (a knee lets the curve change slope: up after 2012, flat after 2018). */
export function eraBasis(model, season) {
  const year = eraYear(model, season);
  if (year === null) return [0, 0];
  const era = eraOf(model);
  const t = (year - era.mid) / 20;
  const knees = field(model, "eraKnees");
  const ramps = Array.isArray(knees)
    ? knees.slice(0, 16).map((knee) => (Number.isFinite(knee) && era.last > knee ? Math.max(0, year - knee) / (era.last - knee) : 0))
    : [];
  return [t, t * t, ...ramps];
}

/** One uniform draw; a corrupt rng/draw reads as the neutral 0.5. */
const unit = (rng) => {
  let v;
  try { v = typeof rng === "function" ? rng() : undefined; } catch { v = undefined; }
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : 0.5;
};

/** One standard normal draw (Box-Muller, two uniforms). */
export function gauss(rng) {
  return Math.sqrt(-2 * Math.log(1 - unit(rng) * 0.999999)) * Math.cos(2 * Math.PI * unit(rng));
}

/**
 * One draw: the rating + body vector (in model.vars order) of a prospect of `pos` whose first season is `season`.
 * `shift` moves every rating (not the body) by the same amount; `tail` overrides the model's specials ({ p, k } or null for none).
 */
export function sampleVector(model, pos, season, rng, opts) {
  const positions = field(model, "pos");
  const m = typeof pos === "string" && isRecord(positions) && Object.hasOwn(positions, pos) ? field(positions, pos) : undefined;
  if (!isRecord(m)) throw new RangeError(`prospect model has no position ${pos}`);
  const rawShift = field(opts, "shift");
  const shift = Number.isFinite(rawShift) ? rawShift : 0;
  const rawTail = field(opts, "tail") === undefined ? field(model, "tail") : field(opts, "tail");
  const tailP = field(rawTail, "p");
  const tailK = field(rawTail, "k");
  const tail = Number.isFinite(tailP) && tailP >= 0 && tailP <= 1 && Number.isFinite(tailK) && tailK > 0 ? { p: tailP, k: tailK } : null;
  const f = eraBasis(model, season);
  const spread = tail && unit(rng) < tail.p ? tail.k : 1;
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
  if (!Array.isArray(coef) || !coef.length) return 1;
  const base = Number.isFinite(coef[0]) ? coef[0] : 1;
  const terms = coef.slice(1, 17).reduce((sum, c, a) => sum + (Number.isFinite(c) && Array.isArray(f) && Number.isFinite(f[a]) ? c * f[a] : 0), 0);
  const spread = base + terms;
  return Number.isFinite(spread) ? Math.max(MIN_SPREAD, spread) : 1;
}

/**
 * Real rookie ratings saturate: above the real p97 (`soft`) a draw is compressed smoothly towards the real maximum (`top`) and never passes it,
 * so the long right tail stays a tail instead of piling up at the 99 clamp. Below `soft`, or without the two numbers, x is unchanged.
 */
export function softTop(x, soft, top) {
  if (!Number.isFinite(x)) return 0;
  if (!Number.isFinite(soft) || !Number.isFinite(top) || top <= soft || x <= soft) return x;
  return soft + (top - soft) * (1 - Math.exp(-(x - soft) / (top - soft)));
}
