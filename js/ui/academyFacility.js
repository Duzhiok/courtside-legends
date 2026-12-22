// Academy D4 (?exp=academy): what a facility tap shows. A VIEW of the real account, like the rest of the academy page: it reads the Training Camp's own
// sessions, slots and equipment (js/data/trainingCamp.js, trainingEquipment.js) and the same progress / countdown / reward numbers the Training Center
// shows. It starts, claims, charges and settles nothing: its buttons only call the Training Center's own open() / claim(). Nothing here is invented:
// a facility with no real task behind it (film room, recovery suite) shows its installed equipment and the effect that equipment really has.
import { PLAYERS } from "../data/players.js";
import { EQUIPMENT, ATTR_LABELS, CAMPS, DURATIONS, MAX_EXTRA_SLOTS, MAX_TIME_CUT } from "../data/trainingRules.js";
import { equipmentEffect, ownedEquipment } from "../data/trainingEquipment.js";
import { previewGain, sessionProgress, sessionStatus, slotCount, trainingState } from "../data/trainingCamp.js";
import { SKILL_PACKS } from "../data/skills.js";
import { BOND_LABEL, drillPairsOf, pairInfo } from "../data/academyDrill.js";
import { skillNameL } from "../i18n.js";
import { areaOf } from "../engine/academy3d/academyCamera.js";
import { residentsFromAccount } from "../engine/academy3d/academyActivities.js";
import { esc } from "./myTeamViewKit.js";
import { fmtDuration } from "./trainingView.js";

const pick = (lang, zh, en) => (lang === "en" ? en : zh);
const CAMP_AREAS = ["shooting", "playmaking", "defense", "inside"];
const EQUIPMENT_ROOMS = { film: "pace1", recovery: "pace2" }; // the two rooms with no task of their own: they ARE a piece of equipment

/** The base-wide equipment: ownedEquipment already keeps only catalog ids, once each, in shop order (old or hand-edited saves included). */
function equipmentInfo(account, lang) {
  const fx = equipmentEffect(account);
  const items = ownedEquipment(account).map((id) => ({ id, name: pick(lang, EQUIPMENT[id].label, EQUIPMENT[id].labelEn), desc: pick(lang, EQUIPMENT[id].desc, EQUIPMENT[id].descEn) }));
  return { items, extraSlots: fx.extraSlots, timeCut: fx.timeCut };
}

/** One piece of equipment: owned or not, the real price and what it needs first (the catalog's own fields, never a number of the panel's). */
function itemInfo(account, id, lang) {
  const e = EQUIPMENT[id];
  const have = new Set(ownedEquipment(account));
  const needs = e.needs && !have.has(e.needs) ? e.needs : null;
  return { id, name: pick(lang, e.label, e.labelEn), desc: pick(lang, e.desc, e.descEn), owned: have.has(id), price: e.price, needsName: needs ? pick(lang, EQUIPMENT[needs].label, EQUIPMENT[needs].labelEn) : "" };
}

/** One row for a whole drill: both names, the bond they have so far, the same progress / countdown numbers as a camp row, and no XP promised. */
function pairRow(account, pair, { now, pool, lang }) {
  const { a, b } = pair;
  const name = (s) => pool.find((p) => p.id === s.playerId)?.name || s.playerId;
  const ready = sessionStatus(a, now) === "ready";
  const bond = pairInfo(account, a.playerId, b.playerId, pool);
  const dur = DURATIONS[a.durationId];
  return {
    sessionId: a.id, pairId: pair.pairId, drill: true, name: `${name(a)} + ${name(b)}`, season: "",
    what: `${pick(lang, ...BOND_LABEL[bond.tier])} ${bond.strength}`, duration: dur ? pick(lang, dur.label, dur.labelEn) : "",
    ready, progress: ready ? 1 : sessionProgress(a, now), leftMs: Math.max(0, a.completesAt - now),
    reward: pick(lang, "只增进他们的关系，没有经验", "Builds their bond only, no XP"),
  };
}

function sessionRow(account, s, { now, pool, lang }) {
  const card = pool.find((p) => p.id === s.playerId);
  const ready = sessionStatus(s, now) === "ready";
  const what = s.skill ? skillNameL(SKILL_PACKS[s.skill]?.name || s.skill, lang === "en" ? "en" : "zh") : (ATTR_LABELS[s.attr] || [s.attr, s.attr])[lang === "en" ? 1 : 0];
  const dur = DURATIONS[s.durationId];
  let reward;
  if (s.skill) reward = pick(lang, `学习进度 +${s.skillXp}`, `Study +${s.skillXp}`);
  else {
    const gain = previewGain(account, s.playerId, s.attr, s.xp, pool);
    reward = gain > 0 ? pick(lang, `+${s.xp} 经验 · 预计属性 +${gain}`, `+${s.xp} XP · about +${gain} rating`) : pick(lang, `+${s.xp} 经验 · 先存进度，暂不满 1 点`, `+${s.xp} XP · banked, not a full point yet`);
  }
  return {
    sessionId: s.id, campId: s.campId, name: card?.name || s.playerId, season: card?.season || "", what,
    duration: dur ? pick(lang, dur.label, dur.labelEn) : "", ready, progress: ready ? 1 : sessionProgress(s, now), leftMs: Math.max(0, s.completesAt - now), reward,
  };
}

/**
 * Pure: the data of one facility. `area` is a facility area (dorm, the four camps, ready, or null = nothing tapped yet).
 * slots are the WHOLE base's (the Training Camp has `slotCount` slots shared by all four camps): never a per-camp capacity.
 */
export function facilityDetail(account, area, { now = Date.now(), pool = PLAYERS, lang = "zh" } = {}) {
  const sessions = trainingState(account).sessions;
  const total = slotCount(account);
  const detail = { area, slots: { total, used: sessions.length, free: Math.max(0, total - sessions.length) }, equipment: equipmentInfo(account, lang), rows: [], idle: [] };
  const pairs = new Map(drillPairsOf(account).map((p) => [p.pairId, p]));
  const rowsOf = (list) => {
    const seen = new Set();
    const out = [];
    for (const s of list) {
      if (s.kind !== "drill") out.push(sessionRow(account, s, { now, pool, lang }));
      else if (pairs.has(s.pairId) && !seen.has(s.pairId)) { seen.add(s.pairId); out.push(pairRow(account, pairs.get(s.pairId), { now, pool, lang })); }
    }
    return out;
  };
  if (CAMP_AREAS.includes(area)) detail.rows = rowsOf(sessions.filter((s) => s.campId === area));
  else if (area === "ready") detail.rows = rowsOf(sessions.filter((s) => sessionStatus(s, now) === "ready"));
  else if (area === "drill") detail.rows = rowsOf(sessions.filter((s) => s.kind === "drill"));
  else if (EQUIPMENT_ROOMS[area]) detail.item = itemInfo(account, EQUIPMENT_ROOMS[area], lang);
  else if (area === "dorm") {
    const idle = residentsFromAccount(account, now).filter((r) => areaOf(r) === "dorm");
    detail.idle = idle.map((r) => ({ cardId: r.cardId, name: r.name, season: pool.find((p) => p.id === r.cardId)?.season || "" })); // the base draws at most 8 people (residentsFromAccount), so this list is short by itself
  }
  return detail;
}

const TITLES = { drill: ["搭档练习", "Partner drill"], film: ["录像分析室", "Film room"], recovery: ["恢复理疗室", "Recovery suite"], dorm: ["宿舍", "Dorm"], ready: ["待领取区", "Claim spot"], shooting: ["投篮训练营", "Shooting Camp"], playmaking: ["组织训练营", "Playmaking Camp"], defense: ["防守训练营", "Defense Camp"], inside: ["内线训练营", "Post Camp"] };

function rowHtml(r, lang) {
  const bar = `<div class="tc-bar"><i style="width:${Math.round(r.progress * 100)}%"></i></div>`;
  const eta = r.ready
    ? `<p class="tc-ready">${pick(lang, "训练完成 · 奖励一直为你保留", "Training complete · your reward waits for you")}</p>`
    : `<p class="tc-eta" data-fac-eta="${esc(r.sessionId)}">${Math.floor(r.progress * 100)}% · ${pick(lang, "剩余", "left")} ${fmtDuration(r.leftMs)}</p>`;
  const claimAttr = r.drill ? `data-fac-claim-drill="${esc(r.pairId)}"` : `data-fac-claim="${esc(r.sessionId)}"`; // a drill is claimed as a pair
  const claim = r.ready ? `<button type="button" class="btn primary" ${claimAttr}>${pick(lang, r.drill ? "领取" : "领取奖励", r.drill ? "Claim" : "Claim reward")}</button>` : "";
  const camp = r.drill ? { label: "搭档练习", labelEn: "Partner drill" } : CAMPS[r.campId];
  return `<li class="fac-row" data-fac-session="${esc(r.sessionId)}"><div><strong>${esc(r.name)}</strong> <small>${esc(r.season)}</small>
    <small>${esc(camp ? pick(lang, camp.label, camp.labelEn) : "")} · ${esc(r.what)} · ${esc(r.duration)}</small><small>${esc(r.reward)}</small></div>${bar}${eta}${claim}</li>`;
}

function equipmentHtml(eq, lang) {
  const line = eq.items.map((i) => (lang === "en" ? `${esc(i.name)} (${esc(i.desc)})` : `${esc(i.name)}（${esc(i.desc)}）`)).join(pick(lang, "、", ", "));
  if (!eq.items.length) return `<p class="tiny fac-equip" data-fac-equip>${pick(lang, "全基地器材：还没有安装", "Base-wide equipment: none installed yet")}</p>`; // nothing installed: no effect numbers to show
  return `<p class="tiny fac-equip" data-fac-equip>${pick(lang, "全基地器材", "Base-wide equipment")}: ${line} · ${pick(lang, `训练位 +${eq.extraSlots}/${MAX_EXTRA_SLOTS}，训练时间 −${Math.round(eq.timeCut * 100)}%/${Math.round(MAX_TIME_CUT * 100)}%`, `slots +${eq.extraSlots}/${MAX_EXTRA_SLOTS}, session time −${Math.round(eq.timeCut * 100)}%/${Math.round(MAX_TIME_CUT * 100)}%`)}</p>`;
}

function itemHtml(it, lang) {
  if (it.owned) return `<p class="fac-slots" data-fac-item="owned">${pick(lang, "已安装", "Installed")} · ${esc(it.desc)} ${pick(lang, "（全基地所有训练营）", "(every camp in the base)")}</p>`;
  const buy = it.needsName
    ? `<p class="tiny">${pick(lang, `需要先建好「${esc(it.needsName)}」。`, `Needs the ${esc(it.needsName)} first.`)}</p>`
    : `<button type="button" class="btn" data-fac-equipment="shop">${pick(lang, "去器材区购买", "Go to the equipment shop")}</button>`;
  return `<p class="fac-slots" data-fac-item="missing">${pick(lang, "还没有安装", "Not installed yet")} · ${esc(it.name)}${lang === "en" ? ": " : "："}${esc(it.desc)} · ¤${it.price}</p>${buy}`;
}

/** Pure: the panel's HTML. */
export function facilityHtml(d, lang) {
  if (!d.area) return `<p class="tiny">${pick(lang, "点一个设施或球员，在这里查看它的真实训练情况。", "Tap a facility or a player to see its real training here.")}</p>`;
  const [zh, en] = TITLES[d.area] || [d.area, d.area];
  if (d.item) return `<h3>${pick(lang, zh, en)}</h3>${itemHtml(d.item, lang)}`; // a room without a task: no slots, no sessions, just the equipment
  const s = d.slots;
  const slots = `<p class="fac-slots" data-fac-slots>${pick(lang, `全基地训练位 ${s.used}/${s.total}（四个训练营共用，空闲 ${s.free}）`, `Base training slots ${s.used}/${s.total} (shared by all four camps, ${s.free} free)`)}</p>`;
  let body = "";
  if (CAMP_AREAS.includes(d.area) || d.area === "ready" || d.area === "drill") {
    body = d.rows.length
      ? `<ul class="fac-list">${d.rows.map((r) => rowHtml(r, lang)).join("")}</ul>`
      : `<p class="tiny">${d.area === "ready" ? pick(lang, "没有待领取的训练。", "Nothing to claim.") : d.area === "drill" ? pick(lang, "现在没有搭档练习。两名球员一起练，只增进关系，不加经验。", "No partner drill right now. Two players train together: it builds their bond, not XP.") : pick(lang, "现在没人在这里训练。", "Nobody is training here now.")}</p>`;
    if (d.area === "drill") {
      body += s.free >= 2
        ? `<button type="button" class="btn" data-fac-drill="start">${pick(lang, "安排搭档练习", "Schedule a partner drill")}</button>`
        : `<button type="button" class="btn ghost" disabled>${pick(lang, "需要两个空闲训练位", "Needs two free slots")}</button>`;
    }
    if (CAMP_AREAS.includes(d.area)) {
      body += s.free > 0
        ? `<button type="button" class="btn" data-fac-camp="${d.area}">${pick(lang, "安排新训练", "Schedule training")}</button>`
        : `<button type="button" class="btn ghost" disabled>${pick(lang, "训练位已满", "All slots busy")}</button>`;
    }
  } else if (d.area === "dorm") {
    body = d.idle.length
      ? `<ul class="fac-list">${d.idle.map((r) => `<li class="fac-row fac-dorm"><span><strong>${esc(r.name)}</strong> <small>${esc(r.season)}</small></span> <button type="button" class="btn" data-fac-schedule="${esc(r.cardId)}">${pick(lang, "安排训练", "Schedule")}</button></li>`).join("")}</ul><p class="tiny">${pick(lang, "基地里最多显示 8 名球员；其他球员在下方训练中心的列表里选。", "The base shows up to 8 players; pick the others in the Training Center list below.")}</p>`
      : `<p class="tiny">${pick(lang, "宿舍里没人：大家都在训练或等着领取。", "The dorm is empty: everyone is training or waiting to be claimed.")}</p>`;
  }
  return `<h3>${pick(lang, zh, en)}</h3>${slots}${body}${equipmentHtml(d.equipment, lang)}`;
}

/** The live countdown of the panel's running sessions: only the numbers move, so a click is never lost to a re-render. */
export function tickFacility(panel, account, { now = Date.now(), lang = "zh" } = {}) {
  if (!panel) return;
  for (const s of trainingState(account).sessions) {
    const el = [...panel.querySelectorAll("[data-fac-eta]")].find((n) => n.dataset.facEta === s.id);
    if (el) el.textContent = `${Math.floor(sessionProgress(s, now) * 100)}% · ${pick(lang, "剩余", "left")} ${fmtDuration(s.completesAt - now)}`;
  }
}
