// Shared by the skill-tree measurements: a Reborn hero's card with his tree skills, and putting one node into his loadout exactly as the real unlock does.
import { readFileSync } from "node:fs";
import { buildPlayerCard } from "../../../js/reborn/identity.js";
import { treeSkillIds } from "../../../js/reborn/skillTree.js";
import { awakenedSkillIds } from "../../../js/career/player/signatureAwakening.js";
import { equipSkill, loadoutOf, syncLoadout, unequipSkill } from "../../../js/reborn/loadout.js";
import { levelOf } from "../../../js/reborn/proficiency.js";
import { signaturesOf } from "../../../js/reborn/signature.js";

export const ROWS = JSON.parse(readFileSync(new URL("../../../js/data/roster.json", import.meta.url), "utf8")).players;

export const cardFor = (reborn, year) => buildPlayerCard(reborn.identity, ROWS, {
  growth: reborn.player.growth,
  season: year,
  extraSkills: [...awakenedSkillIds(reborn.player.awakening), ...treeSkillIds(reborn)],
});

export function equipNode(reborn, year, skillId) {
  const owned = signaturesOf(cardFor(reborn, year));
  let loadout = syncLoadout(loadoutOf(reborn.player), owned);
  if (!loadout.equipped.includes(skillId)) {
    if (loadout.equipped.length >= 3) {
      const xp = loadout.xp || {};
      let victim = loadout.equipped[0];
      for (const id of loadout.equipped) if (levelOf(xp[id] || 0) < levelOf(xp[victim] || 0)) victim = id;
      loadout = unequipSkill(loadout, owned, victim).loadout;
    }
    loadout = equipSkill(loadout, owned, skillId).loadout;
  }
  reborn.player.loadout = loadout;
}
