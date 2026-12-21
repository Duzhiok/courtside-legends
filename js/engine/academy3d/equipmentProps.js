/**
 * Academy D1: draw the training equipment the player has bought, so the base shows it (the equipment itself lives in
 * js/data/trainingEquipment.js; this file only reads the owned ids, it decides nothing about slots or time).
 * One station per item, placed on floor that is empty in buildRooms (academyScene.js) AND clear of every spot a resident
 * stands or walks (SPOTS in academyActivities.js; tests/academyEquipmentProps.test.js pins both):
 *   bay1 / bay2  an extra training bay: a mat, a ball rack, loose balls   (the two bays go to different corners)
 *   pace1        the film room: a desk with a lit screen
 *   pace2        the recovery suite: a padded table and foam rollers
 * Nothing is drawn for an id the account does not own, and an unknown id draws nothing (same rule as equipmentEffect).
 */

const SPOTS = {
  bay1: { x: 1.4, z: -2.9 },
  bay2: { x: 1.1, z: 3.5 },
  pace1: { x: 7.0, z: -3.0 },
  pace2: { x: -5.6, z: 3.8 },
};

/** `kit` = { box, K }: the scene's own box helper and figure scale, so the props match the furniture around them. */
const BUILDERS = {
  bay(T, { box, K }, { x, z }) {
    const g = new T.Group();
    g.add(box(T, 1.8, 0.03, 1.8, 0x1e3a8a, x, 0.015, z)); // the bay's mat
    g.add(box(T, 1.0, 0.5 * K, 0.3, 0x30343a, x, 0.25 * K, z - 0.6)); // ball rack
    for (const dx of [-0.3, 0, 0.3]) {
      const ball = new T.Mesh(new T.SphereGeometry(0.14 * K, 12, 8), new T.MeshStandardMaterial({ color: 0xea7a1f }));
      ball.position.set(x + dx, 0.5 * K + 0.14 * K, z - 0.6);
      g.add(ball);
    }
    return g;
  },
  film(T, { box, K }, { x, z }) {
    const g = new T.Group();
    g.add(box(T, 1.7, 0.5 * K, 0.8, 0x475569, x, 0.25 * K, z)); // desk
    g.add(box(T, 1.4, 0.85 * K, 0.06, 0x0f172a, x, 0.5 * K + 0.43 * K, z - 0.25)); // screen frame
    g.add(box(T, 1.28, 0.72 * K, 0.07, 0x38bdf8, x, 0.5 * K + 0.43 * K, z - 0.24)); // the lit screen
    return g;
  },
  recovery(T, { box, K }, { x, z }) {
    const g = new T.Group();
    g.add(box(T, 2.1, 0.4 * K, 0.9, 0xf8fafc, x, 0.2 * K, z)); // padded table
    g.add(box(T, 0.8, 0.05 * K, 0.95, 0x2f9e6f, x + 0.5, 0.43 * K, z)); // towel
    for (const dz of [-0.2, 0.2]) { // two foam rollers standing beside the table, in the table's own footprint depth
      const roller = new T.Mesh(new T.CylinderGeometry(0.14 * K, 0.14 * K, 0.5, 12), new T.MeshStandardMaterial({ color: 0x6366f1 }));
      roller.rotation.x = Math.PI / 2;
      roller.position.set(x + 1.4, 0.14 * K, z + dz);
      g.add(roller);
    }
    return g;
  },
};

const STATION = { bay1: "bay", bay2: "bay", pace1: "film", pace2: "recovery" };

/** A Group with one station per owned, known item. `group.userData.items` lists what was drawn (tests and QA read it). */
export function buildEquipmentProps(T, owned, kit) {
  const group = new T.Group();
  const drawn = [];
  for (const id of owned || []) {
    const kind = STATION[id];
    if (!kind || drawn.includes(id)) continue;
    group.add(BUILDERS[kind](T, kit, SPOTS[id]));
    drawn.push(id);
  }
  group.userData.items = drawn;
  return group;
}

/** The stations' floor positions, for the tap zones to be pinned against (tests/academyEquipmentRooms.test.js). */
export { SPOTS as STATION_SPOTS };
