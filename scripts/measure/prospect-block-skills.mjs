// Read-only: how many GENERATED prospects (the fictional heroes) can keep the three block skills, with and without the old minSpeed floor. node scripts/measure/prospect-block-skills.mjs
import { readFileSync } from "node:fs";
import { generatedProspects } from "../../js/reborn/identity.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { canRetainSkill } from "../../js/data/skills.js";
const ROWS = JSON.parse(readFileSync(new URL("../../js/data/roster.json", import.meta.url), "utf8")).players;
const IDS = ["rim_protector", "not_in_my_house", "block_artist"];
const SPEED_FLOOR = { rim_protector: 46, not_in_my_house: 48, block_artist: 50 };
let n = 0; const now = { rim_protector: 0, not_in_my_house: 0, block_artist: 0 }, was = { ...now }, tall = { n: 0, now: 0, was: 0 };
for (let s = 0; s < 40; s += 1) for (const startYear of [1985, 1996, 2008, 2020]) {
  for (const g of generatedProspects(`gp-${s}`, ROWS, startYear)) {
    const card = completeProspectCard({ ...g.player });
    n += 1; const t = (card.heightCm || 0) >= 208; if (t) tall.n += 1;
    let anyNow = false, anyWas = false;
    for (const id of IDS) {
      const ok = canRetainSkill(card, id), okOld = ok && (card.speed ?? 0) >= SPEED_FLOOR[id];
      if (ok) { now[id] += 1; anyNow = true; } if (okOld) { was[id] += 1; anyWas = true; }
    }
    if (t && anyNow) tall.now += 1; if (t && anyWas) tall.was += 1;
  }
}
console.log(JSON.stringify({ prospects: n, tallBigs: tall.n, canKeep: { now, was }, tallWithAnyBlockSkill: { now: tall.now, was: tall.was } }));
