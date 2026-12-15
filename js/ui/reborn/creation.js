/**
 * Player Reborn — career creation (integration sprint, workstream A).
 *
 * The public entry from the Career Player card: pick a historical start
 * year, pick a destiny, and — for the random destiny — let the seed draw
 * the identity. The 70/30 split is untouched (user ruling): the 30%
 * fictional path is the player's own original identity, never the main
 * source of future league players.
 *
 * Two ways to arrive at an identity:
 * - random destiny: the seeded draw (70% historical bench / 30%
 *   fictional), staged reveal at trust 40 — the player does NOT know who
 *   they are yet, and the creation screen never shows the drawn name;
 * - chosen identity: the player picks a bench player or a generated
 *   prospect by name, so they know who they are from the start (revealed).
 *
 * Pure builders + the factory; the view owns the click state.
 */
import {
  REBORN_START_YEARS,
  seasonForStartYear,
  benchPool,
  generatedProspects,
  identityForRow,
  identityForGenerated,
  withHeroRoom,
  createRebornState,
  REBORN_SEASON,
} from "../../reborn/identity.js";
import { stableTeamId } from "../../reborn/teamCodes.js";
import { clubCode } from "../../reborn/clubLabel.js";
import { leagueLayout } from "../../reborn/franchises.js";
import { ERAS } from "../../reborn/eras.js";
import { seasonToCard, overall } from "../../data/players.js";
import { hashSeed, seededStream } from "../../core/seededRandom.js";
import { esc } from "../../core/html.js";
import { TL } from "../../i18n.js";
import { ORIGINS, buildCustomPlayer, identityForCustom, validateSpec } from "../../reborn/customPlayer.js";
import { customBuilderHtml, newSpec } from "./customBuilder.js";
import { readLook, sanitizeLook } from "../../data/avatarLook.js";
import { DEFAULT_BUILD } from "../../data/avatarBuild.js";

/**
 * A fixed run seed from the URL (`?reborn-seed=...`), for QA scripts that
 * need a reproducible run (scripts/qa/reborn-rivalry.mjs). Null when absent
 * or blank — normal play always generates a fresh seed. Pure and testable;
 * the view passes `location.search`.
 */
export function seedFromSearch(search) {
  try {
    const value = new URLSearchParams(typeof search === "string" ? search : "").get("reborn-seed");
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

/** The camp team for a chosen fictional prospect — deterministic per seed + bref, from the clubs of that season's league (the 1996-97 order comes first). */
export function campTeamFor(seed, bref, season = REBORN_SEASON) {
  const rng = seededStream(hashSeed(`${String(seed)}|${String(bref)}`));
  const clubs = leagueLayout(season).teamIds;
  return clubs[Math.floor(rng() * clubs.length)];
}

/** The scouting range of a prospect as his hero would hold it (see withHeroRoom); empty for one with no potential. */
function potentialOf(wrapper) {
  const hero = withHeroRoom(wrapper.player, wrapper.potential, wrapper.scoutingRange);
  return Number.isFinite(hero.potential) ? { potential: hero.potential, potentialRange: hero.range } : {};
}

function cardOvr(card) {
  try {
    return overall(card);
  } catch {
    return null;
  }
}

/**
 * The choice lists for one start year: the bench pool (historical) and the
 * generated prospects (fictional), each with the display fields the
 * creation screen needs. Deterministic given the seed.
 */
export function creationChoices(rows, seed, startYear) {
  const season = seasonForStartYear(startYear);
  const historical = benchPool(rows, season).map((row) => ({
    bref: row.bref,
    name: row.name,
    nameEn: row.nameEn || row.name,
    team: clubCode(stableTeamId(row.team, season), season),
    pos: row.pos,
    ovr: cardOvr(seasonToCard(row)),
  }));
  const fictional = generatedProspects(seed, rows, Number(startYear)).map((wrapper) => {
    const player = wrapper.player;
    return {
      bref: player.bref,
      name: player.name,
      nameEn: player.nameEn || player.name,
      team: clubCode(campTeamFor(seed, player.bref, season), season),
      pos: player.pos,
      ovr: cardOvr(player),
      // The potential the hero really gets (the room floor included): the list must not promise or hide what the run will hold.
      ...potentialOf(wrapper),
    };
  });
  return { season, historical, fictional };
}

/**
 * Build the run from a creation choice. `choice` is
 * { startYear, destiny: "random" | "historical" | "fictional", bref? }.
 * Random draws from the seed; chosen identities are built from the row /
 * prospect the player picked. The 70/30 split lives in the draw and is
 * not changed here. `identityPlaces` is the account's current places,
 * frozen onto the run as its identity snapshot (M4-C).
 */
export function createRebornFromChoice({ seed, rows, choice, identityPlaces } = {}) {
  const startYear = Number(choice?.startYear ?? 1996);
  const season = seasonForStartYear(startYear);
  const destiny = choice?.destiny || "random";
  if (destiny === "random") {
    return createRebornState(seed, rows, { startYear, identityPlaces });
  }
  if (destiny === "historical") {
    const row = benchPool(rows, season).find((r) => r.bref === choice.bref);
    if (!row) throw new Error(`creation: no ${season} bench player ${choice.bref}`);
    return createRebornState(seed, rows, {
      startYear,
      identity: identityForRow(row, season),
      identityPlaces,
    });
  }
  if (destiny === "fictional") {
    const found = generatedProspects(seed, rows, startYear).find(
      (w) => w.player?.bref === choice.bref,
    );
    if (!found) throw new Error(`creation: no generated prospect ${choice.bref}`);
    const team = campTeamFor(seed, found.player.bref, season);
    return createRebornState(seed, rows, {
      startYear,
      identity: identityForGenerated(found.player, team, season, { potential: found.potential }),
      identityPlaces,
    });
  }
  if (destiny === "custom") return createCustomReborn({ seed, startYear, season, rows, spec: choice.spec, look: choice.look, identityPlaces });
  throw new TypeError(`creation: unknown destiny ${destiny}`);
}

/**
 * "Create my player": a fictional + custom identity built from the player's spec. The camp team is the same seeded draw the other
 * rookies get; the origin sets the opening trust (and so the opening role). `look` is a snapshot of the appearance at this moment,
 * so changing the account avatar later never rewrites this career's player.
 */
function createCustomReborn({ seed, startYear, season, rows, spec, look, identityPlaces }) {
  const check = validateSpec(spec);
  if (!check.ok) throw new RangeError(`creation: custom player invalid (${check.errors.join(", ")})`);
  const player = buildCustomPlayer(spec, { seed, startYear });
  const identity = identityForCustom(player, campTeamFor(seed, player.bref, season), season);
  if (look) identity.look = structuredClone(look);
  return {
    ...createRebornState(seed, rows, {
      startYear,
      identity,
      origin: "custom-player",
      identityPlaces,
      startTrust: ORIGINS[spec.origin].trust,
    }),
    // Saved with the run, so a future shared economy or ranking can tell sandbox careers apart from standard-rule ones.
    ...(ORIGINS[spec.origin].sandbox ? { rules: { sandbox: true } } : {}),
  };
}

export { newSpec as newCustomSpec };

/** The appearance to freeze onto a custom career: the account's current look, drawn at the player's real height (heightCm is the authority). */
export function lookSnapshotFor(account, heightCm) {
  const look = readLook(account);
  return sanitizeLook({ ...look, build: { ...(look.build || DEFAULT_BUILD), height: heightCm } });
}


/** The creation panel. Pure HTML — the view holds the selection state. */
export function creationHtml({
  rows,
  seed,
  lang = "zh",
  startYear = 1996,
  destiny = null,
  pickedBref = null,
  customSpec = null,
} = {}) {
  const zh = lang !== "en";
  const choices = creationChoices(rows, seed, startYear);
  const yearButtons = REBORN_START_YEARS.map((year) => {
    const active = year === Number(startYear);
    return `<button type="button" class="reborn-create-year${active ? " is-active" : ""}" data-reborn-year="${year}">${year}–${String(year + 1).slice(2)}${active ? ` · ${TL(lang, "已选", "selected")}` : ""}</button>`;
  }).join("");
  const destinyButtons = [
    {
      id: "random",
      title: TL(lang, "随机命运", "Random destiny"),
      desc: TL(lang, "70% 真实历史替补 / 30% 虚构新秀，种子决定一切", "70% real historical bench / 30% fictional rookie — the seed decides"),
    },
    {
      id: "historical",
      title: TL(lang, "自选历史替补", "Pick a historical bench player"),
      desc: TL(lang, "从当季替补池里选一个人，你就是他", "Choose someone from this season's bench — you are him"),
    },
    {
      id: "fictional",
      title: TL(lang, "自选虚构新秀", "Pick a fictional rookie"),
      desc: TL(lang, "原创身份，从训练营打起", "An original identity, starting at camp"),
    },
    {
      id: "custom",
      title: TL(lang, "创造我的球员", "Create my player"),
      desc: TL(lang, "自己定姓名、身体、位置、能力和潜力", "Set the name, body, position, ratings and potential yourself"),
    },
  ]
    .map(
      (d) =>
        `<button type="button" class="reborn-create-destiny${destiny === d.id ? " is-active" : ""}" data-reborn-destiny="${d.id}"><strong>${d.title}</strong><span>${d.desc}</span></button>`,
    )
    .join("");

  let listHtml = "";
  if (destiny === "historical" || destiny === "fictional") {
    const list = destiny === "historical" ? choices.historical : choices.fictional;
    const rowsHtml = list
      .map((entry) => {
        const name = zh ? entry.name : entry.nameEn;
        return `<button type="button" class="reborn-create-pick${pickedBref === entry.bref ? " is-active" : ""}" data-reborn-pick="${entry.bref}"><strong>${esc(name)}</strong><span>${entry.team} · ${entry.pos}${entry.ovr ? ` · OVR ${entry.ovr}` : ""}${entry.potentialRange ? ` · ${TL(lang, "潜力", "Potential")} ${entry.potentialRange.min}–${entry.potentialRange.max}` : ""}</span></button>`;
      })
      .join("");
    listHtml =
      `<section class="reborn-create-list"><h3>${destiny === "historical" ? TL(lang, "当季替补池", "This season's bench pool") : TL(lang, "训练营新秀", "Camp rookies")}</h3>`
      + `<p>${TL(lang, `共 ${list.length} 人`, `${list.length} players`)}</p>`
      + `<div class="reborn-create-list-body">${rowsHtml}</div></section>`;
  }

  const canConfirm = destiny === "random" || (destiny === "custom" ? !!customSpec && validateSpec(customSpec).ok : !!pickedBref);
  const confirmLabel =
    destiny === "random"
      ? TL(lang, "抽取命运，进入训练营", "Draw your destiny, enter camp")
      : TL(lang, "以这个身份进入训练营", "Enter camp as this player");
  const era = ERAS[startYear];
  const eraNote = era ? era.background[zh ? "zh" : "en"] : "";
  const eraLimits = era?.limits ? `<p class="reborn-create-note">${esc(era.limits[zh ? "zh" : "en"])}</p>` : "";
  return `<section class="reborn-create">
    <h3>${TL(lang, "创建球员生涯", "Create your player career")}</h3>
    <section class="reborn-create-era"><h4>${TL(lang, "起始赛季", "Starting season")}</h4>
      <div class="reborn-create-years">${yearButtons}</div>
      <p>${eraNote}</p>
      ${eraLimits}
      <p class="reborn-create-note">${TL(lang, "更多历史年代即将推出。", "More historical eras coming soon.")}</p>
    </section>
    <section class="reborn-create-destiny"><h4>${TL(lang, "命运", "Destiny")}</h4>
      <div class="reborn-create-destinies">${destinyButtons}</div>
    </section>
    ${listHtml}
    ${destiny === "custom" && customSpec ? customBuilderHtml(customSpec, lang) : ""}
    <button type="button" class="reborn-create-confirm" data-reborn-confirm="1" ${canConfirm ? "" : "disabled"}>${confirmLabel}</button>
  </section>`;
}
