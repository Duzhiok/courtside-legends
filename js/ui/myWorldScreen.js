/**
 * My World controller (ADR-008 N-1): renders myWorldView into one root element and wires its buttons.
 * Owns no game state: everything it shows is read fresh from the account store / root save on refresh(),
 * and every action is delegated to the app's existing flows (resume career, open collection, accounts).
 */
import { claimLevelReward, levelSnapshot } from "../data/accountLevel.js";
import { experimentOn } from "../core/experiments.js";
import { rpLine, rpReadout } from "../reborn/reputationPoints.js";
import { saveAccount } from "../data/account.js";
import { readLook, saveLook, sanitizeLook } from "../data/avatarLook.js";
import { withFacePart } from "../data/avatarFace.js";
import { nextTabId, patchFromSlider, selectTab, showValue, syncControls } from "./avatarLookControls.js";
import { equipJersey, equippedJerseyKey, equippedJerseyTemplate, listOwnedJerseys, unequipJersey } from "../collectibles/jerseyCollection.js";
import { jerseyKit } from "./avatar2d/avatar2dJersey.js";
import { ownedFurnitureIds, ownedOutfitIds, equippedFrameClassKey, equippedFrameId, equipShopItem, unequipShopItem } from "../data/shop.js";
import { equipTitle, equippedTitle, ownedUnlocks, unlockLabel } from "../collectibles/legacyCosmetics.js";
import { defaultPresetId, lookSignature, readPortrait, savePortrait } from "../data/avatarPortrait.js";
import { photoReasonText, photoToPortrait } from "./portraitPhoto.js";
import { portraitFor } from "./portraitFor.js";
import { readIdentity, saveIdentity } from "../data/profile.js";
import { esc } from "../core/html.js";
import { AVATAR_ACTIONS } from "./avatar3d.js";
import { canReuseViewer, chooseAvatarMount, chosenRenderer, hasRendererOverride, writeRendererPref } from "./avatarMount.js";
import { careerSig, claimSave, saveVisibility, seasonSig, sessionSig } from "../data/saveOwnership.js";
import { modeOfPayload } from "../data/saveSlots.js";
import { deleteChallengeArchive, readChallengeArchive, readHonours } from "../data/challengeArchive.js";
import { journeyFromRoot, legacyFromAccount, myWorldHtml, ownedShopSummary, trophyCountOf } from "./myWorldView.js";
import { hometownHtml } from "./hometownView.js";
import { mountBackupPanel } from "./backupPanel.js";
import { mountCloudPanel } from "./cloudPanel.js";
import { readHometownState, setIdol } from "../data/hometown/hometownState.js";

export function createMyWorld({
  el,
  getLang,
  getAccount,
  readRootSave,
  readSession = () => null,
  sessionLabel = () => "",
  readParked = () => [], // B230 A5: parked saves visible to this player (listParkedSaves; foreign ones never arrive)
  parkedLabel = (p) => p?.label || "",
  onResumeParked = null, // (mode) => { ok, reason? }: swap via chooseParkedSave, then resume like Home does
  readSeason = () => null, // the quick-season save (or null)
  seasonLabel = () => "",
  readMyTeam = () => null, // the My Team season save (or null)
  myTeamLabel = () => "",
  myTeamSigOf = () => null,
  onResumeMyTeam,
  deleteSave = async () => false, // (slot) => confirmed delete of an unlinked save; the app owns confirm + release
  confirm = async () => false,
  topCards = () => [],
  onResumeCareer,
  onResumeSession,
  onClaimed = () => {},
  onOpenCollection,
  onOpenAccounts,
  onOpenShop, // (category) => open the Gold Lifestyle Shop dialog at a category
  onOpenHome, // () => open the full My Home screen
  onOpenLegacyMuseum, // (titleId) => open the Legacy Museum, highlighting that title
  onStartCareer,
  // M4-B Hometown Legends (optional; the section renders read-only without them):
  hometownNames = () => ({}), // (account) => { bref: displayName } for curated + idol brefs
  hometownChallengeAvailable = () => false, // (account) => represented-city lineup reached 5 people
  hometownKnownBrefs = null, // () => Set<bref> for idol validation, when the roster is loaded
  onSearchIdol = () => [], // (query) => [{ bref, name }] from the full roster
  onPlayHometownChallenge = () => {},
  onIdentitySaved = () => {},
  onPortraitChanged = () => {}, // the home bar shows the same picture; it is updated without re-rendering this screen
  mountAvatar = null, // (container, { look }) => Promise<handle>; injectable so tests need no WebGL. null = the renderer js/ui/avatarMount.js picks (2D by default), read at each mount so the toggle takes effect on re-render
}) {
  if (!el) return { refresh() {} };

  // The 3D viewer exists while My World is shown, in the hero's one showcase stage (#mw-showcase-stage). The look editor
  // has no stage of its own: it edits the very figure the player is looking at. Every re-render frees the viewer
  // (innerHTML destroys the stage) and re-mounts it right after.
  let viewer = null;
  let viewerKey = null; // what the mounted figure was built from; null once it was changed (preview / edit), so it is never kept stale
  let pendingMount = null; // { key, joinable }: a figure being put together right now (several renders can land while it is)
  const joinable = () => chosenRenderer(globalThis.location?.search) === "2d"; // only a 2D canvas can be moved into a newer stage; a WebGL figure is rebuilt
  const viewerKeyFor = (kit) => JSON.stringify([readLook(getAccount()), kit, chosenRenderer(globalThis.location?.search)]); // the renderer is part of it even when a mount function is injected: the toggle must rebuild
  function disposeViewer() {
    pendingMount = null; // a mount still in flight must not attach itself to a stale panel
    viewer?.dispose();
    viewer = null;
    delete el.dataset.avatarRenderer;   // CSS hides the 3D-only controls while a 2D figure is mounted
  }

  /** The 2D <-> 3D switch: shown once a figure is up, worded for the OTHER renderer, hidden when the URL forces one. */
  function paintRendererToggle() {
    const btn = el.querySelector("#mw-renderer-toggle");
    if (!btn) return;
    const en = getLang() === "en";
    const is2d = el.dataset.avatarRenderer === "2d";
    btn.hidden = !viewer || hasRendererOverride(globalThis.location?.search);
    btn.textContent = is2d ? (en ? "Preview 3D figure (experimental)" : "预览 3D 形象（实验）") : (en ? "Back to the 2D figure" : "回到 2D 形象");
  }

  /** Preview-action buttons work only while a viewer is live; otherwise they stay disabled with the panel's note. */
  function setActionButtons(on) {
    el.querySelectorAll('[data-mw-action^="avatar-action-"], [data-mw-action="avatar-idle"]').forEach((b) => {
      if (on) b.removeAttribute("disabled");
      else b.setAttribute("disabled", "");
    });
  }

  /** What the My Home screen shows, read fresh: real trophies, best three cards, portrait, name. */
  function homeModel() {
    const lang = getLang();
    const account = getAccount();
    let cards = [];
    try {
      cards = account ? topCards(account) : [];
    } catch {
      cards = [];
    }
    return { account, cards, trophyCount: trophyCountOf(visibleGames(account, lang), legacyFromAccount(account)), portrait: portraitFor(account), name: readIdentity(account).name };
  }

  function render() {
    // A 2D figure that is exactly what would be built again is carried over into the new stage (no ~80 ms re-composition).
    const kit = jerseyKit(equippedJerseyTemplate(getAccount()));
    let parked = null;
    if (canReuseViewer(viewer, viewerKey, viewerKeyFor(kit))) {
      parked = viewer;
      viewer = null;
      parked.canvas.remove?.();
    } else if (!(pendingMount?.joinable && pendingMount.key === viewerKeyFor(kit))) disposeViewer(); // (a 2D build for exactly this look is already under way: let it finish into the new stage)
    const lang = getLang();
    const account = getAccount();
    let frames = [];
    try {
      frames = account ? topCards(account) : []; // roster may still be loading: an empty room is honest
    } catch {
      frames = [];
    }
    const identity = readIdentity(account);
    const hometown = hometownHtml({ identity, state: readHometownState(account), lang, names: hometownNames(account), challengeAvailable: hometownChallengeAvailable(account) });
    const frameKey = account ? equippedFrameId(account) : null;
    const honours = account ? { title: unlockLabel(equippedTitle(account), lang) || null, list: ownedUnlocks(account, frameKey) } : null;
    const games = visibleGames(account, lang);
    const level = levelSnapshot(account, lang);
    // B115④ S1 (?exp=rp): the derived hall-points readout — level + title,
    // coach legacy tier, gold-challenge titles, finished Reborn careers.
    // The coach comes from the career root only when that save is visible to
    // this account (games.career non-null) — another account's career never
    // lends its legacy here. The archive is the one visibleGames already
    // read, so the title count and the History list can never disagree.
    // Flag off leaves this page exactly as it was.
    const rp = experimentOn("rp")
      ? rpLine(rpReadout({ level, account, archive: games.archive, honours: games.honours, coach: games.career ? readRootSave()?.coach ?? null : null }), lang)
      : null;
    el.innerHTML = myWorldHtml({ title: honours?.title || null, honours: honours?.list || null, jerseys: account ? { list: listOwnedJerseys(account), equipped: equippedJerseyKey(account) } : null, identity, games, legacy: legacyFromAccount(account), frames, look: readLook(account), portrait: portraitFor(account), level, rp, furniture: ownedFurnitureIds(account), homeLayout: account?.homeLayout ?? null, frame: equippedFrameClassKey(account), ownedOutfits: ownedOutfitIds(account), owned: ownedShopSummary(account), hometown }, lang);
    mountBackupPanel(el, lang); // B197: full backup / restore, always available
    mountCloudPanel(el, lang); // no-op unless the cloud feature flag is on
    if (parked) adoptViewer(parked, kit);
    else mountShowcaseViewer();
  }

  /** The figure is up on `stage`: everything around it (portrait wording, toggle, action buttons) follows. */
  function showViewer(handle, stage, kit, key) {
    viewer = handle;
    viewerKey = key;
    el.dataset.avatarRenderer = handle.renderer || "3d";
    stage.querySelector(".mw-showcase-static")?.setAttribute("hidden", "");
    paintPortrait();                                   // button wording follows the renderer
    paintRendererToggle();
    if (kit && el.dataset.avatarRenderer === "3d") say(el.querySelector("#mw-showcase-status"), "3D 形象还没有球衣模型，球衣只会穿在 2D 形象上。", "The 3D figure has no jersey model yet; jerseys show on the 2D figure only.");
    if (handle.capturePortrait) el.querySelector('[data-mw-action="use-3d-portrait"]')?.removeAttribute("disabled");
    setActionButtons(true);
  }

  /** Put a figure kept from the previous render into the new stage. */
  function adoptViewer(handle, kit) {
    const stage = el.querySelector("#mw-showcase-stage");
    if (!stage) return handle.dispose();
    stage.appendChild(handle.canvas);
    showViewer(handle, stage, kit, viewerKeyFor(kit));
  }

  /** Mount the figure into the always-visible showcase stage. Failure is silent: the static portrait stays. */
  async function mountShowcaseViewer() {
    const stage = el.querySelector("#mw-showcase-stage");
    if (!stage || viewer) return;
    const kit = jerseyKit(equippedJerseyTemplate(getAccount()));   // the worn jersey; only the 2D figure can wear it
    const key = viewerKeyFor(kit);
    if (pendingMount?.joinable && pendingMount.key === key) return; // the same 2D figure is already being built; it lands in whichever stage is current
    const me = (pendingMount = { key, joinable: joinable() });
    try {
      const handle = await (mountAvatar || chooseAvatarMount())(stage, { look: readLook(getAccount()), jersey: kit, stage: true });
      if (pendingMount !== me) return handle.dispose();             // closed, or a different look was asked for meanwhile
      pendingMount = null;
      const now = el.querySelector("#mw-showcase-stage");
      if (!now) return handle.dispose();
      if (now !== stage) {                                          // the panel was re-rendered while this was being built: move the figure over
        if (handle.renderer !== "2d" || !handle.canvas) { handle.dispose(); return mountShowcaseViewer(); }
        now.appendChild(handle.canvas);
      }
      showViewer(handle, now, kit, key);
    } catch {
      if (pendingMount === me) pendingMount = null;
      setActionButtons(false);
    }
  }

  /**
   * Only saves this player may see: theirs, unassociated local ones, and (signed in) the guest's to claim. Another
   * account's saves never render.
   */
  function visibleGames(account, lang) {
    const shown = (state, ...ok) => ["unassociated", "guest", ...ok].includes(state);
    const root = readRootSave();
    const careerState = saveVisibility("career", careerSig(root));
    const journey = shown(careerState, "mine") ? journeyFromRoot(root) : null;
    const session = readSession();
    const sessionState = saveVisibility("session", sessionSig(session));
    const season = readSeason();
    const seasonState = saveVisibility("season", seasonSig(season));
    const myTeam = readMyTeam();
    const myTeamState = saveVisibility("myteam", myTeamSigOf(myTeam));
    return {
      career: journey ? { journey, state: careerState } : null,
      session: shown(sessionState, "mine") ? { label: sessionLabel(session, lang), state: sessionState, mode: session ? modeOfPayload(session) : null } : null,
      // A5: parked saves by mode. readParked already hides another account's / the guest's (A4 rule);
      // an explicit foreign state is dropped again here so a wiring slip can never list one.
      parked: (readParked() || [])
        .filter((p) => p && p.mode && p.state !== "other" && p.state !== "guest")
        .map((p) => ({ mode: p.mode, label: parkedLabel(p, lang), state: p.state, canResume: !!onResumeParked })),
      season: shown(seasonState) ? { label: seasonLabel(season, lang), state: seasonState } : null,
      myteam: myTeam && shown(myTeamState, "mine") ? { label: myTeamLabel(myTeam, lang), state: myTeamState } : null,
      archive: readChallengeArchive(account?.id ?? null),
      honours: readHonours(account?.id ?? null),
      canClaim: !!account,
    };
  }

  const SIG_OF = { career: () => careerSig(readRootSave()), session: () => sessionSig(readSession()), season: () => seasonSig(readSeason()), myteam: () => myTeamSigOf(readMyTeam()) };

  async function remove(slot) {
    if (saveVisibility(slot, SIG_OF[slot]()) !== "unassociated") return render(); // stale button: nothing to delete
    if (!(await deleteSave(slot))) return;
    render();
    say(el.querySelector("#mw-games-status"), "已删除这份本机存档。", "That local save is deleted.");
  }

  async function claim(slot) {
    const sig = SIG_OF[slot]();
    const ok = await confirm(
      getLang() === "en"
        ? "Link this local save to your account? Other accounts on this device will no longer see it. This cannot prove the save was originally yours."
        : "把这份本机存档关联到你的账号？关联后，本机其他账号将看不到它。注意：认领只管理归属，不能证明你就是原主人。",
    );
    if (!ok) return;
    const res = claimSave(slot, sig);
    if (res.ok) {
      render();
      onClaimed();
      return say(el.querySelector("#mw-games-status"), "已关联到你的账号。", "Linked to your account.");
    }
    const why = {
      claimed: ["这份存档已被其他账号认领。", "Another account already claimed this save."],
      already_yours: ["这份存档已经是你的。", "This save is already yours."],
      guest: ["请先登录账号再认领。", "Sign in to claim a save."],
      storage: ["保存归属失败，存档本身没有改动。", "Could not store the link; the save itself is untouched."],
    }[res.reason] || ["没有找到这份存档。", "That save is gone."];
    render();
    say(el.querySelector("#mw-games-status"), ...why);
  }

  const form = () => el.querySelector("#mw-identity-form");
  const say = (node, zh, en) => {
    if (node) node.textContent = getLang() === "en" ? en : zh;
  };

  async function openViewer() {
    const status = el.querySelector("#mw-look-status");
    if (!viewer) await mountShowcaseViewer(); // the first mount may have failed or still be in flight: try once more
    if (viewer) return setActionButtons(true);
    say(status, "3D 形象在这台设备上暂时无法显示。你仍可以选择外观，它会被保存。", "The 3D figure can't be shown on this device right now. You can still pick a look and it will be saved.");
  }

  /** Show the resolved portrait everywhere it appears, in place (a re-render would destroy the 3D viewer). */
  function paintPortrait() {
    const account = getAccount();
    const p = portraitFor(account);
    const img = el.querySelector(".mw-avatar");
    if (img) img.src = p.src;
    const picked = p.kind === "preset" && p.chosen ? p.presetId : null;
    for (const radio of el.querySelectorAll('input[name="mw-portrait"]')) radio.checked = radio.value === picked;
    const photoBtn = el.querySelector('[data-mw-action="pick-photo"]');
    if (photoBtn) {
      const en = getLang() === "en";
      photoBtn.setAttribute("aria-pressed", String(p.kind === "photo"));
      photoBtn.textContent = p.kind === "photo" ? (en ? "✓ Using my photo (tap to change)" : "✓ 正在使用我的照片（点此更换）") : (en ? "Upload my photo" : "上传我的照片");
    }
    const btn = el.querySelector('[data-mw-action="use-3d-portrait"]');
    if (btn) {
      const en = getLang() === "en";
      // The stored source stays "3d" (a picture of the live avatar, tied to its look); only the wording follows the renderer.
      const what = el.dataset.avatarRenderer === "2d" ? (en ? "look" : "形象") : (en ? "3D look" : " 3D 形象");
      btn.setAttribute("aria-pressed", String(p.kind === "3d"));
      btn.textContent = p.kind === "3d" ? (en ? `✓ Using my ${what}` : `✓ 正在使用我的${what}`) : (en ? `Use my ${what}` : `用我的${what}作头像`);
    }
    const art = el.querySelector('[data-mw-action="use-preset-portrait"]');
    if (art) art.hidden = p.kind !== "3d";
    onPortraitChanged(account);
    return p;
  }

  const persistFailed = (status) => say(status, "这台设备不允许保存（浏览器存储被关闭），头像只在这次打开期间有效。", "This device can't save (browser storage is disabled); the picture only lasts while this page is open.");

  function pickPortrait(input) {
    const status = el.querySelector("#mw-look-status");
    const res = savePortrait(getAccount(), { source: "preset", preset: input.value });
    paintPortrait();
    if (res.invalid) return;
    if (!res.saved) return persistFailed(status);
    say(status, "头像已保存。", "Profile picture saved.");
  }

  /** Photo -> square crop -> small JPEG on this device. A bad file changes nothing and says why. */
  async function usePhoto(file) {
    const status = el.querySelector("#mw-look-status");
    say(status, "正在处理照片…", "Processing the photo…");
    const out = await photoToPortrait(file);
    if (!out.ok) return say(status, `没能用这张照片：${photoReasonText(out.reason, "zh")}。`, `Could not use this photo: ${photoReasonText(out.reason, "en")}.`);
    const res = savePortrait(getAccount(), { source: "photo", image: out.image });
    paintPortrait();
    if (res.invalid) return say(status, "这张照片无法保存（格式不对）。", "This photo can't be saved (wrong format).");
    if (!res.saved) return persistFailed(status);
    say(status, "已用你的照片作头像。", "Your photo is now your profile picture.");
  }

  /** Back from the (experimental) 3D picture to an illustration: the owner's stable default preset, one tap, no confirmation needed. */
  function usePresetPortrait() {
    const status = el.querySelector("#mw-hero-status");
    const account = getAccount();
    const res = savePortrait(account, { source: "preset", preset: defaultPresetId(account?.id || "guest") });
    paintPortrait();
    if (res.invalid) return;
    if (!res.saved) return persistFailed(status);
    say(status, "已换成插画头像。", "Switched to an illustration.");
  }

  /** Take the portrait from the live 3D figure. Never invents a picture: no viewer / no frame = nothing saved. */
  function use3dPortrait() {
    const status = el.querySelector("#mw-look-status");
    const image = viewer?.capturePortrait?.() ?? null;
    if (!image) return say(status, "3D 形象还没准备好，暂时不能用它做头像。你可以先选一个预设头像。", "The 3D figure isn't ready, so it can't be used as the picture yet. Pick a preset for now.");
    const account = getAccount();
    const res = savePortrait(account, { source: "3d", image, sig: lookSignature(readLook(account)) });
    paintPortrait();
    if (res.invalid) return say(status, "这张头像无法保存（图片太大或格式不对）。", "This picture can't be saved (too large or the wrong format).");
    if (!res.saved) return persistFailed(status);
    say(status, "已用你的 3D 形象作头像。", "Your 3D look is now your profile picture.");
  }

  /** Open / close the look editor. It takes over the hero's right side (the figure stays on screen, live) and closes back. */
  function toggleLook() {
    const panel = el.querySelector("#mw-look");
    if (!panel) return;
    panel.hidden = !panel.hidden;
    el.querySelector(".mw-hero")?.classList.toggle("is-editing", !panel.hidden);
    if (panel.hidden) return setActionButtons(false);
    openViewer();
    el.querySelector(".mw-hero-stage")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }

  /** Play one of the model's own clips in the preview (or stand back up). Visual only, like everything in this panel. */
  function playPreview(id) {
    const status = el.querySelector("#mw-look-status");
    if (!viewer) return say(status, "3D 形象还没准备好，暂时不能预览动作。", "The 3D figure isn't ready, so actions can't be previewed yet.");
    const ok = id === "idle" ? viewer.playIdle?.() : viewer.playAction?.(id);
    if (ok === false) return say(status, "这个动作暂时放不出来。", "That action can't be played right now.");
    if (id === "idle") return say(status, "回到站立。", "Back to standing.");
    const def = AVATAR_ACTIONS.find((a) => a.id === id);
    say(status, `正在${def ? def.zh : "预览"}。`, `Playing ${def ? def.en : "preview"}…`);
  }

  /** A preset button, or a finished slider drag, or Reset: save the patch and bring the figure and the controls to it. */
  function pickLook(input) {
    const group = input.name.replace("mw-look-", "");
    if (group.startsWith("face-")) return commitLook({ face: withFacePart(readLook(getAccount()).face, group.slice(5), input.value) });   // one part at a time; "default" clears it
    commitLook({ [group]: input.value, ...(group === "body" ? { build: null } : {}) });   // choosing a preset drops the custom build, so the two never disagree
  }

  /** Live preview while a slider is being dragged: the figure follows, nothing is saved until the drag ends. */
  function previewSlider(input) {
    showValue(el, input);
    viewerKey = null; // the figure now shows an unsaved preview: a re-render must rebuild it from what is saved
    viewer?.setLook(sanitizeLook({ ...readLook(getAccount()), ...patchFromSlider(el, input) }));
  }

  function commitLook(patch) {
    const saved = saveLook(getAccount(), patch);
    syncControls(el, saved, getLang());
    const status = el.querySelector("#mw-look-status");
    if (!saved.saved) return say(status, "这台设备不允许保存（浏览器存储被关闭），外观只在这次打开期间有效。", "This device can't save (browser storage is disabled); the look only lasts while this page is open.");
    // A 3D portrait follows the look: retake it once the figure shows it (a cut / style change loads another model, so
    // setLook can resolve later). If it can't be retaken the old picture is already hidden by its signature, so it
    // never shows an avatar that no longer looks like this.
    const retake = () => {
      if (readPortrait(getAccount())?.source === "3d" && viewer?.capturePortrait) {
        const image = viewer.capturePortrait();
        if (image) savePortrait(getAccount(), { source: "3d", image, sig: lookSignature(readLook(getAccount())) });
      }
      paintPortrait();
    };
    viewerKey = null;
    const painting = viewer?.setLook(saved);
    if (painting?.then) painting.then(retake, retake); else retake();
    say(status, "已保存。", "Saved.");
  }

  const actions = {
    "toggle-level-track": (btn) => {
      const track = el.querySelector("#mw-level-track");
      if (!track) return;
      track.hidden = !track.hidden;
      btn?.setAttribute("aria-expanded", String(!track.hidden));
    },
    "claim-level-reward": (btn) => {
      const level = Number(btn?.dataset?.level || 0);
      const status = () => el.querySelector("#mw-level-status");
      if (!level) return;
      const res = claimLevelReward(getAccount(), level);
      if (res.ok) {
        render();
        const cards = res.cards?.length
          ? getLang() === "en"
            ? ` New cards: ${res.cards.map((c) => c.player.name).join("、")}.`
            : ` 新卡：${res.cards.map((c) => c.player.name).join("、")}。`
          : "";
        say(status(), `已领取 Lv.${level} 的奖励。${cards}`, `Claimed the Lv.${level} reward.${cards}`);
        return;
      }
      if (res.reason === "guest") {
        say(status(), "金币和卡包奖励需要先创建账号。先去创建账号，奖励会一直等你。", "Gold and card packs need an account first — create one and the reward will be waiting.");
        onOpenAccounts?.();
        return;
      }
      if (res.reason === "card-room-full") {
        say(status(), res.message || "卡库已满，先去分解一些卡再来领。", "Your binder is full — recycle some cards first, then claim.");
        return;
      }
      if (res.reason === "claimed") say(status(), "这个奖励已经领过了。", "That reward was already claimed.");
      else if (res.reason === "locked") say(status(), `还没到 Lv.${level}，继续打球升级吧。`, `Not Lv.${level} yet — keep playing to level up.`);
      else say(status(), "这个等级没有奖励。", "There is no reward at that level.");
    },
    "toggle-look": toggleLook,
    "close-look": () => { if (!el.querySelector("#mw-look")?.hidden) toggleLook(); },
    "look-tab": (btn) => selectTab(el, btn.dataset.tab),
    "reset-build": () => commitLook({ build: null }),
    "showcase-figure": (btn) => {
      const figure = btn?.dataset?.figure;
      if (!figure) return;
      const saved = saveLook(getAccount(), { figure });
      const status = () => el.querySelector("#mw-showcase-status");
      if (!saved.saved) return say(status(), "这台设备不允许保存（浏览器存储被关闭），风格只在这次打开期间有效。", "This device can't save (browser storage is disabled); the style only lasts while this page is open.");
      viewerKey = null;
      viewer?.setLook(saved);
      render();
      const label = figure === "bobblehead" ? (getLang() === "en" ? "Bobblehead" : "Q 版大头") : (getLang() === "en" ? "Stylized" : "风格化写实");
      say(status(), `已切换到${label}。`, `Switched to ${label}.`);
    },
    /** Equip / take off an owned shop item from the My World owned area (same shop state the shop writes). */
    "equip-owned": (btn) => {
      const itemId = btn?.closest?.("[data-item]")?.dataset?.item;
      if (!itemId) return;
      const status = () => el.querySelector("#mw-owned-status");
      const res = equipShopItem(getAccount(), itemId);
      if (!res.ok) return say(status(), res.reason === "not-owned" ? "这件商品还没买，先去商城看看。" : "穿戴失败。", res.reason === "not-owned" ? "You don't own that item yet — take a look in the Shop." : "Couldn't equip it.");
      render();
      say(status(), getLang() === "en" ? `Equipped ${res.item.en}.` : `已穿戴「${res.item.zh}」。`);
    },
    /** Wear / take off a career-honour title (redeemed in a Reborn run; legacyCosmetics.js). */
    "equip-title": (btn) => {
      const id = btn?.closest?.("[data-unlock]")?.dataset?.unlock;
      const account = getAccount();
      if (!id || !account) return;
      const res = equipTitle(account, id);
      if (res.ok) saveAccount(account);
      render();
      say(el.querySelector("#mw-honours-status"), res.ok ? "已设为称号。" : "这个称号还没有兑换。", res.ok ? "Title set." : "You haven't redeemed that title.");
    },
    "unequip-title": () => {
      const account = getAccount();
      if (!account) return;
      equipTitle(account, null);
      saveAccount(account);
      render();
      say(el.querySelector("#mw-honours-status"), "已取下称号。", "Title taken off.");
    },
    /** Wear / take off a collectible jersey (records the choice; the avatar does not draw it yet). */
    "equip-jersey": (btn) => {
      const key = btn?.closest?.("[data-jersey-key]")?.dataset?.jerseyKey;
      if (!key) return;
      const res = equipJersey(getAccount(), key);
      render();
      say(el.querySelector("#mw-owned-status"), res.ok ? "已设为当前球衣。" : "这件球衣不在你的收藏里。", res.ok ? "Set as your current jersey." : "That jersey is not in your collection.");
    },
    "unequip-jersey": () => {
      unequipJersey(getAccount());
      render();
      say(el.querySelector("#mw-owned-status"), "已取下球衣。", "Jersey taken off.");
    },
    /** Switch the figure between 2D and 3D. A device preference only (localStorage), never part of the account save. */
    "toggle-avatar-renderer": () => {
      const next = el.dataset.avatarRenderer === "2d" ? "3d" : "2d";
      if (!writeRendererPref(next)) return say(el.querySelector("#mw-showcase-status"), "这台设备不能保存这个选择。", "This device can't save that choice.");
      render();
    },
    "unequip-owned": (btn) => {
      const itemId = btn?.closest?.("[data-item]")?.dataset?.item;
      if (!itemId) return;
      const status = () => el.querySelector("#mw-owned-status");
      const res = unequipShopItem(getAccount(), itemId);
      if (!res.ok) return say(status(), "这件商品现在没有在使用。", "That item isn't in use right now.");
      render();
      say(status(), getLang() === "en" ? `Took off ${res.item.en}.` : `已取下「${res.item.zh}」。`);
    },
    "use-3d-portrait": use3dPortrait,
    "use-preset-portrait": usePresetPortrait,
    "pick-photo": () => el.querySelector("#mw-photo-input")?.click(),
    "avatar-action-celebrate": () => playPreview("celebrate"),
    "avatar-action-clap": () => playPreview("clap"),
    "avatar-action-jump": () => playPreview("jump"),
    "avatar-action-run": () => playPreview("run"),
    "avatar-action-sit": () => playPreview("sit"),
    "avatar-idle": () => playPreview("idle"),
    "edit-identity": () => {
      const f = form();
      if (!f) return;
      f.hidden = false;
      f.querySelector("input")?.focus();
    },
    "cancel-identity": () => {
      if (form()) form().hidden = true;
    },
    "resume-career": () => onResumeCareer?.(),
    "resume-session": () => onResumeSession?.(),
    /** B230 A5: continue a parked save from My Games -- the app swaps it with the primary (chooseParkedSave)
     *  and resumes; a refused swap changes nothing and says so here instead of navigating. */
    "resume-parked": (btn) => {
      const mode = btn?.dataset?.mode;
      if (!mode || !onResumeParked) return;
      const r = onResumeParked(mode);
      if (r && r.ok === false) {
        render();
        say(el.querySelector("#mw-games-status"), "没能切换到这份存档（存储空间不足或存档被占用），原来的进度都还在。", "Couldn't switch to that save (storage full or the slot is taken). All your progress is still here.");
      }
    },
    "claim-career": () => claim("career"),
    "claim-session": () => claim("session"),
    "claim-season": () => claim("season"),
    "claim-myteam": () => claim("myteam"),
    "resume-myteam": () => onResumeMyTeam?.(),
    "delete-myteam": () => remove("myteam"),
    "delete-career": () => remove("career"),
    "delete-session": () => remove("session"),
    "delete-season": () => remove("season"),
    /** B50: a finished-run record can be viewed (inline detail) or deleted (same confirm flow as saves). */
    "view-archive": (btn) => {
      const detail = btn?.closest?.(".mw-archive")?.querySelector(".mw-archive-detail");
      if (!detail) return;
      const open = detail.hidden;
      detail.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = getLang() === "en" ? (open ? "Hide result" : "View result") : (open ? "收起" : "查看结果");
    },
    "delete-archive": async (btn) => {
      const key = btn?.dataset?.archiveId;
      if (!key) return;
      const ok = await confirm(
        getLang() === "en"
          ? "Delete this finished-run record? This cannot be undone."
          : "删除这条已结束记录？删除后无法恢复。",
      );
      if (!ok) return;
      const res = deleteChallengeArchive(getAccount()?.id ?? null, key);
      render();
      say(el.querySelector("#mw-games-status"), res.changed ? "已删除这条记录。" : "这条记录已经不在了。", res.changed ? "That record is deleted." : "That record is already gone.");
    },
    "start-career": () => onStartCareer?.(),
    "open-collection": () => onOpenCollection?.(),
    "open-accounts": () => onOpenAccounts?.(),
    "open-home": () => onOpenHome?.(),
    "open-shop": (btn) => onOpenShop?.(btn?.dataset?.shopCategory || "home"),
    /** Earned Architect titles open the Legacy Museum (the tapped title's section is highlighted). */
    "open-legacy-museum": (btn) => onOpenLegacyMuseum?.(btn?.dataset?.title || null),
    /** M4-B: pick the childhood idol from the search results (full roster, no timeline limits). */
    "set-idol": (btn) => {
      const bref = btn?.dataset?.bref;
      if (!bref) return;
      try {
        setIdol(getAccount(), bref, { knownBrefs: hometownKnownBrefs?.() || null });
      } catch {
        return say(el.querySelector("#mw-hometown-status"), "没找到这位球员，偶像没有改动。", "That player was not found; your idol is unchanged.");
      }
      render();
      say(el.querySelector("#mw-hometown-status"), "童年偶像已保存。", "Childhood idol saved.");
    },
    /** M4-B: launch the Hometown Challenge (the app builds both teams and opens the game). */
    "play-hometown-challenge": () => onPlayHometownChallenge(),
  };

  el.addEventListener("click", (event) => {
    const btn = event.target.closest?.("[data-mw-action]");
    if (btn && actions[btn.dataset.mwAction]) actions[btn.dataset.mwAction](btn);
  });

  el.addEventListener("change", (event) => {
    if (event.target?.matches?.('#mw-look input[name="mw-portrait"]')) pickPortrait(event.target);
    if (event.target?.matches?.("#mw-photo-input")) {
      const file = event.target.files?.[0];
      event.target.value = ""; // lets the same file be picked again
      if (file) usePhoto(file);
    }
    else if (event.target?.matches?.('#mw-look input[type="radio"]')) pickLook(event.target);
    else if (event.target?.matches?.('#mw-look input[type="range"]')) commitLook(patchFromSlider(el, event.target));
  });

  el.addEventListener("input", (event) => {
    if (event.target?.matches?.('#mw-look input[type="range"]')) previewSlider(event.target);
  });

  el.addEventListener("keydown", (event) => {
    const tab = event.target?.closest?.(".mw-tab");
    const next = tab && nextTabId(tab.dataset.tab, event.key);
    if (!next) return;
    event.preventDefault();
    selectTab(el, next);
    el.querySelector(`#mw-tab-${next}`)?.focus();
  });

  el.addEventListener("submit", (event) => {
    if (event.target?.id === "mw-hometown-idol-form") {
      event.preventDefault();
      const query = new FormData(event.target).get("idol-query");
      const box = el.querySelector("#mw-hometown-idol-results");
      if (!box) return;
      const results = onSearchIdol(String(query || ""));
      box.innerHTML = results.length
        ? results.map((r) => `<button type="button" class="btn small ghost" data-mw-action="set-idol" data-bref="${esc(r.bref)}">${esc(r.name)}</button>`).join(" ")
        : `<span class="tiny">${getLang() === "en" ? "No player found." : "没有找到这位球员。"}</span>`;
      return;
    }
    if (event.target?.id !== "mw-identity-form") return;
    event.preventDefault();
    const data = new FormData(event.target);
    const saved = saveIdentity(getAccount(), {
      name: data.get("name"),
      hometown: data.get("hometown"),
      bio: data.get("bio"),
      // M4-A: the three identity places ride the existing saveIdentity path (40-char cap, empty -> null);
      // the old hometown free text is a separate field and is never derived from these.
      identityPlaces: {
        birthplace: data.get("birthplace"),
        grewUpIn: data.get("grewUpIn"),
        representedCity: data.get("representedCity"),
      },
    });
    if (!saved.saved) {
      say(event.target.querySelector(".mw-status"), "这台设备不允许保存（浏览器存储被关闭）。", "This device can't save (browser storage is disabled).");
      return;
    }
    render();
    onIdentitySaved(saved);
  });

  render();
  return { refresh: render, homeModel };
}
