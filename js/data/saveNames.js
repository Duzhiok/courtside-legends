// Shared save-name guard (S-P1-1 defence in depth, extended by the 2026-11-19 esc audit):
// team / player / coach names reach innerHTML in several season views, so a save whose
// names carry markup is refused at load/import rather than trusted. Legitimate names
// never contain < or > and are far shorter than 60 chars; the user-editable names
// (custom team name, gameplan style) are sanitised on entry, so no save made through
// the UI can trip this. One helper serves every season-shaped save: the career root
// (saveRoot.js), the quick-season slot (loadSeason) and the My Team season slot
// (validMyTeamSeason) — plus the two derived name slots that reach the same render
// paths via seasonLabelOf, st.customNames and st.league.labels, which a crafted save
// could otherwise poison without touching a team name. Dependency-free on purpose:
// the engine and the data layer both import it, so it must not pull in career code.
const MAX_SAVE_NAME_LENGTH = 60;

export function isSafeDisplayName(value) {
  return typeof value === "string" && value.length <= MAX_SAVE_NAME_LENGTH && !/[<>]/.test(value);
}

/** A name built from user text (an account name) made safe to store: no < >, capped so the save guard above accepts it. */
export function toSafeDisplayName(value, maxLength = MAX_SAVE_NAME_LENGTH) {
  // Only a real string is a name: String() coercion fabricated names out of
  // corrupt values (true -> "true", ["A","B"] -> "A,B", a toString object ->
  // its text) and a throwing toString escaped. The cap is clamped to the
  // guard's own limit so a corrupt maxLength (Infinity, negative, "3")
  // cannot produce a name the guard then refuses.
  if (typeof value !== "string") return "";
  const cap = Number.isFinite(maxLength)
    ? Math.min(MAX_SAVE_NAME_LENGTH, Math.max(0, Math.floor(maxLength)))
    : MAX_SAVE_NAME_LENGTH;
  const cut = value.replace(/[<>]/g, "").trim().slice(0, cap);
  // Never leave a lone high surrogate where the cut split an astral character.
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

function checkNames(names, message) {
  for (const name of names) {
    if (name !== undefined && !isSafeDisplayName(name)) {
      throw new Error(message);
    }
  }
}

const isObjectLike = (value) => !!value && (typeof value === "object" || typeof value === "function");

// Own + inherited enumerable values: a render lookup by key can reach an
// inherited entry, so the guard must see it too (JSON saves only have own).
function allValues(record) {
  const values = [];
  for (const key in record) values.push(record[key]);
  return values;
}

export function validateSeasonNames(season, message = "invalid season names") {
  const refusal = typeof message === "string" && message ? message : "invalid season names";
  if (!isObjectLike(season)) return;
  try {
    const teams = season.teams;
    if (isObjectLike(teams)) {
      for (const team of allValues(teams)) {
        if (!isObjectLike(team)) continue;
        checkNames([team.name], refusal);
        if (Array.isArray(team.players)) {
          checkNames(team.players.map((p) => p?.name), refusal);
        }
        if (isObjectLike(team.coach)) {
          checkNames([team.coach.name, team.coach.style], refusal);
        }
      }
    }
    // The free-agent pool is rendered by the market tab (name and position into innerHTML), and a crafted save could put markup there.
    if (Array.isArray(season.freeAgents)) {
      checkNames(season.freeAgents.map((p) => p?.name), refusal);
    }
    if (isObjectLike(season.customNames)) {
      checkNames(allValues(season.customNames), refusal);
    }
    if (isObjectLike(season.league) && isObjectLike(season.league.labels)) {
      checkNames(allValues(season.league.labels), refusal);
    }
  } catch {
    // A throwing getter/Proxy anywhere in the shape is a corrupt save:
    // refuse with the same shape as a markup name, never a raw error.
    throw new Error(refusal);
  }
}
