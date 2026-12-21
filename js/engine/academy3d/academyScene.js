/**
 * Academy 3D rooms (AC1, Wibey): a shared dorm and a training area seen from an isometric (orthographic) camera, with the
 * residents drawn doing what the Academy state says — sleeping, resting on the sofa, walking about, training in their camp,
 * or celebrating a finished session that waits to be claimed.
 *
 * Render only: it reads residents (see academyActivities.js) and never settles training, never advances time, never writes
 * the account. No path-finding, no physics, no life AI: each activity is a held clip on a fixed spot (or a short loop path).
 * Offline nothing runs; on return the caller passes the current residents and the scene simply shows them.
 *
 *   const room = await mountAcademy3D(host, { residents, lang, onSelect });
 *   room.update(residents);  // whenever the Academy state changes
 *   room.dispose();          // leaving the screen frees the GPU
 */
import { PLAYER_HEIGHT_M, figureScale, loadPlayerTemplate, makeGlbFigure } from "../court3dPlayers.js";
import { activityLine, labelName, layoutResidents } from "./academyActivities.js";
import { AREAS, easeView, facilityAt, labelScale, tourStops, viewFor } from "./academyCamera.js";

import { buildEquipmentProps } from "./equipmentProps.js";

const THREE_URL = new URL("../../vendor/three.module.js", import.meta.url).href;
const K = PLAYER_HEIGHT_M / 2.0; // the figures are drawn 15 % tall for readability; the furniture follows them
const ROOM = { x0: -8, x1: 8, z0: -4.5, z1: 4.5, wallH: 3.6 * K };
const RIM = { x: 4.6, y: 3.05 * K, z: -3.7 }; // on the back wall, facing the camera (a side-wall hoop hid its rim behind the board)
const TEAM_COLOR = 0x1d4ed8;
const BALL_R = 0.14 * K;
// Sleeper's duvet (spot-relative): the figure lies feet at spot.z + 1.15, head on the pillow; the duvet covers feet to chest.
const COVER = { w: 1.22, h: 0.3, d: 1.6, y: 0.8, dz: 0.4 };
const CAM_OFFSET = { x: 10.7, y: 11.4, z: 15 }; // isometric: camera = look point + offset (overview: camera 11, 12, 15 -> look 0.3, 0.6, 0)
const LABEL_W = 2.2;
const LABEL_H = 0.66;

function webglOk(doc) {
  try {
    const c = doc.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function box(T, w, h, d, color, x, y, z, { ry = 0 } = {}) {
  const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial({ color, roughness: 0.85 }));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  return m;
}

/** The two rooms: floors, back walls, a low partition, and the furniture the activities happen at (sizes in metres x K). */
function buildRooms(T) {
  const g = new T.Group();
  const add = (...m) => m.forEach((o) => g.add(o));
  const floorW = (ROOM.x1 - ROOM.x0) / 2;
  const floorD = ROOM.z1 - ROOM.z0;
  add(box(T, floorW, 0.1, floorD, 0xc7a27a, ROOM.x0 + floorW / 2, -0.05, 0)); // dorm: warm wood
  add(box(T, floorW, 0.1, floorD, 0xd9a35f, floorW / 2, -0.05, 0)); // training: maple court floor
  add(box(T, 3.0, 0.02, 3.2, 0x2f6b4f, RIM.x, 0.01, ROOM.z0 + 1.6)); // paint area under the hoop
  add(box(T, ROOM.x1 - ROOM.x0, ROOM.wallH, 0.2, 0xe9e1d0, 0, ROOM.wallH / 2, ROOM.z0 - 0.1)); // back wall
  add(box(T, 0.2, ROOM.wallH, floorD, 0xdcd2bd, ROOM.x0 - 0.1, ROOM.wallH / 2, 0)); // left wall
  add(box(T, 0.16, 1.1 * K, 4.2, 0xbfae8c, 0, 0.55 * K, ROOM.z0 + 2.1)); // partition between the rooms
  // Dorm: three beds along the back wall, a sofa on the left wall, a rug.
  for (const x of [-6.4, -4.6, -2.8]) {
    add(box(T, 1.3, 0.42 * K, 2.5, 0x6b4f3a, x, 0.21 * K, -3.05));
    add(box(T, 1.2, 0.14 * K, 2.4, 0xf3efe6, x, 0.49 * K, -3.05));
    add(box(T, 0.9, 0.12 * K, 0.45, 0xffffff, x, 0.62 * K, -4.0));
    add(box(T, 1.2, 0.06 * K, 1.2, 0x3b5b8c, x, 0.58 * K, -2.45)); // blanket
  }
  add(box(T, 1.0, 0.45 * K, 3.6, 0x2f4858, -7.35, 0.225 * K, 1.5)); // sofa seat
  add(box(T, 0.35, 0.95 * K, 3.6, 0x26404e, -7.85, 0.475 * K, 1.5)); // sofa back
  add(box(T, 3.6, 0.02, 3.0, 0x8c3b3b, -3.4, 0.01, 1.6)); // rug
  // Training: hoop on the right side, cones, a defence mat, a pad stand for the post drill.
  add(box(T, 0.18, RIM.y + 0.6, 0.18, 0x30343a, RIM.x, (RIM.y + 0.6) / 2, ROOM.z0 + 0.15));
  add(box(T, 1.8 * K, 1.05 * K, 0.08, 0xffffff, RIM.x, RIM.y + 0.35 * K, RIM.z - 0.32));
  add(box(T, 0.6 * K, 0.45 * K, 0.09, 0xe11d48, RIM.x, RIM.y + 0.28 * K, RIM.z - 0.3)); // the shooter's square
  const rim = new T.Mesh(new T.TorusGeometry(0.23 * K, 0.025, 6, 20), new T.MeshStandardMaterial({ color: 0xff5a1f }));
  rim.rotation.x = Math.PI / 2;
  rim.position.set(RIM.x, RIM.y, RIM.z);
  add(rim);
  for (const x of [2.6, 3.6, 4.6, 5.4]) add(new T.Mesh(new T.ConeGeometry(0.16, 0.38, 10), new T.MeshStandardMaterial({ color: 0xff8a1f })).translateX(x).translateY(0.19).translateZ(3.8));
  add(box(T, 2.4, 0.03, 2.0, 0x334155, 2.0, 0.015, 1.1)); // defence mat
  add(box(T, 0.5, 1.4 * K, 0.5, 0x7f1d1d, 7.4, 0.7 * K, 1.1)); // post pad
  return g;
}

function makeLabel(T, doc) {
  const canvas = doc.createElement("canvas");
  canvas.width = 320;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  const tex = new T.CanvasTexture(canvas);
  if (T.SRGBColorSpace) tex.colorSpace = T.SRGBColorSpace;
  const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  sprite.renderOrder = 10;
  sprite.scale.set(LABEL_W, LABEL_H, 1);
  let shown = "";
  return {
    sprite,
    draw(name, line, accent) {
      const key = `${name}|${line}|${accent}`;
      if (!ctx || key === shown) return;
      shown = key;
      ctx.clearRect(0, 0, 320, 96);
      ctx.fillStyle = "rgba(11, 18, 32, 0.82)";
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(4, 4, 312, 88, 16) : ctx.rect(4, 4, 312, 88);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(4, 84, 312, 8);
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 34px sans-serif";
      ctx.fillText(name, 160, 40, 300);
      ctx.fillStyle = "#c7d2fe";
      ctx.font = "26px sans-serif";
      ctx.fillText(line, 160, 74, 300);
      tex.needsUpdate = true;
    },
    dispose() {
      tex.dispose();
      sprite.material.dispose();
    },
  };
}

/** Which label wins when two would overlap on screen: the ones that carry news first. */
const LABEL_PRIORITY = { ready: 4, train: 3, idle: 2, free: 2, rest: 1, sleep: 0 };

/**
 * Pure: greedy declutter. items [{ id, x, y, w, h, priority }] in screen px -> Set of ids to show. Higher priority places first;
 * a label that would overlap one already placed is hidden (the resident is still drawn, and still clickable).
 */
export function visibleLabels(items, gap = 4) {
  const placed = [];
  const show = new Set();
  for (const it of [...items].sort((a, b) => b.priority - a.priority || a.y - b.y)) {
    const hit = placed.some((p) => Math.abs(p.x - it.x) * 2 < p.w + it.w + gap && Math.abs(p.y - it.y) * 2 < p.h + it.h + gap);
    if (hit) continue;
    placed.push(it);
    show.add(it.id);
  }
  return show;
}

/** Pure: device pixels per CSS pixel. Phones (narrow hosts) cap at 1.5 — the rooms are a small view, 3x would triple the fill cost. */
export function pixelRatioFor(width, dpr) {
  return Math.min(dpr || 1, width < 600 ? 1.5 : 2);
}

/** Pure: should the loop draw this frame? Not when the tab is hidden or the rooms are scrolled out of view. */
export function shouldRender({ hidden = false, inView = true } = {}) {
  return !hidden && inView;
}

const ACCENT = { idle: "#4ade80", train: "#38bdf8", ready: "#f6c870", sleep: "#a78bfa", rest: "#94a3b8", free: "#94a3b8" };

function pathPoint(path, t) {
  // Walk a closed (or back-and-forth, 2-point) path at ~1 m/s; t in seconds.
  const pts = path.length === 2 ? [path[0], path[1]] : path;
  const segs = [];
  let total = 0;
  const n = path.length === 2 ? 2 : pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = path.length === 2 ? pts[1 - i] : pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push({ a, b, len });
    total += len;
  }
  let d = (t * 1.0) % total;
  for (const s of segs) {
    if (d <= s.len) {
      const u = s.len ? d / s.len : 0;
      return { x: s.a[0] + (s.b[0] - s.a[0]) * u, z: s.a[1] + (s.b[1] - s.a[1]) * u };
    }
    d -= s.len;
  }
  return { x: pts[0][0], z: pts[0][1] };
}

/**
 * Mount the rooms into `host`. Resolves to { update(residents), dispose(), residents } or null (no WebGL / load failure: the
 * caller keeps its 2D view). opts: { residents, lang, onSelect(resident), now(), doc, three, playerTemplate, reducedMotion }.
 */
export async function mountAcademy3D(host, opts = {}) {
  const doc = opts.doc || host?.ownerDocument || globalThis.document;
  if (!host || !doc || (!opts.three && !webglOk(doc))) return null;
  let T;
  let tpl;
  try {
    T = opts.three || (await import(THREE_URL));
    tpl = opts.playerTemplate !== undefined ? opts.playerTemplate : await loadPlayerTemplate(T);
  } catch {
    return null;
  }
  const now = opts.now || (() => Date.now());
  const lang = () => (typeof opts.lang === "function" ? opts.lang() : opts.lang || "zh");
  const reduced = opts.reducedMotion ?? !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  let renderer;
  try {
    renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  } catch {
    return null;
  }
  renderer.setPixelRatio(pixelRatioFor(host.clientWidth || globalThis.innerWidth || 640, globalThis.devicePixelRatio || 1));
  if (T.SRGBColorSpace) renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  host.appendChild(renderer.domElement);

  const scene = new T.Scene();
  scene.background = new T.Color(0x0b1220);
  scene.add(new T.HemisphereLight(0xfff6e8, 0x3a3f4a, 2.2));
  const sun = new T.DirectionalLight(0xffffff, 1.4);
  sun.position.set(6, 12, 8);
  scene.add(sun);
  const rooms = buildRooms(T);
  scene.add(rooms);
  // Bought training equipment (js/data/trainingEquipment.js) is drawn as props; the account is the only source of truth.
  let props = null;
  let propsKey = null;
  const setEquipment = (ids) => {
    const key = (ids || []).join(",");
    if (key === propsKey) return;
    propsKey = key;
    if (props) {
      scene.remove(props);
      props.traverse((o) => {
        o.geometry?.dispose?.();
        o.material?.dispose?.();
      });
    }
    props = buildEquipmentProps(T, ids, { box, K });
    scene.add(props);
  };
  setEquipment(opts.equipment);

  const cam = new T.OrthographicCamera(-10, 10, 6, -6, 0.1, 100);
  // View: the overview fits the whole floor; a facility close-up refocuses the same camera (see academyCamera.js).
  let area = AREAS[opts.focus] ? opts.focus : "overview";
  let aspect = 16 / 9;
  let goal = null;
  let view = null;
  const applyView = () => {
    const halfH = view.halfH;
    cam.left = -halfH * aspect;
    cam.right = halfH * aspect;
    cam.top = halfH;
    cam.bottom = -halfH;
    const y = view.y ?? 0.6;
    cam.position.set(view.x + CAM_OFFSET.x, y + CAM_OFFSET.y, view.z + CAM_OFFSET.z);
    cam.lookAt(view.x, y, view.z);
    cam.updateProjectionMatrix();
  };
  const fit = () => {
    const w = host.clientWidth || 640;
    const h = host.clientHeight || 360;
    aspect = w / h;
    goal = viewFor(area, aspect);
    if (!view || reduced) view = { ...goal };
    applyView();
    renderer.setPixelRatio(pixelRatioFor(w, globalThis.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
  };
  fit();
  let ro = null;
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(fit);
    ro.observe(host);
  }

  const figs = new Map(); // cardId -> { fig, label, ball, entry, phase, nextRepeat }
  const v3 = new T.Vector3();

  const makeFig = (r) => {
    const scale = figureScale({ heightCm: r.heightCm, weightKg: r.weightKg, pos: r.pos });
    let fig;
    if (tpl) {
      try {
        fig = makeGlbFigure(T, tpl, { color: TEAM_COLOR, playerId: r.cardId, scale });
      } catch {
        fig = null;
      }
    }
    if (!fig) {
      const group = new T.Group();
      const body = new T.Mesh(new T.CapsuleGeometry(0.3, 0.9, 4, 10), new T.MeshStandardMaterial({ color: TEAM_COLOR }));
      body.position.y = 1.0;
      group.add(body);
      fig = { group, body, glb: null };
    }
    const label = makeLabel(T, doc);
    label.sprite.position.y = PLAYER_HEIGHT_M * scale.h + 0.55;
    fig.group.add(label.sprite);
    fig.group.userData.cardId = r.cardId;
    scene.add(fig.group);
    return { fig, label, ball: null, hScale: scale.h, phase: (fig.glb ? 0 : 0) + (r.cardId.length % 7) * 0.37, nextRepeat: 0 };
  };

  const ballMesh = () => {
    const m = new T.Mesh(new T.SphereGeometry(BALL_R, 14, 10), new T.MeshStandardMaterial({ color: 0xff8a1f, roughness: 0.6 }));
    scene.add(m);
    return m;
  };

  // A sleeper is tucked in: a duvet from the feet to the chest, the head stays on the pillow.
  const coverMesh = () => {
    const m = box(T, COVER.w, COVER.h, COVER.d, 0x4a6fa5, 0, 0, 0);
    m.userData.cover = true;
    scene.add(m);
    return m;
  };

  let residents = [];
  const update = (next) => {
    residents = Array.isArray(next) ? next : [];
    const placed = layoutResidents(residents);
    const keep = new Set(placed.map((p) => p.resident.cardId));
    for (const [id, f] of figs) {
      if (keep.has(id)) continue;
      scene.remove(f.fig.group);
      f.fig.glb?.dispose();
      f.label.dispose();
      if (f.ball) scene.remove(f.ball);
      if (f.cover) scene.remove(f.cover);
      figs.delete(id);
    }
    for (const p of placed) {
      let f = figs.get(p.resident.cardId);
      if (!f) {
        f = makeFig(p.resident);
        figs.set(p.resident.cardId, f);
      }
      const changed = f.entry?.key !== p.key || f.entry?.spot?.hold !== p.spot.hold;
      f.entry = p;
      if (changed) {
        f.fig.glb?.hold(p.spot.hold || p.look.hold, { timeScale: p.look.timeScale || 1 });
        f.nextRepeat = 0;
        const wantBall = !!p.look.ball;
        if (wantBall && !f.ball) f.ball = ballMesh();
        if (!wantBall && f.ball) {
          scene.remove(f.ball);
          f.ball = null;
        }
        if (p.look.lying && !f.cover) f.cover = coverMesh();
        if (!p.look.lying && f.cover) {
          scene.remove(f.cover);
          f.cover = null;
        }
      }
      if (f.cover) f.cover.position.set(p.spot.x, COVER.y, p.spot.z + COVER.dz);
    }
  };

  // Pick a resident: the caller opens the real Training Camp panel for that card.
  const ray = new T.Raycaster();
  const ndc = new T.Vector2();
  const onPointer = (e) => {
    if (typeof opts.onSelect !== "function" && typeof opts.onFacility !== "function") return;
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    const hits = ray.intersectObjects([...figs.values()].map((f) => f.fig.group), true);
    // Bodies first, then labels: a label drawn over someone else's body must not steal the tap; a hidden
    // (decluttered) label never picks.
    const ordered = [...hits.filter((h) => !h.object.isSprite), ...hits.filter((h) => h.object.isSprite && h.object.visible)];
    for (const h of ordered) {
      let o = h.object;
      while (o && !o.userData?.cardId) o = o.parent;
      const r = o && residents.find((x) => x.cardId === o.userData.cardId);
      if (r) {
        opts.onSelect?.(r);
        return;
      }
    }
    // No player under the tap: the facility under it (floor point -> zone) opens its management panel.
    if (typeof opts.onFacility !== "function") return;
    const ground = ray.intersectObjects(rooms.children, false)[0];
    const at = ground && facilityAt(ground.point.x, ground.point.z);
    if (at) opts.onFacility(at);
  };
  renderer.domElement.addEventListener("pointerdown", onPointer);

  let last = null;
  let raf = 0;
  let gone = false;
  // Hidden tab / scrolled away: stop drawing (rAF already throttles hidden tabs; the observer covers a page scrolled past us).
  let inView = true;
  let io = null;
  if (typeof IntersectionObserver === "function") {
    io = new IntersectionObserver((es) => {
      const was = inView;
      inView = es.some((e) => e.isIntersecting);
      if (inView && !was && !gone && !reduced) {
        last = null;
        globalThis.cancelAnimationFrame?.(raf);
        raf = globalThis.requestAnimationFrame(tick);
      }
    });
    io.observe(host);
  }
  const onVis = () => {
    if (!doc.hidden && inView && !gone && !reduced) {
      last = null;
      globalThis.cancelAnimationFrame?.(raf);
      raf = globalThis.requestAnimationFrame(tick);
    }
  };
  doc.addEventListener?.("visibilitychange", onVis);
  const tick = (tMs) => {
    if (!reduced && !shouldRender({ hidden: !!doc.hidden, inView })) {
      raf = 0; // resumed by the observer / visibilitychange
      return;
    }
    const dt = last == null ? 1 / 60 : Math.min(0.1, (tMs - last) / 1000);
    last = tMs;
    const t = tMs / 1000;
    const wall = now();
    if (goal && (view.x !== goal.x || view.y !== goal.y || view.z !== goal.z || view.halfH !== goal.halfH)) {
      view = easeView(view, goal, dt);
      applyView();
    }
    // Labels keep the overview's on-screen size in a close-up (sprites are sized in metres), readable on a small card.
    const ls = labelScale(host.clientHeight || 360, view.halfH, viewFor("overview", aspect).halfH, LABEL_H);
    for (const f of figs.values()) {
      const { look, spot, resident } = f.entry;
      let x = spot.x;
      let z = spot.z;
      let yaw = spot.yaw || 0;
      const g = f.fig.group;
      const path = look.path && spot.path;
      if (path && !reduced) ({ x, z } = pathPoint(spot.path, t + f.phase * 3));
      if (look.slide && spot.path && !reduced) { // defensive slides: side to side, still facing forward
        const u = (Math.sin((t + f.phase) * 1.6) + 1) / 2;
        x = spot.path[0][0] + (spot.path[1][0] - spot.path[0][0]) * u;
        z = spot.path[0][1];
      }
      g.position.set(x, 0, z);
      g.rotation.set(0, yaw, 0);
      if (look.lying) { // on the mattress, head to the wall
        g.rotation.set(-Math.PI / 2, 0, 0);
        g.position.set(x, 0.62 * K, z + 1.15);
      }
      if (look.repeat && !reduced && t >= f.nextRepeat) {
        f.fig.glb?.trigger(look.repeat, look.repeat === "celebrate" ? 1.6 : undefined);
        f.nextRepeat = t + look.everyS;
        if (look.ball === "shot") f.shot = { start: t };
      }
      f.fig.glb?.step(reduced ? 0 : dt, x, z, yaw, { stance: look.stance || null });
      g.updateMatrixWorld(true);
      // Ball: a jump shot flies to the rim and drops under it; a dribble bounces off the right hand.
      if (f.ball) {
        const hand = f.fig.glb?.handWorld(v3) || v3.set(x + 0.3, 1.2 * K, z);
        if (look.ball === "dribble") {
          const top = hand.y - BALL_R;
          f.ball.position.set(hand.x, BALL_R + (top - BALL_R) * Math.abs(Math.sin((t + f.phase) * 5.5)), hand.z);
        } else if (f.shot) {
          const u = (t - f.shot.start - 0.35) / 0.9;
          if (u < 0) f.ball.position.copy(hand);
          else if (u < 1) {
            const sx = hand.x, sz = hand.z, sy = hand.y;
            f.ball.position.set(sx + (RIM.x - sx) * u, sy + (RIM.y + 0.2 - sy) * u + Math.sin(u * Math.PI) * 1.6, sz + (RIM.z - sz) * u);
          } else {
            const v = Math.min(1, (u - 1) / 0.5);
            f.ball.position.set(RIM.x - 0.3 * v, RIM.y - (RIM.y - BALL_R) * v, RIM.z);
          }
        } else f.ball.position.copy(hand);
      }
      f.label.draw(labelName(resident.name), activityLine(resident, wall, lang()), ACCENT[resident.activity] || ACCENT.idle);
      // A session that ends while the page is open: tell the page once, so it re-reads the account and calls update().
      if (resident.activity === "train" && Number.isFinite(resident.endsAt) && wall >= resident.endsAt && f.dueFor !== resident.endsAt) {
        f.dueFor = resident.endsAt;
        if (typeof opts.onDue === "function") globalThis.setTimeout(() => !gone && opts.onDue(resident), 0);
      }
      f.label.sprite.scale.set(LABEL_W * ls, LABEL_H * ls, 1);
      if (look.lying) f.label.sprite.position.set(0, 0.2, 0.9); // the group is rotated: lift the label off the pillow
      else f.label.sprite.position.set(0, PLAYER_HEIGHT_M * f.hScale + (0.55 + (f.entry.lift || 0)) * ls, 0);
    }
    // Labels: project, then hide the less important of any two that overlap.
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    const pxPerM = h / (cam.top - cam.bottom);
    const items = [];
    for (const [id, f] of figs) {
      f.label.sprite.getWorldPosition(v3);
      v3.project(cam);
      items.push({ id, x: (v3.x * 0.5 + 0.5) * w, y: (-v3.y * 0.5 + 0.5) * h, w: f.label.sprite.scale.x * pxPerM, h: f.label.sprite.scale.y * pxPerM, priority: LABEL_PRIORITY[f.entry.resident.activity] ?? 1 });
    }
    const show = visibleLabels(items);
    for (const [id, f] of figs) f.label.sprite.visible = show.has(id);
    renderer.render(scene, cam);
    if (!gone && !reduced) raf = globalThis.requestAnimationFrame(tick);
  };

  update(opts.residents || []);
  if (reduced) tick(0);
  else raf = globalThis.requestAnimationFrame(tick);
  if (reduced) globalThis.setInterval && (host.__academyTimer = globalThis.setInterval(() => tick(performance.now()), 1000)); // labels' time left still counts down

  host.dataset.academy3d = tpl ? "glb" : "capsule";

  const focus = (next) => {
    area = AREAS[next] ? next : "overview";
    goal = viewFor(area, aspect);
    if (reduced) {
      view = { ...goal };
      applyView();
      tick(performance.now());
    }
    host.dataset.academyArea = area;
    return area;
  };
  host.dataset.academyArea = area;
  // 一键巡视: overview -> every occupied area -> overview, one stop per dwell. Any tap on the view hands control back.
  let tourTimer = 0;
  const stopTour = () => {
    if (tourTimer) globalThis.clearTimeout(tourTimer);
    tourTimer = 0;
  };
  const tour = ({ dwellMs = 3200, onStep, onEnd } = {}) => {
    stopTour();
    const stops = tourStops(residents);
    let i = 0;
    const step = () => {
      if (gone) return;
      if (i >= stops.length) {
        tourTimer = 0;
        onEnd?.();
        return;
      }
      onStep?.(focus(stops[i]), i, stops.length);
      i++;
      tourTimer = globalThis.setTimeout(step, dwellMs);
    };
    step();
    return stops;
  };
  renderer.domElement.addEventListener("pointerdown", stopTour);

  return {
    update(next) {
      update(next);
      if (reduced) tick(performance.now());
    },
    focus,
    tour,
    stopTour,
    setEquipment(ids) {
      setEquipment(ids);
      if (reduced) tick(performance.now());
    },
    get equipment() {
      return [...(props?.userData.items || [])];
    },
    get area() {
      return area;
    },
    get touring() {
      return !!tourTimer;
    },
    get residents() {
      return residents;
    },
    get figures() {
      return figs;
    },
    dispose() {
      if (gone) return;
      gone = true;
      globalThis.cancelAnimationFrame?.(raf);
      if (host.__academyTimer) globalThis.clearInterval(host.__academyTimer);
      ro?.disconnect();
      io?.disconnect();
      doc.removeEventListener?.("visibilitychange", onVis);
      stopTour();
      renderer.domElement.removeEventListener("pointerdown", stopTour);
      renderer.domElement.removeEventListener("pointerdown", onPointer);
      for (const f of figs.values()) {
        f.fig.glb?.dispose();
        f.label.dispose();
      }
      figs.clear();
      scene.traverse((o) => {
        o.geometry?.dispose?.();
        if (o.material && !Array.isArray(o.material)) o.material.dispose?.();
      });
      renderer.dispose();
      renderer.domElement.remove();
      delete host.dataset.academy3d;
    },
  };
}
