/**
 * "My player" — what a custom player sees of himself on the Reborn home: his look (the career's own frozen snapshot, drawn by the
 * existing avatar renderer), his body, current OVR and the OVR he could reach, and every rating against its own ceiling.
 * Pure HTML + a small mount helper; nothing here changes a rule. Hidden for historical and ordinary fictional identities.
 *
 * Corrupt-input guards (B446): non-record roots, throwing getters, prototype
 * keys ("constructor" is not an origin/archetype), coerced strings ("99"
 * ratings, "false" custom/sandbox) and non-finite numbers fabricate no
 * panel, OVR or bar — the panel hides in its existing empty shape and a
 * broken avatar mount resolves false. Valid inputs are unchanged.
 */
import { ARCHETYPES, ORIGINS, CUSTOM_ATTRIBUTES } from "../../reborn/customPlayer.js";
import { ATTRIBUTE_LABEL } from "./customBuilder.js";
import { overall } from "../../data/players.js";
import { completeProspectCard } from "../../data/prospectCard.js";
import { esc } from "../../core/html.js";
import { TL } from "../../i18n.js";

const isRecord = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const field = (obj, key) => {
  try {
    return isRecord(obj) ? obj[key] : undefined;
  } catch {
    return undefined;
  }
};
const ownEntry = (table, id) => (typeof id === "string" && Object.hasOwn(table, id) && isRecord(table[id]) ? table[id] : null);

/** A card copy whose ratings/anchor overall() can trust; corrupt ratings are dropped so completion fills them. */
function cleanCard(card) {
  if (!isRecord(card)) return null;
  let copy;
  try {
    copy = { ...card };
  } catch {
    return null;
  }
  if (finite(copy.ovr2k) == null) delete copy.ovr2k;
  for (const key of CUSTOM_ATTRIBUTES) {
    if (finite(field(card, key)) == null) delete copy[key];
    else copy[key] = card[key];
  }
  return copy;
}

/** The OVR his card would have with every rating at its ceiling (what the game itself would compute). */
export function potentialOvr(card) {
  const ceilings = field(card, "ceilings");
  if (!isRecord(ceilings)) return null;
  const copy = cleanCard(card);
  if (!copy) return null;
  let stamped = 0;
  for (const key of CUSTOM_ATTRIBUTES) {
    const cap = finite(field(ceilings, key));
    if (cap != null) {
      copy[key] = cap;
      stamped += 1;
    }
  }
  if (!stamped) return null;
  try {
    return finite(overall(completeProspectCard(copy)));
  } catch {
    return null;
  }
}

const pct = (value) => Math.max(0, Math.min(100, ((value - 35) / (99 - 35)) * 100));

function barHtml(card, ceilings, key, lang) {
  const [zh, en] = ATTRIBUTE_LABEL[key];
  const now = Math.round(card[key]);
  const capRaw = finite(field(ceilings, key));
  const cap = capRaw == null ? now : Math.round(capRaw);
  return `<div class="cp-bar"><span class="cp-name">${TL(lang, zh, en)}</span>`
    + `<span class="cp-track" aria-hidden="true"><i class="cp-cap" style="width:${pct(cap)}%"></i><i class="cp-now" style="width:${pct(now)}%"></i></span>`
    + `<b>${now} / ${cap}</b></div>`;
}

export function customProfileHtml(opts = {}) {
  const o = isRecord(opts) ? opts : {};
  const reborn = field(o, "reborn");
  const card = field(o, "card");
  const langRaw = field(o, "lang");
  const lang = typeof langRaw === "string" ? langRaw : "zh";
  const identity = field(reborn, "identity");
  if (!isRecord(identity) || identity.custom !== true || !isRecord(card)) return "";
  const pos = field(card, "pos");
  const heightCm = finite(field(card, "heightCm"));
  const weightKg = finite(field(card, "weightKg"));
  if (typeof pos !== "string" || !pos || heightCm == null || heightCm <= 0 || weightKg == null || weightKg <= 0) return "";
  if (!CUSTOM_ATTRIBUTES.every((key) => finite(field(card, key)) != null)) return "";
  const cleaned = cleanCard(card);
  if (!cleaned) return "";
  let ovr;
  try {
    ovr = finite(overall(cleaned));
  } catch {
    return "";
  }
  if (ovr == null) return "";
  const origin = ownEntry(ORIGINS, field(identity, "originId"));
  const archetype = ownEntry(ARCHETYPES, field(card, "archetypeId"));
  const cap = potentialOvr(card);
  const ageRaw = field(card, "age");
  const age = Number.isInteger(ageRaw) && ageRaw >= 0 && ageRaw <= 150 ? ageRaw : null;
  const pos2 = field(card, "pos2");
  const second = typeof pos2 === "string" && pos2 ? ` / ${pos2}` : "";
  const label = (entry) => (entry && typeof entry.zh === "string" && typeof entry.en === "string" ? TL(lang, entry.zh, entry.en) : null);
  const facts = [
    `${pos}${second}`,
    age == null ? null : TL(lang, `${age} 岁`, `age ${age}`),
    `${heightCm} cm · ${weightKg} kg`,
    label(archetype),
    label(origin),
  ].filter(Boolean).map(esc).join(" · ");
  const sandbox = origin?.sandbox === true
    ? `<p class="cp-badge" data-testid="sandbox-badge">${TL(lang, "自定义规则：自由沙盒（无属性预算，不是标准成长规则）", "Custom rules: sandbox (no rating budget — not the standard growth rules)")}</p>`
    : "";
  const ceilings = field(card, "ceilings");
  return `<section class="cp" data-testid="my-player">
    <div class="cp-avatar" data-reborn-avatar role="img" aria-label="${esc(TL(lang, "我的球员形象", "My player's look"))}"></div>
    <div class="cp-body">
      <h4>${TL(lang, "我的球员", "My player")}</h4>
      <p class="cp-facts">${facts}</p>
      <p class="cp-ovr">OVR <strong>${ovr}</strong>${cap == null ? "" : ` <span>${TL(lang, "理论潜力上限", "theoretical cap")} <strong>${cap}</strong></span>`}</p>
      ${sandbox}
      <p class="cp-note">${TL(lang, "金色是现在，蓝色是理论上限（不保证达到，要靠年龄、训练、比赛和出场机会争取）。", "Gold is now, blue is the theoretical cap (not a promise — it has to be earned through age, training, games and playing time).")}</p>
      <div class="cp-bars">${CUSTOM_ATTRIBUTES.map((key) => barHtml(card, ceilings, key, lang)).join("")}</div>
    </div>
  </section>`;
}

/**
 * Draws the frozen look into `[data-reborn-avatar]` after the panel is on the page. The screen re-renders often, so a stale or
 * disconnected mount is disposed instead of kept; a renderer failure just leaves the empty frame (the stats are the point).
 * `mount` is injected so tests do not need a canvas.
 */
export function createAvatarSlot(opts = {}) {
  const o = isRecord(opts) ? opts : {};
  const mountRaw = field(o, "mount");
  const mount = typeof mountRaw === "function" ? mountRaw : null;
  const mountBroken = mountRaw != null && !mount;
  let token = 0;
  let handle = null;
  const dispose = (h) => {
    try {
      h?.dispose?.();
    } catch {
      // a broken dispose never blocks the next mount
    }
  };
  return {
    async mountInto(root, look) {
      try {
        if (mountBroken || !root || (typeof root !== "object" && typeof root !== "function") || typeof root.querySelector !== "function") return false;
        const stage = root.querySelector("[data-reborn-avatar]");
        dispose(handle);
        handle = null;
        if (!stage || !isRecord(look)) return false;
        const mine = ++token;
        const draw = mount || (await import("../avatarMount.js")).chooseAvatarMount();
        if (typeof draw !== "function") return false;
        const next = await draw(stage, { look });
        if (mine !== token || !stage.isConnected) {
          dispose(next);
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
