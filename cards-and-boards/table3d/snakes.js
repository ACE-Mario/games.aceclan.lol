// Snakes & Ladders in 3D: a chunky tiled board on the table, flat wooden ladders, fat striped snakes, a blocky person per
// player, and the die (or two) rolling in a felt dish. Reads the same state as snakes.js and replays each roll: the
// die lands on the server's number, the counter hops square by square, climbs the ladder or rides the snake down.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HUES = [["#3fa34d", "#1f6f2c"], ["#e8590c", "#a83c00"], ["#7950f2", "#4c2bb0"], ["#d6336c", "#931e48"],
  ["#1098ad", "#0b6575"], ["#f59f00", "#b07000"], ["#74b816", "#4b7a0b"], ["#ae3ec9", "#76248c"]];

export function create(T) {
  const { THREE, K, scene, bmat, mat } = T;
  const BT = 0.42, TOP = BT + 0.08;               // board frame top, tile top
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // square n -> centre on the board (row 1 along the front, left to right)
  function at(n, y = TOP) {
    if (n <= 0) return V(-4.6, 0, 6.3);
    const row = Math.floor((n - 1) / 10), col = (n - 1) % 10;
    const c = row % 2 ? 9 - col : col;
    return V(c - 4.5, y, 4.5 - row);
  }

  // ---- the board: a wooden frame with 100 rounded tiles on it ----
  const board = new THREE.Group();
  scene.add(board);
  const frame = new THREE.Mesh(K.rbox(11.1, BT, 11.1, 0.16, 3, 0.6).translate(0, BT / 2, 0), bmat("#7a4a26", { roughness: 0.7 }));
  board.add(T.still(frame, true));
  const grout = new THREE.Mesh(K.rbox(10.15, 0.04, 10.15, 0.015, 1, 0.6).translate(0, BT + 0.0, 0), bmat("#4a2d17"));
  board.add(T.still(grout));
  const SQ = 128;
  const tileTex = T.canvasTex(SQ * 10, SQ * 10, (g) => {
    for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) {
      const n = r * 10 + (r % 2 ? 9 - c : c) + 1;
      const x = c * SQ, y = (9 - r) * SQ;
      const tint = n === 100 ? "#ecc25e" : n === 1 ? "#8fdca8" : n % 7 === 0 ? ["#f7d98a", "#cbe4a8", "#f6bfa6", "#bcd8ef"][n % 4] : (r + c) % 2 ? "#f3e4c0" : "#f8efd8";
      g.fillStyle = tint; g.fillRect(x, y, SQ, SQ);
      g.fillStyle = n === 1 ? "#1c5a32" : n === 100 ? "#6b4a10" : "rgba(92,66,30,.72)";
      g.font = "700 40px Rajdhani, 'Segoe UI', Arial, sans-serif";
      g.textBaseline = "top";
      g.fillText(String(n), x + 12, y + 10);
      if (n === 1) { g.font = "700 26px Rajdhani, Arial, sans-serif"; g.textAlign = "center"; g.fillText("START", x + SQ / 2, y + SQ - 36); g.textAlign = "left"; }
      if (n === 100) {
        g.fillStyle = "#8a5a14";
        g.beginPath();
        const cx = x + SQ / 2, cy = y + SQ / 2 + 10;
        g.moveTo(cx - 26, cy - 30); g.lineTo(cx + 26, cy - 30); g.quadraticCurveTo(cx + 24, cy + 6, cx + 6, cy + 10); g.lineTo(cx + 6, cy + 22);
        g.lineTo(cx + 18, cy + 30); g.lineTo(cx - 18, cy + 30); g.lineTo(cx - 6, cy + 22); g.lineTo(cx - 6, cy + 10); g.quadraticCurveTo(cx - 24, cy + 6, cx - 26, cy - 30);
        g.fill();
        g.lineWidth = 6; g.strokeStyle = "#8a5a14";
        g.beginPath(); g.arc(cx - 28, cy - 18, 10, Math.PI * 0.5, Math.PI * 1.5); g.stroke();
        g.beginPath(); g.arc(cx + 28, cy - 18, 10, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
      }
    }
  });
  tileTex.anisotropy = 8;
  {
    const parts = [];
    for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) parts.push([K.rbox(0.95, 0.09, 0.95, 0.035, 2, 0.5), K.T(c - 4.5, BT + 0.035, 4.5 - r)]);
    const g = K.merge(parts);
    // top-down UVs over the whole board, so every tile shows its own square of the canvas
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 5) / 10, (5 - p.getZ(i)) / 10);
    const tiles = new THREE.Mesh(g, bmat("#ffffff", { map: tileTex, roughness: 0.82 }));
    board.add(T.still(tiles));
  }
  const tray = T.roundTray({ x: 2.6, z: 7.0, r: 1.3, felt: "#2d6a4f" });
  const TRAY = V(2.6, 0.16, 7.0);
  const dice = [new T.Die({ size: 0.62 }), new T.Die({ size: 0.62 })];
  dice.forEach((d, i) => { scene.add(d.group); d.set(i ? 4 : 1, 0.3 + i, V(TRAY.x + (i ? 0.5 : -0.1), TRAY.y, TRAY.z + (i ? 0.2 : -0.2))); });
  dice[1].group.visible = false;

  // ---- ladders and snakes (rebuilt when the board changes) ----
  let art = null, artKey = "", ladderPath = {}, snakePath = {};
  function buildArt(s) {
    if (art) { board.remove(art); art.traverse(o => o.geometry && o.geometry.dispose()); }
    art = new THREE.Group();
    board.add(art);
    ladderPath = {}; snakePath = {};
    const list = [];
    // ladders: two rails and rungs, lying on the tiles
    const rails = [], rungs = [];
    for (const [a, b] of Object.entries(s.ladders || {})) {
      const p = at(+a), q = at(b);
      const d = new THREE.Vector3().subVectors(q, p);
      const L = Math.hypot(d.x, d.z), ry = Math.atan2(d.x, d.z);
      const mid = p.clone().add(q).multiplyScalar(0.5);
      const M = K.T(mid.x, TOP, mid.z, 0, ry, 0);
      for (const sx of [-0.21, 0.21]) rails.push([K.rbox(0.09, 0.13, L + 0.3, 0.03, 2, 0.5).translate(sx, 0.065, 0), M]);
      for (let t = -L / 2; t <= L / 2 + 0.01; t += 0.34) rungs.push([K.rbox(0.42, 0.06, 0.08, 0.02, 1, 0.5).translate(0, 0.1, t), M]);
      const steps = Math.max(2, Math.round(L / 0.34));
      ladderPath[a] = Array.from({ length: steps + 1 }, (_, k) => p.clone().lerp(q, k / steps).setY(TOP + 0.13));
    }
    if (rails.length) list.push(new THREE.Mesh(K.merge(rails), bmat("#c98a4b", { roughness: 0.72 })), new THREE.Mesh(K.merge(rungs), bmat("#a8703a", { roughness: 0.75 })));
    // snakes: a tube that tapers to the tail, stripes along it, a head with eyes and a forked tongue
    Object.entries(s.snakes || {}).forEach(([a, b], i) => {
      const h = at(+a), t = at(b);
      const d = new THREE.Vector3().subVectors(t, h);
      const len = Math.hypot(d.x, d.z);
      const nx = -d.z / len, nz = d.x / len, w = Math.min(0.7, len / 4);
      const pts = [];
      for (let k = 0; k <= 40; k++) {
        const u = k / 40, wig = Math.sin(u * Math.PI * 3) * w * (1 - u * 0.4);
        pts.push(V(h.x + d.x * u + nx * wig, 0, h.z + d.z * u + nz * wig));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const SEG = 90, RAD = 10;
      const geo = new THREE.TubeGeometry(curve, SEG, 1, RAD, false);
      const pos = geo.attributes.position;
      const rad = u => 0.19 - 0.15 * u ** 1.3;
      for (let k = 0; k <= SEG; k++) {
        const u = k / SEG, c = curve.getPointAt(u), r = rad(u);
        for (let j = 0; j <= RAD; j++) {
          const idx = k * (RAD + 1) + j;
          const x = pos.getX(idx) - c.x, y = pos.getY(idx) - c.y, z = pos.getZ(idx) - c.z;
          pos.setXYZ(idx, c.x + x * r, TOP + r * 0.72 + y * r * 0.72, c.z + z * r);
        }
      }
      geo.computeVertexNormals();
      const [light, dark] = HUES[i % HUES.length];
      const stripes = T.canvasTex(256, 16, (g, W, H) => {
        g.fillStyle = light; g.fillRect(0, 0, W, H);
        g.fillStyle = dark; for (let x = 0; x < W; x += 64) g.fillRect(x, 0, 26, H);
      });
      stripes.wrapS = THREE.RepeatWrapping;
      stripes.repeat.set(Math.max(2, Math.round(len * 1.6)), 1);
      list.push(new THREE.Mesh(geo, bmat("#ffffff", { map: stripes, roughness: 0.6 })));
      // head: a flattened ball pointing away from the body
      const p0 = curve.getPointAt(0), p1 = curve.getPointAt(0.04);
      const dir = new THREE.Vector3().subVectors(p0, p1).setY(0).normalize();
      const yaw = Math.atan2(dir.x, dir.z);
      const hp = p0.clone().addScaledVector(dir, 0.12);
      const headG = new THREE.SphereGeometry(1, 18, 12).scale(0.27, 0.17, 0.33);
      const head = new THREE.Mesh(headG.applyMatrix4(K.T(hp.x, TOP + 0.17, hp.z, 0, yaw, 0)), bmat(light, { roughness: 0.6 }));
      const eyes = [], pupils = [], tongue = [];
      for (const sd of [-1, 1]) {
        const E = K.T(hp.x, TOP + 0.26, hp.z, 0, yaw, 0).multiply(K.T(sd * 0.12, 0, 0.1));
        eyes.push([new THREE.SphereGeometry(0.075, 12, 8), E]);
        pupils.push([new THREE.SphereGeometry(0.04, 10, 6), E.clone().multiply(K.T(0, 0.02, 0.05))]);
        tongue.push([K.rbox(0.025, 0.015, 0.12, 0.006, 1, 1), K.T(hp.x, TOP + 0.12, hp.z, 0, yaw, 0).multiply(K.T(sd * 0.03, 0, 0.42, 0, sd * 0.35, 0))]);
      }
      tongue.push([K.rbox(0.03, 0.015, 0.16, 0.006, 1, 1), K.T(hp.x, TOP + 0.12, hp.z, 0, yaw, 0).multiply(K.T(0, 0, 0.3))]);
      list.push(head, new THREE.Mesh(K.merge(eyes), bmat("#fbf7ee")), new THREE.Mesh(K.merge(pupils), bmat("#1c1c24")), new THREE.Mesh(K.merge(tongue), bmat("#d9333f")));
      // the ride down: along the body from head to tail, a little above it
      snakePath[a] = Array.from({ length: 25 }, (_, k) => { const u = k / 24, c = curve.getPointAt(u); return V(c.x, TOP + rad(u) * 1.3, c.z); });
      snakePath[a].push(at(b));
    });
    list.forEach(m => art.add(T.still(m)));
    T.bake(list);
  }

  // ---- markers: where each die would land in "roll two, pick one" ----
  const markers = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 8, 32).rotateX(Math.PI / 2), mat("#e0b64a", { emissive: "#e0b64a", emissiveIntensity: 0.35 }));
    m.visible = false;
    m.add(new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 12), new THREE.MeshBasicMaterial({ visible: false })));  // tap area (the ring has a hole)
    scene.add(m);
    T.pickables.push(m);
    return m;
  });

  // ---- counters ----
  let tokens = [], shown = [], latest = [], lastN = null, queue = Promise.resolve(), pending = 0, S = null, API = null;
  let mover = -1, cheered = -1, pickKey = "";
  function spot(i, n, list) {
    const same = list.map((m, j) => [m, j]).filter(([m]) => m === n);
    const k = same.findIndex(([, j]) => j === i), c = at(n);
    if (n <= 0) return c.add(V(k * 0.5, 0, 0));
    if (same.length > 1) { const a = (k / same.length) * Math.PI * 2 + 0.6; c.x += Math.cos(a) * 0.24; c.z += Math.sin(a) * 0.24; }
    return c;
  }
  function layout(hopIt = false) {
    tokens.forEach((t, i) => {
      if (i === mover) return;
      const p = spot(i, shown[i] ?? 0, shown);
      if (t.group.position.distanceToSquared(p) < 1e-4) return;
      if (hopIt) t.to(p, { kind: "walk", dur: 0.25 }); else t.place(p, 0);
    });
  }
  function ensureTokens(s) {
    const names = s.seats.map(x => x.name).join("|");
    if (tokens.length === s.seats.length && tokens.names === names) return;
    tokens.forEach(t => { scene.remove(t.group); t.dispose(); });
    tokens = s.seats.map((x, i) => { const t = new T.Token({ name: x.name, seat: i, scale: 0.6 }); scene.add(t.group); return t; });
    tokens.names = names;
    shown = (s.pos || s.seats.map(() => 0)).slice();
    layout(false);
  }

  function rollDice(last, s) {
    const pair = last.pair;
    const vals = pair ? pair : [last.die];
    dice[1].group.visible = !!pair || ((s.options || {}).dice === "pick");
    vals.forEach((v, k) => {
      const to = V(TRAY.x + (k ? 0.45 : -0.35) + (Math.random() - 0.5) * 0.3, TRAY.y, TRAY.z + (k ? 0.35 : -0.3) + (Math.random() - 0.5) * 0.3);
      dice[k].roll(v, V(TRAY.x - 0.9 + k * 0.3, TRAY.y + 1.3, TRAY.z + 0.6), to, { delay: k * 0.06, height: 1.0 });
    });
  }

  async function play(last) {
    const fast = pending > 1;
    if (!(S && S.phase === "pick") || !last.pair || last.pair[0] === last.pair[1]) {
      if (!pickShownFor(last)) rollDice(last, S);
    }
    T.wake(3);
    await sleep(fast ? 400 : 1150);
    const tok = tokens[last.seat];
    if (!tok) return;
    mover = last.seat;
    T.cam.follow(tok.group.position, 0.3, 0.86);
    const path = [];
    const end = Math.min(100, last.from + last.die);
    if (last.land !== last.from) {
      for (let n = last.from + 1; n <= end; n++) path.push(n);
      if (last.land < end) for (let n = end - 1; n >= last.land; n--) path.push(n);
    }
    for (const n of path) {
      tok.to(at(n), { kind: "hop", dur: fast ? 0.12 : 0.19 });
      shown[last.seat] = n;
    }
    await tok.done();
    if (last.via) {
      await sleep(fast ? 100 : 250);
      const pts = last.via === "ladder" ? ladderPath[last.land] : snakePath[last.land];
      if (pts) tok.to(at(last.to), { kind: last.via === "ladder" ? "climb" : "slide", dur: last.via === "ladder" ? 0.35 + pts.length * 0.07 : 1.1, path: pts });
      else tok.to(at(last.to), { kind: "jump" });
      shown[last.seat] = last.to;
      await tok.done();
    }
    mover = -1;
    shown = latest.slice();
    layout(true);
  }
  let pickShown = "";
  const pickShownFor = last => pickShown && pickShown === last.seat + ":" + (last.pair || []).join(",");

  function update(s, api) {
    S = s; API = api;
    const key = JSON.stringify([s.ladders, s.snakes]);
    if (key !== artKey && s.ladders) { artKey = key; buildArt(s); }
    ensureTokens(s);
    const pos = s.pos || s.seats.map(() => 0);
    latest = pos.slice();
    const last = s.last;
    if (last && lastN !== null && last.n !== lastN && pending < 2) {
      pending++;
      queue = queue.then(() => play(last)).catch(e => console.error(e)).then(() => { pending--; });
    } else if (!pending && mover < 0) {
      shown = pos.slice();
      layout(lastN !== null);
    }
    lastN = last ? last.n : 0;
    if (!s.started) lastN = null;

    // two dice to pick from: tumble the pair once, ring the squares they'd land on
    const picking = api.inGame && s.phase === "pick" && s.dice && s.options_for;
    const myTurn = api.inGame && s.mySeat === s.turn;
    if (picking) {
      const k = s.turn + ":" + s.dice.join(",") + ":" + lastN;
      if (pickKey !== k) {
        pickKey = k;
        pickShown = s.turn + ":" + s.dice.join(",");
        dice[1].group.visible = true;
        s.dice.forEach((v, j) => dice[j].roll(v, V(TRAY.x - 0.9 + j * 0.3, TRAY.y + 1.3, TRAY.z + 0.6), V(TRAY.x + (j ? 0.45 : -0.35), TRAY.y, TRAY.z + (j ? 0.35 : -0.3)), { delay: j * 0.06, height: 1.4 }));
      }
    }
    markers.forEach((m, j) => {
      const o = picking && s.options_for[j];
      m.visible = !!o;
      if (!o) return;
      const p = at(o.land);
      m.position.set(p.x + (s.options_for.length > 1 && s.options_for[0].land === s.options_for[1].land ? (j ? 0.1 : -0.1) : 0), TOP + 0.05, p.z);
      const c = o.via === "ladder" ? "#2f9e44" : o.via === "snake" ? "#e03131" : "#e0b64a";
      m.material = mat(c, { emissive: c, emissiveIntensity: 0.35 });
      m.userData.pick = () => { const b = document.querySelectorAll("#pickRow .pick-btn")[j]; if (b && !b.disabled) b.click(); };
      m.userData.can = () => myTurn;
    });
    if (!picking) pickShown = pickShown && pending ? pickShown : "";
    if (!picking && !pending && s.options && s.options.dice !== "pick") dice[1].group.visible = false;

    // name tag over whoever's turn it is; the camera leans towards them
    tokens.forEach((t, i) => { t.setName(s.seats[i].name); t.tag.visible = api.inGame && i === s.turn || (!api.inGame && i === s.mySeat && !!s.started); });
    if (mover < 0) {
      const t = tokens[s.turn];
      T.cam.follow(api.inGame && t ? t.group.position : null, 0.08, 1);
    }
    if (s.over && s.winner != null && cheered !== s.winner && tokens[s.winner]) {
      cheered = s.winner;
      setTimeout(() => tokens[s.winner] && tokens[s.winner].av.play("cheer"), pending ? 2500 : 300);
    }
    if (!s.over) cheered = -1;
  }

  T.cam.setHome({ box: [-5.6, -5.6, 5.6, 8.4], theta: 0, phi: 0.64 });
  T.cam.limits.zoom = [0.4, 1.6];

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
