/**
 * "My player" — what a custom player sees of himself on the Reborn home: his look (the career's own frozen snapshot, drawn by the
 * existing avatar renderer), his body, current OVR and the OVR he could reach, and every rating against its own ceiling.
 * Pure HTML + a small mount helper; nothing here changes a rule. Hidden for historical and ordinary fictional identities.
 */
import { ARCHETYPES, ORIGINS, CUSTOM_ATTRIBUTES } from "../../reborn/customPlayer.js";
import { ATTRIBUTE_LABEL } from "./customBuilder.js";
import { overall } from "../../data/players.js";
import { completeProspectCard } from "../../data/prospectCard.js";
import { esc } from "../../core/html.js";
import { TL } from "../../i18n.js";

/** The OVR his card would have with every rating at its ceiling (what the game itself would compute). */
export function potentialOvr(card) {
  if (!card?.ceilings) return null;
  return overall(completeProspectCard({ ...card, ...card.ceilings }));
}

const pct = (value) => Math.max(0, Math.min(100, ((Number(value) - 35) / (99 - 35)) * 100));

function barHtml(card, key, lang) {
  const [zh, en] = ATTRIBUTE_LABEL[key];
  const now = Math.round(card[key]);
  const cap = Math.round(card.ceilings?.[key] ?? now);
  return `<div class="cp-bar"><span class="cp-name">${TL(lang, zh, en)}</span>`
    + `<span class="cp-track" aria-hidden="true"><i class="cp-cap" style="width:${pct(cap)}%"></i><i class="cp-now" style="width:${pct(now)}%"></i></span>`
    + `<b>${now} / ${cap}</b></div>`;
}

export function customProfileHtml({ reborn, card, lang = "zh" } = {}) {
  const identity = reborn?.identity;
  if (!identity?.custom || !card) return "";
  const origin = ORIGINS[identity.originId];
  const archetype = ARCHETYPES[card.archetypeId];
  const ovr = overall(card);
  const cap = potentialOvr(card);
  const age = Number.isFinite(card.age) ? card.age : null;
  const second = card.pos2 ? ` / ${card.pos2}` : "";
  const facts = [
    `${card.pos}${second}`,
    age == null ? null : TL(lang, `${age} 岁`, `age ${age}`),
    `${card.heightCm} cm · ${card.weightKg} kg`,
    archetype ? TL(lang, archetype.zh, archetype.en) : null,
    origin ? TL(lang, origin.zh, origin.en) : null,
  ].filter(Boolean).map(esc).join(" · ");
  const sandbox = origin?.sandbox
    ? `<p class="cp-badge" data-testid="sandbox-badge">${TL(lang, "自定义规则：自由沙盒（无属性预算，不是标准成长规则）", "Custom rules: sandbox (no rating budget — not the standard growth rules)")}</p>`
    : "";
  return `<section class="cp" data-testid="my-player">
    <div class="cp-avatar" data-reborn-avatar role="img" aria-label="${esc(TL(lang, "我的球员形象", "My player's look"))}"></div>
    <div class="cp-body">
      <h4>${TL(lang, "我的球员", "My player")}</h4>
      <p class="cp-facts">${facts}</p>
      <p class="cp-ovr">OVR <strong>${ovr}</strong>${cap == null ? "" : ` <span>${TL(lang, "理论潜力上限", "theoretical cap")} <strong>${cap}</strong></span>`}</p>
      ${sandbox}
      <p class="cp-note">${TL(lang, "金色是现在，蓝色是理论上限（不保证达到，要靠年龄、训练、比赛和出场机会争取）。", "Gold is now, blue is the theoretical cap (not a promise — it has to be earned through age, training, games and playing time).")}</p>
      <div class="cp-bars">${CUSTOM_ATTRIBUTES.map((key) => barHtml(card, key, lang)).join("")}</div>
    </div>
  </section>`;
}

/**
 * Draws the frozen look into `[data-reborn-avatar]` after the panel is on the page. The screen re-renders often, so a stale or
 * disconnected mount is disposed instead of kept; a renderer failure just leaves the empty frame (the stats are the point).
 * `mount` is injected so tests do not need a canvas.
 */
export function createAvatarSlot({ mount = null } = {}) {
  let token = 0;
  let handle = null;
  return {
    async mountInto(root, look) {
      const stage = root.querySelector("[data-reborn-avatar]");
      handle?.dispose?.();
      handle = null;
      if (!stage || !look) return false;
      const mine = ++token;
      try {
        const draw = mount || (await import("../avatarMount.js")).chooseAvatarMount();
        const next = await draw(stage, { look });
        if (mine !== token || !stage.isConnected) {
          next?.dispose?.();
          return false;
        }
        handle = next;
        return true;
      } catch {
        return false;
      }
    },
  };
}
