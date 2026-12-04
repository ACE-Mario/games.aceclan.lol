// The Cinema: at the far end of the Hallway. A big screen everyone in the room watches together (hangout/screen.js):
// videos from the cinema folder on the clan PC, YouTube links (website only) and the OBS live stream, kept in sync
// by the hangout server. Rows of velvet seats (E to sit), curtains, a projector beam, and the lights go down when
// something's playing. The bar at the bottom has play/pause, skipping around, the queue, volume and Focus mode
// (the video full screen and flat, still in sync).
import { SharedScreen } from "../screen.js?v=20261204h";

export default {
  id: "cinema",
  name: "Cinema",
  build(kit) {
    const { THREE } = kit;
    const W = 24, D = 30, H = 11;
    const north = -D / 2, south = D / 2;
    const back = kit.engine.hasArea("hallway") ? "hallway" : "lounge";
    kit.sky("#050409");
    if (kit.music) kit.music("off");                  // the film is the sound here (background music, once the Hangout has it)

    // ---- Shell ----
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: carpet(THREE), roughness: 1 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: panels(THREE), roughness: 0.95 }), ceiling: "#07050c", trim: "#5c1020" });
    // Stars in the ceiling
    const g = new THREE.BufferGeometry(), pts = [];
    for (let i = 0; i < (kit.mobile ? 120 : 260); i++) pts.push((((i * 7919) % 1000) / 1000 - 0.5) * (W - 1), H - 0.05, (((i * 104729) % 1000) / 1000 - 0.5) * (D - 1));
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    kit.add(new THREE.Points(g, new THREE.PointsMaterial({ color: "#fff6d5", size: 0.06, sizeAttenuation: true })));

    // ---- Light (dims while something plays) ----
    const hemi = kit.light({ type: "hemi", color: "#ffd9e0", ground: "#1a0a12", intensity: 1.0 });
    const amb = kit.light({ type: "ambient", color: "#ffffff", intensity: 0.2 });
    const house = kit.light({ type: "point", color: "#ffb07a", intensity: 9, distance: 22, x: 0, y: H - 2, z: 4, important: true });
    const spill = kit.light({ type: "point", color: "#8899ff", intensity: 0, distance: 26, decay: 1.2, x: 0, y: 5, z: north + 4, important: true });
    for (const side of [-1, 1]) for (let z = north + 6; z < south - 2; z += 5) {
      kit.box({ x: side * (W / 2 - 0.08), z, y: 3.2, w: 0.14, d: 0.5, h: 0.9, material: kit.glow("#ff9a76", 0.9), shadow: false });
      kit.box({ x: side * (W / 2 - 0.06), z, y: 3.0, w: 0.16, d: 0.7, h: 0.12, color: "#c89b3c", matOpts: { metalness: 0.7, roughness: 0.3 } });
    }
    // Aisle lights on the floor
    for (const x of [-7.2, 0, 7.2]) for (let z = north + 9; z < south - 2; z += 1.6) kit.box({ x: x + (x === 0 ? 0.62 : 0), z, w: 0.1, d: 0.1, h: 0.03, material: kit.glow("#ffd43b", 1.2), shadow: false });

    // ---- Screen, stage and curtains ----
    const SW = 14, SH = SW * 9 / 16, SY = 1.3 + SH / 2, SZ = north + 0.6;
    kit.box({ x: 0, z: north + 0.35, y: SY - SH / 2 - 0.35, w: SW + 0.8, d: 0.3, h: SH + 0.7, color: "#050407" });       // black border
    kit.box({ x: 0, z: north + 1.6, w: W - 0.4, d: 2.6, h: 0.5, color: "#1a0d12", solid: true });                       // stage
    kit.box({ x: 0, z: north + 2.9, y: 0.5, w: W - 0.4, d: 0.06, h: 0.04, material: kit.glow("#ff4655", 1.3), shadow: false });
    // Gold proscenium arch
    const gold = kit.mat("#c89b3c", { metalness: 0.75, roughness: 0.3 });
    kit.box({ x: 0, z: north + 0.5, y: SY + SH / 2 + 0.6, w: SW + 5, d: 0.6, h: 0.7, material: gold });
    for (const s of [-1, 1]) kit.box({ x: s * (SW / 2 + 2.2), z: north + 0.5, y: 0, w: 0.6, d: 0.6, h: SY + SH / 2 + 1.3, material: gold, solid: true });
    // Curtains: folds of velvet each side and a valance on top
    const velvet = kit.mat("#7a0f22", { roughness: 0.95, flat: false });
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      kit.cyl({ x: s * (SW / 2 + 0.6 + i * 0.28), z: north + 0.9 + (i % 2) * 0.08, r: 0.2, h: SY + SH / 2 + 1.0, sides: 8, material: velvet });
    }
    for (let i = 0; i < 16; i++) kit.cyl({ x: -SW / 2 - 1.2 + i * ((SW + 2.4) / 15), z: north + 0.95, y: SY + SH / 2 - 0.25, r: 0.24, h: 1.0, sides: 8, material: velvet });
    kit.block({ x: 0, z: north + 1, w: W, d: 1.6 });

    const lights = (dim, col) => {
      if (hemi) hemi.intensity = 1.0 - dim * 0.7;
      if (amb) amb.intensity = 0.2 - dim * 0.12;
      if (house) house.intensity = 9 * (1 - dim);
      if (spill) {
        spill.intensity = dim * 14;
        if (col) spill.color.setRGB(0.35 + col[0] * 0.65, 0.35 + col[1] * 0.65, 0.35 + col[2] * 0.65);
      }
      beamMat.opacity = 0.05 * dim;
    };
    const screen = new SharedScreen(kit, { w: SW, h: SH, x: 0, y: SY, z: SZ, onLights: lights });

    // ---- Seats: two blocks of rows with aisles (E to sit) ----
    const seatMat = kit.mat("#a01830", { roughness: 0.9 }), frame = kit.mat("#2a1218"), arm = kit.mat("#1a0b10");
    const rows = 8, perSide = 6, sp = 0.95;
    for (let r = 0; r < rows; r++) {
      const z = north + 9 + r * 1.75;
      for (const side of [-1, 1]) {
        const x0 = side * 1.4, x1 = side * (1.4 + (perSide - 1) * sp);
        for (let i = 0; i < perSide; i++) seat(kit, side * (1.4 + i * sp), z, seatMat, frame, arm, screen);
        const cx = (x0 + x1) / 2, len = Math.abs(x1 - x0) + sp;
        kit.block({ x: cx, z: z + 0.42, w: len, d: 0.24, h: 1.05 });                                  // the backs of the row
        kit.box({ x: side * (1.4 + perSide * sp - 0.45), z, w: 0.12, d: 0.9, h: 0.65, material: arm });  // row end
      }
    }

    // ---- Projector booth at the back, with a beam to the screen ----
    kit.box({ x: 0, z: south - 0.6, y: 6.4, w: 4, d: 1.2, h: 2.4, color: "#140a10" });
    kit.box({ x: 0, z: south - 1.22, y: 7.2, w: 1.2, d: 0.05, h: 0.7, material: kit.glow("#fff3bf", 1.2), shadow: false });
    const from = new THREE.Vector3(0, SY, SZ + 0.05), to = new THREE.Vector3(0, 7.55, south - 1.25);
    const beamLen = from.distanceTo(to);
    const beamMat = new THREE.MeshBasicMaterial({ color: "#d8e4ff", transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const beamGeo = new THREE.ConeGeometry(SW / 2 * Math.SQRT2, beamLen, 4, 1, true, Math.PI / 4);
    beamGeo.scale(1, 1, 9 / 16);                          // the screen's shape at the wide end
    const beam = new THREE.Mesh(beamGeo, beamMat);        // the point (top of the cone) at the projector
    beam.position.copy(from).add(to).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    kit.add(beam);

    // ---- Door, ticket stand and snacks ----
    kit.door({ to: back, id: "cinema.main", x: 0, z: south, facing: Math.PI, color: "#ff4655", label: back === "hallway" ? "Hallway" : "Lounge" });
    kit.spawn({ x: 0, z: south - 3, facing: Math.PI });
    // "Choose" stand by the entrance
    const sx = -5.5, sz = south - 3.2;
    kit.box({ x: sx, z: sz, w: 1.6, d: 0.8, h: 1.1, color: "#2a1218", solid: true });
    kit.box({ x: sx, z: sz, y: 1.1, w: 1.7, d: 0.9, h: 0.06, material: gold });
    kit.canvas({ w: 1.5, h: 0.95, x: sx, y: 1.75, z: sz + 0.1, ry: 0, px: 360, fps: 1, draw(ctx, w, h) {
      ctx.fillStyle = "#120a10"; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#ffd43b"; ctx.font = "700 46px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.fillText("WHAT'S ON", w / 2, 56);
      const sc = (kit.state()?.screens || {}).cinema, q = sc?.queue || [];
      ctx.font = "600 24px system-ui"; ctx.fillStyle = "#fff";
      ctx.fillText(q[0] ? q[0].title.slice(0, 26) : "Nothing yet", w / 2, 108);
      ctx.fillStyle = "#c4b5fd"; ctx.font = "600 20px system-ui";
      ctx.fillText(q[1] ? "Next: " + q[1].title.slice(0, 24) : "Press E to choose", w / 2, 150);
      ctx.fillText(q.length > 2 ? `+${q.length - 2} more in the queue` : "", w / 2, 186);
    } });
    kit.use({ x: sx, z: sz + 1.0, r: 1.5, label: "Choose what's on", onUse: () => screen.openPicker() });
    kit.neon({ text: "NOW SHOWING", color: "#ff4655", x: 0, y: 4.2, z: south - 0.25, ry: Math.PI, w: 4.6, h: 0.7, size: 130, light: false });
    // Popcorn
    const px = 5.5, pz = south - 3.2;
    kit.box({ x: px, z: pz, w: 1.6, d: 0.8, h: 1.1, color: "#7a0f22", solid: true });
    kit.box({ x: px, z: pz, y: 1.1, w: 1.0, d: 0.7, h: 1.0, material: new THREE.MeshStandardMaterial({ color: "#fff6d5", transparent: true, opacity: 0.35, roughness: 0.1 }) });
    for (let i = 0; i < 30; i++) kit.ball({ x: px - 0.4 + (i % 6) * 0.16, z: pz - 0.2 + Math.floor(i / 6) % 3 * 0.15, y: 1.16 + Math.floor(i / 18) * 0.1, r: 0.06, detail: 0, color: "#ffe066" });
    kit.box({ x: px, z: pz, y: 2.1, w: 1.1, d: 0.75, h: 0.12, color: "#ff4655" });
    kit.text({ text: "POPCORN", w: 1.5, h: 0.4, x: px, y: 2.5, z: pz + 0.05, size: 80, color: "#fff", glow: "#ffd43b" });
    kit.use({ x: px, z: pz + 1.0, r: 1.4, label: "Grab popcorn", onUse: () => { kit.emote("cheer"); kit.toast("🍿 Popcorn's on the house."); } });
  },
};

function seat(kit, x, z, seatMat, frame, arm, screen) {
  const { THREE } = kit;
  const g = new THREE.Group();
  const add = (w, h, d, px, py, pz, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(px, py, pz); o.castShadow = !kit.mobile; o.receiveShadow = true; g.add(o); };
  add(0.7, 0.34, 0.62, 0, 0.17, 0, frame);
  add(0.66, 0.14, 0.6, 0, 0.4, -0.02, seatMat);
  add(0.7, 0.78, 0.16, 0, 0.72, 0.36, seatMat);
  add(0.08, 0.22, 0.6, -0.39, 0.55, 0, arm);
  add(0.08, 0.22, 0.6, 0.39, 0.55, 0, arm);
  g.position.set(x, 0, z);
  g.rotation.y = 0;            // backs to the south, facing the screen
  kit.add(g);
  kit.use({ x, z: z - 0.15, r: 0.55, label: "Sit down", onUse: () => {
    kit.teleport({ x, z: z - 0.05, facing: Math.PI });
    setTimeout(() => kit.emote("sit"), 30);
    void screen;
  } });
}

function carpet(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#2a0d18"; g.fillRect(0, 0, 256, 256);
  const cols = ["#5c1a2e", "#3b2a6b", "#c89b3c"];
  for (let i = 0; i < 60; i++) {
    g.fillStyle = cols[i % 3]; g.globalAlpha = 0.55;
    const x = (i * 97) % 256, y = (i * 61) % 256;
    g.beginPath(); g.arc(x, y, 4 + (i % 4) * 2, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 10);
  return t;
}

function panels(THREE) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#1e0c14"; g.fillRect(0, 0, 256, 512);
  g.fillStyle = "#2a1019";
  for (let y = 0; y < 512; y += 128) g.fillRect(14, y + 14, 228, 100);
  g.strokeStyle = "rgba(200,155,60,.25)"; g.lineWidth = 3;
  for (let y = 0; y < 512; y += 128) g.strokeRect(14, y + 14, 228, 100);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 2);
  return t;
}
