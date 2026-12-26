/**
 * Per-player role + minute target for the pre-game setup cards.
 *
 * The user asked (2026-11-22) for role and minutes to live on each player
 * card too — same as the tendency dropdowns — so a card and its rotation
 * settings are read together and there is nothing to match by name in a
 * separate "角色与分钟" list further down the page. The list itself goes
 * away with the advanced section; only the totals + the two section
 * buttons (suggest minutes / save as default rotation) survive, as a bar
 * under the roster (renderSetupRoles in app.js).
 *
 * Writes go straight onto the player object (roleExpectation /
 * targetMinutes), exactly like the old list rows did; the card binding in
 * app.js calls refreshAfter() after each change so the totals bar and the
 * other cards stay in sync.
 */
import { PLAYER_ROLES, inferPlayerRole, staminaMinuteCap, staminaMinuteHint } from "../data/playerMinutes.js";
import { roleName } from "../engine/gameplan.js";
import { esc } from "../core/html.js";

/** Role select + minutes input + stamina hint, rendered at a card's bottom. */
export function setupCardRoleHtml(p, lang = "zh") {
  // Corrupt-input guards (B410): only a record with a real string id gets a
  // card block; every other field is read in isolation and only real values
  // reach inference/cap/hint, so coercion cannot fabricate a role, a minute
  // target, or a stamina reading, and the id cannot break out of its
  // attribute. Valid players render byte-identically.
  if (!p || typeof p !== "object" || Array.isArray(p)) return "";
  const read = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
  const id = read(p, "id");
  if (typeof id !== "string" || !id) return "";
  const num = (key) => { const v = read(p, key); return typeof v === "number" && Number.isFinite(v) ? v : undefined; };
  const str = (key) => { const v = read(p, key); return typeof v === "string" ? v : undefined; };
  const rawIn = read(p, "raw");
  const rawPpg = rawIn && typeof rawIn === "object" ? read(rawIn, "ppg") : undefined;
  const skillsIn = read(p, "skills");
  const skills = [];
  if (Array.isArray(skillsIn)) for (let i = 0; i < skillsIn.length; i++) { const v = read(skillsIn, i); if (typeof v === "string") skills.push(v); }
  const roleIn = read(p, "roleExpectation");
  const targetIn = num("targetMinutes");
  const safe = {
    id,
    roleExpectation: typeof roleIn === "string" && Object.hasOwn(PLAYER_ROLES, roleIn) ? roleIn : undefined,
    targetMinutes: targetIn !== undefined && targetIn >= 8 && targetIn <= 48 ? targetIn : undefined,
    stamina: num("stamina"),
    skills,
    raw: { ppg: typeof rawPpg === "number" && Number.isFinite(rawPpg) ? rawPpg : undefined },
    valueArchetype: str("valueArchetype"),
    ratingSource: str("ratingSource"),
    playPos: str("playPos"),
    pos: str("pos"),
  };
  for (const key of ["ovr2k", "three", "mid", "paint", "scoring", "pass", "iq", "defense", "steal", "block", "rebound", "speed", "strength", "clutch"])
    safe[key] = num(key);
  const role = safe.roleExpectation || inferPlayerRole(safe);
  const opts = Object.values(PLAYER_ROLES)
    .map((r) => `<option value="${r.id}" ${r.id === role ? "selected" : ""}>${esc(roleName(r, lang))}</option>`)
    .join("");
  const cap = staminaMinuteCap(safe);
  const warn = (safe.targetMinutes || 0) > cap ? " over-min" : "";
  const say = (zh, en) => (lang === "en" ? en : zh);
  return `<div class="setup-role-block${warn}">
    <label class="tiny">${say("角色", "Role")} <select class="setup-role-select" data-role-for="${esc(id)}" title="${say("场上角色", "Role on the floor")}">${opts}</select></label>
    <label class="tiny">${say("分钟", "Min")} <input class="setup-min-input" type="number" min="8" max="48" value="${safe.targetMinutes ?? 24}" data-min-for="${esc(id)}" title="${say(`目标分钟（上限参考体能 ${cap}）`, `Target minutes (stamina suggests ${cap})`)}" /></label>
    <div class="tiny stamina-min-hint">${esc(staminaMinuteHint(safe, lang))}</div>
  </div>`;
}
