/**
 * Pick-and-roll roles chosen on the tactics board (docs/implementation/tactics-pnr-roles-design.md).
 *
 * `team.gameplan.pnr = { screenerId, afterScreen, offBall: { [id]: "spot" | "cut" }, finish }` is an ADDITIVE field: no field, or a
 * field the engine cannot use, means "automatic" and the possession plays exactly as it did before this file existed (no extra weights,
 * no random draw). Every function here is pure and draws no random number; sim.js only multiplies the weights it already had.
 *
 * What changes is WHO the existing weights go to. Before, "roll man" meant any C/PF with paint >= 72 and "spacer" meant any shooter.
 * With a plan, the roll weight goes to the man the coach named, and the generic bigs lose it.
 */
import { isFloorShooter, isMidHandler } from "./shooterType.js";
import { pickScreener } from "./grade.js";

export const PNR_AFTER = Object.freeze(["roll", "pop", "slip", "ghost"]);
export const PNR_FINISH = Object.freeze(["mid", "drive", "fake_kick"]);
export const PNR_OFF_BALL = Object.freeze(["spot", "cut"]);

/**
 * The tiers are the ones sim.js already uses (kick-out to a roll man 1.25, a shooter 1.55 / 1.65, a roll finish 1.35, the "pnr" pocket
 * 1.35 for a mid handler); the plan only moves them to a named man. Numbers are to be tuned, the structure is not.
 */
export const PNR_TUNING = Object.freeze({
  rollKick: 1.25, // the named roll man, as the generic "C/PF with paint" tier was
  slipKick: 1.55, // he left early, so he is the more open target
  popShooterKick: 1.3, // on top of the shooter tier he already has
  rollFinish: 1.35,
  slipFinish: 1.5,
  qualityGain: 2.2, // raw quality of a real big is 0.1 - 0.3 (strength 68 / iq 62 is 0.2): stretched so that a good screener is clearly good and a poor one clearly poor
  // The most a real screen's QUALITY can add to (or take from) the shooter's make probability. It goes straight onto the make probability like the plan's other pick-and-roll bonuses (a shooter's
  // kick-out +0.045, a mid handler's pocket +0.05, a roll +0.03), so a clearly good screen is worth about what the plan's own bonuses are. The openness route is worth ~0.04 of it (see calcMakeProb).
  screenMakeMax: 0.06,
  slipOpen: 0.06, // the defender went with the screen: the man who slipped it catches the ball more open (a 'roll window' is +0.04)
  // The plan's `cut` only ever said how he finishes IF the ball reaches him (cutFinish / cutThree); nothing made it reach him (scripts/measure/off-ball.mjs: his shots +0.000 +/-0.004). When the
  // PLAYER asks for the cut (the opt-in `quality` flag, never a coach's board plan) the cutter is also the likelier target of the kick-out: the same lever `spot` has.
  // A screener who has `screen_master` starts this far up the quality scale (tanh of it is ~0.46 for an average man), then his strength and IQ and the rest count as for anyone.
  screenMasterShift: 0.5,
  cutKick: 1.8,
  cutFinish: 1.3,
  cutThree: 0.85,
  spotKick: 1.45, // the same tier as an `orders.action: "spot"` man
  spotThree: 1.35,
  // Off-ball QUALITY (opt-in, `plan.quality`, like the screen's): how good the cut / the relocation is decides how much the ball finds him and how open he is when it does.
  offBallGain: 2.2, // raw quality of a real man is 0.1 - 0.3 (see qualityGain)
  qualitySpread: 1.3, // x1.3 for a good mover, /1.3 for a poor one, on the kick-out weight (on top of cutKick for a cut)
  offBallOpenMax: 0.045, // the most the quality adds to (or takes from) the look he catches, same size as the plan's other openness bonuses
  finishMid: 1.2,
  finishDrive: 1.2,
  fakeKickChance: 0.12,
  // The weights a plain "pnr" handler already carries (sim.js chooseShot); a ghost screen does not get them.
  baseHandlerPaint: 1.22,
  baseHandlerMid: 1.4,
  genericRollKick: 1.25,
  genericRollFinish: 1.35,
  // B229: FIT. The four choices used to differ only by a flat multiplier for whoever was named, so a roll man who could not finish and a pop man who could not shoot were treated like the ones who could.
  // Now a chosen after-screen play (an explicit `afterScreen` on a named screener on the floor; nothing else changes) asks the man how well HIS ratings suit it, and the ball and the shot go to him accordingly:
  // `fitSpread ** fit`, fit in [-1, 1], so the best-suited man is x1.6 and the worst /1.6 on top of everything else. Only weights (who gets the ball, from where); no make probability is touched.
  fitGain: 2, // sharpness of the fit curve (see playFit)
  fitMid: 62, // a rotation player's typical rating: a fit of 0 is a typical man, not a 50
  fitSpread: 1.6,
  ghostSpotKick: 1.55, // a ghost nulls the scheme, so NOBODY gets the "kick-out to a shooter" tier sim.js gives a pick and roll (x1.55). The man the coach named to ghost is the spot-up target of that play: he gets it back if he is a real shooter.
  popPaint: 0.7, // a man who pops spends less of his shots at the rim ...
  popThree: 1.25, // ... and more from range (both then scaled by his own shooting fit)
  popMid: 1.15,
  slipHandlerMid: 1.15, // the handler loses part of the pocket a real screen gave him (the screen never came)
});

const isBig = (p) => ["C", "PF"].includes(p?.playPos || p?.pos);
const oneOf = (list, v) => (list.includes(v) ? v : null);

/** Keep only what the engine understands, field by field. Returns null when nothing is left. */
export function cleanPnrPlan(raw) {
  if (!raw || typeof raw !== "object") return null;
  const offBall = {};
  for (const [id, act] of Object.entries(raw.offBall && typeof raw.offBall === "object" ? raw.offBall : {})) {
    if (PNR_OFF_BALL.includes(act)) offBall[id] = act;
  }
  const plan = {
    screenerId: typeof raw.screenerId === "string" && raw.screenerId ? raw.screenerId : null,
    afterScreen: oneOf(PNR_AFTER, raw.afterScreen),
    offBall,
    finish: oneOf(PNR_FINISH, raw.finish),
    // opt-in, and absent otherwise (so a plan without it is exactly what it was): only a caller that asks (Reborn's set-a-screen) gets the screen's quality counted; a coach's board plan never sets it
    ...(raw.quality === true ? { quality: true } : {}),
  };
  const empty = !plan.screenerId && !plan.afterScreen && !plan.finish && !Object.keys(offBall).length;
  return empty ? null : plan;
}

/**
 * The play for ONE possession, or null when the team has no usable plan (then nothing is changed).
 * `screener` is the named man only when he is on the floor and is not the handler; otherwise sim.js keeps picking the screener itself.
 */
export function resolvePnrPlay(rawPlan, onCourt, handler) {
  const plan = cleanPnrPlan(rawPlan);
  if (!plan || !handler) return null;
  const floor = onCourt || [];
  const screener = plan.screenerId ? floor.find((p) => p.id === plan.screenerId && p.id !== handler.id) || null : null;
  const offBall = {};
  for (const [id, act] of Object.entries(plan.offBall)) if (id !== handler.id && floor.some((p) => p.id === id)) offBall[id] = act;
  const afterScreen = plan.afterScreen;
  return {
    handlerId: handler.id,
    screener,
    screenerId: screener?.id || null,
    afterScreen,
    offBall,
    finish: plan.finish,
    // slip (he leaves before the screen is set) and ghost (no screen at all) are not a screen: no screen credit, no screen bonus.
    realScreen: afterScreen !== "slip" && afterScreen !== "ghost",
    ghost: afterScreen === "ghost",
    // B229 (experiment): a ghost whose man is a real threat spaces the floor the way a drive-and-kick does (sim.js runs the possession as `drive_kick`, the engine's existing calibrated scheme) instead of as no scheme at all
    spacing: afterScreen === "ghost" && !!screener && playFit("ghost", screener) > 0,
    ...(plan.quality ? { quality: true } : {}),
  };
}

const edge = (v, mid = 50) => Math.max(-1, Math.min(1, ((Number(v) || mid) - mid) / 50));

const fit = (v) => edge(v, PNR_TUNING.fitMid);
const FIT = {
  // a roll: a finisher who runs the floor and takes contact
  roll: (p) => 0.55 * fit(p.paint) + 0.25 * fit(p.speed) + 0.2 * fit(p.strength),
  // a pop: a shooter (the catch-and-shoot, then the mid-range)
  pop: (p) => 0.7 * fit(p.catchShoot ?? p.three) + 0.3 * fit(p.mid),
  // a slip: the early dive is timing and a first step, then a finish
  slip: (p) => 0.4 * fit(p.speed) + 0.35 * fit(p.iq) + 0.25 * fit(p.paint),
  // a ghost: no screen at all, so what he brings is the threat that his man cannot leave him
  ghost: (p) => 0.75 * fit(p.catchShoot ?? p.three) + 0.25 * fit(p.iq),
};

/** How well a man's own ratings suit an after-screen play, in [-1, 1] (0 = a typical rotation player). Pure, no randomness; 0 for anything that is not one of the four plays. */
export function playFit(afterScreen, p) {
  const f = FIT[afterScreen];
  return p && f ? Math.tanh(PNR_TUNING.fitGain * f(p)) : 0;
}
const spread = (f) => PNR_TUNING.fitSpread ** f;
/** The plan's chosen play applies to a named man who is on the floor: no `afterScreen` (automatic) and no named screener leave the possession exactly as it was. */
const chosen = (play) => !!(play?.afterScreen && play.screener);

/**
 * How good the screen is, in [-1, 1] (0 = an average screener against an average defender), from what a screen is: the screener's strength (the contact) and basketball IQ (the angle and
 * the timing), the handler's speed and handle (how hard he uses it), and the man who has to fight over it (his perimeter defence). Pure, no randomness.
 */
export function screenQuality(screener, handler, defender) {
  if (!screener) return 0;
  const screen = 0.6 * edge(screener.strength) + 0.4 * edge(screener.iq);
  const use = 0.5 * edge(handler?.speed) + 0.5 * edge(handler?.handle);
  const fight = edge(defender?.perimDef);
  const master = (screener.skills || []).includes("screen_master") ? PNR_TUNING.screenMasterShift : 0;
  return Math.tanh(PNR_TUNING.qualityGain * (0.6 * screen + 0.25 * use - 0.15 * fight) + master);
}

/**
 * Extra (or lost) make probability for the man who shoots after a REAL screen whose quality is counted. 0 unless the play asks for it - so every game that does not (the default, every coach's plan)
 * is bit-identical. A kick-out to the roller / popper gets 70% of it: the screen made the space, the pass carried it.
 */
export function pnrScreenMake(play, handler, defender, { kickedOut = false } = {}) {
  if (!play?.quality || !play.realScreen || !play.screener) return 0;
  return PNR_TUNING.screenMakeMax * screenQuality(play.screener, handler, defender) * (kickedOut ? 0.7 : 1);
}

/**
 * How good a man's off-ball move is, in [-1, 1] (0 = an average mover against an average defender). A CUT is a run to the rim: his speed (the step on his man), his basketball IQ (the timing,
 * where the help is) and his paint game (what he does with the catch); the defender who has to stay with him is the rim-and-body defence. A SPOT is a relocation for the catch: his catch-and-shoot
 * (or three), his IQ and his speed to get there; the man closing out on him is the perimeter defence. Pure, no randomness; the defender is optional (the pass is thrown before one is picked).
 */
export function offBallQuality(p, act, defender = null) {
  if (!p || !act) return 0;
  if (act === "cut") {
    const run = 0.4 * edge(p.speed) + 0.35 * edge(p.iq) + 0.25 * edge(p.paint);
    return Math.tanh(PNR_TUNING.offBallGain * (0.85 * run - 0.15 * edge(defender?.interiorDef ?? defender?.perimDef)));
  }
  const shoot = 0.6 * edge(p.catchShoot ?? p.three) + 0.25 * edge(p.iq) + 0.15 * edge(p.speed);
  return Math.tanh(PNR_TUNING.offBallGain * (0.85 * shoot - 0.15 * edge(defender?.perimDef)));
}

/**
 * Extra (or lost) make probability for an off-ball man who catches the kick-out of a plan that counts quality. 0 unless the play asks for it (so every coach's plan and every default game is
 * bit-identical), and 0 for a man the plan gave no off-ball job.
 */
export function pnrOffBallMake(play, shooter, defender, { kickedOut = false } = {}) {
  const act = play?.quality && kickedOut ? play.offBall?.[shooter?.id] : null;
  return act ? PNR_TUNING.offBallOpenMax * offBallQuality(shooter, act, defender) : 0;
}

/** The named screener is a screener unless he ghosts (then he is just another man off the ball). */
const isScreener = (p, play) => play.screenerId === p.id && !play.ghost;

/**
 * Multiplier on a teammate's weight in kickToTeammate, relative to what kickToTeammate already gave him for a pnr / drive_kick scheme.
 * `qualifiedRoll` is the generic tier the engine hands every C/PF with paint >= 72; with a named screener that tier is taken back.
 * `genericRollApplied` says whether kickToTeammate actually gave him that tier: a ghost screen nulls the scheme, so the tier was never
 * added and there is nothing to take back (B85 — dividing it out anyway pushes a generic big below the no-screen baseline).
 * `damp` is the kick-out discount kickToTeammate applied to this man (shooterType.kickOutDamp: x0.18 for a post player / a big who does not shoot). A chosen roll or slip takes it back for the
 * named man, because the whole point of the play is that the ball goes to the man diving to the rim; then his own fit decides how much (B229, see PNR_TUNING.fitSpread).
 */
export function pnrKickMult(p, play, { genericRollApplied = true, damp = 1 } = {}) {
  if (!play) return 1;
  let m = 1;
  const genericRoll = isBig(p) && (p.paint || 0) >= 72;
  const screener = isScreener(p, play);
  const named = !!play.screenerId;
  if (named && genericRoll && !screener && genericRollApplied) m /= PNR_TUNING.genericRollKick;
  if (screener) {
    if (play.afterScreen === "slip") m *= PNR_TUNING.slipKick / (genericRoll ? PNR_TUNING.genericRollKick : 1);
    else if (play.afterScreen === "pop") {
      if (genericRoll) m /= PNR_TUNING.genericRollKick;
      if (isFloorShooter(p)) m *= PNR_TUNING.popShooterKick;
    } else if (play.afterScreen === "roll" || !play.afterScreen) {
      if (!genericRoll) m *= PNR_TUNING.rollKick;
    }
  }
  // B229: a chosen play asks how well the named man suits it. A ghost is not a screener (isScreener is false for him): he is the named man all the same.
  if (chosen(play) && play.screenerId === p.id) {
    const f = spread(playFit(play.afterScreen, p));
    if (play.afterScreen === "roll" || play.afterScreen === "slip") m *= f / damp;
    else m *= f; // pop and ghost: the shooter formula already decides who a shooter is; his fit only scales it
    if (play.afterScreen === "ghost" && isFloorShooter(p) && !play.spacing) m *= PNR_TUNING.ghostSpotKick; // (with spacing the drive_kick scheme already gives every floor shooter that tier)
  }
  const act = play.offBall[p.id];
  if (act) {
    const spotNow = p.orders?.action === "spot";
    if (act === "spot" && !spotNow) m *= PNR_TUNING.spotKick;
    if (act === "cut" && spotNow) m /= PNR_TUNING.spotKick;
    if (act === "cut" && play.quality) m *= PNR_TUNING.cutKick;
    if (play.quality) m *= PNR_TUNING.qualitySpread ** offBallQuality(p, act); // how well he runs it moves how often the ball finds him
  }
  return m;
}

/**
 * Multipliers on a man's own shot weights in chooseShot.
 * kickedOut: he caught the ball from the handler. Otherwise he is the handler finishing it himself.
 * `genericRollApplied` says whether chooseShot actually gave him the generic roll-finish tier (sideCtx.scheme === "pnr"): a ghost
 * screen nulls the scheme, so the tier was never added and there is nothing to take back (B85).
 * Returns { w3, wMid, wPaint } that sim.js multiplies in AFTER its existing weights; 1 everywhere when the plan says nothing about him.
 */
export function pnrShotMult(p, play, { kickedOut = false, genericRollApplied = true } = {}) {
  const out = { w3: 1, wMid: 1, wPaint: 1 };
  if (!play) return out;
  if (!kickedOut) {
    if (p.id !== play.handlerId) return out;
    if (play.ghost) {
      // no screen: he plays it as a plain isolation, not as the "pnr" pocket
      out.wPaint /= PNR_TUNING.baseHandlerPaint;
      out.wMid /= PNR_TUNING.baseHandlerMid;
      out.wMid *= 1.2;
      // B229: ... and what the man he left alone on the floor is worth to him: a defender cannot help off a shooter, so a handler going by a real threat finds the lane
      if (chosen(play)) {
        const threat = spread(playFit("ghost", play.screener));
        out.wPaint *= threat;
        out.wMid *= threat;
      }
    }
    if (play.afterScreen === "slip" && chosen(play)) out.wMid /= PNR_TUNING.slipHandlerMid; // the screen never came: part of his pocket goes with it
    if (play.finish === "mid") out.wMid *= PNR_TUNING.finishMid;
    else if (play.finish === "drive") out.wPaint *= PNR_TUNING.finishDrive;
    return out;
  }
  const named = !!play.screenerId;
  const genericRoll = isBig(p);
  const screener = isScreener(p, play);
  if (named && genericRoll && !screener && genericRollApplied) out.wPaint /= PNR_TUNING.genericRollFinish; // he is not the roll man any more
  if (screener) {
    if (play.afterScreen === "slip") out.wPaint *= PNR_TUNING.slipFinish / (genericRoll ? PNR_TUNING.genericRollFinish : 1);
    else if (play.afterScreen === "pop") {
      if (genericRoll) out.wPaint /= PNR_TUNING.genericRollFinish;
    } else if (!genericRoll) out.wPaint *= PNR_TUNING.rollFinish; // roll (or unset)
  }
  // B229: where a chosen play's man shoots from, and how much of it, follows how well he suits it (a ghost is not a screener, but he is the named man and catches as a spot-up).
  if (chosen(play) && play.screenerId === p.id) {
    const f = spread(playFit(play.afterScreen, p));
    if (play.afterScreen === "pop") {
      out.wPaint *= PNR_TUNING.popPaint;
      out.w3 *= PNR_TUNING.popThree * f;
      out.wMid *= PNR_TUNING.popMid * f;
    } else if (play.afterScreen === "ghost") out.w3 *= f;
    else out.wPaint *= f; // roll, slip
  }
  const act = play.offBall[p.id];
  if (act === "cut") {
    out.wPaint *= PNR_TUNING.cutFinish;
    out.w3 *= PNR_TUNING.cutThree;
    if (p.orders?.action === "spot") out.w3 /= PNR_TUNING.spotThree;
  } else if (act === "spot" && p.orders?.action !== "spot") out.w3 *= PNR_TUNING.spotThree;
  return out;
}

/** Extra pass appetite for the handler's finish. Part of the existing kickChance, no new roll. */
export function pnrKickChanceBonus(play) {
  if (!play) return { screen: true, extra: 0 };
  return { screen: play.realScreen, extra: play.finish === "fake_kick" ? PNR_TUNING.fakeKickChance : 0 };
}

/** Extra openness for the man who slipped the screen when he catches the kick-out. 0 for everybody else and for every other plan. */
export function pnrOpenBonus(p, play, { kickedOut = false } = {}) {
  return play && kickedOut && play.afterScreen === "slip" && play.screenerId === p?.id ? PNR_TUNING.slipOpen : 0;
}

/**
 * What the board shows as "recommended" for the men on the floor. These are not extra rules: each one is what the engine already does
 * when the plan says nothing (the screener is the man pickScreener picks after the basket; a shooter spaces, anybody else goes in; the
 * default after-screen is the roll), so leaving a choice unset and choosing the recommended value play the same game.
 * `fake_kick` is never recommended: it takes a read of the help that numbers cannot make.
 */
export const recommendedOffBall = (p) => (isFloorShooter(p) ? "spot" : "cut");

export function recommendPnrPlan(floor, handler) {
  const men = (floor || []).filter((p) => p && p.id !== handler?.id);
  const screener = pickScreener(floor, handler, null);
  return {
    screenerId: screener?.id || null,
    afterScreen: screener && isFloorShooter(screener) ? "pop" : "roll",
    offBall: Object.fromEntries(men.filter((p) => p.id !== screener?.id).map((p) => [p.id, recommendedOffBall(p)])),
    finish: handler ? (isMidHandler(handler) ? "mid" : "drive") : null,
  };
}
