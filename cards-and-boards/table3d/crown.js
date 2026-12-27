// ACE Crown Quest in 3D: the round board as a velvet disc with a gold rim, raised coloured squares round the ring, gem
// vaults with a gem standing on each, three gold carpets in to the Throne (a hex dais with a crown), a blocky person
// per player with the gems they've won circling their feet, and the die rolling in a dish beside the board. When it's
// your move, the squares you can reach get a ring: tap one to go there. Reads the same state crown.js renders.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RING = 36, THRONE = 48;
const COLORS = { geo: "#3e7bfa", ent: "#9b5cf6", arts: "#e5484d", sport: "#f2b632", science: "#2fc178", history: "#e8833a" };
const PATH_R = [30.5, 25, 19.5, 14];

export function create(T) {
  const { THREE, K, scene, bmat, mat } = T;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // propkit's merge wants indexed geometry (extrusions aren't): give them a plain index
  const ix = g => { if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]); return g; };
  const F = 0.12;                                  // board percent -> table units
  const BT = 0.32, TOP = BT + 0.1;
  let pathFrom = [0, 12, 24];
  const ang = i => (-90 + i * 10) * Math.PI / 180;
  function xy(n) {
    if (n === THRONE) return { x: 50, y: 50 };
    if (n < RING) return { x: 50 + 41 * Math.cos(ang(n)), y: 50 + 41 * Math.sin(ang(n)) };
    const j = Math.floor((n - RING) / 4), i = (n - RING) % 4, a = ang(pathFrom[j]);
    return { x: 50 + PATH_R[i] * Math.cos(a), y: 50 + PATH_R[i] * Math.sin(a) };
  }
  const at = (n, y = TOP) => { const p = xy(n); return V((p.x - 50) * F, y + (n === THRONE ? 0.2 : 0), (p.y - 50) * F); };

  // ---- the disc ----
  const board = new THREE.Group();
  scene.add(board);
  const R = 49.4 * F;
  board.add(T.still(new THREE.Mesh(K.lathe([[0, 0], [R - 0.05, 0], [R + 0.08, 0.05], [R + 0.1, BT - 0.06], [R, BT + 0.04], [R - 0.14, BT + 0.05], [R - 0.16, BT], [0, BT]], 96), bmat("#d6a640", { roughness: 0.45, metalness: 0.35 }))));
  T.occluder([-R, 0, -R], [R, BT - 0.02, R]);
  const velvet = T.canvasTex(1024, 1024, (g, W) => {
    const c = W / 2, k = W / 100;
    const vg = g.createRadialGradient(c, c * 0.9, 20, c, c, c);
    vg.addColorStop(0, "#43377a"); vg.addColorStop(0.7, "#2a2155"); vg.addColorStop(1, "#1a1438");
    g.fillStyle = vg; g.fillRect(0, 0, W, W);
    for (let i = 0; i < 46; i++) {
      const a = i * 2.399, r = 6 + (i * 37 % 27);
      if (r > 11 && r < 33) { g.fillStyle = "rgba(255,240,200,.5)"; g.beginPath(); g.arc(c + r * k * Math.cos(a), c + r * k * Math.sin(a), (0.18 + (i % 3) * 0.08) * k, 0, 7); g.fill(); }
    }
    g.strokeStyle = "rgba(224,182,74,.35)"; g.setLineDash([0.6 * k, 0.8 * k]); g.lineWidth = 0.25 * k;
    g.beginPath(); g.arc(c, c, 33.4 * k, 0, 7); g.stroke(); g.setLineDash([]);
    // words round the inside of the ring
    const arcText = (text, r, mid, size, flip) => {
      g.save(); g.translate(c, c);
      g.font = `700 ${size * k}px Rajdhani, 'Segoe UI', Arial, sans-serif`;
      g.fillStyle = "rgba(224,182,74,.8)"; g.textAlign = "center"; g.textBaseline = "middle";
      const chars = [...text], step = (size * 0.62 * k) / (r * k);
      chars.forEach((ch, i) => {
        const a = mid + (i - (chars.length - 1) / 2) * step * (flip ? -1 : 1);
        g.save(); g.rotate(a); g.translate(0, flip ? r * k : -r * k); g.fillText(ch, 0, 0); g.restore();
      });
      g.restore();
    };
    arcText("ACE · CROWN · QUEST", 27, 0, 3.6, false);
    arcText("SIX GEMS · ONE THRONE", 28.6, 0, 2.2, true);
  });
  {
    // a disc with rings of vertices for the bake to land on
    const disc = new THREE.Mesh(subdivideDisc(R - 0.12, BT + 0.002), bmat("#ffffff", { map: velvet, roughness: 0.92 }));
    board.add(T.still(disc));
  }
  function subdivideDisc(r, y) {
    const rings = 14, seg = 96, pos = [], uv = [], idx = [];
    pos.push(0, y, 0); uv.push(0.5, 0.5);
    for (let i = 1; i <= rings; i++) for (let j = 0; j < seg; j++) {
      const rr = r * i / rings, a = j / seg * Math.PI * 2, x = rr * Math.cos(a), z = rr * Math.sin(a);
      pos.push(x, y, z); uv.push(0.5 + x / (100 * F), 0.5 - z / (100 * F));
    }
    const id = (i, j) => (i === 0 ? 0 : 1 + (i - 1) * seg + (j % seg));
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
      if (i === 0) idx.push(0, id(1, j + 1), id(1, j));
      else idx.push(id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i + 1, j));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // ---- squares, gems, carpets, the Throne (built once the kinds arrive) ----
  let built = false, squares = [];
  const gemGeo = new THREE.OctahedronGeometry(0.2, 0).scale(1, 1.35, 1);
  function sectorGeo(a0, a1, r0, r1) {
    const s = new THREE.Shape(), n = 6;
    for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; const x = r1 * Math.cos(a), z = r1 * Math.sin(a); k ? s.lineTo(x, -z) : s.moveTo(x, -z); }
    for (let k = n; k >= 0; k--) { const a = a0 + (a1 - a0) * k / n; s.lineTo(r0 * Math.cos(a), -r0 * Math.sin(a)); }
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 2, curveSegments: 4 });
    g.rotateX(-Math.PI / 2);
    return ix(g);
  }
  function build(s) {
    built = true;
    pathFrom = s.pathFrom || pathFrom;
    const kinds = s.kinds || [];
    const byColor = new Map(), add = (c, geo, m) => { if (!byColor.has(c)) byColor.set(c, []); byColor.get(c).push(m ? [geo, m] : [geo]); };
    const gems = new Map();
    for (let n = 0; n < THRONE; n++) {
      const kind = kinds[n];
      const color = COLORS[kind] || (kind === "wild" ? "#f4f1ea" : "#e9e4f5");
      if (n < RING) {
        const a = ang(n), vault = n % 6 === 0, w = (vault ? 5.1 : 4.55) * Math.PI / 180;
        const r0 = (vault ? 34.2 : 36.6) * F, r1 = (vault ? 47.6 : 45.4) * F;
        add(color, sectorGeo(a - w, a + w, r0 + 0.03, r1 - 0.03), K.T(0, BT + 0.035, 0));
        const c = at(n);
        if (vault) {
          add("#d6a640", K.cyl(0.36, 0.08, 24, 0.02), K.T(c.x, TOP + 0.04, c.z));
          if (!gems.has(color)) gems.set(color, []);
          gems.get(color).push([gemGeo.clone(), K.T(c.x, TOP + 0.42, c.z, 0, a, 0, 1.3)]);
        } else if (kind === "wild") {
          const st = new THREE.Shape();
          for (let k = 0; k < 10; k++) { const rr = k % 2 ? 0.1 : 0.24, aa = k * Math.PI / 5 - Math.PI / 2; k ? st.lineTo(rr * Math.cos(aa), rr * Math.sin(aa)) : st.moveTo(rr * Math.cos(aa), rr * Math.sin(aa)); }
          add("#e0b64a", ix(new THREE.ExtrudeGeometry(st, { depth: 0.04, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }).rotateX(-Math.PI / 2)), K.T(c.x, TOP + 0.02, c.z, 0, -a - Math.PI / 2, 0));
        } else if (kind === "again") {
          add("#5b4bb0", new THREE.TorusGeometry(0.17, 0.045, 8, 20, Math.PI * 1.5).rotateX(-Math.PI / 2), K.T(c.x, TOP + 0.04, c.z));
          add("#5b4bb0", new THREE.ConeGeometry(0.08, 0.14, 3).rotateZ(-Math.PI / 2).rotateX(-Math.PI / 2), K.T(c.x + 0.17, TOP + 0.04, c.z + 0.04, 0, 0, 0));
        }
      } else {
        const c = at(n), j = Math.floor((n - RING) / 4);
        add(color, K.rbox(0.56, 0.1, 0.56, 0.05, 2, 0.5), K.T(c.x, BT + 0.05, c.z, 0, -ang(pathFrom[j]) + Math.PI / 4, 0));
      }
    }
    // carpets under the paths
    pathFrom.forEach(st => {
      const a = ang(st), p = V(34 * F * Math.cos(a), 0, 34 * F * Math.sin(a)), q = V(9 * F * Math.cos(a), 0, 9 * F * Math.sin(a));
      const L = p.distanceTo(q);
      add("#a8842e", K.rbox(0.86, 0.03, L, 0.012, 1, 0.5), K.T((p.x + q.x) / 2, BT + 0.015, (p.z + q.z) / 2, 0, Math.atan2(p.x - q.x, p.z - q.z), 0));
    });
    // the Throne: a gold-rimmed hex dais and a crown
    add("#d6a640", K.cyl(10.2 * F, 0.22, 6, 0.04), K.T(0, BT + 0.11, 0, 0, Math.PI / 6, 0));
    add("#2c2160", K.cyl(9 * F, 0.04, 6, 0.01), K.T(0, BT + 0.23, 0, 0, Math.PI / 6, 0));
    const CY = BT + 0.25, CS = 1.7;
    add("#e3b84c", K.lathe([[0.32, 0], [0.34, 0.02], [0.34, 0.16], [0.32, 0.18]], 24), K.T(0, CY, 0, 0, 0, 0, CS));
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; add("#e3b84c", new THREE.ConeGeometry(0.08, 0.26, 4), K.T(Math.cos(a) * 0.3 * CS, CY + 0.3 * CS, Math.sin(a) * 0.3 * CS, 0, 0, 0, CS)); }
    [["#e5484d", 0], ["#3e7bfa", 2.1], ["#2fc178", 4.2]].forEach(([c, a]) => add(c, new THREE.SphereGeometry(0.06, 12, 8), K.T(Math.cos(a) * 0.345 * CS, CY + 0.09 * CS, Math.sin(a) * 0.345 * CS, 0, 0, 0, CS)));
    const list = [];
    for (const [c, parts] of byColor) list.push(new THREE.Mesh(K.merge(parts), bmat(c, c === "#d6a640" || c === "#e3b84c" ? { roughness: 0.4, metalness: 0.35 } : { roughness: 0.68 })));
    for (const [c, parts] of gems) list.push(new THREE.Mesh(K.merge(parts.map(([g, m]) => [ix(g.index ? g.toNonIndexed() : g), m])), bmat(c, { roughness: 0.35, flatShading: true })));
    list.forEach(m => board.add(T.still(m)));
    T.bake(list);
    // tap targets and "you can go here" rings
    for (let n = 0; n <= THRONE; n++) {
      const c = at(n);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(n === THRONE ? 0.62 : 0.34, 0.045, 8, 32).rotateX(Math.PI / 2), mat("#fff3c4", { emissive: "#e0b64a", emissiveIntensity: 0.45 }));
      ring.position.set(c.x, c.y + 0.04, c.z);
      ring.visible = false;
      ring.userData.pick = () => { const g = document.querySelector(`#board .cq-sq[data-node="${n}"]`); if (g) g.dispatchEvent(new MouseEvent("click", { bubbles: true })); };
      ring.userData.can = () => ring.userData.mine;
      scene.add(ring);
      T.pickables.push(ring);
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(n === THRONE ? 0.9 : 0.42, 0.42, 0.3, 12), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.copy(ring.position);
      hit.userData.pick = ring.userData.pick;
      hit.userData.can = () => ring.visible && ring.userData.mine;
      scene.add(hit);
      T.pickables.push(hit);
      squares[n] = ring;
    }
  }

  // ---- the die and its dish ----
  T.roundTray({ x: 5.7, z: 5.5, r: 1.15, felt: "#3a2d6b", wood: "#7a5a2a" });
  const DISH = V(5.7, 0.16, 5.5);
  const die = new T.Die({ size: 0.6 });
  scene.add(die.group);
  die.set(1, 0.5, DISH);

  // ---- counters, with the gems they've won going round their feet ----
  let tokens = [], shown = [], S = null, API = null, lastRoll = null, lastMove = null, queue = Promise.resolve(), busyN = 0, mover = -1, cheered = -1;
  function spot(i, n, list) {
    const same = list.map((m, j) => [m, j]).filter(([m]) => m === n);
    const k = same.findIndex(([, j]) => j === i), c = at(n);
    if (same.length > 1) { const r = n === THRONE ? 0.55 : 0.22, a = (k / same.length) * Math.PI * 2 - Math.PI / 2; c.x += r * Math.cos(a); c.z += r * Math.sin(a); }
    return c;
  }
  function layout(walk) {
    tokens.forEach((t, i) => {
      if (i === mover) return;
      const p = spot(i, shown[i] ?? 0, shown);
      if (t.group.position.distanceToSquared(p) < 1e-4) return;
      if (walk) t.to(p, { kind: "walk", dur: 0.3 }); else t.place(p, Math.atan2(-p.x, -p.z));
    });
  }
  function ensureTokens(s) {
    const names = s.seats.map(x => x.name).join("|");
    if (tokens.length === s.seats.length && tokens.names === names) return;
    tokens.forEach(t => { scene.remove(t.group); t.dispose(); });
    tokens = s.seats.map((x, i) => {
      const t = new T.Token({ name: x.name, seat: i, scale: 0.5 });
      t.gems = new THREE.Group(); t.gems.position.y = 0.12; t.group.add(t.gems); t.gemKey = "";
      scene.add(t.group);
      return t;
    });
    tokens.names = names;
    shown = (s.pos || s.seats.map(() => 0)).slice();
    layout(false);
  }
  function paintGems(s) {
    tokens.forEach((t, i) => {
      const list = (s.gems && s.gems[i]) || [];
      const key = list.join(",");
      if (key === t.gemKey) return;
      t.gemKey = key;
      t.gems.clear();
      list.forEach((k, j) => {
        const m = new THREE.Mesh(gemGeo, mat(COLORS[k] || "#fff", { roughness: 0.35, flatShading: true, emissive: COLORS[k] || "#fff", emissiveIntensity: 0.15 }));
        const a = j / Math.max(1, list.length) * Math.PI * 2;
        m.position.set(Math.cos(a) * 0.36, 0.05, Math.sin(a) * 0.36);
        m.scale.setScalar(0.45);
        t.gems.add(m);
      });
    });
  }
  function queueAnim(fn) {
    busyN++;
    queue = queue.then(fn).catch(e => console.error(e)).then(() => {
      busyN--;
      if (!busyN && S) { mover = -1; shown = (S.pos || []).slice(); layout(true); update(S, API); }
    });
  }

  function update(s, api) {
    S = s; API = api;
    if (!built && s.kinds) build(s);
    if (!built) return;
    ensureTokens(s);
    paintGems(s);
    if (s.started && s.rolls !== lastRoll && lastRoll !== null && s.die) {
      const v = s.die;
      queueAnim(async () => {
        die.roll(v, V(DISH.x - 0.9, DISH.y + 1.2, DISH.z + 0.6), DISH.clone().add(V((Math.random() - 0.5) * 0.5, 0, (Math.random() - 0.5) * 0.5)), { height: 1.1 });
        T.wake(2);
        await sleep(300);
      });
    }
    if (s.move && lastMove !== null && s.move.n !== lastMove) {
      const m = s.move;
      queueAnim(async () => {
        const tok = tokens[m.seat];
        if (!tok) return;
        mover = m.seat;
        T.cam.follow(tok.group.position, 0.25, 0.9);
        if (m.jump) {
          await sleep(400);
          shown[m.seat] = m.path[0];
          tok.to(spot(m.seat, m.path[0], shown), { kind: "jump", dur: 0.9 });
          await tok.done();
          return;
        }
        while (die.busy) await sleep(60);
        await sleep(200);
        m.path.forEach((n, k) => {
          shown[m.seat] = n;
          tok.to(k === m.path.length - 1 ? spot(m.seat, n, shown) : at(n), { kind: "hop", dur: 0.2 });
        });
        await tok.done();
        await sleep(150);
      });
    }
    if (!busyN && mover < 0) {
      shown = (s.pos || s.seats.map(() => 0)).slice();
      layout(lastMove !== null);
      if (lastRoll === null && s.die) die.set(s.die, 0.5, DISH);
    }
    lastRoll = s.started ? s.rolls : null;
    lastMove = s.move ? s.move.n : 0;
    if (!s.started) lastRoll = 0;

    // squares you can move to
    const opts = new Set(s.phase === "move" && !busyN ? s.moves || [] : []);
    const myMove = api.inGame && s.phase === "move" && s.turn === s.mySeat && !busyN;
    squares.forEach((r, n) => {
      r.visible = opts.has(n);
      r.userData.mine = myMove && opts.has(n);
      r.material = mat(r.userData.mine ? "#fff3c4" : "#c9c0e8", { emissive: r.userData.mine ? "#e0b64a" : "#6d5fb0", emissiveIntensity: r.userData.mine ? 0.45 : 0.2 });
    });

    tokens.forEach((t, i) => { t.setName(s.seats[i].name); t.tag.visible = !!api.inGame && i === s.turn; });
    if (mover < 0) T.cam.follow(api.inGame && tokens[s.turn] ? tokens[s.turn].group.position : null, 0.06, 1);
    if (s.over && s.winner != null && cheered !== s.winner && tokens[s.winner]) {
      cheered = s.winner;
      setTimeout(() => tokens[s.winner] && tokens[s.winner].av.play("cheer"), busyN ? 2500 : 300);
    }
    if (!s.over) cheered = -1;
  }

  T.cam.setHome({ box: [-6.1, -6.1, 7.0, 6.8], theta: 0, phi: 0.6 });
  return {
    dice: [die],
    update,
    tick(dt) {
      let busy = false;
      for (const t of tokens) { if (t.update(dt)) busy = true; if (t.gems) t.gems.rotation.y += dt * 0.6; }
      if (die.update(dt)) busy = true;
      return busy || busyN > 0;
    },
  };
}
