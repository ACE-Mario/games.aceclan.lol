// The ACE Casino: every casino table in 3D. Walk up to a table and press E (or tap Use) to sit down; the table itself
// opens in a window over the room (the same tables as games.aceclan.lol/casino, so everyone in the Hangout and on the
// website plays at the same tables with the same play-money wallet). Signs over the tables show who's playing, the
// roulette wheel and the money wheel speed up when a round spins, and the slot bank's sign shows the jackpot.

const GOLD = "#d4a64a", FELT = "#0f5a3a", FELT_BLUE = "#173f73", FELT_RED = "#6d1a24", WOOD = "#3b2216", RAIL = "#1c120c";

export default {
  id: "casino",
  name: "Casino",
  build(kit) {
    const { THREE } = kit;
    const W = 28, D = 24, H = 6.5;
    const mobile = kit.mobile;
    const state = { tables: {}, jackpot: null, wallet: null };   // live from the games server (see poll below)
    kit.sky("#08060a");
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: carpet(THREE), roughness: 0.95 }),
      wall: "#2a1218", ceiling: "#0d0709", trim: GOLD });

    kit.light({ type: "hemi", color: "#ffe6c4", ground: "#2a0f14", intensity: mobile ? 2 : 1.6 });
    kit.light({ type: "sun", color: "#ffe2b0", intensity: 0.75, x: 4, y: 16, z: 6, target: [0, 0, 0], shadow: true, shadowSize: 16 });
    kit.light({ type: "point", color: "#ffcf7a", intensity: 12, distance: 14, x: 0, y: 5, z: -2, important: true });
    kit.light({ type: "point", color: "#ffd9a0", intensity: 9, distance: 11, x: -W / 2 + 4, y: 4.6, z: 0 });
    kit.light({ type: "point", color: "#ffd9a0", intensity: 9, distance: 11, x: W / 2 - 4, y: 4.6, z: 0 });

    kit.door({ to: "lounge", id: "casino.main", x: 0, z: D / 2, facing: Math.PI, color: "#40c057" });
    kit.spawn({ x: 0, z: D / 2 - 3, facing: Math.PI });

    // Gold pillars along the walls, a red carpet path from the door and chandeliers.
    for (let i = -3; i <= 3; i++) for (const side of [-1, 1]) {
      if (side < 0 && i === 0) continue;   // the money wheel stands there
      kit.box({ x: i * 4, z: side * (D / 2 - 0.1), w: 0.4, d: 0.2, h: H, color: "#7a5a22", matOpts: { metalness: 0.6, roughness: 0.35 } });
    }
    for (let i = -2; i <= 2; i++) for (const side of [-1, 1]) {
      kit.box({ x: side * (W / 2 - 0.1), z: i * 4.4, w: 0.2, d: 0.4, h: H, color: "#7a5a22", matOpts: { metalness: 0.6, roughness: 0.35 } });
    }
    kit.rug({ x: 0, z: 7.2, w: 3, d: 9.6, color: "#6d1a24" });
    kit.rug({ x: 0, z: 7.2, w: 2.7, d: 9.3, y: 0.002, color: "#8c2330" });
    const chandeliers = [[-6, -3], [6, -3], [0, 3]].map(([x, z]) => chandelier(kit, x, H, z));

    // ---- Signs: one per table, kept up to date from the games server ----
    const signs = {};
    function sign(table, label, x, z, ry, y = 2.85) {
      const s = kit.text({ text: label, size: 54, w: 2.6, h: 0.62, color: "#ffe6a8", bg: "rgba(14,8,10,.82)", x, y, z, ry, px: 720 });
      signs[table] = { s, label, key: "" };
      return s;
    }

    // ---- The money wheel: upright on the north wall ----
    const wheel = moneyWheel(kit, 0, -D / 2 + 0.55);
    kit.neon({ text: "ACE CASINO", color: "#ffbf3c", x: 0, y: 5.55, z: -D / 2 + 0.2, w: 7, h: 1.1, size: 150, intensity: 8, distance: 11 });
    sign("casino-wheel-1", "Money Wheel", -3, -D / 2 + 0.2, 0, 2.6);
    kit.use({ x: 0, z: -D / 2 + 3.2, r: 2, label: "Play the money wheel", onUse: () => openTable("casino-wheel-1", "Money Wheel") });

    // ---- Middle of the floor: roulette, craps and baccarat ----
    const roulette = rouletteTable(kit, -5.5, -4.5);
    sign("casino-roulette-1", "Roulette", -5.5, -5.9, 0);
    kit.use({ x: -5.5, z: -2.9, r: 2.3, label: "Play roulette", onUse: () => openTable("casino-roulette-1", "Roulette") });

    crapsTable(kit, 5.5, -4.5);
    sign("casino-craps-1", "Craps", 5.5, -5.9, 0);
    kit.use({ x: 5.5, z: -2.9, r: 2.3, label: "Play craps", onUse: () => openTable("casino-craps-1", "Craps") });

    ovalTable(kit, -5.5, 3.2, 2.6, 1.4, FELT_RED, "BACCARAT", 0);
    sign("casino-baccarat-1", "Baccarat", -5.5, 2.2, 0);
    kit.use({ x: -5.5, z: 4.9, r: 2.2, label: "Play baccarat", onUse: () => openTable("casino-baccarat-1", "Baccarat") });

    // ---- West: blackjack.  East: hold'em ----
    for (const [i, z] of [[1, -4], [2, 3.5]]) {
      const t = "casino-blackjack-" + i, title = i === 1 ? "Blackjack" : "Blackjack (second table)";
      blackjackTable(kit, -W / 2 + 2.2, z);
      sign(t, title, -W / 2 + 0.6, z, Math.PI / 2, 2.6);
      kit.use({ x: -W / 2 + 4.2, z, r: 2.2, label: i === 1 ? "Play blackjack" : "Play blackjack (table 2)", onUse: () => openTable(t, title) });
    }
    for (const [i, z] of [[1, -4], [2, 3.5]]) {
      const t = "casino-holdem-" + i, title = i === 1 ? "Hold'em $1/$2" : "High Rollers Hold'em";
      ovalTable(kit, W / 2 - 3.4, z, 2.8, 1.5, i === 1 ? FELT : FELT_BLUE, "HOLD'EM", Math.PI / 2, 6);
      sign(t, title, W / 2 - 0.6, z, -Math.PI / 2, 2.6);
      kit.use({ x: W / 2 - 3.4, z, r: 2.6, label: "Play " + title, onUse: () => openTable(t, title) });
    }

    // ---- The slot bank: both sides of the door ----
    const reels = [];
    const per = mobile ? 3 : 5;
    for (const side of [-1, 1]) {
      for (let i = 0; i < per; i++) {
        const x = side * (3.4 + i * 1.3);
        reels.push(slotMachine(kit, x, D / 2 - 0.75, i + (side > 0 ? 10 : 0)));
        kit.use({ x, z: D / 2 - 1.9, r: 0.95, label: "Play the slots", onUse: () => openTable("casino-slots", "Slots") });
      }
    }
    const jackpot = [-1, 1].map(side => kit.canvas({ w: 4.6, h: 0.9, px: 900, x: side * (3.4 + (per - 1) * 0.65), y: 3.5, z: D / 2 - 0.12, ry: Math.PI,
      draw: (ctx, w, h) => drawJackpot(ctx, w, h, state.jackpot) }));

    // ---- The cashier: your wallet, and the lobby (every table, the leaderboard and the big wins) ----
    kit.box({ x: 5.5, z: 3.2, w: 2.6, d: 0.7, h: 1.05, color: "#24140e", solid: true });
    kit.box({ x: 5.5, z: 3.2, y: 1.05, w: 2.75, d: 0.85, h: 0.06, color: GOLD, matOpts: { metalness: 0.7, roughness: 0.35 } });
    for (const sx of [-1.2, 1.2]) kit.box({ x: 5.5 + sx, z: 3.0, y: 1.1, w: 0.08, d: 0.08, h: 1.9, color: GOLD, matOpts: { metalness: 0.7, roughness: 0.35 } });
    const walletScreen = kit.canvas({ w: 2.2, h: 1.2, px: 600, x: 5.5, y: 2.3, z: 3.05,
      draw: (ctx, w, h) => drawWallet(ctx, w, h, state.wallet) });
    kit.text({ text: "Everyone gets $100 of play money for every hour\nthe server's up. Walk up to a table and press E.", size: 28, w: 2.5, h: 0.42,
      color: "#e5e7eb", bg: "rgba(14,8,10,.9)", x: 5.5, y: 0.6, z: 3.56, px: 900 });
    kit.use({ x: 5.5, z: 4.6, r: 1.8, label: "Open the casino lobby", onUse: () => openTable("", "ACE Casino") });

    // ---- Live state from the games server ----
    let timer = 0;
    async function poll() {
      const base = kit.live.SERVER;
      try {
        const r = await fetch(base + "/api/casino/tables", { cache: "no-store" });
        const d = await r.json();
        state.jackpot = d.jackpot;
        state.tables = Object.fromEntries((d.tables || []).map(t => [t.table, t]));
        for (const [code, sg] of Object.entries(signs)) {
          const t = state.tables[code];
          const n = t ? t.people.length : 0;
          const text = n ? `${sg.label}\n${n} playing` : `${sg.label}\nOpen`;
          if (text !== sg.key) { sg.key = text; sg.s.set(text); }
        }
        jackpot.forEach(j => j.redraw());
      } catch { /* the games server is off: keep the signs as they are */ }
      try {
        const me = kit.me();
        const r = await fetch(base + "/api/wallet", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playerId: me.id, name: me.name || "Guest" }) });
        const d = await r.json();
        if (typeof d.balance === "number") { state.wallet = d; walletScreen.redraw(); }
      } catch { /* same */ }
    }
    const start = () => { clearInterval(timer); poll(); timer = setInterval(poll, 5000); };
    kit.onEnter(start);
    kit.onLeave(() => clearInterval(timer));
    start();

    // ---- Animation ----
    let wheelSpeed = 0.25, rouletteSpeed = 0.6;
    kit.onFrame((dt, t) => {
      const spin = code => state.tables[code] && state.tables[code].phase === "spin";
      wheelSpeed += ((spin("casino-wheel-1") ? 4.5 : 0.25) - wheelSpeed) * Math.min(1, dt * 1.2);
      rouletteSpeed += ((spin("casino-roulette-1") ? 5 : 0.6) - rouletteSpeed) * Math.min(1, dt * 1.2);
      wheel.rotation.z -= wheelSpeed * dt;
      roulette.wheel.rotation.y += rouletteSpeed * dt;
      roulette.ball.position.set(Math.cos(-t * rouletteSpeed * 1.7) * 0.36, roulette.ball.position.y, Math.sin(-t * rouletteSpeed * 1.7) * 0.36);
      for (const c of chandeliers) c.rotation.y = t * 0.15;
      if (!mobile) for (const r of reels) r.tick(t);
    });

    // ---- Tables open in a window over the room ----
    function openTable(code, title) {
      let frame = null;
      // Closing the window stands you up first (a hold'em seat cashes out at once instead of after a while).
      const stand = () => { try { frame.contentWindow.Casino.leave(); } catch { /* not loaded yet */ } };
      const esc = e => { if (e.key === "Escape") stand(); };
      const onMsg = e => { if (frame && e.source === frame.contentWindow && e.data && e.data.type === "ace-casino-close") p.close(); };
      const p = kit.panel({ title, wide: true,
        html: `<iframe src="../casino/?${code ? "t=" + encodeURIComponent(code) + "&" : ""}embed=1" title="${title.replace(/"/g, "")}" allow="autoplay; clipboard-write"
          style="display:block;width:100%;height:100%;border:0;border-radius:0 0 18px 18px;background:#08060a"></iframe>`,
        onClose: () => {
          window.removeEventListener("message", onMsg);
          document.removeEventListener("keydown", esc, { capture: true });
          setTimeout(poll, 600);
        } });
      frame = p.el.querySelector("iframe");
      const box = p.el.closest(".panel");
      if (box) Object.assign(box.style, { width: "min(1320px, 98vw)", height: "min(900px, 94dvh)", maxHeight: "94dvh" });
      Object.assign(p.el.style, { padding: "0", flex: "1", overflow: "hidden" });
      const wrap = p.el.closest(".panel-wrap");
      if (wrap) {
        wrap.querySelector(".x")?.addEventListener("click", stand, { capture: true });
        wrap.addEventListener("pointerdown", e => { if (e.target === wrap) stand(); }, { capture: true });
      }
      document.addEventListener("keydown", esc, { capture: true });
      window.addEventListener("message", onMsg);
      setTimeout(poll, 1500);
      return p;
    }
  },
};

// ---- Furniture ---------------------------------------------------------------------------------------------------

function feltTexture(THREE, w, h, color, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = color;
  g.fillRect(0, 0, w, h);
  const grad = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, Math.max(w, h) * 0.7);
  grad.addColorStop(0, "rgba(255,255,255,.08)");
  grad.addColorStop(1, "rgba(0,0,0,.35)");
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(255,230,170,.75)";
  g.fillStyle = "rgba(255,230,170,.85)";
  g.lineWidth = 4;
  g.textAlign = "center";
  g.textBaseline = "middle";
  draw && draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function stool(kit, x, z) {
  kit.cyl({ x, z, r: 0.05, h: 0.62, color: "#2b2b2b", sides: 6 });
  kit.cyl({ x, z, y: 0.62, r: 0.24, h: 0.1, color: "#7a1f2b", sides: 12 });
  kit.cyl({ x, z, r: 0.22, h: 0.03, color: "#2b2b2b", sides: 10 });
}

// A rounded-rectangle table top (felt) with a padded rail. Returns the group, lying flat at height top.
function slab(kit, x, z, w, d, ry, texture, top = 0.86) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry || 0;
  const r = Math.min(w, d) * 0.35;
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2 + r, -d / 2);
  shape.lineTo(w / 2 - r, -d / 2); shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
  shape.lineTo(w / 2, d / 2 - r); shape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
  shape.lineTo(-w / 2 + r, d / 2); shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
  shape.lineTo(-w / 2, -d / 2 + r); shape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  const rail = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 10 }),
    kit.mat(RAIL, { roughness: 0.5 }));
  rail.rotation.x = -Math.PI / 2;
  rail.position.y = top - 0.12;
  rail.castShadow = !kit.mobile;
  g.add(rail);
  const felt = new THREE.Mesh(new THREE.ShapeGeometry(shape, 10), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95 }));
  felt.scale.set(0.93, 0.9, 1);
  felt.rotation.x = -Math.PI / 2;
  felt.position.y = top + 0.065;
  felt.receiveShadow = true;
  // ShapeGeometry UVs are in shape units: map them to 0..1
  const uv = felt.geometry.attributes.uv, pos = felt.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / d + 0.5);
  g.add(felt);
  const base = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, top - 0.15, d * 0.45), kit.mat(WOOD));
  base.position.y = (top - 0.15) / 2;
  g.add(base);
  kit.add(g);
  kit.block({ x, z, w: ry && Math.abs(Math.sin(ry)) > 0.5 ? d + 0.1 : w + 0.1, d: ry && Math.abs(Math.sin(ry)) > 0.5 ? w + 0.1 : d + 0.1, h: top });
  return g;
}

function rouletteTable(kit, x, z) {
  const { THREE } = kit;
  const w = 3.6, d = 1.7;
  const tex = feltTexture(THREE, 1024, 484, FELT, (g, W, H) => {
    // the betting layout on the right two thirds
    const x0 = W * 0.36, cw = (W * 0.6) / 12, ch = H * 0.17, y0 = H * 0.2;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 12; c++) {
      const n = c * 3 + (3 - r);
      const red = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(n);
      g.fillStyle = red ? "#a51d2d" : "#141414";
      g.fillRect(x0 + c * cw + 2, y0 + r * ch + 2, cw - 4, ch - 4);
      g.fillStyle = "#f4e4c1";
      g.font = "700 26px sans-serif";
      g.fillText(n, x0 + c * cw + cw / 2, y0 + r * ch + ch / 2);
    }
    g.fillStyle = "#1e7a46";
    g.fillRect(x0 - cw + 2, y0 + 2, cw - 4, ch * 3 - 4);
    g.fillStyle = "#f4e4c1";
    g.fillText("0", x0 - cw / 2, y0 + ch * 1.5);
    g.strokeRect(x0, y0 + ch * 3 + 6, cw * 12, ch * 0.9);
    ["1st 12", "2nd 12", "3rd 12"].forEach((t, i) => g.fillText(t, x0 + cw * (i * 4 + 2), y0 + ch * 3.45 + 6));
    g.font = "700 40px serif";
    g.fillText("ACE", W * 0.16, H * 0.5);
  });
  slab(kit, x, z, w, d, 0, tex);
  // the wheel, set into the left end
  const cx = x - w * 0.33, top = 0.9;
  kit.cyl({ x: cx, z, y: top - 0.02, r: 0.58, h: 0.1, color: WOOD, sides: 24 });
  const wheel = new THREE.Group();
  wheel.position.set(cx, top + 0.08, z);
  const cv = document.createElement("canvas");
  cv.width = cv.height = 256;
  const g = cv.getContext("2d");
  for (let i = 0; i < 37; i++) {
    g.beginPath(); g.moveTo(128, 128);
    g.arc(128, 128, 126, (i / 37) * Math.PI * 2, ((i + 1) / 37) * Math.PI * 2);
    g.fillStyle = i === 0 ? "#1e7a46" : i % 2 ? "#a51d2d" : "#141414";
    g.fill();
  }
  g.fillStyle = "#6b4a1e"; g.beginPath(); g.arc(128, 128, 70, 0, Math.PI * 2); g.fill();
  g.fillStyle = GOLD; g.beginPath(); g.arc(128, 128, 22, 0, Math.PI * 2); g.fill();
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.48, 37), new THREE.MeshStandardMaterial({ map: tx, roughness: 0.5 }));
  disc.rotation.x = -Math.PI / 2;
  wheel.add(disc);
  const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, 0.14, 8), kit.mat(GOLD, { metalness: 0.8, roughness: 0.3 }));
  spindle.position.y = 0.07;
  wheel.add(spindle);
  kit.add(wheel);
  const bowl = new THREE.Group();
  bowl.position.set(cx, top + 0.1, z);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), kit.mat("#f8f8f8", { flat: false, roughness: 0.2 }));
  ball.position.set(0.36, 0.02, 0);
  bowl.add(ball);
  kit.add(bowl);
  for (const sx of [-1.1, -0.3, 0.5, 1.3]) stool(kit, x + sx, z + 1.35);
  return { wheel, ball };
}

function crapsTable(kit, x, z) {
  const { THREE } = kit;
  const w = 3.8, d = 1.9;
  const tex = feltTexture(THREE, 1024, 512, FELT_BLUE, (g, W, H) => {
    g.lineWidth = 5;
    g.strokeRect(W * 0.06, H * 0.1, W * 0.88, H * 0.8);
    g.font = "700 44px sans-serif";
    g.fillText("PASS LINE", W / 2, H * 0.82);
    g.font = "700 30px sans-serif";
    g.fillText("DON'T PASS BAR", W / 2, H * 0.68);
    g.strokeRect(W * 0.2, H * 0.4, W * 0.6, H * 0.18);
    g.fillText("FIELD  2 · 3 · 4 · 9 · 10 · 11 · 12", W / 2, H * 0.49);
    [4, 5, 6, 8, 9, 10].forEach((n, i) => {
      const bx = W * 0.2 + i * W * 0.1;
      g.strokeRect(bx, H * 0.14, W * 0.1, H * 0.22);
      g.font = "700 46px sans-serif";
      g.fillText(n === 6 ? "SIX" : n === 9 ? "NINE" : n, bx + W * 0.05, H * 0.25);
    });
  });
  slab(kit, x, z, w, d, 0, tex);
  // a pair of dice resting on the felt
  for (const [dx, dz, ry] of [[0.3, -0.1, 0.4], [0.46, 0.05, 1.1]]) kit.box({ x: x + dx, z: z + dz, y: 0.9, w: 0.08, d: 0.08, h: 0.08, ry, color: "#e8e8e8" });
  for (const sx of [-1.2, -0.4, 0.4, 1.2]) stool(kit, x + sx, z + 1.45);
}

function ovalTable(kit, x, z, w, d, felt, word, ry, seats = 0) {
  const { THREE } = kit;
  const tex = feltTexture(THREE, 1024, 540, felt, (g, W, H) => {
    g.beginPath(); g.ellipse(W / 2, H / 2, W * 0.3, H * 0.26, 0, 0, Math.PI * 2); g.stroke();
    g.font = "700 64px serif";
    g.fillText(word, W / 2, H / 2);
  });
  slab(kit, x, z, w, d, ry, tex);
  if (!seats) {
    for (const sx of [-0.8, 0, 0.8]) stool(kit, x + sx, z + d / 2 + 0.55);
    return;
  }
  const c = Math.cos(ry), s = Math.sin(ry);
  for (let i = 0; i < seats; i++) {
    const a = (i / seats) * Math.PI * 2 + Math.PI / seats;
    const lx = Math.cos(a) * (w / 2 + 0.5), lz = Math.sin(a) * (d / 2 + 0.5);
    stool(kit, x + lx * c + lz * s, z - lx * s + lz * c);
  }
}

function blackjackTable(kit, x, z) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = Math.PI / 2;   // dealer against the west wall, players face west
  const R = 1.5;
  const shape = new THREE.Shape();
  shape.moveTo(-R, 0);
  shape.absarc(0, 0, R, Math.PI, 0, false);
  shape.lineTo(-R, 0);
  const tex = feltTexture(THREE, 1024, 512, FELT, (c, W, H) => {
    c.font = "700 34px serif";
    c.fillText("BLACKJACK PAYS 3 TO 2", W / 2, H * 0.62);
    c.font = "600 24px sans-serif";
    c.fillText("Dealer stands on all 17s", W / 2, H * 0.74);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.18 + i * 0.16);
      c.beginPath(); c.arc(W / 2 - Math.cos(a) * W * 0.38, H * 0.08 + Math.sin(a) * H * 0.78, 34, 0, Math.PI * 2); c.stroke();
    }
  });
  const rail = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 18 }),
    kit.mat(RAIL, { roughness: 0.5 }));
  rail.rotation.x = -Math.PI / 2;
  rail.position.y = 0.74;
  g.add(rail);
  const felt = new THREE.Mesh(new THREE.ShapeGeometry(shape, 18), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  const uv = felt.geometry.attributes.uv, pos = felt.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / (2 * R) + 0.5, 1 - pos.getY(i) / R);
  felt.scale.set(0.93, 0.93, 1);
  felt.rotation.x = -Math.PI / 2;
  felt.position.y = 0.925;
  g.add(felt);
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.72, 0.7), kit.mat(WOOD));
  base.position.set(0, 0.36, 0.5);
  g.add(base);
  // chip tray on the dealer's side
  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.06, 0.22), kit.mat("#111"));
  tray.position.set(0, 0.92, -0.05 + 0.16);
  g.add(tray);
  ["#e5484d", "#2b8a3e", "#1c7ed6", "#111", "#ae3ec9"].forEach((col, i) => {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 12), kit.mat(col, { flat: false }));
    st.position.set(-0.3 + i * 0.15, 0.97, 0.11);
    g.add(st);
  });
  kit.add(g);
  kit.block({ x: x + 0.75, z, w: 1.6, d: 3.1, h: 0.9 });
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (0.18 + i * 0.16);
    stool(kit, x + Math.sin(a) * (R + 0.45), z - Math.cos(a) * (R + 0.45));
  }
}

function moneyWheel(kit, x, z) {
  const { THREE } = kit;
  const r = 1.7, cy = 2.6;
  kit.box({ x, z: z - 0.15, w: 0.5, d: 0.3, h: cy, color: "#24140e" });
  kit.box({ x, z: z - 0.15, w: 1.6, d: 0.6, h: 0.2, color: "#24140e" });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.06, 0.09, 8, 48), kit.mat(GOLD, { metalness: 0.8, roughness: 0.3, flat: false }));
  ring.position.set(x, cy, z + 0.06);
  kit.add(ring);
  const vals = ["1", "2", "1", "5", "1", "2", "1", "10", "1", "2", "1", "5", "1", "2", "20", "1", "2", "1", "5", "1", "2", "1", "10", "1", "2", "1", "ACE",
    "1", "2", "1", "5", "1", "2", "1", "10", "1", "2", "1", "5", "1", "2", "1", "20", "1", "2", "1", "5", "1", "2", "1", "10", "1", "2", "CROWN"];
  const cols = { 1: "#f2c232", 2: "#1c7ed6", 5: "#e64980", 10: "#2f9e44", 20: "#7048e8", ACE: "#111", CROWN: "#c92a2a" };
  const cv = document.createElement("canvas");
  cv.width = cv.height = 1024;
  const g = cv.getContext("2d");
  const n = vals.length;
  g.translate(512, 512);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 510, a0, a1); g.closePath();
    g.fillStyle = cols[vals[i]]; g.fill();
    g.strokeStyle = "#f4e4c1"; g.lineWidth = 3; g.stroke();
    g.save();
    g.rotate((a0 + a1) / 2);
    g.fillStyle = vals[i] === "1" ? "#111" : "#fff";
    g.font = `700 ${vals[i].length > 2 ? 26 : 40}px sans-serif`;
    g.textAlign = "right"; g.textBaseline = "middle";
    g.fillText(vals[i], 490, 0);
    g.restore();
  }
  g.fillStyle = "#1a0f0c"; g.beginPath(); g.arc(0, 0, 170, 0, Math.PI * 2); g.fill();
  g.fillStyle = GOLD; g.font = "700 96px serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("ACE", 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const wheel = new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  wheel.position.set(x, cy, z + 0.05);
  kit.add(wheel);
  const flap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 4), kit.mat("#f4e4c1"));
  flap.rotation.z = Math.PI;
  flap.position.set(x, cy + r + 0.2, z + 0.14);
  kit.add(flap);
  kit.block({ x, z: z - 0.1, w: 1.8, d: 0.8, h: cy });
  return wheel;
}

function slotMachine(kit, x, z, seed) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = Math.PI;
  const body = kit.mat("#1d1222"), trim = kit.mat(GOLD, { metalness: 0.7, roughness: 0.35 });
  const add = (geo, m, px, py, pz, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.rotation.x = rx; o.castShadow = !kit.mobile; g.add(o); return o; };
  add(new THREE.BoxGeometry(1, 1, 0.75), body, 0, 0.5, 0);
  add(new THREE.BoxGeometry(1, 0.12, 0.5), trim, 0, 1.03, 0.14, 0.3);
  add(new THREE.BoxGeometry(1, 1.05, 0.55), body, 0, 1.6, -0.08);
  add(new THREE.BoxGeometry(1.06, 0.36, 0.62), trim, 0, 2.28, -0.08);
  add(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 6), kit.mat("#bbb", { metalness: 0.8 }), 0.56, 1.5, 0.05);
  add(new THREE.SphereGeometry(0.07, 10, 8), kit.mat("#e5484d", { flat: false }), 0.56, 1.78, 0.05);
  const syms = ["7", "★", "A", "K", "♦", "♣", "Q", "J", "$"];
  const colours = { "7": "#e5484d", "★": "#f2c232", "A": "#7048e8", "K": "#1c7ed6", "♦": "#e64980", "♣": "#2f9e44", "Q": "#fd7e14", "J": "#20c997", "$": "#ffd43b" };
  let off = [seed % 9, (seed * 4) % 9, (seed * 7) % 9];
  const screen = kit.canvas({ w: 0.82, h: 0.62, px: 300, x: 0, y: 0, z: 0, draw: (ctx, W, H) => {
    ctx.fillStyle = "#fffaf0"; ctx.fillRect(0, 0, W, H);
    for (let r = 0; r < 3; r++) {
      ctx.fillStyle = r % 2 ? "#f1e8d6" : "#fffaf0";
      ctx.fillRect(r * W / 3, 0, W / 3, H);
      for (let k = -1; k <= 1; k++) {
        const s = syms[(off[r] + k + 9) % 9];
        ctx.fillStyle = colours[s];
        ctx.font = `700 ${k ? 48 : 70}px sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.globalAlpha = k ? 0.45 : 1;
        ctx.fillText(s, r * W / 3 + W / 6, H / 2 + k * H * 0.36);
      }
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = "#e5484d"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
  } });
  kit.root.remove(screen.mesh);
  screen.mesh.position.set(0, 1.62, 0.2);
  g.add(screen.mesh);
  const topSign = kit.canvas({ w: 0.98, h: 0.3, px: 300, draw: (ctx, W, H) => {
    ctx.fillStyle = "#2a0f14"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#ffd43b"; ctx.font = "700 54px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(["LUCKY ACE", "GOLD RUSH", "ACE HIGH", "JACKPOT"][seed % 4], W / 2, H / 2);
  } });
  kit.root.remove(topSign.mesh);
  topSign.mesh.position.set(0, 2.28, 0.235);
  g.add(topSign.mesh);
  kit.add(g);
  kit.block({ x, z, w: 1.05, d: 0.8, h: 2.4 });
  stool(kit, x, z - 1.0);
  // Now and then the reels spin on their own: an attract mode.
  let spinning = 0, next = 2 + (seed % 7) * 1.3, step = 0;
  return {
    tick(t) {
      if (t > next && !spinning) { spinning = 1; step = t; }
      if (spinning && t - step > 0.09) {
        step = t;
        off = off.map((o, i) => (spinning < 6 + i * 3 ? (o + 1) % 9 : o));
        spinning++;
        screen.redraw();
        if (spinning > 13) { spinning = 0; next = t + 6 + Math.random() * 8; }
      }
    },
  };
}

function chandelier(kit, x, H, z) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, H - 1.3, z);
  const gold = kit.mat(GOLD, { metalness: 0.8, roughness: 0.3 });
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.3, 6), gold);
  rod.position.y = 0.65;
  g.add(rod);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.04, 6, 24), gold);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const bulb = kit.glow("#ffe2a0", 1.5);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), bulb);
    b.position.set(Math.cos(a) * 0.7, 0.1, Math.sin(a) * 0.7);
    g.add(b);
    const drop = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), kit.mat("#e7f5ff", { metalness: 0.2, roughness: 0.05 }));
    drop.position.set(Math.cos(a + 0.4) * 0.5, -0.25, Math.sin(a + 0.4) * 0.5);
    g.add(drop);
  }
  kit.add(g);
  return g;
}

// ---- Screens --------------------------------------------------------------------------------------------------------

function money(n) { return "$" + Math.floor(n).toLocaleString("en-GB"); }

function drawJackpot(ctx, W, H, amount) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#3a0a12"); grad.addColorStop(1, "#14040a");
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, 24); ctx.fill();
  ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 6; ctx.stroke();
  ctx.textBaseline = "middle"; ctx.textAlign = "center";
  ctx.fillStyle = "#ffe6a8"; ctx.font = "700 46px Rajdhani, sans-serif";
  ctx.fillText("SLOTS JACKPOT", W * 0.3, H / 2);
  ctx.fillStyle = "#ffd43b"; ctx.shadowColor = "#ffbf3c"; ctx.shadowBlur = 16;
  ctx.font = "700 84px Rajdhani, sans-serif";
  ctx.fillText(amount == null ? "…" : money(amount), W * 0.72, H / 2 + 2);
  ctx.shadowBlur = 0;
}

function drawWallet(ctx, W, H, w) {
  ctx.fillStyle = "#120a0c"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#c9b48a"; ctx.font = "700 34px Rajdhani, sans-serif";
  ctx.fillText("YOUR WALLET", W / 2, H * 0.18);
  ctx.fillStyle = "#ffd43b"; ctx.font = "700 96px Rajdhani, sans-serif";
  ctx.fillText(w ? money(w.balance) : "…", W / 2, H * 0.47);
  if (w && w.nextPayIn != null) {
    const m = Math.ceil(w.nextPayIn / 60);
    ctx.fillStyle = "#e5e7eb"; ctx.font = "600 30px Rajdhani, sans-serif";
    ctx.fillText(`+${money(w.hourly || 100)} in ${m} min`, W / 2, H * 0.78);
  }
}

function carpet(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#3a0e16"; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "rgba(212,166,74,.35)"; g.lineWidth = 3;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const cx = i * 64 + 32, cy = j * 64 + 32;
    g.beginPath(); g.moveTo(cx, cy - 22); g.lineTo(cx + 22, cy); g.lineTo(cx, cy + 22); g.lineTo(cx - 22, cy); g.closePath(); g.stroke();
    g.fillStyle = "rgba(20,60,50,.6)"; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 9);
  return t;
}
