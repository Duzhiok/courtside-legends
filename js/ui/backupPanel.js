/**
 * B197 — "Saves & data" in My World: export one full backup, import one, with the player in the loop for the dangerous half.
 *
 *   backupPanelHtml()   pure: state in, markup out. Every word that comes from a backup FILE (account names ...) goes through html``,
 *                       which escapes it: a file is untrusted input.
 *   mountBackupPanel()  wires it to the storage / download / reload it is given (all injectable, so tests need no browser).
 *
 * Import is deliberately three visible steps: choose a file (nothing is written; the panel shows what is in it and what it would
 * replace) -> "save my current data first" (downloads it; a browser may block that, so the player sees it happen) -> "replace".
 */
import { backupFileName, collectBackup, inspectBackup, lossesOf, restoreBackup, summarize, progressEntries } from "../data/backup.js";
import { GROUPS } from "../data/backupManifest.js";
import { html } from "../core/html.js";

const kb = (bytes) => (bytes < 1024 * 100 ? `${(bytes / 1024).toFixed(1)}` : `${Math.round(bytes / 1024)}`);

/** B197: when this device last exported a backup (epoch ms as a decimal string). Classified "preference" in the manifest:
 *  it describes THIS device, so it is never exported in the backup file and never overwritten by an import. */
export const LAST_BACKUP_KEY = "cls_last_backup_at_v1";

/** Stored value (or a number) -> epoch ms, or null for absent/corrupt. Never throws: corrupt degrades to "never exported". */
export function parseLastBackupAt(raw) {
  const ms = typeof raw === "number" ? raw : typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

export function readLastBackupAt(storage) {
  try { return parseLastBackupAt(storage?.getItem(LAST_BACKUP_KEY)); } catch { return null; } // private mode can throw on read too
}

/** Best-effort: the file already downloaded, so a refused write (quota / private mode) must not break the export flow. */
export function recordLastBackup(storage, now) {
  if (!Number.isFinite(now) || now <= 0) return false;
  try { storage?.setItem(LAST_BACKUP_KEY, String(Math.floor(now))); return true; } catch { return false; }
}

export const ERRORS = {
  "not-json": ["这不是可以读取的备份文件。", "This is not a readable backup file."],
  "wrong-format": ["这不是本游戏的备份文件。", "This file is not a Courtside Legends backup."],
  "newer-version": ["这份备份来自更新版本的游戏，请先更新游戏再导入。", "This backup comes from a newer version of the game. Update the game first."],
  empty: ["这份备份里没有任何进度。", "This backup holds no progress."],
  "bad-checksum": ["文件已损坏或被改动过（校验失败）。没有导入任何内容。", "The file is damaged or was edited (checksum failed). Nothing was imported."],
  "forbidden-keys": ["文件包含不允许导入的数据，已拒绝。", "The file contains data that may not be imported. It was refused."],
  "bad-entry": ["备份内容不完整，已拒绝。", "The backup is incomplete. It was refused."],
  "accounts-invalid": ["备份里的账号数据无效，已拒绝。", "The account data in the backup is invalid. It was refused."],
  "root-invalid": ["备份里的生涯存档无效，已拒绝。", "The career save in the backup is invalid. It was refused."],
  "owners-invalid": ["备份里的存档归属数据无效，已拒绝。", "The save-ownership data in the backup is invalid. It was refused."],
};
export const WARNINGS = {
  "root-owner-missing": ["这份生涯属于备份里没有的账号，导入后会显示为「无归属存档」。", "This career belongs to an account that is not in the backup; it will show as an unassociated save."],
  "active-account-missing": ["备份里记录的当前账号不在账号列表中，导入后需要重新选择账号。", "The active account in the backup is not in its account list; you will need to pick an account again."],
  "orphaned-saves": ["有存档属于备份里没有的账号。", "Some saves belong to accounts that are not in the backup."],
  "older-save-format": ["这份备份是旧格式，进入游戏时会自动升级。", "This backup uses an older save format; the game upgrades it when it loads."],
};

const T = (lang) => (zh, en) => (lang === "en" ? en : zh);

/** One readable line per group of what is (or would be) on the device. */
export function summaryLines(s, lang) {
  const t = T(lang);
  const gl = (group) => GROUPS[group][lang === "en" ? "en" : "zh"];
  const lines = [];
  if (s.accounts.length) {
    const shown = s.accounts.slice(0, 4).map((a) => `${a.name || "?"} · ${a.cards} ${t("张卡", "cards")} · ¤${a.gold}`);
    const more = s.accounts.length > 4 ? ` +${s.accounts.length - 4}` : "";
    lines.push({ label: gl("accounts"), text: `${s.accounts.length} ${t("个账号", s.accounts.length === 1 ? "account" : "accounts")}: ${shown.join("; ")}${more}` });
  } else if (s.groups.accounts) {
    lines.push({ label: gl("accounts"), text: t("有账号数据", "account data present") });
  }
  const career = [];
  if (s.reborn) career.push(`Reborn: ${s.reborn.name || "?"} · ${s.reborn.games} ${t("场", s.reborn.games === 1 ? "game" : "games")}${s.reborn.year ? ` · ${s.reborn.year}` : ""}${s.reborn.retired ? ` · ${t("已退役", "retired")}` : ""}`);
  if (s.career) career.push(`Career: ${s.career.team || "?"}${s.career.year ? ` · ${s.career.year}` : ""}${s.career.role ? ` · ${s.career.role}` : ""}`);
  if (career.length) lines.push({ label: gl("career"), text: career.join("; ") });
  if (s.liveGame) lines.push({ label: gl("live"), text: t("有一场未结束的比赛", "an unfinished game") });
  const seasons = [s.mySeason && t("My Team 赛季", "My Team season"), s.challengeArchive && t("挑战赛档案", "challenge history")].filter(Boolean);
  if (seasons.length) lines.push({ label: gl("season"), text: seasons.join("; ") });
  if (s.guest) lines.push({ label: gl("guest"), text: t("有游客资料", "guest profile present") });
  if (s.network) lines.push({ label: gl("network"), text: `${s.network}` });
  return lines;
}

const linesHtml = (lines) => html`<dl class="backup-lines">${lines.map((l) => html`<dt>${l.label}</dt><dd>${l.text}</dd>`)}</dl>`;

function lossHtml(losses, t) {
  if (!losses?.any) return html`<p class="backup-ok">${t("导入不会让这台设备失去现有的任何进度。", "Importing will not remove any progress currently on this device.")}</p>`;
  const items = [
    ...losses.accounts.map((a) => t(`账号「${a.name}」（${a.cards} 张卡，¤${a.gold}）`, `Account "${a.name}" (${a.cards} cards, ¤${a.gold})`)),
    losses.reborn && t("当前的 Reborn 生涯", "The current Reborn career"),
    losses.career && t("当前的 Career 生涯", "The current Career save"),
    losses.liveGame && t("一场未结束的比赛", "An unfinished game"),
  ].filter(Boolean);
  return html`<p class="backup-warn"><b>${t("导入会替换现有进度，下列内容会消失：", "Importing replaces your current progress. These will be gone:")}</b></p><ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`;
}

/** Idle-stage line: when this device last exported a backup, or a prompt when it never has (and has progress to lose). */
function lastBackupLine(lastBackupAt, now, hasProgress, lang, t) {
  const at = parseLastBackupAt(lastBackupAt);
  if (at === null) {
    return hasProgress ? html`<p class="backup-warn" data-backup-last="never">${t("从未导出过备份——建议现在导出一份。", "You have never exported a backup — consider exporting one now.")}</p>` : "";
  }
  const when = new Date(at).toLocaleString(lang === "en" ? "en-US" : "zh-CN");
  const days = Number.isFinite(now) ? Math.floor((now - at) / 86400000) : 0;
  const age = days >= 1 ? t(`（${days} 天前）`, ` (${days} ${days === 1 ? "day" : "days"} ago)`) : "";
  return html`<p class="backup-meta" data-backup-last="exported">${t(`上次导出备份：${when}${age}`, `Last backup exported: ${when}${age}`)}</p>`;
}

/**
 * @param {{ lang: string, current: object, stage: "idle"|"review"|"saved"|"done", verdict?: object, losses?: object, message?: string,
 *           messageKind?: "ok"|"error", busy?: boolean, fileName?: string, lastBackupAt?: number|string|null, now?: number|null }} p
 */
export function backupPanelHtml({ lang = "zh", current, stage = "idle", verdict = null, losses = null, message = "", messageKind = "ok", busy = false, fileName = "", lastBackupAt = null, now = null }) {
  const t = T(lang);
  const dis = busy ? " disabled" : "";
  const head = html`<h3>${t("存档与数据管理", "Saves & data")}</h3>
<p>${t("把这台设备上的全部进度保存成一个文件，换浏览器、清理缓存或换设备时可以恢复。云存档以后接入。", "Save everything on this device as one file, to restore after clearing your browser, or on another device. Cloud save comes later.")}</p>`;
  const msg = message ? html`<p class="backup-msg backup-msg-${messageKind}" role="${messageKind === "error" ? "alert" : "status"}" data-backup-message>${message}</p>` : "";
  if (stage === "review" || stage === "saved") {
    const w = verdict.warnings.map((x) => WARNINGS[x.code]).filter(Boolean).map(([zh, en]) => html`<li>${t(zh, en)}</li>`);
    const when = new Date(verdict.envelope.exportedAt).toLocaleString(lang === "en" ? "en-US" : "zh-CN");
    const saved = stage === "saved";
    return html`<section class="mw-card backup-panel" data-backup-panel data-backup-stage="${stage}">${head}
<h4>${t("备份内容", "What is in this backup")}</h4>
<p class="backup-meta">${fileName} · ${t("导出于", "exported")} ${when} · ${kb(verdict.summary.bytes)} KB</p>
${linesHtml(summaryLines(verdict.summary, lang))}
${lossHtml(losses, t)}
${w.length ? html`<ul class="backup-warn">${w}</ul>` : ""}
${msg}
<div class="backup-actions">
${saved
    ? html`<button class="btn primary" type="button" data-backup-action="confirm"${dis}>${t("确认：用备份替换现有进度", "Confirm: replace my progress with this backup")}</button>`
    : html`<button class="btn primary" type="button" data-backup-action="save-first"${dis}>${losses.hasCurrent ? t("第 1 步：先保存当前数据", "Step 1: save my current data first") : t("导入（这台设备现在是空的）", "Import (this device is empty)")}</button>`}
<button class="btn ghost" type="button" data-backup-action="cancel"${dis}>${t("取消", "Cancel")}</button>
</div></section>`;
  }
  const own = summaryLines(current, lang);
  return html`<section class="mw-card backup-panel" data-backup-panel data-backup-stage="${stage}">${head}
<h4>${t("这台设备上现在有", "On this device now")}</h4>
${own.length ? linesHtml(own) : html`<p>${t("还没有可备份的进度。", "No progress to back up yet.")}</p>`}
${lastBackupLine(lastBackupAt, now, own.length > 0, lang, t)}
${msg}
<div class="backup-actions">
<button class="btn primary" type="button" data-backup-action="export"${dis}${own.length ? "" : " disabled"}>${t("导出完整备份", "Export full backup")}</button>
<label class="btn ghost backup-pick">${t("导入存档", "Import a backup")}<input type="file" accept=".json,application/json" data-backup-file hidden${dis}></label>
</div></section>`;
}

const defaultDownload = (text, name) => {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export function mountBackupPanel(host, lang = "zh", deps = {}) {
  if (!host) return null;
  const d = { storage: globalThis.localStorage, download: defaultDownload, reload: () => globalThis.location.reload(), now: () => Date.now(), ...deps };
  const t = T(lang);
  const el = document.createElement("div");
  el.dataset.backupHost = "";
  host.appendChild(el);
  // The panel sits far down a long page (measured: 2.7-3.6 screens), and this is the feature that protects hours of play: say so at the top.
  const jump = document.createElement("button");
  jump.type = "button";
  jump.className = "backup-jump";
  jump.dataset.backupJump = "";
  jump.textContent = t("备份你的进度 ↓", "Back up your progress ↓");
  jump.addEventListener("click", () => el.scrollIntoView({ behavior: "smooth", block: "start" }));
  host.insertBefore(jump, host.firstChild);
  let st = { stage: "idle", verdict: null, losses: null, message: "", messageKind: "ok", busy: false, fileName: "" };

  const paint = () => {
    el.innerHTML = backupPanelHtml({ lang, current: summarize(progressEntries(d.storage)), lastBackupAt: readLastBackupAt(d.storage), now: d.now(), ...st }).toString();
  };
  const set = (patch) => { st = { ...st, ...patch }; paint(); };
  const reset = (message = "", messageKind = "ok") => set({ stage: "idle", verdict: null, losses: null, message, messageKind, busy: false, fileName: "" });

  async function onFile(file) {
    if (!file) return;
    const text = await file.text();
    const verdict = inspectBackup(text);
    if (!verdict.ok) {
      const [zh, en] = ERRORS[verdict.errors[0].code] ?? ERRORS["wrong-format"];
      return reset(t(zh, en), "error");
    }
    const current = summarize(progressEntries(d.storage));
    const losses = { ...lossesOf(current, verdict.summary), hasCurrent: current.keys > 0 };
    set({ stage: "review", verdict, losses, fileName: file.name, message: "", messageKind: "ok" });
  }

  function doExport() {
    const now = d.now();
    const { text, empty, summary } = collectBackup(d.storage, now);
    if (empty) return set({ message: t("还没有可备份的进度。", "No progress to back up yet."), messageKind: "error" });
    d.download(text, backupFileName(now));
    recordLastBackup(d.storage, now);
    set({ message: t(`已导出完整备份（${summary.keys} 项，${kb(summary.bytes)} KB）。请把文件放在安全的地方。`, `Full backup exported (${summary.keys} items, ${kb(summary.bytes)} KB). Keep the file somewhere safe.`), messageKind: "ok" });
  }

  function saveFirst() {
    if (st.losses.hasCurrent) {
      const now = d.now();
      const { text } = collectBackup(d.storage, now);
      d.download(text, backupFileName(now, "courtside-legends-backup-before-import"));
      recordLastBackup(d.storage, now);
      return set({ stage: "saved", message: t("已下载当前数据的备份文件。请确认文件确实保存了（浏览器可能拦截下载），然后继续。", "Your current data was downloaded as a file. Make sure it actually saved (a browser can block downloads), then continue."), messageKind: "ok" });
    }
    return confirmImport();
  }

  function confirmImport() {
    set({ busy: true });
    const res = restoreBackup(d.storage, st.verdict.envelope);
    if (!res.ok) {
      return reset(t(`导入失败，已恢复原状（阶段：${res.stage}）。你的现有进度没有被改动。`, `Import failed and was rolled back (stage: ${res.stage}). Your current progress was not changed.`) + (res.rolledBack ? "" : t(" 警告：回滚也失败了，请不要关闭页面，先导出备份。", " Warning: the rollback failed too. Do not close this page.")), "error");
    }
    set({ stage: "done", busy: true, message: t("导入完成，正在重新载入……", "Import finished. Reloading..."), messageKind: "ok" });
    d.reload();
    return null;
  }

  el.addEventListener("click", (ev) => {
    const action = ev.target.closest("[data-backup-action]")?.dataset.backupAction;
    if (!action || st.busy) return;
    if (action === "export") doExport();
    else if (action === "cancel") reset();
    else if (action === "save-first") saveFirst();
    else if (action === "confirm") confirmImport();
  });
  el.addEventListener("change", async (ev) => {
    const input = ev.target.closest("[data-backup-file]");
    if (!input) return;
    const file = input.files?.[0];
    input.value = ""; // choosing the same file again must fire again
    await onFile(file);
  });
  paint();
  return el;
}
