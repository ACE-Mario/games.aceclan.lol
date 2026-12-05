// The Arcade: a cabinet for every ACE party game. Walk up to one and press E (or tap Use) to start that game for
// everyone; the others get a "Join" prompt and follow you in. Party games on the north wall, game shows on the
// south wall, cards and board games on the east wall, and a light-up dance floor in the middle.
const PARTY = [
  ["sketch", "Sketch & Guess", "#e5484d"], ["relay", "Relay", "#12a594"], ["town", "Town of ACE", "#ffc53d"], ["case", "Case Files", "#e0b64a"],
  ["bomb", "Bomb Squad", "#f2c232"], ["whoami", "Who Am I?", "#f783ac"], ["agents", "Ace Agents", "#ff4655"], ["kaboom", "Kaboom", "#ff7a1f"], ["dub", "Dub Off", "#c084fc"],
];
const SHOWS = [
  ["summit", "Summit", "#ff9f2e"], ["spin", "Spin & Solve", "#4fa3ff"], ["bigboard", "Big Board", "#f6c453"], ["hunted", "Hunted", "#ff3b4f"],
  ["trivia", "Clan Trivia", "#3e7bfa"], ["punchline", "Punchline", "#d9a21b"], ["longshot", "Long Shot", "#2ee6c8"], ["spotlight", "Spotlight", "#ffc56b"],
];
const TABLE = [
  ["poker", "Poker Night", "#2f9e44"], ["canasta", "Canasta", "#e64980"], ["snakes", "Snakes & Ladders", "#40c057"],
  ["crown", "Crown Quest", "#9775fa"], ["dice", "ACE Dice", "#e5484d"], ["cryptic", "Cryptic", "#e3b552"],
];

export default {
  id: "arcade",
  name: "Arcade",
  build(kit) {
    const { THREE } = kit;
    const W = 22, D = 26, H = 5.5;
    kit.sky("#07060d");
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: carpet(THREE), roughness: 0.95 }),
      wall: "#16122a", ceiling: "#0a0812", shine: 0.16 });

    kit.light({ type: "hemi", color: "#a395ff", ground: "#2a1840", intensity: kit.mobile ? 1.7 : 1.2 });
    for (const [x, z, c] of [[-5, -9, "#ff4fd8"], [5, -9, "#ff4fd8"], [-5, 9, "#3bc9db"], [5, 9, "#3bc9db"], [7.5, 0, "#ffd43b"]]) kit.light({ type: "point", color: c, intensity: 6, distance: 9, x, y: 3.6, z });
    kit.light({ type: "sun", color: "#d0c4ff", intensity: 0.7, x: -4, y: 12, z: 6, target: [0, 0, 0], shadow: true, shadowSize: 14 });

    kit.door({ to: "lounge", id: "arcade.west", x: -W / 2, z: 0, facing: Math.PI / 2, color: "#a78bfa" });
    kit.spawn({ x: -7, z: 0, facing: Math.PI / 2 });
    // corner plants and a sound system
    for (const [x, z] of [[10, 12], [10, -12], [-10, 12], [-10, -12]]) kit.prop("pottedPlant", { x, z, ry: x + z, scale: 4, colors: { wood: "#1d1a2b", woodDark: "#14121e" }, block: { w: 0.8, d: 0.8, h: 2.4 } });
    kit.music("arcade");

    // neon stripes along the top of the walls
    const stripe = (x, z, w, d, c) => kit.box({ x, z, y: H - 0.5, w, d, h: 0.06, material: kit.glow(c, 1.6), shadow: false });
    stripe(0, -D / 2 + 0.03, W, 0.06, "#ff4fd8"); stripe(0, D / 2 - 0.03, W, 0.06, "#3bc9db");
    stripe(W / 2 - 0.03, 0, 0.06, D, "#ffd43b"); stripe(-W / 2 + 0.03, 0, 0.06, D, "#a78bfa");

    // ---- Cabinets ----
    const row = (list, place) => list.forEach(([game, title, color], i) => kit.cabinet({ game, title, color, ...place(i, list.length) }));
    row(PARTY, (i, n) => ({ x: (i - (n - 1) / 2) * 1.75, z: -D / 2 + 0.75, facing: 0 }));
    row(SHOWS, (i, n) => ({ x: (i - (n - 1) / 2) * 1.75, z: D / 2 - 0.75, facing: Math.PI }));
    row(TABLE, (i, n) => ({ x: W / 2 - 0.75, z: (i - (n - 1) / 2) * 2.1, facing: -Math.PI / 2 }));
    kit.neon({ text: "PARTY GAMES", color: "#ff4fd8", x: 0, y: 3.5, z: -D / 2 + 0.2, w: 6, h: 0.9, size: 130, intensity: 7, distance: 10 });
    kit.neon({ text: "GAME SHOWS", color: "#3bc9db", x: 0, y: 3.5, z: D / 2 - 0.2, ry: Math.PI, w: 6, h: 0.9, size: 130, intensity: 7, distance: 10 });
    kit.neon({ text: "CARDS & BOARD", color: "#ffd43b", x: W / 2 - 0.2, y: 3.5, z: 0, ry: -Math.PI / 2, w: 6, h: 0.9, size: 120, intensity: 7, distance: 10 });
    kit.neon({ text: "ARCADE", color: "#a78bfa", x: -W / 2 + 0.2, y: 4.4, z: -6.5, ry: Math.PI / 2, w: 4.5, h: 1, size: 150, intensity: 5 });
    kit.text({ text: "Walk up to a cabinet and press E (or tap Use)\nto start that game for everyone here", size: 30, w: 4.4, h: 0.9, color: "#e5e7eb",
      bg: "rgba(10,8,20,.85)", x: -W / 2 + 0.25, y: 2.2, z: 6.2, ry: Math.PI / 2, px: 900 });

    // ---- Dance floor ----
    const N = 6, S = 1.1;
    const tiles = [];
    const palette = ["#ff4fd8", "#3bc9db", "#ffd43b", "#a78bfa", "#40c057", "#ff6b6b"].map(c => new THREE.Color(c));
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const m = new THREE.MeshBasicMaterial({ color: "#222", toneMapped: false });
      const t = new THREE.Mesh(new THREE.BoxGeometry(S - 0.06, 0.06, S - 0.06), m);
      t.position.set(1 + (i - (N - 1) / 2) * S, 0.03, (j - (N - 1) / 2) * S);
      kit.add(t);
      tiles.push({ m, i, j });
    }
    kit.box({ x: 1, z: 0, w: N * S + 0.2, d: N * S + 0.2, h: 0.02, color: "#0b0a12" });
    const discoLight = kit.light({ type: "point", color: "#ff4fd8", intensity: 9, distance: 9, x: 1, y: 3.6, z: 0, important: true });
    const ball = kit.ball({ x: 1, y: H - 1.1, z: 0, r: 0.45, detail: 1, color: "#dee2e6", matOpts: { metalness: 1, roughness: 0.15 } });
    kit.cyl({ x: 1, z: 0, y: H - 0.65, r: 0.02, h: 0.65, color: "#555" });
    const tmp = new THREE.Color();
    // Colours drift slowly from one to the next (about 3 s each) with a gentle brightness wave: no blinking or hard
    // switches, so nothing flashes (keep it that way: some people can't look at flashing lights).
    const tmp2 = new THREE.Color();
    const mix = (out, x) => { const i = Math.floor(x), f = x - i, e = f * f * (3 - 2 * f); return out.copy(palette[i % palette.length]).lerp(palette[(i + 1) % palette.length], e); };
    kit.onFrame((dt, t) => {
      const slow = t / 3;
      for (const tl of tiles) {
        mix(tmp, slow + (tl.i * 3 + tl.j * 5) * 0.37);
        tl.m.color.copy(tmp).multiplyScalar(0.55 + 0.25 * Math.sin(t * 0.9 + (tl.i + tl.j) * 0.6));
      }
      ball.rotation.y = t * 0.8;
      if (discoLight) discoLight.color.copy(mix(tmp2, slow));
    });

    // ---- A claw machine and a prize counter by the door (just for show) ----
    claw(kit, -8.6, -9.5);
    claw(kit, -6.8, -9.5);
    kit.box({ x: -8.2, z: 10.2, w: 4, d: 1, h: 1.05, color: "#2b1f4a", solid: true });
    kit.box({ x: -8.2, z: 10.2, y: 1.05, w: 4.1, d: 1.1, h: 0.06, color: "#ffd43b" });
    const prizes = ["#ff4fd8", "#3bc9db", "#ffd43b", "#40c057", "#ff6b6b"];
    for (let i = 0; i < 7; i++) kit.ball({ x: -9.8 + i * 0.52, z: 10.2, y: 1.28, r: 0.17, detail: 0, color: prizes[i % 5] });
    kit.text({ text: "PRIZES", size: 90, w: 2.2, h: 0.5, color: "#fff", glow: "#ffd43b", x: -8.2, y: 2.3, z: 10.62, ry: Math.PI });
    kit.use({ x: -8.2, z: 9.1, r: 1.4, label: "Check the prize counter", onUse: () => kit.toast("🎟️ Prizes coming soon. For now, bragging rights only.") });
  },
};

function carpet(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#120d22"; g.fillRect(0, 0, 512, 512);
  const cols = ["#ff4fd8", "#3bc9db", "#ffd43b", "#7c3aed"];
  let seed = 7;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 70; i++) {
    const x = rnd() * 512, y = rnd() * 512, s = 10 + rnd() * 22, k = Math.floor(rnd() * 4);
    g.strokeStyle = cols[k]; g.fillStyle = cols[k]; g.lineWidth = 4; g.globalAlpha = 0.75;
    g.save(); g.translate(x, y); g.rotate(rnd() * 6);
    const shape = i % 4;
    g.beginPath();
    if (shape === 0) { g.moveTo(0, -s); g.lineTo(s * 0.9, s * 0.6); g.lineTo(-s * 0.9, s * 0.6); g.closePath(); g.stroke(); }
    else if (shape === 1) { g.arc(0, 0, s * 0.7, 0, 7); g.stroke(); }
    else if (shape === 2) { g.moveTo(-s, 0); for (let k2 = 0; k2 < 4; k2++) g.quadraticCurveTo(-s + k2 * s * 0.5 + s * 0.25, k2 % 2 ? s * 0.5 : -s * 0.5, -s + (k2 + 1) * s * 0.5, 0); g.stroke(); }
    else { g.fillRect(-s * 0.3, -s * 0.3, s * 0.6, s * 0.6); }
    g.restore();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 5);
  t.anisotropy = 8;
  return t;
}

function claw(kit, x, z) {
  const { THREE } = kit;
  kit.box({ x, z, w: 1.4, d: 1.4, h: 0.9, color: "#e64980", solid: true });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 1.3), new THREE.MeshStandardMaterial({ color: "#a5d8ff", transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.1 }));
  glass.position.set(x, 1.55, z); kit.add(glass);
  kit.box({ x, z, y: 2.2, w: 1.4, d: 1.4, h: 0.35, color: "#e64980" });
  kit.text({ text: "CLAW", size: 90, w: 1.2, h: 0.3, color: "#fff", glow: "#ff4fd8", x, y: 2.37, z: z + 0.71 });
  const cols = ["#ffd43b", "#3bc9db", "#40c057", "#ff6b6b", "#a78bfa"];
  for (let i = 0; i < 9; i++) kit.ball({ x: x - 0.4 + (i % 3) * 0.4, z: z - 0.4 + Math.floor(i / 3) * 0.4, y: 1.0, r: 0.16, detail: 0, color: cols[i % 5] });
  const arm = kit.cyl({ x, z, y: 1.75, r: 0.015, h: 0.45, color: "#ccc" });
  const head = kit.cyl({ x, z, y: 1.65, r: 0.1, rTop: 0.04, h: 0.12, color: "#ccc", sides: 6 });
  kit.onFrame((dt, t) => {
    const ox = Math.sin(t * 0.7 + x) * 0.35, oz = Math.cos(t * 0.5 + x) * 0.35;
    arm.position.x = head.position.x = x + ox; arm.position.z = head.position.z = z + oz;
  });
  kit.use({ x, z: z + 1.2, r: 1.0, label: "Try the claw", onUse: () => kit.toast(Math.random() < 0.15 ? "🧸 You won a plush Poro! (it's imaginary)" : "The claw slips. Classic.") });
}
