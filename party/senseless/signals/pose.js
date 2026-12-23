// ACE Senseless hand signals: the hands, and posing the Kenney characters' arms, head and legs for a signal.
//
// The Hangout characters have one bone per arm and no hands, so every avatar gets a pair of cartoon hands (palm, four
// two-part fingers and a thumb, with a dark outline so the shape reads from across a room) fixed to the end of each
// arm with a wrist we can bend. A signal's pose says, in the torso's own space, where each arm points, which way its
// palm faces, where the fingers point and how curled each finger is. Poses are blended onto whatever the animation
// mixer did this frame, so a signal eases in over a walk and eases back out.
//
// Torso space: +x is the character's LEFT, +y up, +z forward (the way the face looks).

let T = null;                 // three.js, set by setThree()
export function setThree(three) { T = three; }

// Bone-local frame of a right arm (measured from the models): the arm runs along -X from the shoulder, 0.284 long
// (before the model's scale), its inner side (palm side when hanging) is -Y and the thumb side is +Z. The left arm is
// the mirror image (+X).
const ARM_LEN = 0.284;
const HAND_SCALE = 1.45;          // cartoon-big, so a count of fingers reads from across a room
const AXIS = { R: [-1, 0, 0], L: [1, 0, 0] };
const PALM = [0, -1, 0];

// Finger order everywhere: thumb, index, middle, ring, pinky. 0 = straight, 1 = fully curled.
export const HANDS = {
  relaxed: [0.25, 0.22, 0.28, 0.34, 0.4],
  open: [0, 0, 0, 0, 0],
  flat: [0.1, 0, 0, 0, 0],
  fist: [0.85, 1, 1, 1, 1],
  point: [0.85, 0, 1, 1, 1],
  thumb: [0, 1, 1, 1, 1],
  beckon: [0.6, 0, 1, 1, 1],
  one: [0.9, 0, 1, 1, 1],
  two: [0.9, 0, 0, 1, 1],
  three: [0.9, 0, 0, 0, 1],
  four: [0.9, 0, 0, 0, 0],
  five: [0, 0, 0, 0, 0],
  claw: [0.4, 0.55, 0.55, 0.55, 0.55],
  snap: [0.2, 0.9, 0.15, 1, 1],
};
export const COUNT = [null, "one", "two", "three", "four", "five"];

// ---- maths helpers ------------------------------------------------------------------------------------------------------
const v3 = (a) => new T.Vector3(a[0], a[1], a[2]);
/** A direction for an arm on side "R" or "L": az degrees (0 forward, +90 out to that arm's own side, -90 across the
 *  body), el degrees up. Returned in torso space. */
export function dir(side, az, el) {
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  const sx = side === "R" ? -1 : 1;
  return [sx * Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}
/** Named palm/finger directions for a side, in torso space. */
export function named(side, n) {
  const sx = side === "R" ? -1 : 1;
  switch (n) {
    case "up": return [0, 1, 0];
    case "down": return [0, -1, 0];
    case "fwd": return [0, 0, 1];
    case "back": return [0, 0, -1];
    case "in": return [-sx, 0, 0];      // toward the body's middle
    case "out": return [sx, 0, 0];      // away from the body
    default: return null;
  }
}
export function resolve(side, d) {
  if (d == null) return null;
  if (typeof d === "string") return named(side, d);
  if (d.length === 2) return dir(side, d[0], d[1]);
  return d;
}

const _m1 = () => new T.Matrix4(), _m = [];
function basis(a, n) {
  const A = a.clone().normalize();
  let N = n.clone().addScaledVector(A, -n.dot(A));
  if (N.lengthSq() < 1e-6) { N = Math.abs(A.y) < 0.9 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0); N.addScaledVector(A, -N.dot(A)); }
  N.normalize();
  const B = new T.Vector3().crossVectors(A, N);
  return new T.Matrix4().makeBasis(A, N, B);
}
const localBasis = {};
/** The rotation that turns the arm's bone-local axis into `d` and its palm side into `p` (both torso space). */
export function armQuat(side, d, p) {
  if (!localBasis[side]) localBasis[side] = basis(v3(AXIS[side]), v3(PALM)).invert();
  const M = basis(v3(d), v3(p || [0, -1, 0])).multiply(localBasis[side]);
  return new T.Quaternion().setFromRotationMatrix(M);
}

// ---- hands ----------------------------------------------------------------------------------------------------------------
const matCache = new Map();
function skinMat(hex) {
  if (!matCache.has(hex)) {
    const c = new T.Color(hex);
    matCache.set(hex, new T.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.03, flatShading: true, emissive: c, emissiveIntensity: 0.1 }));
  }
  return matCache.get(hex);
}
let outlineMat = null;
function outline() {
  if (!outlineMat) outlineMat = new T.MeshBasicMaterial({ color: "#14121c", side: T.BackSide });
  return outlineMat;
}
const geoCache = {};
function rbox(w, h, d, key) {
  // a box with its corners knocked off (a cheap rounded look that keeps the chunky low-poly style)
  if (geoCache[key]) return geoCache[key];
  const g = new T.BoxGeometry(w, h, d, 2, 2, 2);
  const p = g.attributes.position, hw = w / 2, hh = h / 2, hd = d / 2, k = Math.min(w, h, d) * 0.28;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ex = Math.abs(Math.abs(x) - hw) < 1e-6, ey = Math.abs(Math.abs(y) - hh) < 1e-6, ez = Math.abs(Math.abs(z) - hd) < 1e-6;
    if (ex + ey + ez >= 2) {
      if (ex) x -= Math.sign(x) * k * 0.5; if (ey) y -= Math.sign(y) * k * 0.5; if (ez) z -= Math.sign(z) * k * 0.5;
    }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return (geoCache[key] = g);
}
function part(geo, m, x, y, z, parent) {
  const o = new T.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  const line = new T.Mesh(geo, outline());
  line.scale.setScalar(1.12);
  line.userData.outline = true;
  o.add(line);
  parent.add(o);
  return o;
}

/** Build a cartoon right hand (mirror it for the left) in the arm's bone-local frame: wrist at the origin, fingers
 *  along -X, palm facing -Y, thumb on +Z. Returns { root, wrist, fingers: [[base, tip] x5], tip }. */
export function buildHand(skin) {
  const m = skinMat(skin || "#f1c27d");
  const root = new T.Group(); root.name = "sig-hand";
  const wrist = new T.Group(); root.add(wrist);
  part(rbox(0.1, 0.07, 0.135, "palm"), m, -0.055, 0, 0, wrist);
  const fingers = [];
  const F = [ // z across the hand (index nearest the thumb), length of the two parts
    { z: 0.046, a: 0.05, b: 0.04 }, { z: 0.015, a: 0.054, b: 0.044 }, { z: -0.016, a: 0.05, b: 0.04 }, { z: -0.046, a: 0.04, b: 0.034 },
  ];
  // thumb: from the side of the palm, pointing out along +Z and a little toward the fingers
  const tb = new T.Group(); tb.position.set(-0.03, -0.006, 0.06); wrist.add(tb);
  tb.userData.base = new T.Euler(0, 0.55, 0);
  part(rbox(0.038, 0.038, 0.05, "th1"), m, 0, 0, 0.024, tb);
  const tt = new T.Group(); tt.position.set(0, 0, 0.048); tb.add(tt);
  part(rbox(0.035, 0.035, 0.04, "th2"), m, 0, 0, 0.018, tt);
  fingers.push([tb, tt]);
  F.forEach((f, i) => {
    const base = new T.Group(); base.position.set(-0.1, 0, f.z); wrist.add(base);
    base.userData.base = new T.Euler(0, 0, 0);
    part(rbox(f.a, 0.036, 0.031, "f1" + i), m, -f.a / 2, 0, 0, base);
    const tip = new T.Group(); tip.position.set(-f.a, 0, 0); base.add(tip);
    part(rbox(f.b, 0.034, 0.029, "f2" + i), m, -f.b / 2, 0, 0, tip);
    const end = new T.Object3D(); end.position.set(-f.b, 0, 0); tip.add(end);
    if (i === 0) root.userData.tipObj = end;
    fingers.push([base, tip]);
  });
  root.userData.fingers = fingers;
  root.userData.wrist = wrist;
  root.userData.curl = HANDS.relaxed.slice();
  root.userData.spread = 0;
  return root;
}

/** Bend the fingers: curl = 5 numbers 0..1, spread 0..1 fans the fingers apart. */
export function setFingers(hand, curl, spread = 0) {
  const fs = hand.userData.fingers;
  // thumb: curling folds it across the palm
  const [tb, tt] = fs[0], c0 = curl[0];
  tb.rotation.set(c0 * 0.95, 0.55 - c0 * 1.2, 0);
  tt.rotation.set(c0 * 0.5, -c0 * 1.0, 0);
  for (let i = 1; i < 5; i++) {
    const [b, t] = fs[i], c = curl[i];
    const fan = (2.5 - i) * 0.12 * spread;      // index leans toward the thumb, pinky away
    b.rotation.set(0, fan, c * 1.45);
    t.rotation.set(0, 0, c * 1.55);
  }
}

// ---- attaching hands to avatars -------------------------------------------------------------------------------------------
/** Make sure this rig has hands on both arms (models swap when a look loads, so check every frame; it's cheap). */
export function ensureHands(rig, skin) {
  const out = {};
  for (const side of ["R", "L"]) {
    const bone = rig.bones?.[side === "R" ? "arm-right" : "arm-left"];
    if (!bone) return null;
    let h = bone.children.find(c => c.name === "sig-hand");
    if (!h) {
      h = buildHand(skin);
      h.position.set(side === "R" ? -ARM_LEN + 0.012 : ARM_LEN - 0.012, -0.004, 0.012);
      h.scale.setScalar(HAND_SCALE);
      if (side === "L") h.scale.x = -HAND_SCALE;
      bone.add(h);
      setFingers(h, HANDS.relaxed, 0);
      h.userData.skin = skin || "#f1c27d";
      h.userData.show = 0; h.visible = false;
    }
    // the character's look can arrive (or change) after the hands were made: keep them the same skin as the face
    if (skin && h.userData.skin !== skin) {
      const m = skinMat(skin);
      h.traverse(o => { if (o.isMesh && !o.userData.outline && o.material !== m) o.material = m; });
      h.userData.skin = skin;
    }
    out[side] = h;
  }
  return out;
}

// ---- blending a pose onto a rig -------------------------------------------------------------------------------------------
const _q = () => new T.Quaternion();
const lerpArr = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);

/**
 * Apply one frame of a signal pose to a rig. `pose` is what a gesture's pose(t) returned:
 *  { R: { d, p, fd, fp, f, s }, L: {...}, head: { pitch, yaw, roll }, torso: { pitch, yaw, roll }, legR: { lift } }
 * and `w` (0..1) is how much of it to show. Arms given as d (arm direction), p (palm side), fd/fp (where the fingers
 * point and the palm faces; default: same as the arm), f (finger curls), s (spread).
 */
export function applyPose(rig, hands, pose, w) {
  const B = rig.bones;
  for (const side of ["R", "L"]) {
    const hand = hands[side];
    const arm = B[side === "R" ? "arm-right" : "arm-left"];
    const P = pose && pose[side];
    const ud = hand.userData;
    // fingers ease toward their target even after the pose ends (so a fist opens back to relaxed, not snaps)
    const want = P && P.f ? lerpArr(HANDS.relaxed, P.f, w) : HANDS.relaxed;
    ud.curl = lerpArr(ud.curl, want, 0.35);
    ud.spread += (((P && P.s) || 0) * w - ud.spread) * 0.35;
    setFingers(hand, ud.curl, ud.spread);
    // hands only come out to sign (between signs the character's own arm ends are left alone): pop in, shrink away
    const on = P && P.d && w > 0.001 ? 1 : 0;
    ud.show = (ud.show || 0) + (on - (ud.show || 0)) * (on ? 0.45 : 0.18);
    if (ud.show < 0.02) ud.show = 0;
    hand.visible = ud.show > 0;
    const k = HAND_SCALE * (0.35 + 0.65 * ud.show);
    hand.scale.set(side === "L" ? -k : k, k, k);
    const wrist = ud.wrist;
    if (!P || w <= 0.001 || !P.d) { wrist.quaternion.slerp(_q(), 0.3); continue; }
    const d = resolve(side, P.d), p = resolve(side, P.p) || [0, -1, 0];
    const target = armQuat(side, d, p);
    arm.quaternion.slerp(target, w);
    // the wrist: turn the hand from where the arm now points to where the fingers should point
    if (P.fd) {
      const handQ = armQuat(side, resolve(side, P.fd), resolve(side, P.fp) || p);
      const local = arm.quaternion.clone().invert().multiply(handQ);
      if (side === "L") { local.y = -local.y; local.z = -local.z; }   // the left hand is a mirror image (scale.x -1)
      wrist.quaternion.slerp(local, Math.min(1, w * 1.1));
    } else wrist.quaternion.slerp(_q(), 0.3);
  }
  if (!pose || w <= 0.001) return;
  const turn = (bone, x, y, z) => {
    if (!bone || (!x && !y && !z)) return;
    bone.quaternion.multiply(new T.Quaternion().setFromEuler(new T.Euler(x * w, y * w, z * w)));
  };
  if (pose.head) turn(B.head, pose.head.pitch || 0, pose.head.yaw || 0, pose.head.roll || 0);
  if (pose.torso) turn(B.torso, pose.torso.pitch || 0, pose.torso.yaw || 0, pose.torso.roll || 0);
  if (pose.legR) turn(B["leg-right"], -(pose.legR.lift || 0), 0, 0);
  if (pose.lift && rig.group) rig.group.userData.sigLift = pose.lift * w;
}

/** Where a point in the world is, as an arm direction in this rig's torso space (for pointing at things). */
export function aimDir(rig, side, worldPoint) {
  const torso = rig.bones.torso, arm = rig.bones[side === "R" ? "arm-right" : "arm-left"];
  const from = new T.Vector3(); arm.getWorldPosition(from);
  const to = v3(worldPoint).sub(from);
  const q = new T.Quaternion(); torso.getWorldQuaternion(q);
  to.applyQuaternion(q.invert()).normalize();
  return [to.x, to.y, to.z];
}

/** The index fingertip of a hand, in world space (for air drawing trails). */
export function tipWorld(hand, out) {
  return hand.userData.tipObj.getWorldPosition(out || new T.Vector3());
}
