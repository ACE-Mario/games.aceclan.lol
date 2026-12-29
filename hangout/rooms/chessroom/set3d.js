// The Chess Room's 3D chess sets: turned (lathe) Staunton-style pieces, a wooden board drawn on a canvas (with the
// highlights drawn into it), a chess clock and the captured-piece rows. One ChessSet per table.
//
// Board space: files a..h run along +x, ranks 1..8 along -z, so white sits on the +z side looking towards -z.

const LIGHT = "#ead7b0", DARK = "#7b4b2c";

// ---- Piece shapes ------------------------------------------------------------------------------------------------------
// Profiles are [radius, height] pairs for a board square of 1. They're turned on a lathe into the pieces.
function arc(cy, r, from, to, n, out, cx = 0) {
  for (let i = 0; i <= n; i++) {
    const a = from + (to - from) * i / n;
    out.push([Math.max(0.0005, cx + Math.cos(a) * r), cy + Math.sin(a) * r]);
  }
  return out;
}
function base(out, top = 0.16) {
  out.push([0.0005, 0], [0.37, 0], [0.38, 0.02], [0.38, 0.06], [0.355, 0.085], [0.33, 0.1], [0.34, 0.12], [0.3, top - 0.02], [0.24, top]);
  return out;
}
const PROFILES = {
  p(n) {
    const o = base([], 0.14);
    o.push([0.17, 0.22], [0.13, 0.36], [0.115, 0.46], [0.2, 0.49], [0.21, 0.52], [0.12, 0.545]);
    return arc(0.69, 0.165, -Math.PI / 2 + 0.55, Math.PI / 2, n, o);
  },
  r() {
    const o = base([], 0.16);
    o.push([0.235, 0.24], [0.225, 0.6], [0.235, 0.74], [0.29, 0.79], [0.3, 0.82], [0.27, 0.84], [0.28, 0.98], [0.3, 1.0], [0.3, 1.06], [0.21, 1.06], [0.21, 0.98], [0.0005, 0.98]);
    return o;
  },
  b(n) {
    const o = base([], 0.15);
    o.push([0.19, 0.24], [0.13, 0.5], [0.11, 0.74], [0.23, 0.77], [0.235, 0.81], [0.12, 0.84], [0.14, 0.87]);
    // the mitre: an egg shape, pointed at the top
    for (let i = 1; i <= n; i++) { const t = i / n; o.push([Math.max(0.0005, Math.sin(Math.PI * (0.12 + t * 0.88)) * 0.19 * (1 - t * 0.35)), 0.87 + t * 0.4]); }
    return arc(1.31, 0.055, -Math.PI / 2, Math.PI / 2, Math.ceil(n / 2), o);
  },
  q(n) {
    const o = base([], 0.17);
    o.push([0.21, 0.26], [0.15, 0.56], [0.12, 0.9], [0.25, 0.94], [0.26, 0.98], [0.14, 1.0], [0.16, 1.04], [0.2, 1.2], [0.27, 1.32], [0.27, 1.35], [0.2, 1.33], [0.13, 1.36]);
    return arc(1.43, 0.075, -Math.PI / 2, Math.PI / 2, Math.ceil(n / 2), o);
  },
  k() {
    const o = base([], 0.17);
    o.push([0.22, 0.27], [0.16, 0.6], [0.13, 0.98], [0.26, 1.02], [0.27, 1.06], [0.15, 1.08], [0.17, 1.12], [0.25, 1.36], [0.26, 1.42], [0.0005, 1.42]);
    return o;
  },
  n() {
    const o = base([], 0.15);
    o.push([0.25, 0.24], [0.26, 0.3], [0.0005, 0.3]);
    return o;
  },
};
const HEIGHT = { p: 0.86, n: 1.22, b: 1.37, r: 1.06, q: 1.52, k: 1.66 };

function horseHead(THREE) {
  const s = new THREE.Shape();
  // side view: +x is the way the knight looks, +y up
  s.moveTo(-0.24, 0.26);
  s.bezierCurveTo(-0.3, 0.55, -0.26, 0.8, -0.14, 1.0);         // back of the neck up to the mane
  s.quadraticCurveTo(-0.08, 1.12, 0.0, 1.17);                  // poll
  s.lineTo(0.03, 1.24); s.lineTo(0.08, 1.13);                   // ear
  s.quadraticCurveTo(0.2, 1.08, 0.3, 0.92);                    // forehead
  s.quadraticCurveTo(0.38, 0.8, 0.37, 0.74);                   // nose
  s.quadraticCurveTo(0.35, 0.66, 0.26, 0.67);                  // muzzle and chin
  s.quadraticCurveTo(0.16, 0.7, 0.08, 0.64);                   // jaw
  s.quadraticCurveTo(0.02, 0.58, 0.14, 0.44);                  // throat into the chest
  s.quadraticCurveTo(0.22, 0.33, 0.2, 0.26);
  s.lineTo(-0.24, 0.26);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -0.1);
  g.rotateY(-Math.PI / 2);                 // look along -z (towards black) by default
  g.computeVertexNormals();
  return g;
}

/** Shared geometries and materials for every set in the room (made once). */
export function pieceKit(THREE, quality) {
  const seg = quality === "low" ? 14 : 28, n = quality === "low" ? 6 : 12;
  const geo = {};
  for (const t of ["p", "r", "b", "q", "k", "n"]) {
    const pts = PROFILES[t](n).map(([r, y]) => new THREE.Vector2(r, y));
    geo[t] = new THREE.LatheGeometry(pts, seg);
  }
  geo.head = horseHead(THREE);
  geo.crenel = new THREE.BoxGeometry(0.1, 0.08, 0.13);
  geo.crossV = new THREE.BoxGeometry(0.07, 0.26, 0.07);
  geo.crossH = new THREE.BoxGeometry(0.2, 0.07, 0.07);
  geo.bead = new THREE.SphereGeometry(0.045, 8, 6);
  geo.felt = new THREE.CircleGeometry(0.36, 20);
  geo.felt.rotateX(-Math.PI / 2);
  geo.slit = new THREE.BoxGeometry(0.03, 0.17, 0.4);
  // satin painted wood (the Hangout's matte look: no clear-coat gloss)
  void quality;
  const mat = {
    w: new THREE.MeshStandardMaterial({ color: "#f1e7d0", roughness: 0.6, metalness: 0 }),
    b: new THREE.MeshStandardMaterial({ color: "#2a2523", roughness: 0.55, metalness: 0 }),
    felt: new THREE.MeshStandardMaterial({ color: "#1f4d33", roughness: 1 }),
    slit: { w: new THREE.MeshStandardMaterial({ color: "#a89878", roughness: 0.6 }), b: new THREE.MeshStandardMaterial({ color: "#0b0a0a", roughness: 0.6 }) },
  };
  return { geo, mat };
}

/** Body + crenels / cross / beads / horse head of one piece type as ONE geometry (they share a material), made once.
 *  A set was ~200 meshes; merged it's ~70, so the room's draw calls drop by about 280 with three tables up. */
function wholePiece(THREE, K, type) {
  K.whole = K.whole || {};
  if (K.whole[type]) return K.whole[type];
  const parts = [[K.geo[type], 0, 0, 0, 0]];
  if (type === "n") parts.push([K.geo.head, 0, 0.03, 0, 0]);
  if (type === "r") for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; parts.push([K.geo.crenel, Math.sin(a) * 0.255, 1.08, Math.cos(a) * 0.255, a]); }
  if (type === "k") { parts.push([K.geo.crossV, 0, 1.55, 0, 0]); parts.push([K.geo.crossH, 0, 1.58, 0, 0]); }
  if (type === "q") for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; parts.push([K.geo.bead, Math.sin(a) * 0.25, 1.37, Math.cos(a) * 0.25, 0]); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const pos = [], nor = [];
  for (const [geo, x, y, z, ry] of parts) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    g.applyMatrix4(m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, ry), one));
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return (K.whole[type] = out);
}

/** One piece as a group, standing on y = 0, for a square of size s. */
export function makePiece(THREE, K, type, color, s) {
  const g = new THREE.Group();
  const m = K.mat[color];
  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    o.castShadow = true; o.receiveShadow = true;
    g.add(o); return o;
  };
  add(wholePiece(THREE, K, type), m);
  const felt = add(K.geo.felt, K.mat.felt, 0, 0.002, 0); felt.castShadow = false;
  if (type === "b") { const sl = add(K.geo.slit, K.mat.slit[color], 0.05, 1.08, 0); sl.rotation.z = -0.55; sl.castShadow = false; }
  g.scale.setScalar(s);
  if (type === "n") g.rotation.y = color === "w" ? Math.PI / 2 : -Math.PI / 2;   // knights look side-on, so you see the horse
  g.userData = { type, color, h: HEIGHT[type] * s };
  return g;
}

// ---- Wood ----------------------------------------------------------------------------------------------------------------
function grain(ctx, x, y, w, h, base, seed, vertical) {
  ctx.fillStyle = base; ctx.fillRect(x, y, w, h);
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const lines = 14;
  for (let i = 0; i < lines; i++) {
    ctx.strokeStyle = `rgba(${rnd() < 0.5 ? "60,30,10" : "255,240,210"},${0.05 + rnd() * 0.08})`;
    ctx.lineWidth = 0.6 + rnd() * 1.8;
    ctx.beginPath();
    const off = rnd() * (vertical ? w : h);
    for (let k = 0; k <= 10; k++) {
      const t = k / 10, wob = Math.sin(t * 6 + rnd() * 2) * 2.2;
      const px = vertical ? x + off + wob : x + t * w, py = vertical ? y + t * h : y + off + wob;
      k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** A full chess table: board, pieces, clock, captured pieces, name plates. */
export class ChessSet {
  /** opts: { x, z, ry, s (square size), y (board surface height), quality, label } */
  constructor(kit, K, opts) {
    const { THREE } = kit;
    this.kit = kit; this.THREE = THREE; this.K = K;
    this.s = opts.s; this.y = opts.y;
    this.group = new THREE.Group();
    this.group.position.set(opts.x, 0, opts.z);
    this.group.rotation.y = opts.ry || 0;
    kit.add(this.group);
    this.flip = false;
    this.pieces = new Map();          // square name -> piece group
    this.anims = [];
    this.hl = { sel: null, dots: [], caps: [], last: null, check: null, arrow: null, hover: null, pre: null };

    // the board: one canvas (grain baked once, highlights drawn over it)
    const PX = opts.quality === "low" ? 512 : 1024;
    const base = document.createElement("canvas"); base.width = base.height = PX;
    const bc = base.getContext("2d"), q = PX / 8;
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) grain(bc, f * q, r * q, q, q, (r + f) % 2 ? DARK : LIGHT, r * 8 + f + 3, (r + f) % 2 === 0);
    this.base = base;
    this.cv = document.createElement("canvas"); this.cv.width = this.cv.height = PX;
    this.tex = new THREE.CanvasTexture(this.cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    const B = this.s * 8;
    this.board = new THREE.Mesh(new THREE.PlaneGeometry(B, B), new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.65, metalness: 0 }));
    this.board.rotation.x = -Math.PI / 2;
    this.board.position.y = this.y + 0.001;
    this.board.receiveShadow = true;
    this.group.add(this.board);
    // the frame round it, with the letters and numbers
    const fw = this.s * 0.55;
    const frameCv = document.createElement("canvas"); frameCv.width = 1024; frameCv.height = 1024;
    const fc = frameCv.getContext("2d");
    grain(fc, 0, 0, 1024, 1024, "#3b2414", 77, false);
    const inner = 1024 * B / (B + fw * 2), pad = (1024 - inner) / 2;
    fc.strokeStyle = "#c9a45a"; fc.lineWidth = 5; fc.strokeRect(pad - 7, pad - 7, inner + 14, inner + 14);
    fc.fillStyle = "#e7cf98"; fc.font = `600 ${pad * 0.5}px Georgia, serif`; fc.textAlign = "center"; fc.textBaseline = "middle";
    for (let i = 0; i < 8; i++) {
      const c = pad + inner * (i + 0.5) / 8;
      fc.fillText("abcdefgh"[i], c, 1024 - pad / 2);
      fc.save(); fc.translate(c, pad / 2); fc.rotate(Math.PI); fc.fillText("abcdefgh"[i], 0, 0); fc.restore();
      fc.fillText(String(8 - i), pad / 2, c);
      fc.save(); fc.translate(1024 - pad / 2, c); fc.rotate(Math.PI); fc.fillText(String(8 - i), 0, 0); fc.restore();
    }
    const frameTex = new THREE.CanvasTexture(frameCv); frameTex.colorSpace = THREE.SRGBColorSpace; frameTex.anisotropy = 4;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(B + fw * 2, 0.03, B + fw * 2),
      [kit.mat("#2a170c"), kit.mat("#2a170c"), new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.65 }), kit.mat("#2a170c"), kit.mat("#2a170c"), kit.mat("#2a170c")]);
    frame.position.y = this.y - 0.0145;
    frame.receiveShadow = true; frame.castShadow = true;
    this.group.add(frame);
    this.frameW = B + fw * 2;

    // something to click: the board, and the pieces (so clicking a piece's head picks its square, not the one behind)
    this.pieceRoot = new THREE.Group();
    kit.moving?.(this.pieceRoot);                    // pieces slide about: never baked
    this.group.add(this.pieceRoot);
    this.capRoot = new THREE.Group();
    this.group.add(this.capRoot);

    // the chess clock, on white's right
    this.clockCv = document.createElement("canvas"); this.clockCv.width = 512; this.clockCv.height = 160;
    this.clockTex = new THREE.CanvasTexture(this.clockCv); this.clockTex.colorSpace = THREE.SRGBColorSpace;
    const cg = new THREE.Group();
    const cs = Math.max(0.8, this.s / 0.1);
    cg.scale.setScalar(cs);
    cg.position.set(B / 2 + fw + 0.17 * cs, this.y - 0.03, 0);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.09), kit.mat("#3a2414", { roughness: 0.65 }));
    body.position.y = 0.06; body.castShadow = true; cg.add(body);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.085), new THREE.MeshBasicMaterial({ map: this.clockTex, toneMapped: false }));
    face.position.set(0, 0.062, 0.0455); cg.add(face);
    const face2 = face.clone(); face2.rotation.y = Math.PI; face2.position.z = -0.0455; cg.add(face2);
    this.plungers = [];
    for (const sx of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 8), kit.mat("#c9a45a", { metalness: 0.45, roughness: 0.55 }));
      p.position.set(sx * 0.08, 0.13, 0); cg.add(p); this.plungers.push(p);
    }
    this.group.add(cg);
    this.clockGroup = cg;
    this.clock = { w: null, b: null, turn: null, live: false };
    this.drawClock();
    this.position = null;
    this.redraw();
  }

  /** Board-space centre of a square. */
  at(sq) {
    let f = sq.charCodeAt(0) - 97, r = sq.charCodeAt(1) - 49;
    return { x: (f - 3.5) * this.s, z: (3.5 - r) * this.s };
  }

  /** The square under a world-space point, or null. */
  squareAt(point) {
    const p = this.group.worldToLocal(point.clone());
    const f = Math.floor(p.x / this.s + 4), r = Math.floor(4 - p.z / this.s);
    if (f < 0 || f > 7 || r < 0 || r > 7) return null;
    return "abcdefgh"[f] + (r + 1);
  }

  /** Put every piece where this position says (rows from rank 8 down, as Chess.board() gives). */
  setPosition(rows) {
    const want = new Map();
    rows.forEach(row => row.forEach(p => { if (p) want.set(p.square, p); }));
    // keep pieces that are already right; reuse the rest
    const spare = [];
    for (const [sq, g] of this.pieces) {
      const w = want.get(sq);
      if (w && w.type === g.userData.type && w.color === g.userData.color) { want.delete(sq); continue; }
      this.pieces.delete(sq); spare.push(g);
    }
    for (const [sq, p] of want) {
      let i = spare.findIndex(g => g.userData.type === p.type && g.userData.color === p.color);
      let g;
      if (i >= 0) g = spare.splice(i, 1)[0];
      else { g = makePiece(this.THREE, this.K, p.type, p.color, this.s); this.pieceRoot.add(g); }
      const a = this.at(sq);
      g.position.set(a.x, this.y, a.z); g.visible = true;
      g.userData.sq = sq;
      this.pieces.set(sq, g);
    }
    for (const g of spare) { this.pieceRoot.remove(g); }
    this.anims.length = 0;
  }

  /** Slide (or hop, for a knight) one piece from one square to another; a captured piece drops off to the side. */
  animate(from, to, opts = {}) {
    const g = this.pieces.get(from);
    if (!g) return false;
    const victim = this.pieces.get(opts.capSq || to);
    if (victim && victim !== g) { this.pieces.delete(opts.capSq || to); this.anims.push({ g: victim, kind: "fall", t: 0, dur: 0.45, y0: victim.position.y }); }
    const a = this.at(from), b = this.at(to);
    this.pieces.delete(from);
    this.pieces.set(to, g);
    g.userData.sq = to;
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    this.anims.push({ g, kind: "move", t: 0, dur: Math.min(0.55, 0.22 + dist * 0.6), a, b, hop: g.userData.type === "n" ? this.s * 1.1 : this.s * 0.25, done: opts.done });
    if (opts.rook) this.animate(opts.rook[0], opts.rook[1]);
    return true;
  }

  tick(dt) {
    const finished = [];
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const A = this.anims[i];
      if (!A) continue;
      A.t += dt;
      const k = Math.min(1, A.t / A.dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      if (A.kind === "move") {
        A.g.position.set(A.a.x + (A.b.x - A.a.x) * e, this.y + Math.sin(Math.PI * e) * A.hop, A.a.z + (A.b.z - A.a.z) * e);
      } else {
        A.g.position.y = A.y0 - k * this.s * 0.2;
        A.g.scale.setScalar(this.s * (1 - k * 0.9));
      }
      if (k >= 1) {
        this.anims.splice(i, 1);
        if (A.kind === "fall") { A.g.scale.setScalar(this.s); this.pieceRoot.remove(A.g); }
        if (A.done) finished.push(A.done);
      }
    }
    // after the loop: a done() can reset the board (setPosition empties anims), which broke the loop mid-way
    finished.forEach(fn => fn());
    return this.anims.length > 0;
  }

  /** The rows of captured pieces beside the board. lost: { w: ["p", ...], b: [...] } (pieces each side has lost). */
  setCaptured(lost) {
    while (this.capRoot.children.length) this.capRoot.remove(this.capRoot.children[0]);
    const B = this.s * 8, cs = this.s * 0.6;
    for (const c of ["w", "b"]) {
      // white's lost pieces sit on black's left of the board (the side black captured them on), and the other way round
      const row = lost[c] || [];
      row.forEach((t, i) => {
        const g = makePiece(this.THREE, this.K, t, c, cs);
        const side = c === "w" ? -1 : 1;
        const col = Math.floor(i / 8), k = i % 8;
        g.position.set(side * (B / 2 + this.s * 0.9 + col * cs * 0.8), this.y - 0.03, (c === "w" ? -1 : 1) * (B / 2 - this.s * 0.5 - k * cs * 0.78));
        this.capRoot.add(g);
      });
    }
  }

  /** Highlights: { sel, dots: [squares], caps: [squares], last: [from, to], check: square, arrow: [from, to], hover, pre: [from, to] (a queued premove) } */
  highlight(h) { Object.assign(this.hl, h); this.redraw(); }

  redraw() {
    const c = this.cv.getContext("2d"), W = this.cv.width, q = W / 8;
    c.drawImage(this.base, 0, 0);
    const box = (sq, fill) => { const [x, y] = this.px(sq, q); c.fillStyle = fill; c.fillRect(x, y, q, q); };
    const h = this.hl;
    if (h.last) { box(h.last[0], "rgba(255,214,102,.38)"); box(h.last[1], "rgba(255,214,102,.5)"); }
    if (h.check) {
      const [x, y] = this.px(h.check, q);
      const g = c.createRadialGradient(x + q / 2, y + q / 2, q * 0.05, x + q / 2, y + q / 2, q * 0.7);
      g.addColorStop(0, "rgba(255,40,60,.95)"); g.addColorStop(1, "rgba(255,40,60,0)");
      c.fillStyle = g; c.fillRect(x - q * 0.2, y - q * 0.2, q * 1.4, q * 1.4);
    }
    // a queued premove: both squares in a muted violet (no glow), so it reads apart from the last move and selection
    if (h.pre) { box(h.pre[0], "rgba(120,96,170,.5)"); box(h.pre[1], "rgba(120,96,170,.62)"); }
    if (h.sel) box(h.sel, "rgba(98,182,255,.55)");
    if (h.hover && h.hover !== h.sel) box(h.hover, "rgba(255,255,255,.16)");
    for (const sq of h.dots || []) {
      const [x, y] = this.px(sq, q);
      c.fillStyle = "rgba(20,30,40,.38)"; c.beginPath(); c.arc(x + q / 2, y + q / 2, q * 0.16, 0, Math.PI * 2); c.fill();
    }
    for (const sq of h.caps || []) {
      const [x, y] = this.px(sq, q);
      c.strokeStyle = "rgba(20,30,40,.45)"; c.lineWidth = q * 0.09; c.beginPath(); c.arc(x + q / 2, y + q / 2, q * 0.43, 0, Math.PI * 2); c.stroke();
    }
    if (h.arrow) {
      const [ax, ay] = this.px(h.arrow[0], q), [bx, by] = this.px(h.arrow[1], q);
      const x1 = ax + q / 2, y1 = ay + q / 2, x2 = bx + q / 2, y2 = by + q / 2, ang = Math.atan2(y2 - y1, x2 - x1);
      c.strokeStyle = "rgba(80,200,120,.82)"; c.fillStyle = "rgba(80,200,120,.82)"; c.lineWidth = q * 0.17; c.lineCap = "round";
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2 - Math.cos(ang) * q * 0.35, y2 - Math.sin(ang) * q * 0.35); c.stroke();
      c.beginPath(); c.moveTo(x2, y2);
      c.lineTo(x2 - Math.cos(ang - 0.5) * q * 0.45, y2 - Math.sin(ang - 0.5) * q * 0.45);
      c.lineTo(x2 - Math.cos(ang + 0.5) * q * 0.45, y2 - Math.sin(ang + 0.5) * q * 0.45); c.fill();
    }
    this.tex.needsUpdate = true;
  }

  px(sq, q) {
    const f = sq.charCodeAt(0) - 97, r = sq.charCodeAt(1) - 49;
    return [f * q, (7 - r) * q];
  }

  /** The clock: { w, b } milliseconds left (null: no clock), turn "w"/"b", live (running). */
  setClock(clk) { this.clock = clk; }
  drawClock() {
    const c = this.clockCv.getContext("2d"), W = 512, H = 160, k = this.clock;
    c.fillStyle = "#0b0d10"; c.fillRect(0, 0, W, H);
    const fmt = ms => {
      if (ms == null) return "--:--";
      ms = Math.max(0, ms);
      const s = ms / 1000;
      if (s < 10) return s.toFixed(1);
      const m = Math.floor(s / 60), ss = Math.floor(s % 60);
      return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
    };
    c.textAlign = "center"; c.textBaseline = "middle"; c.font = "700 64px 'Courier New', monospace";
    // seen from white's side: white's time on the left
    for (const [i, side] of [[0, "w"], [1, "b"]]) {
      const on = k.live && k.turn === side, low = k[side] != null && k[side] < 20000;
      c.fillStyle = on ? (low ? "#3a0d12" : "#123020") : "#14171c";
      c.fillRect(8 + i * 252, 8, 244, H - 16);
      c.fillStyle = on ? (low ? "#ff6b7a" : "#7dffb0") : "#7d8794";
      c.fillText(fmt(k[side]), 130 + i * 252, H / 2 + 10);
      c.font = "700 20px Rajdhani, sans-serif"; c.fillStyle = "#5c6672"; c.fillText(side === "w" ? "WHITE" : "BLACK", 130 + i * 252, 30);
      c.font = "700 64px 'Courier New', monospace";
    }
    this.clockTex.needsUpdate = true;
    // the plunger of the side that's thinking is up
    if (this.plungers) {
      this.plungers[0].position.y = k.turn === "w" && k.live ? 0.135 : 0.122;
      this.plungers[1].position.y = k.turn === "b" && k.live ? 0.135 : 0.122;
    }
  }

  dispose() { this.tex.dispose(); this.clockTex.dispose(); }
}
