/**
 * Task E (docs/implementation/active-skills-design.md §11): the player's signature moves in a LIVE game (My Team, Gold Challenge, any mode that plays
 * one `GameSim` on a timer). Reborn drives the sim one possession at a time and clears its own requests; a live game cannot, so this adapter
 * holds ONE pending request and settles it after every possession. It adds no rule and no dice - only the engine's existing seam
 * (`requestedBallHandlerId` + `requestedSignature`, the same `fireSignature` effect as the random proc, so a fired move is never stronger than a random one).
 *
 *   arm(playerId, id)   "he takes the ball on our next possession and runs this move" (the engine clears `requestedBallHandlerId` when it has done so)
 *   afterStep()         settle (spend the budget only if the engine really fired it; nothing is spent when the ball moved on or a turnover came first;
 *                       cancelled when he is subbed off, the period ends or the game is over) and, when the autopilot is on, arm a clear edge
 *   with the experiment on, an owner's random proc is OFF (`card.activeSignatures`, exactly Reborn's rule) and the autopilot fires in his place, so
 *                       nobody loses a move by not clicking.
 *
 * The rules live in js/reborn/signature.js (budget 2 a game, shared; `autoFires`); the autopilot's "is it an edge" read (`optionOf`) is handed in, so
 * the engine layer does not import Reborn's agency code. Hiding the panel or never arming changes nothing about the simulation.
 */
import { signaturesOf, signaturesLeft, autoFires, AUTO_MAX_REFUSALS } from "../reborn/signature.js";

/** Why an arm was refused / a pending request was dropped. Same shape as the clutch and tactical adapters: { ok, reason }. */
export const REASONS = Object.freeze(["no_sim", "game_over", "budget", "pending", "not_on_court", "not_owned", "cancelled"]);

export function createLiveSkills({ sim, optionOf = null, auto = true, onResult = () => {} } = {}) {
  let pending = null; // { playerId, id, quarter, request, auto }
  let autoOn = !!auto;
  let refusals = 0; // the autopilot gives up after AUTO_MAX_REFUSALS refused attempts (a refusal still takes the ball to him for that possession)
  const log = [];
  const ready = () => !!sim && typeof sim.you === "function";
  const you = () => sim.you();

  /** Random procs OFF for the owners of a signature on our side (the same property Reborn sets): the click or the autopilot replaces them. */
  function takeOverProcs() {
    if (!ready()) return;
    for (const p of you().roster || []) {
      const ids = signaturesOf(p);
      if (ids.length) p.activeSignatures = ids;
    }
  }

  function finish(result) {
    log.push(result);
    onResult(result);
    return result;
  }

  function drop(reason) {
    if (!pending) return null;
    const p = pending;
    sim.requestedBallHandlerId = null;
    sim.requestedSignature = null;
    pending = null;
    return finish({ playerId: p.playerId, id: p.id, fired: false, cancelled: true, reason, auto: p.auto });
  }

  function arm(playerId, id, { byAutopilot = false } = {}) {
    if (!ready()) return { ok: false, reason: "no_sim" };
    if (sim.running === false) return { ok: false, reason: "game_over" };
    if (pending) return { ok: false, reason: "pending" };
    if (signaturesLeft(sim) <= 0) return { ok: false, reason: "budget" };
    const me = (you().onCourt || []).find((p) => p.id === playerId);
    if (!me) return { ok: false, reason: "not_on_court" };
    if (!signaturesOf(me).includes(id)) return { ok: false, reason: "not_owned" };
    const request = { playerId, id, fired: false };
    sim.requestedBallHandlerId = playerId;
    sim.requestedSignature = request;
    pending = { playerId, id, quarter: sim.quarter, request, auto: byAutopilot };
    return { ok: true, playerId, id };
  }

  /** Settle the pending request after a possession. Returns the result when one was settled or dropped, else null. */
  function settle() {
    if (!pending) return null;
    if (!sim.running) return drop("game_over");
    if (!(you().onCourt || []).some((p) => p.id === pending.playerId)) return drop("subbed_out");
    if (sim.quarter !== pending.quarter) return drop("period_ended");
    if (sim.requestedBallHandlerId) return null; // our possession has not come yet: still waiting
    const p = pending;
    const fired = !!p.request.fired;
    if (fired) sim.activeSignatureUses = (Number(sim.activeSignatureUses) || 0) + 1;
    else if (p.auto) refusals += 1;
    sim.requestedSignature = null;
    pending = null;
    return finish({ playerId: p.playerId, id: p.id, fired, cancelled: false, auto: p.auto });
  }

  /** The autopilot: when the next possession is ours and one of our owners has a clear edge, arm him (the same `autoFires` rule as Reborn's Auto mode). */
  function autopilot() {
    if (!autoOn || pending || !optionOf || !sim.running || sim.possession !== sim.youSide) return null;
    if (refusals >= AUTO_MAX_REFUSALS) return null;
    const left = signaturesLeft(sim); // `autoFires` refuses when none is left, so no separate budget guard
    let best = null;
    for (const p of you().onCourt || []) {
      const moves = signaturesOf(p);
      const option = moves.length ? optionOf(sim, p.id, moves) : null;
      if (option && (!best || option.margin > best.option.margin)) best = { player: p, option };
    }
    if (!best || !autoFires({ margin: best.option.margin, quarter: sim.quarter, left })) return null;
    return arm(best.player.id, best.option.id, { byAutopilot: true });
  }

  /** Call after every possession (the live loop's `onTick`; a headless driver after each `sim.step()`). */
  function afterStep() {
    const result = settle();
    autopilot();
    return result;
  }

  /** Wrap the sim's own `onTick` so the live game settles by itself. Idempotent. */
  function attach() {
    if (!ready() || sim._liveSkillsAttached) return api;
    const previous = sim.onTick;
    sim.onTick = (snap) => {
      afterStep();
      previous?.(snap);
    };
    sim._liveSkillsAttached = true;
    return api;
  }

  function status() {
    const owners = ready()
      ? (you().onCourt || []).map((p) => ({ playerId: p.id, name: p.name, nameEn: p.nameEn || p.name, moves: signaturesOf(p) })).filter((o) => o.moves.length)
      : [];
    return { left: signaturesLeft(sim), pending: pending && { playerId: pending.playerId, id: pending.id, auto: pending.auto }, auto: autoOn, owners };
  }

  const api = {
    takeOverProcs, arm, settle, afterStep, attach, status,
    cancel: () => drop("cancelled"),
    setAuto: (on) => { autoOn = !!on; },
    results: () => log.slice(),
  };
  takeOverProcs();
  return api;
}
