// Task E: mounts the signature-move row of the tactical takeover panel on one live game. All the rules are in engine/liveSkills.js; this only draws
// its status, turns a click into `arm`, and tells the feed what happened. Hiding the row or never clicking changes nothing (the autopilot, on by default,
// fires a clear edge in the owner's place - the random proc of an owner is off, exactly as in Reborn).
import { createLiveSkills } from "../engine/liveSkills.js";
import { signatureOption } from "../reborn/agency.js";
import { liveSkillsHtml, resultLine } from "./liveSkillsView.js";

const REFUSED = Object.freeze({
  budget: ["这场的招牌次数已经用完", "No signature uses left this game"],
  pending: ["已经有一个招牌在等待我方进攻", "A signature move is already waiting for our ball"],
  not_on_court: ["他现在不在场上", "He is not on the floor"],
  not_owned: ["他没有这个招牌", "He does not own that move"],
  game_over: ["比赛已经结束", "The game is over"],
  no_sim: ["现在不能发动", "Can't run it right now"],
});

export function mountLiveSkills({ sim, getLang, pushFeed, doc = document }) {
  const row = doc.querySelector("#takeover-skills");
  const body = doc.querySelector("#takeover-skills-body");
  const autoBox = doc.querySelector("#takeover-skills-auto");
  if (!row || !body) return null;
  const render = () => {
    const html = liveSkillsHtml(live.status(), getLang());
    row.hidden = !html;
    if (body.innerHTML !== html) body.innerHTML = html;
  };
  const live = createLiveSkills({
    sim,
    optionOf: signatureOption,
    onResult: (result) => { pushFeed("coach", resultLine(result, getLang())); render(); },
  });
  // .onclick / .onchange (not addEventListener): the panel is reused game after game, and stacked listeners would arm N times by game N.
  body.onclick = (event) => {
    const button = event.target.closest?.("[data-live-skill-id]");
    if (!button) return;
    const res = live.arm(button.dataset.liveSkillPlayer, button.dataset.liveSkillId);
    if (!res.ok) {
      const [zh, en] = REFUSED[res.reason] || REFUSED.no_sim;
      pushFeed("coach", getLang() === "en" ? en : zh);
    }
    render();
  };
  if (autoBox) {
    autoBox.checked = true;
    autoBox.onchange = () => live.setAuto(autoBox.checked);
  }
  live.attach();
  const ui = sim.onTick;
  sim.onTick = (snap) => { ui(snap); render(); };
  render();
  return live;
}
