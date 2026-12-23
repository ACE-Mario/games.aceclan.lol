// The ACE Casino: every casino table in 3D. Walk up to a table and press E (or tap Use) to sit down; the table itself
// opens in a window over the room (the same tables as games.aceclan.lol/casino, so everyone in the Hangout and on the
// website plays at the same tables with the same play-money wallet). Signs over the tables show who's playing, the
// roulette wheel and the money wheel speed up when a round spins, and the slot bank's sign shows the jackpot.
//
// Dec 9 rebuild (warm clubhouse look, louder than the calm rooms): a coffered ceiling, velvet wall panels between the
// gold pillars over a dark wood dado, brass sconces. Table signs are small lit stands at the dealer's end (middle tables)
// or plaques on the wall (blackjack, hold'em, money wheel), nothing hangs from the ceiling. New: a bar in the north-east
// corner with bar-top Video Poker machines, a lounge in the north-west with a High Rollers board (leaders and big wins
// from the wallet), velvet ropes along the red carpet and a proper cashier's cage.

// ?export=1 is the Roblox/Minecraft map export (tools/hangout_map_export.mjs): it doesn't open a wallet of its own, and
// the per-player screens are drawn without anyone's numbers (those worlds draw them live).
import { C, moving, sofa, armchair, lowTable, floorLamp, sconce, plant, stool as chunkyStool, board, shadeOf } from "./_gameroom.js?v=20261223a";

const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);
const GOLD = "#d4a64a", FELT = "#0f5a3a", FELT_BLUE = "#173f73", FELT_RED = "#6d1a24", WOOD = "#3b2216", RAIL = "#3a1c16";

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
      wall: "#3a1a20", ceiling: "#3a2420", trim: GOLD, shine: 0.08 });
    kit.music("casino");

    kit.light({ type: "hemi", color: "#ffe6c4", ground: "#3a1a18", intensity: mobile ? 1.9 : 1.6 });
    kit.light({ type: "sun", color: "#ffe2b0", intensity: 0.7, x: 4, y: 16, z: 6, target: [0, 0, 0], shadow: true, shadowSize: 16 });
    shell(kit, W, D, H);

    kit.door({ to: "lounge", id: "casino.main", x: 0, z: D / 2, facing: Math.PI, color: "#40c057" });
    kit.spawn({ x: 0, z: D / 2 - 3, facing: Math.PI });

    // Pillars along the walls (warm wood with brass caps), a red carpet path from the door and chandeliers.
    {
      const parts = [];
      const pillar = (x, z, ns) => {
        const w = ns ? 0.5 : 0.3, d = ns ? 0.3 : 0.5;
        parts.push({ x, z, w: w + 0.08, d: d + 0.08, h: 0.3, r: 0.04, color: "#2a1612" });
        parts.push({ x, z, y: 0.3, w, d, h: H - 0.8, r: 0.05, color: "#5a2a22" });
        parts.push({ x, z, y: H - 0.5, w: w + 0.12, d: d + 0.12, h: 0.18, r: 0.05, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } });
        parts.push({ x, z, y: H - 0.32, w: w + 0.04, d: d + 0.04, h: 0.32, r: 0.03, color: "#2a1612" });
      };
      for (let i = -3; i <= 3; i++) for (const side of [-1, 1]) if (i !== 0) pillar(i * 4, side * (D / 2 - 0.15), true);   // north: the money wheel; south: the door
      for (let i = -2; i <= 2; i++) for (const side of [-1, 1]) pillar(side * (W / 2 - 0.15), i * 4.4, false);
      kit.model({ x: 0, z: 0, parts });
    }
    kit.rug({ x: 0, z: 7.2, w: 3, d: 9.6, color: "#6d1a24" });
    kit.rug({ x: 0, z: 7.2, w: 2.7, d: 9.3, y: 0.008, color: "#8c2330" });
    velvetRopes(kit, 0, 7.6, 1.9, 7.4);
    for (const [x, z] of [[-6, -3], [6, -3], [0, 3]]) chandelier(kit, x, H, z);
    // ---- Signs: one per table, kept up to date from the games server ----
    // "stand": a small lit sign on a brass post at the dealer's end of a table (lit on both sides).
    // "wall": a framed plaque on the wall behind the table.
    const signs = {};
    function sign(table, label, x, z, ry, mode, pw = 2.3) {
      const faces = [];
      const fx = Math.sin(ry), fz = Math.cos(ry);
      if (mode === "wall") {
        kit.model({ x, z, ry, y: 2.07, parts: [
          { w: pw + 0.12, h: 0.86, d: 0.08, r: 0.035, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } },
          { w: pw - 0.02, h: 0.72, d: 0.04, y: 0.07, z: 0.04, r: 0.015, color: "#1c0f0d" },
        ] });
        faces.push(kit.text({ text: label, size: 54, w: pw - 0.14, h: 0.62, color: "#ffe6a8", x: x + fx * 0.09, y: 2.5, z: z + fz * 0.09, ry, px: 720,
          live: { casino: "sign", table, label } }));
      } else {
        kit.model({ x, z, ry, parts: [
          { shape: "cyl", r: 0.17, h: 0.04, sides: 18, color: "#1c0f0d" },
          { shape: "cyl", r: 0.03, h: 1.3, y: 0.04, sides: 10, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } },
          { w: 1.06, h: 0.52, d: 0.08, y: 1.28, r: 0.035, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } },
          { w: 0.96, h: 0.42, d: 0.1, y: 1.33, r: 0.02, color: "#1c0f0d" },
        ] });
        for (const k of [1, -1]) faces.push(kit.text({ text: label, size: 54, w: 0.94, h: 0.4, color: "#ffe6a8",
          x: x + fx * 0.052 * k, y: 1.54, z: z + fz * 0.052 * k, ry: k > 0 ? ry : ry + Math.PI, px: 480, live: { casino: "sign", table, label } }));
      }
      const s = { set: text => faces.forEach(f => f.set(text)) };
      s.set(label + "\nOpen");
      signs[table] = { s, label, key: "" };
      return s;
    }

    // ---- The money wheel: upright on the north wall ----
    const wheel = moneyWheel(kit, 0, -D / 2 + 0.55);
    board(kit, { text: "ACE CASINO", x: 0, y: 5.35, z: -D / 2 + 0.05, w: 6.4, h: 1.0, frame: GOLD, inset: "#2a0f12", color: "#ffd98a", size: 150 });
    sign("casino-wheel-1", "Money Wheel", -2.9, -D / 2 + 0.06, 0, "wall", 1.7);
    kit.use({ x: 0, z: -D / 2 + 3.2, r: 2, label: "Play the money wheel", onUse: () => openTable("casino-wheel-1", "Money Wheel") });

    // ---- Middle of the floor: roulette, craps and baccarat ----
    const roulette = rouletteTable(kit, -5.5, -4.5);
    sign("casino-roulette-1", "Roulette", -5.5 + 2.05, -5.75, 0, "stand");
    kit.use({ x: -5.5, z: -2.9, r: 2.3, label: "Play roulette", onUse: () => openTable("casino-roulette-1", "Roulette") });

    crapsTable(kit, 5.5, -4.5);
    sign("casino-craps-1", "Craps", 5.5 - 2.15, -5.85, 0, "stand");
    kit.use({ x: 5.5, z: -2.9, r: 2.3, label: "Play craps", onUse: () => openTable("casino-craps-1", "Craps") });

    ovalTable(kit, -5.5, 3.2, 2.6, 1.4, FELT_RED, "BACCARAT", 0);
    sign("casino-baccarat-1", "Baccarat", -5.5 + 1.6, 2.15, 0, "stand");
    kit.use({ x: -5.5, z: 4.9, r: 2.2, label: "Play baccarat", onUse: () => openTable("casino-baccarat-1", "Baccarat") });

    // ---- West: blackjack.  East: hold'em ----
    for (const [i, z] of [[1, -4], [2, 3.5]]) {
      const t = "casino-blackjack-" + i, title = i === 1 ? "Blackjack" : "Blackjack (second table)";
      blackjackTable(kit, -W / 2 + 2.2, z);
      sign(t, title, -W / 2 + 0.06, z < 0 ? -3.05 : 3.05, Math.PI / 2, "wall", 2.0);   // between the wall pillars (z 0 and ±4.4)
      kit.use({ x: -W / 2 + 4.2, z, r: 2.2, label: i === 1 ? "Play blackjack" : "Play blackjack (table 2)", onUse: () => openTable(t, title) });
    }
    for (const [i, z] of [[1, -4], [2, 3.5]]) {
      const t = "casino-holdem-" + i, title = i === 1 ? "Hold'em $1/$2" : "High Rollers Hold'em";
      ovalTable(kit, W / 2 - 3.4, z, 2.8, 1.5, i === 1 ? FELT : FELT_BLUE, "HOLD'EM", -Math.PI / 2, 6);   // the word reads from the room side
      sign(t, title, W / 2 - 0.06, z < 0 ? -3.05 : 3.05, -Math.PI / 2, "wall", 2.0);
      kit.use({ x: W / 2 - 3.4, z, r: 2.6, label: "Play " + title, onUse: () => openTable(t, title) });
    }

    // ---- The slot bank: both sides of the door ----
    const reels = [];
    const per = mobile ? 3 : 5;
    const slots = slotsLink(kit);
    for (const side of [-1, 1]) {
      for (let i = 0; i < per; i++) {
        const x = side * (3.4 + i * 1.3);
        const m = slotMachine(kit, x, D / 2 - 0.75, i + (side > 0 ? 10 : 0), slots, () => openTable("casino-slots", "Slots"));
        reels.push(m);
        kit.use({ x, z: D / 2 - 1.9, r: 0.95, label: "Play the slots", onUse: m.sit });
      }
    }
    kit.onLeave(() => { reels.forEach(m => m.leave()); slots.close(); });
    const jackpot = [-1, 1].map(side => kit.canvas({ w: 4.6, h: 0.9, px: 900, x: side * (3.4 + (per - 1) * 0.65), y: 3.5, z: D / 2 - 0.12, ry: Math.PI,
      live: { casino: "jackpot" }, draw: (ctx, w, h) => drawJackpot(ctx, w, h, state.jackpot) }));

    // ---- The cashier: your wallet, and the lobby (every table, the leaderboard and the big wins) ----
    const BR = { metalness: 0.45, roughness: 0.5 };
    kit.model({ x: 5.5, z: 3.0, parts: [
      { w: 2.6, h: 0.12, d: 0.66, z: 0.2, r: 0.03, color: "#1c0f0d" },
      { w: 2.6, h: 0.95, d: 0.7, y: 0.1, z: 0.2, r: 0.05, color: "#4a2218" },
      { w: 2.8, h: 0.08, d: 0.88, y: 1.03, z: 0.2, r: 0.035, color: GOLD, matOpts: BR },
      ...[-1.2, 1.2].map(sx => ({ shape: "cyl", r: 0.05, h: 1.9, x: sx, y: 1.1, sides: 12, color: GOLD, matOpts: BR })),
      { w: 2.36, h: 1.3, d: 0.08, y: 1.65, z: -0.02, r: 0.03, color: "#1c0f0d" },
    ], block: { w: 2.6, d: 0.7, h: 1.1 } });
    kit.block({ x: 5.5, z: 3.2, w: 2.6, d: 0.7, h: 1.1 });
    const walletScreen = kit.canvas({ w: 2.2, h: 1.2, px: 600, x: 5.5, y: 2.3, z: 3.05, live: { casino: "wallet" },
      draw: (ctx, w, h) => drawWallet(ctx, w, h, state.wallet) });
    kit.text({ text: "Everyone gets $100 of play money for every hour\nthe server's up. Walk up to a table and press E.", size: 28, w: 2.5, h: 0.42,
      color: "#e5e7eb", bg: "rgba(14,8,10,.9)", x: 5.5, y: 0.6, z: 3.56, px: 900 });
    kit.use({ x: 5.5, z: 4.6, r: 1.8, label: "Open the casino lobby", onUse: () => openTable("", "ACE Casino") });
    // the cage round the cashier: a back panel, brass bars on the sides and a CASHIER plaque on top
    {
      const parts = [
        { w: 2.9, h: 3.1, d: 0.14, z: -0.45, r: 0.05, color: "#4a1a20" },
        { w: 3.0, h: 0.16, d: 1.04, y: 3.0, r: 0.05, color: "#2a1418" },
        { w: 2.3, h: 0.54, d: 0.08, y: 3.1, z: 0.04, r: 0.03, color: GOLD, matOpts: BR },
      ];
      for (const sx of [-1.4, 1.4]) for (let k = 0; k < 4; k++) parts.push({ shape: "cyl", x: sx, z: -0.25 + k * 0.22, y: 1.1, r: 0.018, h: 1.9, sides: 8, color: GOLD, matOpts: BR });
      kit.model({ x: 5.5, z: 3.0, parts });
      kit.block({ x: 5.5, z: 2.55, w: 2.9, d: 0.14, h: 3.1 });
    }
    kit.text({ text: "CASHIER", size: 90, w: 2.0, h: 0.42, color: "#ffe6a8", bg: "#1c0f0d", radius: 8, x: 5.5, y: 3.37, z: 3.1, px: 640 });
    kit.lamp({ x: 5.5, y: 2.9, z: 3.9, color: "#ffd6a0", intensity: 3, distance: 4.5 });

    // ---- North-east: the bar, with Video Poker machines set into the bar top ----
    const vp = bar(kit, 10.1, -9.9, mobile ? 2 : 3);
    vp.forEach(m => kit.use({ x: m.x, z: m.z + 0.9, r: 0.75, label: "Play video poker", onUse: () => openTable("casino-videopoker", "Video Poker") }));

    // ---- North-west: a lounge with the High Rollers board ----
    kit.rug({ x: -10.3, z: -9.5, w: 4.6, d: 3.6, color: "#3a1418" });
    kit.rug({ x: -10.3, z: -9.5, y: 0.003, w: 4.3, d: 3.3, color: "#6d2a2a" });
    sofa(kit, { x: -10.3, z: -10.85, ry: 0, len: 2.2, color: "#7a2230", cushions: 2 });
    armchair(kit, { x: -8.3, z: -9.3, ry: -Math.PI / 2, color: "#7a2230" });
    lowTable(kit, { x: -10.3, z: -9.4, w: 1.1, d: 0.6, h: 0.4 });
    floorLamp(kit, { x: -12.9, z: -10.9 });
    plant(kit, { x: -12.9, z: -7.9, size: 1.2 });
    plant(kit, { x: 12.9, z: -7.9, size: 1.2 });
    kit.rbox({ x: -10, z: -D / 2 + 0.06, y: 1.5, w: 3.36, d: 0.1, h: 2.0, r: 0.04, color: GOLD, shadow: false, matOpts: BR });
    const rollers = kit.canvas({ w: 3.15, h: 1.86, px: 900, x: -10, y: 2.5, z: -D / 2 + 0.12, lit: true, live: { casino: "rollers" },
      draw: (ctx, w, h) => drawRollers(ctx, w, h, state.wallet) });
    kit.use({ x: -10.3, z: -8.0, r: 1.6, label: "Open the casino lobby", onUse: () => openTable("", "ACE Casino") });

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
      if (EXPORT) return;
      try {
        const me = kit.me();
        const r = await fetch(base + "/api/wallet", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playerId: me.id, name: me.name || "Guest" }) });
        const d = await r.json();
        if (typeof d.balance === "number") { state.wallet = d; walletScreen.redraw(); rollers.redraw(); }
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
      for (const r of reels) r.tick(dt, t, !mobile);
    });

    // ---- Tables open in a window over the room ----
    function openTable(code, title) {
      let frame = null;
      // Closing the window stands you up first (a hold'em seat cashes out at once instead of after a while).
      const stand = () => { try { frame.contentWindow.Casino.leave(); } catch { /* not loaded yet */ } };
      const esc = e => { if (e.key === "Escape") stand(); };
      const onMsg = e => { if (frame && e.source === frame.contentWindow && e.data && e.data.type === "ace-casino-close") p.close(); };
      const p = kit.panel({ title, wide: true,
        html: `<iframe src="../cards-and-boards/casino/?${code ? "t=" + encodeURIComponent(code) + "&" : ""}embed=1" title="${title.replace(/"/g, "")}" allow="autoplay; clipboard-write"
          style="display:block;width:100%;height:100%;border:0;border-radius:18px;background:#08060a"></iframe>`,
        onClose: () => {
          window.removeEventListener("message", onMsg);
          document.removeEventListener("keydown", esc, { capture: true });
          setTimeout(poll, 600);
        } });
      frame = p.el.querySelector("iframe");
      const box = p.el.closest(".panel");
      if (box) {
        // One bar only: the table's own (with its Close button), so it feels like part of the room, not another page.
        Object.assign(box.style, { width: "min(1320px, 98vw)", height: "min(900px, 94dvh)", maxHeight: "94dvh", overflow: "hidden" });
        const head = box.querySelector("header");
        if (head) head.style.display = "none";
      }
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
  chunkyStool(kit, { x, z, h: 0.72, color: "#8a2232" });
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
    kit.mat(RAIL, { roughness: 0.7, flat: false }));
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
  const base = new THREE.Mesh(kit.pk.rbox(w * 0.6, top - 0.15, d * 0.45, 0.05), kit.mat(WOOD, { flat: false }));
  base.position.y = (top - 0.15) / 2;
  g.add(base);
  const foot = new THREE.Mesh(kit.pk.rbox(w * 0.68, 0.08, d * 0.55, 0.03), kit.mat("#1c0f0d", { flat: false }));
  foot.position.y = 0.04;
  g.add(foot);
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
  kit.model({ x: cx, z, y: top - 0.03, parts: [{ shape: "lathe", points: [[0, 0], [0.56, 0], [0.6, 0.04], [0.6, 0.09], [0.55, 0.115], [0.5, 0.1], [0, 0.1]], sides: 32, color: WOOD }] });
  const wheel = new THREE.Group();
  wheel.position.set(cx, top + 0.085, z);                  // 5 mm above the wooden bowl's top (flush, the two flickered)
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
  kit.add(moving(wheel));
  const bowl = new THREE.Group();
  bowl.position.set(cx, top + 0.1, z);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), kit.mat("#f8f8f8", { flat: false, roughness: 0.2 }));
  ball.position.set(0.36, 0.02, 0);
  bowl.add(ball);
  kit.add(moving(bowl));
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
  for (const [dx, dz, ry] of [[0.3, -0.1, 0.4], [0.46, 0.05, 1.1]]) kit.rbox({ x: x + dx, z: z + dz, y: 0.93, w: 0.09, d: 0.09, h: 0.09, r: 0.018, ry, color: "#efe9df" });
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
    kit.mat(RAIL, { roughness: 0.7, flat: false }));
  rail.rotation.x = -Math.PI / 2;
  rail.position.y = 0.74;
  g.add(rail);
  const felt = new THREE.Mesh(new THREE.ShapeGeometry(shape, 18), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  const uv = felt.geometry.attributes.uv, pos = felt.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / (2 * R) + 0.5, 1 + pos.getY(i) / R);   // the shape runs y = 0 (dealer) to -R (players)
  felt.scale.set(0.93, 0.93, 1);
  felt.rotation.x = -Math.PI / 2;
  felt.position.y = 0.925;
  g.add(felt);
  const base = new THREE.Mesh(kit.pk.rbox(1.6, 0.72, 0.7, 0.05), kit.mat(WOOD, { flat: false }));
  base.position.set(0, 0.36, 0.5);
  g.add(base);
  // chip tray on the dealer's side
  const tray = new THREE.Mesh(kit.pk.rbox(0.8, 0.06, 0.22, 0.02), kit.mat("#1c1416", { flat: false }));
  tray.position.set(0, 0.92, -0.05 + 0.16);
  g.add(tray);
  ["#c8434a", "#3a8a50", "#3a6fb0", "#26222a", "#8a4ab0"].forEach((col, i) => {
    const st = new THREE.Mesh(kit.pk.cyl(0.05, 0.08, 16, 0.008), kit.mat(col, { flat: false }));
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
  kit.model({ x, z: z - 0.15, parts: [
    { w: 1.7, h: 0.22, d: 0.7, r: 0.06, color: "#2a1612" },
    { w: 0.56, h: cy, d: 0.34, y: 0.2, r: 0.06, color: "#4a2218" },
  ] });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.07, 0.1, 12, 64), kit.mat(GOLD, { metalness: 0.45, roughness: 0.5, flat: false }));
  ring.position.set(x, cy, z + 0.06);
  kit.add(ring);
  const hub = new THREE.Mesh(kit.pk.cyl(0.2, 0.12, 24, 0.03), kit.mat(GOLD, { metalness: 0.45, roughness: 0.5, flat: false }));
  hub.rotation.x = Math.PI / 2; hub.position.set(x, cy, z + 0.1);
  kit.add(hub);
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
  kit.add(moving(wheel));
  const flap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 12), kit.mat("#f4e4c1", { flat: false }));
  flap.rotation.z = Math.PI;
  flap.position.set(x, cy + r + 0.2, z + 0.14);
  kit.add(flap);
  kit.block({ x, z: z - 0.1, w: 1.8, d: 0.8, h: cy });
  return wheel;
}

// ---- Slot machines you play on their own screen ---------------------------------------------------------------------
// Each machine's screen is a canvas: jackpot, five reels, your bet, SPIN, AUTO, your balance and a pay table. Walk up
// and press E (or click the screen): the camera moves in to the screen and you play by clicking it (Space spins).
// The spins themselves happen on the games server (the "casino-slots" room), the same as the website's slots.

const SYMS = ["J", "Q", "K", "A", "gem", "bell", "crown", "seven", "wild", "coin"];
const LINE_COLOURS = ["#ff4fa0", "#f0c560", "#22d3ee", "#2fc178", "#a78bfa", "#ff8a24", "#e5484d", "#3e7bfa", "#ffffff", "#b4ff6a"];
const SW = 640, SH = 834;                                   // screen canvas size (0.86 m x 1.12 m)
const REEL = { x: 22, y: 128, w: 596, h: 390 };              // the reel window on the screen
const BUTTONS = {
  minus: { x: 22, y: 588, w: 70, h: 70 }, plus: { x: 210, y: 588, w: 70, h: 70 },
  spin: { x: 296, y: 580, w: 200, h: 86 }, auto: { x: 510, y: 588, w: 108, h: 70 },
  pays: { x: 22, y: 770, w: 180, h: 50 }, back: { x: 438, y: 770, w: 180, h: 50 },
};

let artPromise = null;
function slotArt() {                                         // the symbols, drawn from the casino's own SVG art
  if (!artPromise) {
    artPromise = new Promise(resolve => {
      const done = () => {
        const imgs = {};
        let left = SYMS.length;
        for (const k of SYMS) {
          const img = new Image();
          img.onload = img.onerror = () => { if (--left === 0) resolve(imgs); };
          img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(window.AceSlotArt.file(k));
          imgs[k] = img;
        }
      };
      if (window.AceSlotArt) return done();
      const s = document.createElement("script");
      s.src = "../cards-and-boards/casino/tables/slot-art.js?v=20261204c";
      s.onload = done;
      s.onerror = () => resolve(null);
      document.head.append(s);
    });
  }
  return artPromise;
}

const rnd = () => SYMS[Math.floor(Math.random() * SYMS.length)];
const inBox = (b, x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
const ease = t => 1 - Math.pow(1 - t, 3);

// One connection to the slots room for the whole casino, opened the first time someone sits at a machine.
function slotsLink(kit) {
  const L = { socket: null, state: null, listeners: new Set(), joined: false };
  L.open = () => {
    if (L.socket) return;
    const s = L.socket = kit.live.connect();
    const join = () => s.emit("join", { playerId: kit.me().id, name: kit.me().name || "Guest", room: "casino-slots" }, r => {
      L.joined = !(r && r.error);
      if (r && r.error) kit.toast(r.error);
    });
    s.on("connect", join);
    s.on("state", st => { L.state = st; L.listeners.forEach(fn => fn(st)); });
  };
  L.close = () => { if (L.socket) { L.socket.disconnect(); L.socket = null; L.joined = false; } };
  L.spin = bet => new Promise(resolve => {
    if (!L.socket || !L.socket.connected) return resolve("The casino isn't connected yet. Try again in a second.");
    L.socket.timeout(6000).emit("action", { type: "spin", bet }, (err, res) => resolve(err ? "The casino didn't answer." : res && res.error));
  });
  return L;
}

function slotMachine(kit, x, z, seed, link, onFallback) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = Math.PI;                                    // the front faces into the room (-z)
  const body = kit.mat("#3a2030", { flat: false }), trim = kit.mat(GOLD, { metalness: 0.45, roughness: 0.5, flat: false }), dark = kit.mat("#1c1218", { flat: false });
  const rb = kit.pk.rbox;
  const add = (geo, m, px, py, pz, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.rotation.x = rx; o.castShadow = !kit.mobile; g.add(o); return o; };
  add(rb(1.04, 0.1, 0.78, 0.03), dark, 0, 0.05, 0);
  add(rb(1, 0.9, 0.75, 0.05), body, 0, 0.53, 0);
  add(rb(1, 0.12, 0.46, 0.04), trim, 0, 1.0, 0.15, 0.3);
  add(rb(1, 1.3, 0.5, 0.05), body, 0, 1.68, -0.1);
  add(rb(1.08, 0.34, 0.6, 0.06), trim, 0, 2.46, -0.08);
  for (const sx of [-0.52, 0.52]) add(rb(0.06, 1.34, 0.54, 0.025), trim, sx, 1.68, -0.1);
  add(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 10), kit.mat("#b8b0a4", { metalness: 0.45, roughness: 0.45, flat: false }), 0.58, 1.5, 0.0);
  add(new THREE.SphereGeometry(0.075, 16, 12), kit.mat("#c8434a", { flat: false, roughness: 0.6 }), 0.58, 1.78, 0.0);

  const SCREEN_Y = 1.68, SCREEN_FRONT = 0.155;
  const M = {                                                // this machine's own state
    active: false, art: null, reels: [0, 1, 2, 3, 4].map(() => ({ col: [rnd(), rnd(), rnd()], anim: null })),
    bet: Number(kit.live.store.get("casino-slot-bet")) || 1, bets: [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000],
    auto: false, pays: false, msg: "", wins: [], hits: new Set(), seen: null, spinning: false, shown: null, flash: 0,
    attract: 3 + (seed % 7) * 1.7, dirty: true,
  };
  const screen = kit.canvas({ w: 0.86, h: 1.12, px: SW, x: 0, y: 0, z: 0, draw: (ctx) => drawScreen(ctx, M, link) });
  kit.root.remove(screen.mesh);
  screen.mesh.position.set(0, SCREEN_Y, SCREEN_FRONT);
  g.add(screen.mesh);
  const topSign = kit.canvas({ w: 0.98, h: 0.26, px: 300, draw: (ctx, W, H) => {
    ctx.fillStyle = "#2a0f14"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#ffd43b"; ctx.font = "700 54px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(["LUCKY ACE", "GOLD RUSH", "ACE HIGH", "JACKPOT"][seed % 4], W / 2, H / 2);
  } });
  kit.root.remove(topSign.mesh);
  topSign.mesh.position.set(0, 2.46, 0.225);
  g.add(topSign.mesh);
  kit.add(g);
  kit.block({ x, z, w: 1.05, d: 0.8, h: 2.6 });
  stool(kit, x, z - 1.0);
  slotArt().then(a => { M.art = a; M.dirty = true; });

  // ---- Playing ----
  const screenZ = z - SCREEN_FRONT;                          // world z of the screen's face
  let focus = null;
  function sit() {
    if (!kit.focus || !kit.click) return onFallback();
    if (M.active) return;
    link.open();
    M.active = true;
    M.pays = false;
    M.msg = link.state ? "Press SPIN (or Space) to play" : "Connecting…";
    M.dirty = true;
    const fov = 50, t = Math.tan((fov / 2) * Math.PI / 180), aspect = innerWidth / Math.max(1, innerHeight);
    const dist = Math.max(0.64 / t, 0.5 / (t * aspect)) + 0.05;
    focus = kit.focus({ x, y: SCREEN_Y, z: screenZ - dist, look: [x, SCREEN_Y, screenZ], fov, onExit: stand });
    addEventListener("keydown", onKey);
  }
  function stand() {
    if (!M.active) return;
    M.active = false;
    M.auto = false;
    focus = null;
    removeEventListener("keydown", onKey);
    M.dirty = true;
  }
  function leave() { if (focus) { focus.release(); stand(); } }
  function onKey(e) {
    if (e.code === "Space" && !e.target.closest?.("input, textarea")) { e.preventDefault(); spin(); }
  }
  async function spin() {
    if (M.spinning || !M.active) return;
    const st = link.state;
    if (!st) { M.msg = "Connecting…"; M.dirty = true; return; }
    if (st.balance < M.bet) { M.auto = false; M.msg = "Not enough for that bet"; M.dirty = true; window.AceFX?.sound?.("buzz"); return; }
    M.spinning = true;
    M.shown = st.balance - M.bet;                             // your balance waits for the reels to stop
    M.wins = []; M.hits.clear(); M.msg = "Good luck…";
    M.reels.forEach(r => { r.anim = { spinning: true, t0: performance.now() }; });
    M.dirty = true;
    window.AceFX?.sound?.("chip");
    const err = await link.spin(M.bet);
    if (err) {
      M.spinning = false; M.auto = false; M.shown = null; M.msg = err;
      M.reels.forEach(r => { r.anim = null; });
      M.dirty = true;
    }
  }
  function result(sp, st) {                                  // the server's answer: stop the reels on it
    const now = performance.now();
    M.reels.forEach((r, i) => {
      const filler = Array.from({ length: 10 + i * 4 }, rnd);
      r.anim = { strip: [...sp.grid[i], ...filler, ...r.col], t0: now, dur: 700 + i * 260 };
      r.col = [...sp.grid[i]];
    });
    M.pending = { sp, st, at: now + 700 + 4 * 260 };
  }
  function landed() {
    const { sp, st } = M.pending;
    M.pending = null;
    M.spinning = false;
    M.shown = null;
    M.wins = sp.wins.map(w => ({ line: st.lines[w.line], colour: LINE_COLOURS[w.line % LINE_COLOURS.length], count: w.count }));
    M.hits.clear();
    M.wins.forEach(w => w.line.slice(0, w.count).forEach((row, c) => M.hits.add(c + ":" + row)));
    if (sp.coins >= 3) sp.grid.forEach((col, c) => col.forEach((k, row) => { if (k === "coin") M.hits.add(c + ":" + row); }));
    if (sp.jackpot) { M.msg = "JACKPOT! " + money(sp.jackpot); M.auto = false; M.flash = 3; window.AceFX?.sound?.("fanfare"); }
    else if (sp.won) {
      M.msg = "WIN " + money(sp.won) + (sp.coins >= 3 ? ` · ${sp.coins} coins` : "");
      M.flash = sp.won >= sp.bet * 15 ? 2.5 : 1;
      if (sp.won >= sp.bet * 15) M.auto = false;
      window.AceFX?.sound?.(sp.won > sp.bet ? "win" : "chime");
    } else M.msg = "No win this time";
    M.dirty = true;
    if (M.auto) setTimeout(() => { if (M.auto && M.active) spin(); }, sp.won ? 1300 : 650);
  }
  link.listeners.add(st => {
    if (st.bets && st.bets.length) M.bets = st.bets;
    if (!M.bets.includes(M.bet)) M.bet = M.bets[0];
    const sp = st.spin;
    if (sp && M.seen !== sp.id) {
      const fresh = M.seen !== null || M.spinning;
      M.seen = sp.id;
      if (fresh && M.active && M.spinning) result(sp, st);
    }
    if (M.active && M.msg === "Connecting…") M.msg = "Press SPIN (or Space) to play";
    M.dirty = true;
  });
  function press(px, py) {
    if (!M.active) return sit();
    const b = BUTTONS;
    const step = d => { const i = M.bets.indexOf(M.bet); M.bet = M.bets[Math.max(0, Math.min(M.bets.length - 1, i + d))]; kit.live.store.set("casino-slot-bet", String(M.bet)); window.AceFX?.sound?.("chip"); };
    if (inBox(b.back, px, py)) return leave();
    if (inBox(b.pays, px, py)) { M.pays = !M.pays; M.dirty = true; return; }
    if (M.pays) { M.pays = false; M.dirty = true; return; }
    if (M.spinning) return;
    if (inBox(b.minus, px, py)) step(-1);
    else if (inBox(b.plus, px, py)) step(1);
    else if (inBox(b.auto, px, py)) { M.auto = !M.auto; if (M.auto) spin(); }
    else if (inBox(b.spin, px, py) || inBox(REEL, px, py)) spin();
    M.dirty = true;
  }
  if (kit.click) kit.click(screen.mesh, hit => hit.uv && press(hit.uv.x * SW, (1 - hit.uv.y) * SH));

  return {
    sit, leave,
    get active() { return M.active; },
    tick(dt, t, attractOn) {
      const now = performance.now();
      let moving = false;
      for (const r of M.reels) if (r.anim) moving = true;
      if (M.pending && now >= M.pending.at) landed();
      if (M.flash > 0) { M.flash = Math.max(0, M.flash - dt); moving = true; }
      if (!M.active && attractOn && !moving && t > M.attract) {   // nobody's here: spin on its own now and then
        M.attract = t + 7 + Math.random() * 9;
        const now2 = performance.now();
        M.reels.forEach((r, i) => {
          const col = [rnd(), rnd(), rnd()];
          r.anim = { strip: [...col, ...Array.from({ length: 8 + i * 3 }, rnd), ...r.col], t0: now2, dur: 600 + i * 220 };
          r.col = col;
        });
        moving = true;
      }
      for (const r of M.reels) if (r.anim && r.anim.strip && now - r.anim.t0 >= r.anim.dur) r.anim = null;
      if (moving || M.dirty) { M.dirty = false; screen.redraw(); }
    },
  };
}

function drawScreen(ctx, M, link) {
  const st = link.state;
  const W = SW, H = SH;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#5a0c3f"); bg.addColorStop(0.6, "#2a0620"); bg.addColorStop(1, "#1a0314");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#f0c560"; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  // jackpot
  const jg = ctx.createRadialGradient(W / 2, 0, 10, W / 2, 0, 360);
  jg.addColorStop(0, "#ff7ab8"); jg.addColorStop(1, "#8a0f4f");
  ctx.fillStyle = jg; round(ctx, 22, 18, W - 44, 96, 18); ctx.fill();
  ctx.strokeStyle = "#f0c560"; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = "#ffe1ef"; ctx.font = "700 18px Rajdhani, sans-serif";
  ctx.fillText("P R O G R E S S I V E   J A C K P O T", W / 2, 40);
  ctx.fillStyle = "#fff"; ctx.shadowColor = "#ff4fa0"; ctx.shadowBlur = 18; ctx.font = "700 56px Rajdhani, sans-serif";
  ctx.fillText(money(st ? st.jackpot : 2500), W / 2, 82); ctx.shadowBlur = 0;

  // reels (or the pay table)
  ctx.fillStyle = "#12020d"; round(ctx, REEL.x - 6, REEL.y - 6, REEL.w + 12, REEL.h + 12, 16); ctx.fill();
  if (M.pays && st && st.pays) drawPays(ctx, M, st);
  else drawReels(ctx, M);

  // message
  // A win glows gold to white and back, slowly (no on/off flashing).
  const k = M.flash > 0 ? (Math.sin(M.flash * 4) + 1) / 2 : 0;
  ctx.fillStyle = k ? `rgb(255,${Math.round(212 + 43 * k)},${Math.round(59 + 196 * k)})` : M.msg.startsWith("WIN") || M.msg.startsWith("JACKPOT") ? "#ffd43b" : "#ffe1ef";
  ctx.font = `700 ${M.msg.startsWith("JACKPOT") ? 44 : 34}px Rajdhani, sans-serif`;
  ctx.fillText(M.active ? M.msg : "PRESS E OR CLICK TO PLAY", W / 2, 553);

  // controls
  const b = BUTTONS, dim = M.spinning || !M.active;
  const coin = (box, label) => {
    ctx.fillStyle = dim ? "#6b5a3a" : "#e7b84a"; ctx.beginPath(); ctx.arc(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#2a1503"; ctx.font = "700 48px Rajdhani, sans-serif"; ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 2);
  };
  coin(b.minus, "−"); coin(b.plus, "+");
  ctx.fillStyle = "#c9a7b8"; ctx.font = "700 16px Rajdhani, sans-serif"; ctx.fillText("BET", 151, 600);
  ctx.fillStyle = "#f0c560"; ctx.font = "700 36px Rajdhani, sans-serif"; ctx.fillText(money(M.bet), 151, 634);
  const sg = ctx.createLinearGradient(0, b.spin.y, 0, b.spin.y + b.spin.h);
  sg.addColorStop(0, dim ? "#7a4060" : "#ff9ccc"); sg.addColorStop(1, dim ? "#4a1a33" : "#c2185b");
  ctx.fillStyle = sg; round(ctx, b.spin.x, b.spin.y, b.spin.w, b.spin.h, 43); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.font = "700 44px Rajdhani, sans-serif"; ctx.fillText(M.spinning ? "…" : "SPIN", b.spin.x + b.spin.w / 2, b.spin.y + b.spin.h / 2 + 2);
  ctx.fillStyle = M.auto ? "#ff4fa0" : "rgba(255,255,255,.08)"; round(ctx, b.auto.x, b.auto.y, b.auto.w, b.auto.h, 35); ctx.fill();
  ctx.strokeStyle = "#f0c560"; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.font = "700 26px Rajdhani, sans-serif"; ctx.fillText("AUTO", b.auto.x + b.auto.w / 2, b.auto.y + b.auto.h / 2 + 1);

  // balance (only on the machine you're playing)
  ctx.fillStyle = "rgba(0,0,0,.35)"; round(ctx, 22, 684, W - 44, 70, 14); ctx.fill();
  if (!M.active) {
    ctx.fillStyle = "#c9a7b8"; ctx.font = "700 26px Rajdhani, sans-serif";
    ctx.fillText("10 LINES · BETS $1 TO $1,000 · ACE IS WILD", W / 2, 720);
    return;
  }
  ctx.textAlign = "left"; ctx.fillStyle = "#c9a7b8"; ctx.font = "700 18px Rajdhani, sans-serif"; ctx.fillText("BALANCE", 42, 704);
  ctx.fillStyle = "#ffd43b"; ctx.font = "700 36px Rajdhani, sans-serif";
  ctx.fillText(st ? money(M.shown != null ? M.shown : st.balance) : "…", 42, 734);
  if (st && st.nextPayIn != null) {
    ctx.textAlign = "right"; ctx.fillStyle = "#e5e7eb"; ctx.font = "600 22px Rajdhani, sans-serif";
    ctx.fillText(`+${money(st.hourly || 100)} in ${Math.ceil(st.nextPayIn / 60)} min`, W - 42, 720);
  }
  // footer buttons
  ctx.textAlign = "center";
  const pill = (box, label) => {
    ctx.fillStyle = "rgba(255,255,255,.08)"; round(ctx, box.x, box.y, box.w, box.h, 25); ctx.fill();
    ctx.strokeStyle = "rgba(240,197,96,.6)"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = "700 24px Rajdhani, sans-serif"; ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 1);
  };
  if (M.active) { pill(b.pays, M.pays ? "REELS" : "PAYS"); pill(b.back, "STEP BACK"); }
}

function drawReels(ctx, M) {
  const cw = REEL.w / 5, ch = REEL.h / 3, now = performance.now();
  ctx.save();
  ctx.beginPath(); ctx.rect(REEL.x, REEL.y, REEL.w, REEL.h); ctx.clip();
  M.reels.forEach((r, c) => {
    const x = REEL.x + c * cw;
    ctx.fillStyle = "#fffaf0"; ctx.fillRect(x + 3, REEL.y, cw - 6, REEL.h);
    let list = r.col, off = 0;
    if (r.anim && r.anim.spinning) {                         // waiting for the server: a blur of symbols
      list = Array.from({ length: 4 }, (_, i) => SYMS[(Math.floor(now / 55) + i * 3 + c * 7) % SYMS.length]);
      off = ((now / 55) % 1) * ch - ch;
    } else if (r.anim && r.anim.strip) {
      const p = Math.min(1, (now - r.anim.t0) / r.anim.dur);
      const n = r.anim.strip.length - 3;
      list = r.anim.strip;
      off = -n * ch * (1 - ease(p));
    }
    list.forEach((k, row) => {
      const y = REEL.y + off + row * ch;
      if (y > REEL.y + REEL.h || y + ch < REEL.y) return;
      if (!r.anim && M.hits.has(c + ":" + row)) { ctx.fillStyle = "rgba(255,212,59,.45)"; ctx.fillRect(x + 3, y, cw - 6, ch); }
      const img = M.art && M.art[k];
      const s = Math.min(cw, ch) * 0.82;
      if (img && img.complete && img.naturalWidth) ctx.drawImage(img, x + (cw - s) / 2, y + (ch - s) / 2, s, s);
      else { ctx.fillStyle = "#333"; ctx.font = "700 40px sans-serif"; ctx.fillText(k[0].toUpperCase(), x + cw / 2, y + ch / 2); }
    });
  });
  ctx.restore();
  if (!M.spinning) for (const w of M.wins) {                 // the winning lines
    ctx.strokeStyle = w.colour; ctx.lineWidth = 7; ctx.lineCap = ctx.lineJoin = "round"; ctx.globalAlpha = 0.85;
    ctx.beginPath();
    w.line.forEach((row, c) => { const px = REEL.x + c * cw + cw / 2, py = REEL.y + row * ch + ch / 2; c ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.stroke(); ctx.globalAlpha = 1;
  }
}

function drawPays(ctx, M, st) {
  const rows = Object.entries(st.pays).reverse();
  const top = REEL.y + 12, lh = (REEL.h - 50) / (rows.length + 1);
  ctx.font = "700 22px Rajdhani, sans-serif";
  ctx.fillStyle = "#c9a7b8";
  ["×3", "×4", "×5"].forEach((t, i) => ctx.fillText(t, REEL.x + 250 + i * 120, top + 6));
  [...rows, ["coin", null]].forEach(([k, p], i) => {
    const y = top + 30 + i * lh;
    const img = M.art && M.art[k];
    if (img && img.complete) ctx.drawImage(img, REEL.x + 90, y - lh * 0.45, lh * 0.9, lh * 0.9);
    ctx.fillStyle = "#f0c560";
    const vals = p ? p.map(v => v / 10) : [st.scatter[3], st.scatter[4], "JACKPOT"];
    vals.forEach((v, j) => { ctx.fillStyle = v === "JACKPOT" ? "#ff7ab8" : "#f0c560"; ctx.fillText(String(v), REEL.x + 250 + j * 120, y); });
  });
  ctx.fillStyle = "#c9a7b8"; ctx.font = "600 18px Rajdhani, sans-serif";
  ctx.fillText("Times your bet. ACE is wild. Gold coins pay anywhere.", SW / 2, REEL.y + REEL.h - 16);
}

function round(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

function chandelier(kit, x, H, z) {
  // a static brass ring with shaded candle bulbs, hung on a rod; its light is baked onto the room
  const y = H - 1.3, n = 8, parts = [
    { shape: "cyl", r: 0.02, h: 1.3, y: 0.05, sides: 8, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } },
    { shape: "lathe", points: [[0, -0.2], [0.12, -0.16], [0.16, -0.05], [0.1, 0.06], [0, 0.08]], sides: 18, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } },
  ];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, cx = Math.cos(a) * 0.7, cz = Math.sin(a) * 0.7;
    parts.push({ w: 0.62, h: 0.04, d: 0.04, x: cx / 2, z: cz / 2, ry: -a, r: 0.015, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } });
    parts.push({ shape: "cyl", r: 0.05, h: 0.05, x: cx, z: cz, sides: 10, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } });
    parts.push({ shape: "cyl", r: 0.09, rTop: 0.06, h: 0.16, x: cx, z: cz, y: 0.05, sides: 12, color: C.shade, glow: 0.9 });
  }
  kit.model({ x, z, y, parts });
  kit.lamp({ x, y: y - 0.1, z, color: "#ffd9a0", intensity: kit.mobile ? 9 : 8, distance: 13 });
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
  ctx.fillText(amount == null ? (EXPORT ? money(2500) : "…") : money(amount), W * 0.72, H / 2 + 2);
  ctx.shadowBlur = 0;
}

function drawWallet(ctx, W, H, w) {
  ctx.fillStyle = "#120a0c"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#c9b48a"; ctx.font = "700 34px Rajdhani, sans-serif";
  if (EXPORT && !w) {
    ctx.fillText("PLAY MONEY", W / 2, H * 0.18);
    ctx.fillStyle = "#ffd43b"; ctx.font = "700 96px Rajdhani, sans-serif";
    ctx.fillText("+" + money(100), W / 2, H * 0.47);
    ctx.fillStyle = "#e5e7eb"; ctx.font = "600 30px Rajdhani, sans-serif";
    ctx.fillText("every hour you're here", W / 2, H * 0.78);
    return;
  }
  ctx.fillText("YOUR WALLET", W / 2, H * 0.18);
  ctx.fillStyle = "#ffd43b"; ctx.font = "700 96px Rajdhani, sans-serif";
  ctx.fillText(w ? money(w.balance) : "…", W / 2, H * 0.47);
  if (w && w.nextPayIn != null) {
    const m = Math.ceil(w.nextPayIn / 60);
    ctx.fillStyle = "#e5e7eb"; ctx.font = "600 30px Rajdhani, sans-serif";
    ctx.fillText(`+${money(w.hourly || 100)} in ${m} min`, W / 2, H * 0.78);
  }
}

// ---- The room's shell: coffered ceiling, velvet panels, a dark wood dado and brass sconces ---------------------------
function shell(kit, W, D, H) {
  const { THREE } = kit;
  // ceiling coffers: rounded dark wood beams both ways with a brass edge, merged into two meshes
  const parts = [];
  for (let x = -W / 2 + 4; x < W / 2 - 0.1; x += 4) parts.push({ x, z: 0, y: H - 0.4, w: 0.34, d: D, h: 0.4, r: 0.05, color: "#3a1c16" });
  for (let z = -D / 2 + 4; z < D / 2 - 0.1; z += 4) parts.push({ x: 0, z, y: H - 0.4, w: W, d: 0.34, h: 0.4, r: 0.05, color: "#3a1c16" });
  kit.model({ x: 0, z: 0, parts });
  // velvet panels between the pillars, over a rounded dado with a brass cap rail
  const along = (side, t) => side === "n" ? { x: t, z: -D / 2 + 0.06, ry: 0 } : side === "s" ? { x: t, z: D / 2 - 0.06, ry: Math.PI }
    : side === "e" ? { x: W / 2 - 0.06, z: t, ry: -Math.PI / 2 } : { x: -W / 2 + 0.06, z: t, ry: Math.PI / 2 };
  const segs = [];
  for (let i = -3; i < 3; i++) segs.push(["n", i * 4 + 2, 3.5], ["s", i * 4 + 2, 3.5]);
  for (let i = -2; i < 2; i++) segs.push(["e", i * 4.4 + 2.2, 3.9], ["w", i * 4.4 + 2.2, 3.9]);
  for (const k of [-1, 1]) segs.push(["e", k * 10.45, 2.9], ["w", k * 10.45, 2.9], ["n", k * 13.05, 1.5], ["s", k * 13.05, 1.5]);
  const wall = [];
  for (const [side, t, w] of segs) {
    const a = along(side, t);
    const doorGap = side === "s" && Math.abs(t) < 2.5;
    const dw = doorGap ? w / 2 - 0.9 : w, dx = doorGap ? Math.sign(t) * (w / 4 + 0.45) : 0;
    const c = Math.cos(a.ry), sn = Math.sin(a.ry);
    const P = (lx, lz) => ({ x: a.x + lx * c + lz * sn, z: a.z - lx * sn + lz * c });
    if (!doorGap) wall.push({ ...P(0, 0.02), ry: a.ry, y: 1.25, w: w - 0.1, d: 0.06, h: 3.2, r: 0.03, color: "#6a2230" });
    wall.push({ ...P(dx, 0.05), ry: a.ry, w: dw, d: 0.14, h: 1.05, r: 0.03, color: "#3a1c16" });
    wall.push({ ...P(dx, 0.07), ry: a.ry, y: 1.02, w: dw, d: 0.2, h: 0.07, r: 0.03, color: GOLD, matOpts: { metalness: 0.45, roughness: 0.5 } });
  }
  kit.model({ x: 0, z: 0, parts: wall });
  // a sconce on the pillars; every other one throws light (baked), the rest only glow
  const pill = [];
  for (let i = -3; i <= 3; i++) for (const side of [-1, 1]) if (i !== 0) pill.push([i * 4, side * (D / 2 - 0.3), side < 0 ? 0 : Math.PI, i]);
  for (let i = -2; i <= 2; i++) for (const side of [-1, 1]) pill.push([side * (W / 2 - 0.3), i * 4.4, side < 0 ? Math.PI / 2 : -Math.PI / 2, i]);
  for (const [x, z, ry, i] of pill) sconce(kit, { x, z, y: 3.1, ry, light: (i & 1) === 0, intensity: 1.8, distance: 5 });
}

function velvetRopes(kit, x, z, half, len) {
  const { THREE } = kit;
  const n = 4, rope = kit.mat("#7a1424", { roughness: 0.9, flat: false }), posts = [];
  const BR = { metalness: 0.45, roughness: 0.5 };
  for (const side of [-1, 1]) {
    const px = x + side * half;
    for (let i = 0; i < n; i++) {
      const pz = z - len / 2 + (i / (n - 1)) * len;
      posts.push({ shape: "lathe", x: px, z: pz, points: [[0, 0], [0.16, 0], [0.17, 0.02], [0.12, 0.05], [0.04, 0.08], [0.035, 0.9], [0.05, 0.93], [0.06, 0.98], [0.04, 1.03], [0, 1.04]], sides: 18, color: GOLD, matOpts: BR });
      if (i < n - 1) {
        const seg = len / (n - 1);
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(px, 0.9, pz), new THREE.Vector3(px, 0.62, pz + seg / 2), new THREE.Vector3(px, 0.9, pz + seg));
        const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.03, 8), rope);
        m.userData.noShadow = true;
        kit.add(m);
      }
    }
    kit.block({ x: px, z, w: 0.1, d: len, h: 1 });
  }
  kit.model({ x: 0, z: 0, parts: posts });
}

/** The bar in the north-east corner. Returns where its Video Poker machines are. */
function bar(kit, x, z, machines) {
  const W2 = 5.2, BR = { metalness: 0.45, roughness: 0.5 };
  kit.model({ x, z, parts: [
    { w: W2, h: 0.12, d: 0.7, r: 0.03, color: "#1c0f0d" },
    { w: W2, h: 0.95, d: 0.75, y: 0.1, r: 0.06, color: "#5a2a1e" },
    ...[-2, -1, 0, 1, 2].map(i => ({ w: 0.9, h: 0.6, d: 0.04, x: i * 1.0, y: 0.28, z: 0.38, r: 0.02, color: "#6e3626" })),
    { w: W2 + 0.2, h: 0.08, d: 0.9, y: 1.02, r: 0.035, color: "#7a4a30" },
    { w: W2 + 0.2, h: 0.06, d: 0.06, y: 0.92, z: 0.42, r: 0.025, color: GOLD, matOpts: BR },
  ], block: { w: W2, d: 0.75, h: 1.1 } });
  // the back bar against the wall: a cabinet, shelves of bottles and a THE ACE BAR board
  const bz = -12 + 0.3, n = kit.mobile ? 6 : 11;
  const back = [
    { w: 3.4, h: 1.0, d: 0.5, r: 0.05, color: "#3a1c16" },
    { w: 3.4, h: 1.6, d: 0.08, y: 1.0, z: -0.2, r: 0.03, color: "#4a2a20" },
  ];
  const cols = ["#3f6b3a", "#7a3b1e", "#2f4a6b", "#8a6a2a", "#5a2a3a", "#c8b48a"];
  for (const y of [1.0, 1.55, 2.1]) {
    if (y > 1.0) back.push({ w: 3.3, h: 0.05, d: 0.3, y: y - 0.05, z: -0.05, r: 0.015, color: "#5a3020" });   // the lowest row stands on the counter itself
    for (let i = 0; i < n; i++) {
      const bh = 0.24 + (i % 3) * 0.05, br = 0.05;
      back.push({ shape: "lathe", x: -1.5 + i * (3.0 / (n - 1)), y, z: -0.05, points: [[0, 0], [br, 0], [br, bh * 0.6], [br * 0.4, bh * 0.8], [br * 0.35, bh], [0, bh]], sides: 10, color: cols[(i + y * 10) % 6 | 0] });
    }
  }
  kit.model({ x, z: bz, parts: back, block: { w: 3.4, d: 0.5, h: 1.0 } });
  board(kit, { text: "THE ACE BAR", x, y: 3.05, z: -12 + 0.02, w: 2.6, h: 0.5, frame: GOLD, inset: "#1c0f0d", color: "#ffe6a8", size: 100, px: 900 });
  // a long pendant over the bar top
  kit.model({ x, z: z + 0.1, y: 2.75, parts: [
    ...[-1.8, 1.8].map(dx => ({ shape: "cyl", r: 0.01, h: 3.6, x: dx, y: 0.2, sides: 6, color: C.iron })),
    { w: 4.4, h: 0.2, d: 0.34, r: 0.06, color: "#3a1c16" },
    { w: 4.2, h: 0.02, d: 0.26, y: -0.005, r: 0.008, color: C.bulb, glow: 0.9 },
  ] });
  for (const dx of [-1.5, 1.5]) kit.lamp({ x: x + dx, y: 2.55, z: z + 0.2, color: "#ffc98a", intensity: 4, distance: 6 });
  // stools (you can sit on them)
  for (let i = 0; i < 4; i++) {
    const sx = x - 1.95 + i * 1.3;
    chunkyStool(kit, { x: sx, z: z + 0.95, h: 0.82, color: "#8a2232" });
    kit.seat({ x: sx, z: z + 0.95, h: 0.82, facing: Math.PI, label: "Sit at the bar" });
  }
  // bar-top video poker: a slanted screen in a dark case
  const out = [];
  for (let i = 0; i < machines; i++) {
    const mx = x - 1.3 + i * (2.6 / Math.max(1, machines - 1));
    kit.rbox({ x: mx, z: z + 0.05, y: 1.1, w: 0.62, d: 0.5, h: 0.12, r: 0.03, color: "#241a20" });
    const scr = kit.canvas({ w: 0.56, h: 0.4, px: 360, x: mx, y: 1.38, z: z + 0.02, draw: drawVideoPoker });
    scr.mesh.rotation.x = -0.45;
    kit.rbox({ x: mx, z: z - 0.14, y: 1.17, w: 0.62, d: 0.12, h: 0.46, r: 0.03, color: "#241a20" });
    out.push({ x: mx, z });
  }
  return out;
}

function drawVideoPoker(ctx, W, H) {
  ctx.fillStyle = "#0a1440"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#ffd43b"; ctx.font = "700 30px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("VIDEO POKER", W / 2, 28);
  const cards = [["A", "♠", "#111"], ["K", "♥", "#c92a2a"], ["Q", "♦", "#c92a2a"], ["J", "♣", "#111"], ["10", "♠", "#111"]];
  const cw = 58, gap = 8, x0 = (W - (cw * 5 + gap * 4)) / 2;
  cards.forEach(([r, s, c], i) => {
    const x = x0 + i * (cw + gap);
    ctx.fillStyle = "#f6f1e7"; round(ctx, x, 62, cw, 84, 6); ctx.fill();
    ctx.fillStyle = c; ctx.font = "700 26px Rajdhani, sans-serif"; ctx.fillText(r, x + cw / 2, 86); ctx.fillText(s, x + cw / 2, 120);
  });
  ctx.fillStyle = "#e5e7eb"; ctx.font = "600 22px Rajdhani, sans-serif";
  ctx.fillText("Jacks or Better · Deuces Wild", W / 2, 176);
  ctx.fillStyle = "#ffd43b"; ctx.font = "700 24px Rajdhani, sans-serif"; ctx.fillText("Press E to play", W / 2, 210);
}

function drawRollers(ctx, W, H, w) {
  ctx.fillStyle = "#160c0c"; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 8; ctx.strokeRect(6, 6, W - 12, H - 12);
  ctx.textBaseline = "middle"; ctx.textAlign = "center";
  ctx.fillStyle = "#ffe6a8"; ctx.font = "700 58px Rajdhani, sans-serif";
  ctx.fillText("HIGH ROLLERS", W * 0.27, 62); ctx.fillText("BIG WINS", W * 0.74, 62);
  ctx.fillStyle = "rgba(212,166,74,.5)"; ctx.fillRect(W * 0.52, 40, 3, H - 80);
  const leaders = (w && w.leaders) || [], feed = (w && w.feed) || [];
  ctx.font = "600 34px Rajdhani, sans-serif";
  if (!w && EXPORT) {
    ctx.fillStyle = "#c9b48a";
    ctx.fillText("The richest players", W * 0.27, H / 2 + 20); ctx.fillText("The latest big wins", W * 0.74, H / 2 + 20);
    return;
  }
  if (!w) { ctx.fillStyle = "#c9b48a"; ctx.fillText("The games server is offline", W / 2, H / 2 + 20); return; }
  leaders.slice(0, 6).forEach((l, i) => {
    const y = 130 + i * 56;
    ctx.textAlign = "left"; ctx.fillStyle = i ? "#efe6da" : "#ffd43b";
    ctx.fillText(`${i + 1}. ${String(l.name).slice(0, 14)}`, 40, y);
    ctx.textAlign = "right"; ctx.fillText(money(l.balance), W * 0.5 - 20, y);
  });
  if (!feed.length) { ctx.textAlign = "center"; ctx.fillStyle = "#c9b48a"; ctx.fillText("No big wins yet tonight", W * 0.74, H / 2 + 20); }
  feed.slice(0, 6).forEach((f, i) => {
    const y = 130 + i * 56;
    ctx.textAlign = "left"; ctx.fillStyle = "#efe6da";
    ctx.fillText(`${String(f.name).slice(0, 12)} · ${String(f.game || "").slice(0, 12)}`, W * 0.55, y);
    ctx.textAlign = "right"; ctx.fillStyle = "#ffd43b"; ctx.fillText(money(f.amount), W - 40, y);
  });
}

function carpet(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#3a0e16"; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "rgba(212,166,74,.18)"; g.lineWidth = 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const cx = i * 64 + 32, cy = j * 64 + 32;
    g.beginPath(); g.moveTo(cx, cy - 22); g.lineTo(cx + 22, cy); g.lineTo(cx, cy + 22); g.lineTo(cx - 22, cy); g.closePath(); g.stroke();
    g.fillStyle = "rgba(212,166,74,.16)"; g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 9);
  return t;
}
