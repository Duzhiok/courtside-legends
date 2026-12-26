/**
 * Arena environment: stands, crowd, benches, officials' table, LED boards, hung scoreboard, shot clocks, light rigs, walls.
 * Built once per CourtView3D into one Group. PURE PRESENTATION: it reads the match snapshot (for the scoreboard) and the clock
 * (for the crowd's idle bob) and nothing else; it cannot touch GameSim state, scores or the RNG.
 *
 * Needs T.InstancedMesh + T.Object3D; without them (the unit-test fake, ancient browsers) it returns null and the court simply
 * has no stands: the match view never depends on it.
 */
import { buildStands } from "./arenaLayout.js";
import { canInstance, disposeTree } from "./arenaInstances.js";
import { crowdPeople, instancedPeople } from "./arenaCrowd.js";
import { courtsidePeople, furnitureBoxes, glowBoxes, hungScoreboard, standBoxes } from "./arenaCourtside.js";

// B426: corrupt-input guards. A corrupt preset/profile/scene refuses as the
// existing null (no venue) instead of throwing mid-build or fabricating a
// crowd density/glow from coerced values; corrupt opts/colors fall back to
// the existing defaults per field; corrupt update/cheer clocks, levels and
// sides are no-ops rather than poison stored for the next frame.
const read = (obj, key) => { try { return obj?.[key]; } catch { return undefined; } };
const finite = (v) => typeof v === "number" && Number.isFinite(v);
const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// A colour THREE can take as-is: a 24-bit integer, #rgb/#rrggbb, or a CSS colour name.
const colourOk = (v) => (Number.isInteger(v) && v >= 0 && v <= 0xffffff)
  || (typeof v === "string" && (/^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(v) || /^[a-zA-Z]+$/.test(v)));

const DEFAULT_TEAM_COLORS = Object.freeze({ home: 0x1d428a, away: 0x860038 });

/**
 * @param profile a QUALITY_PROFILES entry ({ crowd, detail, rigs })
 * @param opts    { doc, colors: { home, away } }
 * @returns null | { group, spectators, update(now), setSnapshot(snap), dispose() }
 */
export function buildArenaEnvironment(T, scene, preset, profile, opts = {}) {
  if (!canInstance(T) || typeof read(T, "Group") !== "function") return null;
  if (!isRecord(preset) || !isRecord(profile) || typeof read(scene, "add") !== "function") return null;
  const crowdDensity = read(profile, "crowd");
  if (!finite(crowdDensity)) return null;
  const detail = read(profile, "detail") === true;
  const doc = isRecord(opts) ? (read(opts, "doc") ?? null) : null;
  const given = isRecord(opts) ? read(opts, "colors") : undefined;
  const home = read(given, "home");
  const away = read(given, "away");
  const colors = {
    home: colourOk(home) ? home : DEFAULT_TEAM_COLORS.home,
    away: colourOk(away) ? away : DEFAULT_TEAM_COLORS.away,
  };
  const group = new T.Group();
  const { steps, seats } = buildStands();
  group.add(standBoxes(T, preset, steps));

  const crowd = instancedPeople(T, crowdPeople(seats, preset, crowdDensity));
  group.add(crowd.group);
  const bench = instancedPeople(T, courtsidePeople(preset, colors));
  group.add(bench.group);

  group.add(furnitureBoxes(T, preset));
  if (detail) group.add(glowBoxes(T, doc, preset));
  const board = hungScoreboard(T, doc, preset);
  group.add(board.mesh);
  scene.add(group);

  return {
    group,
    spectators: crowd.count,
    update(now) {
      if (!finite(now)) return;
      crowd.update(now);
      bench.update(now);
    },
    /** A basket went in for `side` ("home"/"away"): the stands hop, and so does that side's bench. */
    cheer(level, side, now) {
      if (!finite(level) || !finite(now) || (side !== "home" && side !== "away")) return;
      crowd.cheer(level, side, now);
      bench.cheer(level, side, now);
    },
    setSnapshot(snap) {
      board.set(snap);
    },
    dispose() {
      disposeTree(group);
    },
  };
}
