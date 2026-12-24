/**
 * B197 — what a full backup contains, and why. EVERY localStorage key the game owns is classified here; the manifest test
 * (tests/backupManifest.test.js) scans the source for storage keys and fails when a new one is not listed, so a feature
 * that adds a key can't silently fall out of the player's backup.
 *
 *   progress    what the player earned: exported, replaced on import.
 *   preference  settings that are trivial to set again (language, arena look, tips): NOT exported, left alone on import.
 *   secret      cloud sign-in material: never leaves the device, never overwritten.
 *   internal    caches, diagnostics, and write-ahead copies: not exported; the two that can resurrect OLD progress
 *               (RESTORE_CLEARS) are removed when a backup is restored.
 *
 * Keys are plain strings (no imports) so this file can be read by the test without loading the game.
 */

export const BACKUP_FORMAT = "courtside-legends-backup";
export const BACKUP_VERSION = 1;

/** group = the line a player reads in the summary ("My Team", "Reborn" ...). */
export const GROUPS = {
  accounts: { zh: "账号与收藏（My Team）", en: "Accounts & collection (My Team)" },
  career: { zh: "生涯存档（Reborn / Career）", en: "Career saves (Reborn / Career)" },
  live: { zh: "进行中的比赛", en: "Game in progress" },
  season: { zh: "赛季与挑战赛", en: "Seasons & challenges" },
  guest: { zh: "游客资料", en: "Guest profile" },
  records: { zh: "对战记录", en: "Records" },
  network: { zh: "人脉与球探", en: "Network & scouting" },
};

const progress = (group) => ({ kind: "progress", group });

export const EXACT_KEYS = {
  // accounts, their cards / gold / training / hosted league / Academy / legends all live inside this one store
  cls_accounts_v1: progress("accounts"),
  cls_active_account: progress("accounts"),
  cls_save_owners_v1: progress("accounts"),
  cls_guest_axp: progress("guest"),
  // the long-career root: Reborn, Career, story, coach, live game
  cls_root_v3: progress("career"),
  cls_savegame_v1: progress("live"),
  cls_season_v1: progress("season"),
  cls_myteam_season_v1: progress("season"),
  cls_challenge_archive_v1: progress("season"),
  cls_challenge_honours_v1: progress("season"), // B230 A1: a guest's gold-challenge honours ledger (an account keeps it inside cls_accounts_v1)
  cls_challenge_rewards_v1: progress("season"), // B239: a guest's challenge-reward settlement/daily-taper ledger (an account keeps it inside cls_accounts_v1)
  cls_guest_profile_v1: progress("guest"),
  cls_guest_avatar_v1: progress("guest"),
  cls_guest_portrait_v1: progress("guest"),
  cls_guest_hometown_v1: progress("guest"),
  cls_duel_record_v1: progress("records"),
  cls_duel_avatar_v1: progress("records"),
  "courtside-online-record": progress("records"),

  // preferences: cheap to redo, and importing someone else's look would be a surprise
  "courtside.lang": { kind: "preference" },
  cls_reborn_participation_v1: { kind: "preference" },
  cls_reborn_autodefense_v1: { kind: "preference" },
  cls_exp_v1: { kind: "preference" },
  cls_coach_mode_v1: { kind: "preference" },
  cls_arena_v1: { kind: "preference" },
  cls_arena_quality_v1: { kind: "preference" },
  cls_avatar_renderer_v1: { kind: "preference" },
  cls_myteam_tier_v1: { kind: "preference" },
  cls_duel_filler: { kind: "preference" },
  cls_guide_first_run_v1: { kind: "preference" },
  cls_last_backup_at_v1: { kind: "preference" }, // B197: when this device last exported a backup; device-local, never travels in the file
  cls_tip_play_now_v1: { kind: "preference" },
  // B245: read-only legacy BGM settings (audioManager inherits them into cls_audio_v1:<profile> on first read, never writes
  // them again). Classified so the registry is total; preference = not exported, left alone on import, as before.
  "courtside-bgm-vol": { kind: "preference" },
  "courtside-bgm-on": { kind: "preference" },
  "courtside-takeover-hidden": { kind: "preference" },
  "courtside-court-effects": { kind: "preference" },
  "courtside-simple-players": { kind: "preference" },
  "cls.players3d": { kind: "preference" },

  // secrets: sign-in tokens and cloud wiring never go into a file the player may share
  cls_cloud_session_v1: { kind: "secret" },
  cls_cloud_config_v1: { kind: "secret" },
  cls_cloud_flag_v1: { kind: "secret" },
  cls_cloud_links_v1: { kind: "secret" },
  cls_cloud_sync_v1: { kind: "secret" },
  // B280 audit: not sign-in material - a write-only pre-cloud-restore copy of the root save (cloudSync.js writes it,
  // nothing in js/ reads it). "secret" keeps it out of backup files, which is right; whether it should instead be
  // internal + RESTORE_CLEARS (so a file restore also drops the stale copy) is an owner question in BACKLOG B280.
  cls_cloud_backup_v1: { kind: "secret" },

  // internal: caches, diagnostics, write-ahead copies
  cls_root_v3_tmp: { kind: "internal" },
  cls_root_v3_backup: { kind: "internal" },
  cls_savegame_v1_premigrate: { kind: "internal" }, // B230 A2: the recovery copy of the old single slot
  // B280 audit: quarantined corrupt account bytes (account.js) - not exported and NOT in RESTORE_CLEARS, so a restore
  // leaves the old quarantine on the device (readable only via the corrupt-backup export). Owner question in B280.
  cls_accounts_v1_corrupt: { kind: "internal" },
  cls_freeze_diag_v1: { kind: "internal" },
  "courtside-roster-cache-key": { kind: "internal" },
};

/** Key families (`prefix` + something). */
export const PREFIXES = [
  { prefix: "cl-network-v1:", ...progress("network") },
  { prefix: "cls_savegame_v1:", ...progress("live") }, // B230 A2/A3: one mid-session slot per mode
  { prefix: "cls_audio_v1:", kind: "preference" },
  { prefix: "cls_feedback_draft_v1:", kind: "internal" },
];

/**
 * Written-ahead / migration copies of the ROOT save. If they survive a restore, the next boot can "recover" the OLD career
 * over the restored one (saveRoot clears the same two keys when a career is deleted, for the same reason).
 */
export const RESTORE_CLEARS = ["cls_root_v3_tmp", "cls_root_v3_backup", "cls_savegame_v1_premigrate"];

/**
 * Non-localStorage storage names the source scan also meets. Not localStorage keys, never exported — listed so the scan
 * stays total over EVERY named store the game owns (B245), not just localStorage:
 *   IndexedDB databases: cls_feedback_files (feedback attachments), cls-radio-v1 (the player's imported radio tracks,
 *     device-only by design), courtside-legends (roster cache, rebuilt from roster.json).
 *   Cache Storage: courtside-roster-raw (raw roster.json cache, same rebuild rule).
 *   sessionStorage: architect-just-unlocked / architect-dev-unlock (session-scoped Architect flags, gone with the tab).
 */
export const NOT_LOCAL_STORAGE = [
  "cls_feedback_files",
  "cls-radio-v1",
  "courtside-legends",
  "courtside-roster-raw",
  "architect-just-unlocked",
  "architect-dev-unlock",
];

/** @returns {{kind: string, group?: string} | null} null = nobody classified this key (the manifest test fails on it). */
export function classifyKey(key) {
  if (typeof key !== "string") return null;
  const exact = EXACT_KEYS[key];
  if (exact) return exact;
  const family = PREFIXES.find((p) => key.startsWith(p.prefix));
  return family ? { kind: family.kind, ...(family.group ? { group: family.group } : {}) } : null;
}

export const isProgressKey = (key) => classifyKey(key)?.kind === "progress";
