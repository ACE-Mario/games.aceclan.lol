// ACE Landlord in 3D: ACE's own 40-space board as chunky tiles on the table (names and prices printed on them, facing
// whoever sits on that side), the Loot Box and Patch Notes piles in the middle, a blocky person per player, two dice
// that land on the server's roll, and the property on top: owner strips, houses, hotels, mortgaged tiles, the Jail cell.
// Tap a tile for its deed (the 2D page's deed pop-up). Reads the same state landlord.js renders.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const JAIL = 10, N = 40;
const ICON = { server: "🖥️", util: "⚡", loot: "🎁", patch: "📜", tax: "💸" };
const CORNER_ICON = { 0: "💰", 10: "🔒", 20: "🛋️", 30: "🚨" };
const UTIL_ICON = { "Power Supply": "⚡", "Fibre Line": "🌐" };

export function create(T) {
  const { THREE, K, scene, bmat, mat } = T;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const BT = 0.34, TOP = BT + 0.07;
  const money = n => "$" + Number(n || 0).toLocaleString("en-US");

  // ---- geometry: square -> grid cell like the 2D page (Payday top-left, clockwise) ----
  function cell(i) {
    if (i <= 10) return [1, i + 1];
    if (i < 20) return [i - 9, 11];
    if (i <= 30) return [11, 11 - (i - 20)];
    return [11 - (i - 30), 1];
  }
  const mid = k => (k === 1 ? -5.25 : k === 11 ? 5.25 : -4.5 + (k - 2) + 0.5);
  const side = i => (i % 10 === 0 ? "corner" : i < 10 ? "top" : i < 20 ? "right" : i < 30 ? "bottom" : "left");
  function tileInfo(i) {
    const [r, c] = cell(i), sd = side(i);
    const x = mid(c), z = mid(r);
    const w = sd === "corner" ? 1.5 : sd === "top" || sd === "bottom" ? 1 : 1.5;
    const d = sd === "corner" ? 1.5 : sd === "top" || sd === "bottom" ? 1.5 : 1;
    // in: unit vector from the tile towards the board's middle; along: along the edge
    const inn = sd === "top" ? [0, 1] : sd === "bottom" ? [0, -1] : sd === "left" ? [1, 0] : sd === "right" ? [-1, 0] : [-Math.sign(x) * 0.707, -Math.sign(z) * 0.707];
    const rot = sd === "bottom" ? 0 : sd === "top" ? Math.PI : sd === "left" ? Math.PI / 2 : sd === "right" ? -Math.PI / 2
      : i === 0 ? Math.PI * 0.75 : i === 10 ? -Math.PI * 0.75 : i === 20 ? -Math.PI / 4 : Math.PI / 4;
    return { x, z, w, d, sd, inn, rot };
  }
  const tile = Array.from({ length: N }, (_, i) => tileInfo(i));

  // ---- the board ----
  const board = new THREE.Group();
  scene.add(board);
  board.add(T.still(new THREE.Mesh(K.rbox(12.6, BT, 12.6, 0.14, 3, 0.6).translate(0, BT / 2, 0), bmat("#2b2430", { roughness: 0.75 })), true));
  let built = false, S = null, API = null;
  const P = 2048 / 12;
  function drawBoard(s) {
    const tex = T.canvasTex(2048, 2048, (g) => {
      g.fillStyle = "#2b2430"; g.fillRect(0, 0, 2048, 2048);
      // the middle: deep felt with the name in gold
      const cg = g.createRadialGradient(1024, 900, 80, 1024, 1024, 900);
      cg.addColorStop(0, "#4a3d6e"); cg.addColorStop(1, "#2a2240");
      g.fillStyle = cg; g.fillRect(1.5 * P, 1.5 * P, 9 * P, 9 * P);
      g.save(); g.translate(1024, 1024); g.rotate(-Math.PI / 4);
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = "#e0b64a"; g.font = "700 210px Rajdhani, 'Segoe UI', Arial, sans-serif";
      g.fillText("ACE", 0, -70);
      g.fillStyle = "#efe6d2"; g.font = "700 150px Rajdhani, 'Segoe UI', Arial, sans-serif";
      g.fillText("LANDLORD", 0, 90);
      g.fillStyle = "rgba(239,230,210,.45)"; g.font = "600 46px Manrope, Arial, sans-serif";
      g.fillText("buy it · build it · bill your friends", 0, 200);
      g.restore();
      s.spaces.forEach((sp, i) => {
        const t = tile[i];
        g.save();
        g.translate((t.x + 6) * P, (t.z + 6) * P);
        g.rotate(t.rot);
        const W = (t.sd === "corner" ? 1.5 : 1) * P, H = 1.5 * P;
        g.fillStyle = t.sd === "corner" ? "#e9dfc8" : sp.kind === "loot" ? "#dcebe4" : sp.kind === "patch" ? "#f1e2d2" : sp.kind === "tax" ? "#efd9d9" : "#f6eedc";
        g.fillRect(-W / 2 - 4, -H / 2 - 4, W + 8, H + 8);
        g.restore();
      });
      s.spaces.forEach((sp, i) => {
        const t = tile[i];
        g.save();
        g.translate((t.x + 6) * P, (t.z + 6) * P);
        g.rotate(t.rot);
        const W = (t.sd === "corner" ? 1.5 : 1) * P, H = 1.5 * P;
        g.textAlign = "center"; g.textBaseline = "middle";
        const ink = "#2a2230";
        if (t.sd === "corner") {
          g.fillStyle = ink;
          g.font = "100px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
          g.fillText(CORNER_ICON[i] || "", 0, -30);
          g.fillStyle = ink; g.font = "700 40px Rajdhani, 'Segoe UI', Arial, sans-serif";
          g.fillText(sp.name.toUpperCase(), 0, 62);
          if (i === JAIL) { g.font = "600 22px Manrope, Arial, sans-serif"; g.fillStyle = "rgba(42,34,48,.6)"; g.fillText("just visiting", 0, 96); }
          g.restore();
          return;
        }
        // local frame: outer edge at +y, the middle of the board at -y
        if (sp.kind === "prop") {
          g.fillStyle = (s.districts[sp.group] || [])[1] || "#777";
          g.fillRect(-W / 2, -H / 2, W, H * 0.22);
        } else {
          g.font = "60px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
          g.fillText(sp.kind === "util" ? UTIL_ICON[sp.name] || ICON.util : ICON[sp.kind] || "", 0, -H * 0.28);
        }
        g.fillStyle = ink; g.font = "700 29px Rajdhani, 'Segoe UI', Arial, sans-serif";
        const words = sp.name.split(" "), lines = [];
        for (const w of words) { const l = lines[lines.length - 1]; if (l && g.measureText(l + " " + w).width < W - 16) lines[lines.length - 1] = l + " " + w; else lines.push(w); }
        lines.slice(0, 3).forEach((l, k, a) => g.fillText(l, 0, -H * 0.02 + (k - (a.length - 1) / 2) * 30));
        g.fillStyle = "rgba(42,34,48,.7)"; g.font = "700 25px Rajdhani, 'Segoe UI', Arial, sans-serif";
        g.fillText(sp.price ? money(sp.price) : sp.kind === "tax" ? "Pay " + money(sp.amount) : "", 0, H * 0.36);
        g.restore();
      });
    });
    tex.anisotropy = 8;
    return tex;
  }
  function build(s) {
    built = true;
    const tex = drawBoard(s);
    const cream = [], uvfix = g => {
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let k = 0; k < p.count; k++) uv.setXY(k, (p.getX(k) + 6) / 12, (6 - p.getZ(k)) / 12);
      return g;
    };
    tile.forEach(t => cream.push([K.rbox(t.w - 0.05, 0.08, t.d - 0.05, 0.03, 2, 0.5), K.T(t.x, BT + 0.03, t.z)]));
    const tiles = new THREE.Mesh(uvfix(K.merge(cream)), bmat("#ffffff", { map: tex, roughness: 0.82 }));
    board.add(T.still(tiles));
    const centre = new THREE.Mesh(uvfix(K.rbox(8.9, 0.05, 8.9, 0.02, 1, 0.5).translate(0, BT + 0.02, 0)), bmat("#ffffff", { map: tex, roughness: 0.95 }));
    board.add(T.still(centre));
    // the two card piles
    const pile = (x, z, ry, color, title, icon) => {
      const top = T.canvasTex(256, 360, (g, W, H) => {
        g.fillStyle = color; g.fillRect(0, 0, W, H);
        g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 8; g.strokeRect(14, 14, W - 28, H - 28);
        g.textAlign = "center"; g.textBaseline = "middle";
        g.font = "90px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif"; g.fillText(icon, W / 2, H * 0.4);
        g.fillStyle = "#fff"; g.font = "700 44px Rajdhani, Arial, sans-serif"; g.fillText(title, W / 2, H * 0.72);
      });
      const geo = K.rbox(1.3, 0.22, 1.8, 0.05, 2, 0.5).translate(0, 0.11, 0);
      const p = geo.attributes.position, uv = geo.attributes.uv;
      for (let k = 0; k < p.count; k++) uv.setXY(k, p.getX(k) / 1.3 + 0.5, 0.5 - p.getZ(k) / 1.8);
      const m = new THREE.Mesh(geo, bmat("#ffffff", { map: top, roughness: 0.8 }));
      m.position.set(x, TOP - 0.03, z); m.rotation.y = ry;
      board.add(T.still(m, true));
    };
    pile(-2.4, -2.1, -Math.PI / 4, "#1f8a7a", "LOOT BOX", "🎁");
    pile(2.4, 2.1, -Math.PI / 4 + Math.PI, "#c0632a", "PATCH NOTES", "📜");
    // the Jail cell: bars round the inner part of the Jail corner
    const jt = tile[JAIL], bars = [];
    const cx = jt.x - 0.3, cz = jt.z + 0.3, half = 0.42;
    for (let k = 0; k <= 6; k++) {
      const u = -half + (k / 6) * half * 2;
      bars.push([K.cyl(0.025, 0.5, 8, 0), K.T(cx + half, TOP + 0.25, cz + u)]);
      bars.push([K.cyl(0.025, 0.5, 8, 0), K.T(cx + u, TOP + 0.25, cz - half)]);
    }
    bars.push([K.rbox(0.06, 0.05, half * 2 + 0.06, 0.015, 1, 0.5), K.T(cx + half, TOP + 0.5, cz)]);
    bars.push([K.rbox(half * 2 + 0.06, 0.05, 0.06, 0.015, 1, 0.5), K.T(cx, TOP + 0.5, cz - half)]);
    board.add(T.still(new THREE.Mesh(K.merge(bars), bmat("#5d5866", { roughness: 0.5, metalness: 0.3 }))));
    T.bake(board.children);
    // tap targets, one per tile
    tile.forEach((t, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(t.w - 0.05, 0.12, t.d - 0.05), new THREE.MeshBasicMaterial({ visible: false }));
      m.position.set(t.x, TOP, t.z);
      m.userData.pick = () => { const el = document.querySelector(`#board .ty-tile[data-sq="${i}"]`); if (el) el.click(); };
      scene.add(m);
      T.pickables.push(m);
    });
  }

  // ---- what's on each tile: owner strip, houses / hotel, mortgaged cover, highlight ----
  const houseGeo = K.merge([[K.rbox(0.19, 0.2, 0.22, 0.025, 1, 1).translate(0, 0.1, 0)], [new THREE.CylinderGeometry(0.15, 0.15, 0.25, 3).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).scale(0.75, 0.8, 1).translate(0, 0.26, 0)]]);
  const hotelGeo = K.rbox(0.62, 0.42, 0.28, 0.035, 2, 1).translate(0, 0.21, 0), hotelRoof = K.rbox(0.68, 0.08, 0.34, 0.025, 1, 1).translate(0, 0.46, 0);
  const deco = tile.map((t, i) => {
    const g = new THREE.Group();
    g.position.set(t.x, TOP, t.z);
    g.rotation.y = t.rot;                          // local -z = towards the middle, +z = outer edge
    const strip = new THREE.Mesh(K.rbox(t.w - 0.16, 0.05, 0.09, 0.02, 1, 1), mat("#fff"));
    strip.position.set(0, 0.01, (t.d / 2) - 0.1);
    const cover = new THREE.Mesh(new THREE.BoxGeometry(t.w - 0.08, 0.012, t.d - 0.08), new THREE.MeshBasicMaterial({ color: "#14101c", transparent: true, opacity: 0.55, depthWrite: false }));
    cover.position.y = 0.01;
    const houses = [0, 1, 2, 3].map(k => { const h = new THREE.Mesh(houseGeo, mat("#f4ead2")); h.position.set((k - 1.5) * 0.23, 0, -t.d / 2 + 0.17); g.add(h); return h; });
    const hotel = new THREE.Mesh(hotelGeo, mat("#f4ead2"));
    hotel.add(new THREE.Mesh(hotelRoof, mat("#e0b64a", { roughness: 0.55, metalness: 0.2 })));
    hotel.position.set(0, 0, -t.d / 2 + 0.18);
    const hi = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 6, 4).rotateX(Math.PI / 2).rotateY(Math.PI / 4), mat("#e0b64a", { emissive: "#e0b64a", emissiveIntensity: 0.4 }));
    hi.scale.set((t.w - 0.02) / 1.414, 1, (t.d - 0.02) / 1.414);
    hi.position.y = 0.02;
    g.add(strip, cover, hotel, hi);
    scene.add(g);
    return { g, strip, cover, houses, hotel, hi, roofs: [] };
  });
  const roofMat = c => mat(c, { roughness: 0.65 });
  function paint(s) {
    tile.forEach((t, i) => {
      const d = deco[i];
      const by = s.owner ? s.owner[i] : null;
      d.strip.visible = by != null;
      if (by != null) d.strip.material = mat(T.seatColor(by));
      d.cover.visible = !!(s.mort && s.mort[i]);
      const lv = s.level ? s.level[i] || 0 : 0;
      d.houses.forEach((h, k) => { h.visible = lv > k && lv < 5; if (h.visible) h.material = roofMat(T.seatColor(by ?? 0)); });
      d.hotel.visible = lv === 5;
      if (lv === 5) d.hotel.material = roofMat(T.seatColor(by ?? 0));
      const hot = s.started && !s.over && ((s.auction && s.auction.sq === i) || (s.phase === "buy" && s.pos && s.pos[s.turn] === i));
      d.hi.visible = !!hot;
    });
  }

  // ---- counters and dice ----
  const dice = [new T.Die({ size: 0.55 }), new T.Die({ size: 0.55 })];
  const DICE_AT = [V(-0.45, TOP, 0.9), V(0.5, TOP, 1.25)];
  dice.forEach((d, k) => { scene.add(d.group); d.set(k + 3, 0.4 + k, DICE_AT[k]); });
  let tokens = [], shown = [], lastN = null, queue = Promise.resolve(), pending = 0, mover = -1, cheered = -1;
  function spot(i, sq, all) {
    const t = tile[sq];
    const here = all.map((q, j) => [q, j]).filter(([q, j]) => q === sq && !(S.out || [])[j]);
    const jailed = sq === JAIL && (S.jail || [])[i];
    if (jailed) {
      const inn = here.filter(([, j]) => (S.jail || [])[j]);
      const k = inn.findIndex(([, j]) => j === i);
      return V(t.x - 0.3 + (k % 2 - 0.5) * 0.3 * (inn.length > 1), TOP, t.z + 0.3 + (Math.floor(k / 2) - 0.2) * 0.3);
    }
    const list = sq === JAIL ? here.filter(([, j]) => !(S.jail || [])[j]) : here;
    const k = Math.max(0, list.findIndex(([, j]) => j === i)), n = list.length;
    if (sq === JAIL) return V(t.x + 0.55, TOP, t.z - 0.55 + (k - (n - 1) / 2) * 0.32 + 0.4).add(V(-k * 0.0, 0, 0));
    // along the edge, nearer the outside than the houses
    const off = n > 1 ? (k - (n - 1) / 2) * (t.sd === "corner" ? 0.36 : 0.26) : 0;
    const out = 0.12 + (n > 3 && k % 2 ? -0.28 : 0);
    const [ix, iz] = t.inn;
    return V(t.x - ix * out + -iz * off * (t.sd === "corner" ? 0.7 : 1) + (t.sd === "corner" ? ix * 0.1 : 0), TOP, t.z - iz * out + ix * off);
  }
  function layout(walk) {
    tokens.forEach((tok, i) => {
      tok.group.visible = !(S.out || [])[i];
      if (i === mover) return;
      const p = spot(i, shown[i] ?? 0, shown);
      if (tok.group.position.distanceToSquared(p) < 1e-4) return;
      if (walk) tok.to(p, { kind: "walk", dur: 0.3 }); else tok.place(p, faceFor(shown[i] ?? 0));
    });
  }
  const faceFor = sq => tile[sq].rot + Math.PI;
  function ensureTokens(s) {
    const names = s.seats.map(x => x.name).join("|");
    if (tokens.length === s.seats.length && tokens.names === names && s.started) return;
    if (tokens.length === (s.started ? s.seats.length : 0) && tokens.names === names) return;
    tokens.forEach(t => { scene.remove(t.group); t.dispose(); });
    tokens = s.started ? s.seats.map((x, i) => { const t = new T.Token({ name: x.name, seat: i, scale: 0.62 }); scene.add(t.group); return t; }) : [];
    tokens.names = names;
    shown = (s.pos || []).slice();
    layout(false);
  }

  async function play(last) {
    const fast = pending > 1;
    dice.forEach((d, k) => {
      const to = DICE_AT[k].clone().add(V((Math.random() - 0.5) * 0.7, 0, (Math.random() - 0.5) * 0.6));
      d.roll(last.dice[k], V(-1.2 + k * 0.6, TOP + 0.3, 4.2), to, { delay: k * 0.07, height: 1.5 });
    });
    T.wake(3);
    await sleep(fast ? 400 : 1200);
    const tok = tokens[last.seat];
    if (!tok) return;
    mover = last.seat;
    T.cam.follow(tok.group.position, 0.3, 0.86);
    if (last.jump) {
      shown[last.seat] = last.to;
      tok.to(spot(last.seat, last.to, shown), { kind: "jump" });
      await tok.done();
    } else if (last.to !== last.from) {
      for (let q = (last.from + 1) % N, guard = 0; guard < 13; q = (q + 1) % N, guard++) {
        shown[last.seat] = q;
        tok.to(q === last.to ? spot(last.seat, q, shown) : V(tile[q].x, TOP, tile[q].z), { kind: "hop", dur: fast ? 0.12 : 0.17 });
        if (q === last.to) break;
      }
      await tok.done();
    }
    if (last.end != null && last.end !== last.to) {
      await sleep(fast ? 150 : 450);
      shown[last.seat] = last.end;
      tok.to(spot(last.seat, last.end, shown), { kind: "jump" });
      await tok.done();
    }
    mover = -1;
    shown = (S.pos || []).slice();
    layout(true);
  }

  function update(s, api) {
    S = s; API = api;
    if (!built && s.spaces) build(s);
    if (!built) return;
    paint(s);
    ensureTokens(s);
    const last = s.last;
    if (last && lastN !== null && last.n !== lastN && pending < 2 && last.dice) {
      pending++;
      queue = queue.then(() => play(last)).catch(e => console.error(e)).then(() => { pending--; });
    } else if (!pending && mover < 0) {
      shown = (s.pos || []).slice();
      layout(lastN !== null);
      if (last && last.dice && lastN === null) dice.forEach((d, k) => d.set(last.dice[k], 0.4 + k, DICE_AT[k]));
    }
    lastN = last ? last.n : 0;
    if (!s.started) lastN = null;
    tokens.forEach((t, i) => { t.setName(s.seats[i].name); t.tag.visible = !!api.inGame && i === s.turn; });
    if (mover < 0) T.cam.follow(api.inGame && tokens[s.turn] ? tokens[s.turn].group.position : null, 0.07, 0.98);
    if (s.over && s.winner != null && cheered !== s.winner && tokens[s.winner]) {
      cheered = s.winner;
      setTimeout(() => tokens[s.winner] && tokens[s.winner].av.play("cheer"), pending ? 2500 : 300);
    }
    if (!s.over) cheered = -1;
  }

  T.cam.setHome({ box: [-6.4, -6.6, 6.4, 12.6], theta: 0, phi: 0.5 });
  return {
    dice,
    update,
    tick(dt) {
      let busy = false;
      for (const t of tokens) if (t.update(dt)) busy = true;
      for (const d of dice) if (d.update(dt)) busy = true;
      return busy || pending > 0;
    },
  };
}
