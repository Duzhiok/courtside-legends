// B401 follow-up: what does a generated prospect's `needsBias` do to the things the contract rules read, as he ages on a roster?
// A man walks over "losing" only if his focus includes championship, over "benched" only if it includes development (contracts.js), and his renewal price moves
// with financial / loyalty. So the effect on leaver rates and prices is exactly the effect on those four focus shares, by age. Same 2000 men, with and without the
// bias (the without arm is what the code did before). No sim needed: contractStance reads nothing else about his character.
import { generatedProspect } from "../../js/engine/prospectGenerator.js";
import { completeProspectCard } from "../../js/data/prospectCard.js";
import { overall } from "../../js/data/players.js";
import { playerNeeds } from "../../js/engine/playerNeeds.js";

const N = 2000;
const WATCH = ["championship", "development", "financial", "loyalty"];
const men = Array.from({ length: N }, (_, i) => completeProspectCard({ ...generatedProspect(1996 + (i % 20), i, "needs-bias-measure").player }));
const stripped = men.map((card) => { const copy = { ...card }; delete copy.needsBias; return copy; });
const share = (cards, age, need) => cards.filter((card) => playerNeeds(card, { overall: overall(card), age }).focus.includes(need)).length / cards.length;

console.log(`${N} generated v2 prospects, focus share by age (without bias -> with bias)`);
for (const age of [20, 22, 24, 26, 28]) {
  const row = WATCH.map((need) => `${need} ${(share(stripped, age, need) * 100).toFixed(1)} -> ${(share(men, age, need) * 100).toFixed(1)}`);
  console.log(`age ${age}: ${row.join(" | ")}`);
}
const changed = (age) => men.filter((card, i) => playerNeeds(card, { overall: overall(card), age }).focus.join() !== playerNeeds(stripped[i], { overall: overall(stripped[i]), age }).focus.join()).length / N;
console.log(`share of men whose focus pair changes at all: ${[20, 24, 28].map((age) => `age ${age} ${(changed(age) * 100).toFixed(0)}%`).join(" | ")}`);
