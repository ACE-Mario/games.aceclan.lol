// The Walk-in Dungeon as a tabletop (2.5D): you lean over the map like a table, and minis walk where you click.
//
// It's a visual aid for playing D&D together, not a video game: nothing here stops anyone doing anything. Click a square
// and the selected mini (the party, your own character, or for the DM whichever token they picked) walks there along
// the grid. While a fight's turn order is running, the squares the mini can still reach this turn are tinted on the
// floor (its speed, less what it has moved since its turn began), and pointing at a square shows how far that is. Going
// further is fine: the number just turns orange. People tell each other what happens.
//
// The party token: the player characters stand stacked on one square and move as one (the server's party_move). The
// DM can crown a party leader, who's the only one (with the DM) that moves it. "Split up" puts everyone on their own
// square, for a fight or to wander off; "Regroup" stacks them again.
//
// Camera: tilted top-down over the selected mini. WASD or a left-drag slides the table, a right-drag or Q/E turns it,
// the wheel (or a pinch) zooms, Space centres it on your mini again. Your Hangout avatar waits in the entrance hall
// meanwhile (so everyone else sees your mini, not you). Free walking (the old third-person view) is still there.

const PITCH = 0.98;                // how far the camera leans over (radians above the table)
const DIST = { min: 7, max: 70, start: 19 };

export function makeTable(ctx) {
  const { THREE, kit, st, L, CELL, cx, cz, curScene, BLOCKED, send, myTokenIds, ownerOf, onChange } = ctx;
  const engine = window.hangout || null;
  const canvas = engine && engine.camera ? (engine.engine && engine.engine.canvas) || document.querySelector("canvas") : null;
  const T = {
    on: false, yaw: 0, dist: DIST.start, tx: 0, tz: 0, follow: true, focus: null, fpos: null, flook: null,
    keys: new Set(), down: null, pinch: null, hover: null, clickAt: 0, dirty: true, overlayKey: "",
    moved: new Map(), last: new Map(), turnKey: "", tip: null,
  };

  // ---- Who moves what ------------------------------------------------------------------------------------------------
  const pcOf = t => !!(t && (t.owner || t.char));
  function party() {
    const S = st.S, sc = curScene();
    const set = (S && S.settings) || {};
    const toks = sc ? (sc.tokens || []).filter(t => pcOf(t) && !t.hidden) : [];
    const leader = set.leader || "";
    const me = kit.live.playerId();
    const dm = !!(S && S.dm);
    return {
      toks, together: !set.apart && toks.length > 0, leader, leaderName: leader ? ((S.names || {})[leader] || "the leader") : "",
      canLead: dm || !leader || leader === me,
    };
  }
  /** What a click on the floor moves: { kind: "party" } or { kind: "tok", t }, or null. */
  function selection() {
    const sc = curScene(), S = st.S;
    if (!sc || !S) return null;
    if (st.ctrl) { const t = (sc.tokens || []).find(x => x.id === st.ctrl); if (t) return { kind: "tok", t }; }
    const P = party();
    const mine = myTokenIds();
    if (P.together && (S.dm || P.toks.some(t => mine.has(t.id)))) return { kind: "party", t: lead(P) };
    const t = (sc.tokens || []).find(x => mine.has(x.id));
    return t && !S.dm ? { kind: "tok", t } : null;
  }
  function lead(P) {
    const mine = myTokenIds();
    return P.toks.find(t => P.leader && ownerOf(t) === P.leader) || P.toks.find(t => mine.has(t.id)) || P.toks[0];
  }
  const per = () => Number(st.S && st.S.settings && st.S.settings.per) || 5;
  const unit = () => (st.S && st.S.settings && st.S.settings.unit) || "ft";
  function speedOf(t) {
    const ch = t.char && ((st.S && st.S.chars) || []).find(c => c.id === t.char);
    return parseInt(t.speed, 10) || parseInt(ch && ch.speed, 10) || 30;
  }
  function fightOn() { const I = st.S && st.S.init; return !!(I && I.list && I.list.length); }

  // ---- Walking the grid (the same rules the server walks by: no squares of rock, wall or fog, no crossing a wall line
  // or a shut door, no cutting a corner diagonally). Every square is one step, diagonals too (5e's simple rule). -------
  function walls(sc) {
    return (sc.walls || []).filter(w => Array.isArray(w.p) && !(w.door && w.open)).map(w => w.p);
  }
  function crosses(ax, ay, bx, by, p) {
    const [cx1, cy1, cx2, cy2] = p;
    const d = (bx - ax) * (cy2 - cy1) - (by - ay) * (cx2 - cx1);
    if (Math.abs(d) < 1e-9) return false;
    const u = ((cx1 - ax) * (cy2 - cy1) - (cy1 - ay) * (cx2 - cx1)) / d;
    const v = ((cx1 - ax) * (by - ay) - (cy1 - ay) * (bx - ax)) / d;
    return u > 0.001 && u < 0.999 && v >= -0.001 && v <= 1.001;
  }
  function grid(sc) {
    const cols = sc.cols, rows = sc.rows, Tl = sc.tiles || "";
    const W = walls(sc), near = new Map();
    for (const p of W) {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(p[2] - p[0]), Math.abs(p[3] - p[1])) * 4));
      const got = new Set();
      for (let i = 0; i <= n; i++) {
        const f = i / n, x = Math.floor(p[0] + (p[2] - p[0]) * f + 0.001), y = Math.floor(p[1] + (p[3] - p[1]) * f + 0.001);
        for (const [a, b] of [[x, y], [x - 1, y], [x, y - 1], [x - 1, y - 1]]) got.add(a + "," + b);
      }
      for (const k of got) { if (!near.has(k)) near.set(k, []); near.get(k).push(p); }
    }
    const open = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && (Tl.length !== cols * rows || !BLOCKED.includes(Tl[y * cols + x]));
    const stepOk = (ax, ay, bx, by) => {
      const list = (near.get(ax + "," + ay) || []).concat(near.get(bx + "," + by) || []);
      return !list.some(p => crosses(ax + 0.5, ay + 0.5, bx + 0.5, by + 0.5, p));
    };
    const ok = (ax, ay, bx, by) => {
      if (!open(bx, by)) return false;
      if (ax !== bx && ay !== by) return open(bx, ay) && open(ax, by) && stepOk(ax, ay, bx, ay) && stepOk(bx, ay, bx, by) && stepOk(ax, ay, ax, by) && stepOk(ax, by, bx, by);
      return stepOk(ax, ay, bx, by);
    };
    return { cols, rows, open, ok };
  }
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  /** Squares reachable from (x, y) within n steps: Map "x,y" -> steps. */
  function reach(G, x, y, n) {
    const out = new Map([[x + "," + y, 0]]);
    let front = [[x, y]];
    for (let s = 1; s <= n && front.length; s++) {
      const next = [];
      for (const [ax, ay] of front) for (const [dx, dy] of DIRS) {
        const bx = ax + dx, by = ay + dy, k = bx + "," + by;
        if (out.has(k) || !G.ok(ax, ay, bx, by)) continue;
        out.set(k, s); next.push([bx, by]);
      }
      front = next;
    }
    return out;
  }
  /** The fewest-steps way from a to b (diagonals cost a hair more so it walks like a person), or null. */
  function route(G, ax, ay, bx, by) {
    if (!G.open(bx, by)) return null;
    if (ax === bx && ay === by) return [];
    const key = (x, y) => y * G.cols + x;
    const cost = new Map([[key(ax, ay), 0]]), came = new Map();
    const todo = [[0, ax, ay]];
    let guard = 0;
    while (todo.length && guard++ < 40000) {
      let bi = 0;
      for (let i = 1; i < todo.length; i++) if (todo[i][0] < todo[bi][0]) bi = i;
      const [, x, y] = todo.splice(bi, 1)[0];
      if (x === bx && y === by) break;
      const g = cost.get(key(x, y));
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!G.ok(x, y, nx, ny)) continue;
        const nc = g + (dx && dy ? 1.001 : 1), k = key(nx, ny);
        if (nc < (cost.get(k) ?? 1e9)) {
          cost.set(k, nc); came.set(k, [x, y]);
          todo.push([nc + Math.max(Math.abs(bx - nx), Math.abs(by - ny)), nx, ny]);
        }
      }
    }
    if (!came.has(key(bx, by))) return null;
    const out = [];
    let c = [bx, by];
    while (!(c[0] === ax && c[1] === ay)) { out.push(c); c = came.get(key(c[0], c[1])); }
    return out.reverse();
  }

  // ---- How far each mini has moved this turn (reset when the turn moves on or the fight ends) -------------------------
  function track() {
    const sc = curScene(), I = st.S && st.S.init;
    const key = I && I.list && I.list.length ? `${I.round}:${I.cur}` : "";
    if (key !== T.turnKey) {
      T.turnKey = key; T.moved.clear();
      try {                                                // a reload mid-turn keeps what you'd already walked
        const was = JSON.parse(sessionStorage.getItem("ace-dg-moved") || "null");
        if (was && key && was.k === key) for (const [id, n] of was.m) T.moved.set(id, n);
      } catch { /* no storage: start from nothing */ }
    }
    if (!sc) return;
    for (const t of sc.tokens || []) {
      const was = T.last.get(t.id), x = Math.round(t.x), y = Math.round(t.y);
      if (was && (was[0] !== x || was[1] !== y) && was[2] === sc.id && key) {
        const steps = Array.isArray(t.path) && t.path.length > 1 ? t.path.length - 1 : Math.max(Math.abs(x - was[0]), Math.abs(y - was[1]));
        T.moved.set(t.id, (T.moved.get(t.id) || 0) + steps);
      }
      T.last.set(t.id, [x, y, sc.id]);
    }
    try { sessionStorage.setItem("ace-dg-moved", JSON.stringify({ k: key, m: [...T.moved] })); } catch { /* fine */ }
  }

  // ---- The floor overlay: the grid, the squares you can still reach, the way you're pointing --------------------------
  let overlay = null, octx = null, otex = null, ppc = 16;
  function makeOverlay() {
    const key = [L.ox, L.oz, L.cols, L.rows].join(",");
    if (overlay && T.overlayKey === key) return;
    if (overlay) { kit.root.remove(overlay); overlay.geometry.dispose(); overlay.material.dispose(); otex.dispose(); overlay = null; }
    T.overlayKey = key;
    if (!L.cols || !L.rows) return;
    ppc = Math.max(8, Math.min(32, Math.floor(2048 / Math.max(L.cols, L.rows))));
    const c = document.createElement("canvas");
    c.width = L.cols * ppc; c.height = L.rows * ppc;
    octx = c.getContext("2d");
    otex = new THREE.CanvasTexture(c);
    otex.colorSpace = THREE.SRGBColorSpace;
    otex.anisotropy = 8;
    overlay = new THREE.Mesh(new THREE.PlaneGeometry(L.cols * CELL, L.rows * CELL),
      new THREE.MeshBasicMaterial({ map: otex, transparent: true, depthWrite: false, toneMapped: false }));
    overlay.rotation.x = -Math.PI / 2;
    overlay.position.set(L.ox + L.cols * CELL / 2, 0.04, L.oz + L.rows * CELL / 2);
    overlay.renderOrder = 3;
    overlay.visible = T.on;
    kit.add(overlay);
    T.dirty = true;
  }
  function draw() {
    T.dirty = false;
    const sc = curScene();
    if (!overlay || !sc || sc.cols !== L.cols || sc.rows !== L.rows) return;
    const g = octx, P = ppc, G = grid(sc);
    g.clearRect(0, 0, g.canvas.width, g.canvas.height);
    // the grid, only on open ground
    g.strokeStyle = "rgba(255,244,214,.22)"; g.lineWidth = Math.max(1, P / 24);
    g.beginPath();
    for (let y = 0; y < sc.rows; y++) for (let x = 0; x < sc.cols; x++) if (G.open(x, y)) g.rect(x * P + 0.5, y * P + 0.5, P - 1, P - 1);
    g.stroke();
    const sel = selection();
    const info = plan(sel, G);
    // movement left this turn (only while a fight's turn order runs: out of a fight nobody counts squares)
    if (info && info.reach) {
      g.fillStyle = "rgba(77,171,247,.34)";
      for (const k of info.reach.keys()) { const [x, y] = k.split(",").map(Number); g.fillRect(x * P + 1, y * P + 1, P - 2, P - 2); }
      g.strokeStyle = "rgba(165,216,255,.9)"; g.lineWidth = Math.max(2, P / 12);   // the edge of how far it can go
      g.beginPath();
      for (const k of info.reach.keys()) {
        const [x, y] = k.split(",").map(Number);
        if (!info.reach.has(x + "," + (y - 1))) { g.moveTo(x * P, y * P); g.lineTo(x * P + P, y * P); }
        if (!info.reach.has(x + "," + (y + 1))) { g.moveTo(x * P, y * P + P); g.lineTo(x * P + P, y * P + P); }
        if (!info.reach.has((x - 1) + "," + y)) { g.moveTo(x * P, y * P); g.lineTo(x * P, y * P + P); }
        if (!info.reach.has((x + 1) + "," + y)) { g.moveTo(x * P + P, y * P); g.lineTo(x * P + P, y * P + P); }
      }
      g.stroke();
    }
    if (info && info.path) {
      info.path.forEach(([x, y], i) => {
        const over = info.left !== null && i + 1 > info.left;
        g.fillStyle = over ? "rgba(255,146,43,.45)" : "rgba(255,212,59,.42)";
        g.beginPath(); g.arc(x * P + P / 2, y * P + P / 2, P * 0.18, 0, Math.PI * 2); g.fill();
      });
      const [hx, hy] = T.hover;
      g.strokeStyle = info.over ? "#ff922b" : "#ffd43b"; g.lineWidth = Math.max(2, P / 9);
      g.strokeRect(hx * P + 2, hy * P + 2, P - 4, P - 4);
    } else if (T.hover) {
      const [hx, hy] = T.hover;
      g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = Math.max(2, P / 10);
      g.strokeRect(hx * P + 2, hy * P + 2, P - 4, P - 4);
    }
    otex.needsUpdate = true;
    showTip(info);
  }
  /** For the selected mini: the squares it can still reach this turn, and the way to the square you point at. */
  function plan(sel, G) {
    if (!sel || !sel.t) return null;
    const t = sel.t, x = Math.round(t.x), y = Math.round(t.y);
    const fight = fightOn();
    const sp = Math.floor(speedOf(t) / per());
    const left = fight ? Math.max(0, sp - (T.moved.get(t.id) || 0)) : null;
    const out = { left, reach: fight && left > 0 ? reach(G, x, y, left) : null, path: null, steps: 0, over: false, name: sel.kind === "party" ? "The party" : t.name };
    if (T.hover && !(T.hover[0] === x && T.hover[1] === y)) {
      const p = route(G, x, y, T.hover[0], T.hover[1]);
      if (p) { out.path = p; out.steps = p.length; out.over = left !== null && p.length > left; }
    }
    return out;
  }
  function showTip(info) {
    if (!T.tip) return;
    if (!T.on || !info || !info.path || !T.mouse) { T.tip.hidden = true; return; }
    const d = info.steps * per(), u = unit();
    const left = info.left === null ? "" : info.over ? ` · ${(info.steps - info.left) * per()} ${u} over` : ` · ${(info.left - info.steps) * per()} ${u} left`;
    T.tip.textContent = `${d} ${u}${left}`;
    T.tip.classList.toggle("over", info.over);
    T.tip.style.left = T.mouse[0] + 16 + "px"; T.tip.style.top = T.mouse[1] + 14 + "px";
    T.tip.hidden = false;
  }

  // ---- Clicking a square -------------------------------------------------------------------------------------------------
  function moveTo(x, y) {
    const sc = curScene(), sel = selection(), S = st.S;
    if (!sc || !S) return;
    if (!sel) {
      kit.toast(S.dm ? "Click a token and choose \"Move this\" to move it, or put the party on the map." : "You don't have a mini on this map yet: Make my token puts one down.", 4500);
      return;
    }
    const G = grid(sc);
    if (!G.open(x, y)) return;
    if (sel.kind === "party") {
      const P = party();
      if (!P.canLead) { kit.toast(`${P.leaderName} leads the party: tell them where to go.`, 3500); return; }
      send("party_move", { sc: sc.id, x, y });
    } else {
      const size = Math.max(1, Math.round(sel.t.size || 1));
      send("tok_move", { sc: sc.id, id: sel.t.id, x: Math.min(sc.cols - size, x), y: Math.min(sc.rows - size, y) });
    }
    T.follow = true;
    window.AceFX?.sound?.("tick");
  }
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function cellAt(clientX, clientY) {
    const cam = engine && engine.camera, cv = cam && engine.renderer ? engine.renderer.domElement : canvas;
    if (!cam || !cv) return null;
    const r = cv.getBoundingClientRect();
    ndc.set((clientX - r.left) / r.width * 2 - 1, -(clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, cam);
    const o = ray.ray.origin, d = ray.ray.direction;
    if (d.y > -1e-4) return null;
    const k = -o.y / d.y, wx = o.x + d.x * k, wz = o.z + d.z * k;
    const x = Math.floor((wx - L.ox) / CELL), y = Math.floor((wz - L.oz) / CELL);
    return x >= 0 && y >= 0 && x < L.cols && y < L.rows ? [x, y] : null;
  }

  // ---- Input (only while the tabletop view is on, and only on the 3D view itself) --------------------------------------
  const cv = () => (engine && engine.renderer ? engine.renderer.domElement : canvas);
  const busy = () => {
    const a = document.activeElement;
    return (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) || !!document.querySelector(".panel-wrap:not([hidden])") || !!st.flat;
  };
  const pointers = new Map();
  function onDown(e) {
    if (!T.on || e.target !== cv()) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; T.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: T.dist }; T.down = null; return; }
    T.down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, btn: e.button, t: performance.now(), moved: false, clicked: T.clickAt };
  }
  function onMove(e) {
    if (!T.on) return;
    if (e.target === cv()) T.mouse = [e.clientX, e.clientY];
    const p = pointers.get(e.pointerId);
    if (p) { p.x = e.clientX; p.y = e.clientY; }
    if (T.pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      T.dist = clamp(T.pinch.dist * T.pinch.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), DIST.min, DIST.max);
      return;
    }
    const D = T.down;
    if (D) {
      const dx = e.clientX - D.lx, dy = e.clientY - D.ly;
      if (Math.hypot(e.clientX - D.x, e.clientY - D.y) > 7) D.moved = true;
      D.lx = e.clientX; D.ly = e.clientY;
      if (D.moved && D.btn === 2) T.yaw -= dx * 0.006;
      else if (D.moved) {                                // slide the table under your hand
        const k = T.dist * 0.0021;
        const fx = -Math.sin(T.yaw), fz = -Math.cos(T.yaw);
        T.tx += -(-fz) * dx * k + fx * dy * k * 1.5;     // right is (-fz, fx); dragging down pulls the far side in
        T.tz += -fx * dx * k + fz * dy * k * 1.5;
        T.follow = false;
      }
      return;
    }
    if (e.target !== cv() || e.pointerType !== "mouse") return;
    const c = cellAt(e.clientX, e.clientY);
    const was = T.hover;
    T.hover = c;
    if ((c && (!was || was[0] !== c[0] || was[1] !== c[1])) || (!c && was)) T.dirty = true;
    else if (T.tip && !T.tip.hidden) { T.tip.style.left = e.clientX + 16 + "px"; T.tip.style.top = e.clientY + 14 + "px"; }
  }
  function onUp(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) T.pinch = null;
    const D = T.down;
    T.down = null;
    if (!T.on || !D || D.moved || D.btn !== 0 || e.target !== cv()) return;
    if (T.clickAt !== D.clicked) return;                  // that press opened a token or a door
    if (busy()) return;
    const c = cellAt(e.clientX, e.clientY);
    if (c) moveTo(c[0], c[1]);
  }
  function onWheel(e) {
    if (!T.on || e.target !== cv()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    T.dist = clamp(T.dist * (e.deltaY > 0 ? 1.12 : 0.89), DIST.min, DIST.max);
  }
  function onKey(e) {
    if (!T.on || busy() || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "q", "e"].includes(k)) {
      if (e.type === "keydown") { T.keys.add(k); if (k !== "q" && k !== "e") { T.follow = false; T.wide = null; } } else T.keys.delete(k);
    }
    if (e.type === "keydown" && k === " ") { e.preventDefault(); T.follow = true; T.wide = null; centre(true); }
  }
  const onKeyUp = e => { T.keys.delete(e.key.toLowerCase()); };
  const onBlur = () => { T.keys.clear(); T.down = null; pointers.clear(); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---- Camera ------------------------------------------------------------------------------------------------------------
  function centre(snap) {
    const sel = selection();
    const t = sel && sel.t;
    let x, z;
    if (t) { const m = L.tokens.get(t.id); x = m ? m.g.position.x : cx(t.x + (t.size || 1) / 2); z = m ? m.g.position.z : cz(t.y + (t.size || 1) / 2); }
    else if (L.cols) { x = L.ox + L.cols * CELL / 2; z = L.oz + L.rows * CELL / 2; }
    else return;
    if (snap) { T.tx = x; T.tz = z; } else { T.tx += (x - T.tx) * 0.12; T.tz += (z - T.tz) * 0.12; }
  }
  function aim() {
    const cp = Math.cos(PITCH), sp = Math.sin(PITCH);
    const pos = [T.tx + Math.sin(T.yaw) * cp * T.dist, sp * T.dist, T.tz + Math.cos(T.yaw) * cp * T.dist];
    const look = [T.tx, 0, T.tz];
    const same = T.fpos && Math.hypot(pos[0] - T.fpos[0], pos[1] - T.fpos[1], pos[2] - T.fpos[2]) < 0.01 && Math.hypot(look[0] - T.flook[0], look[2] - T.flook[2]) < 0.01;
    if (same && T.focus) return;
    T.fpos = pos; T.flook = look;
    T.focus = kit.focus({ x: pos[0], y: pos[1], z: pos[2], look, fov: 50, onExit: () => { T.focus = null; T.fpos = null; } });
  }
  /** The whole map in view (V), or back to your mini. */
  function overview() {
    if (!L.cols) return;
    if (T.wide) { T.wide = null; T.dist = T.wideBack || DIST.start; T.follow = true; centre(true); return; }
    T.wideBack = T.dist;
    T.wide = true;
    T.follow = false;
    T.tx = L.ox + L.cols * CELL / 2; T.tz = L.oz + L.rows * CELL / 2;
    const half = Math.tan(50 * Math.PI / 360), aspect = innerWidth / innerHeight;
    T.dist = clamp(Math.max(L.rows * CELL / 2 / half, L.cols * CELL / 2 / half / aspect) * 1.05, DIST.min, 140);
  }

  function frame(dt) {
    if (!T.on) return;
    makeOverlay();
    const k = dt * T.dist * 0.9;
    const fx = -Math.sin(T.yaw), fz = -Math.cos(T.yaw);
    let mx = 0, mz = 0;
    if (T.keys.has("w") || T.keys.has("arrowup")) mz += 1;
    if (T.keys.has("s") || T.keys.has("arrowdown")) mz -= 1;
    if (T.keys.has("a") || T.keys.has("arrowleft")) mx -= 1;
    if (T.keys.has("d") || T.keys.has("arrowright")) mx += 1;
    if (mx || mz) { T.tx += (fx * mz - fz * mx) * k; T.tz += (fz * mz + fx * mx) * k; }
    if (T.keys.has("q")) T.yaw += dt * 1.6;
    if (T.keys.has("e")) T.yaw -= dt * 1.6;
    if (T.follow && !T.wide) centre(false);
    if (L.cols) {                                          // keep the table in front of you
      T.tx = clamp(T.tx, L.ox - 6, L.ox + L.cols * CELL + 6);
      T.tz = clamp(T.tz, L.oz - 6, L.oz + L.rows * CELL + 6);
    }
    if (!st.viewing && !(ctx.building && ctx.building())) aim();
    if (T.dirty) draw();
  }

  // ---- On and off ----------------------------------------------------------------------------------------------------------
  function start() {
    if (T.on) return;
    T.on = true;
    st.table = true;
    document.body.classList.add("dg-table");
    if (!T.tip) { T.tip = document.createElement("div"); T.tip.className = "dg-dist"; T.tip.hidden = true; document.body.appendChild(T.tip); }
    addEventListener("pointerdown", onDown, true);
    addEventListener("pointermove", onMove, true);
    addEventListener("pointerup", onUp, true);
    addEventListener("pointercancel", onUp, true);
    addEventListener("wheel", onWheel, { capture: true, passive: false });
    addEventListener("keydown", onKey);
    addEventListener("keyup", onKeyUp);
    addEventListener("blur", onBlur);
    T.follow = true; T.wide = null;
    centre(true);
    const cam = engine && engine.camera;                  // straight there, not a swoop from wherever the camera was
    if (cam) {
      const cp = Math.cos(PITCH);
      cam.position.set(T.tx + Math.sin(T.yaw) * cp * T.dist, Math.sin(PITCH) * T.dist, T.tz + Math.cos(T.yaw) * cp * T.dist);
      cam.lookAt(T.tx, 0, T.tz);
    }
    if (overlay) overlay.visible = true;
    T.dirty = true;
    ctx.park();
    onChange();
  }
  function stop() {
    if (!T.on) return;
    T.on = false;
    st.table = false;
    document.body.classList.remove("dg-table");
    removeEventListener("pointerdown", onDown, true);
    removeEventListener("pointermove", onMove, true);
    removeEventListener("pointerup", onUp, true);
    removeEventListener("pointercancel", onUp, true);
    removeEventListener("wheel", onWheel, { capture: true });
    removeEventListener("keydown", onKey);
    removeEventListener("keyup", onKeyUp);
    removeEventListener("blur", onBlur);
    onBlur();
    if (T.focus) { const f = T.focus; T.focus = null; T.fpos = null; f.release(); }
    if (overlay) overlay.visible = false;
    if (T.tip) T.tip.hidden = true;
    onChange();
  }
  /** The state changed (tokens moved, the fight moved on): count moves, redraw the floor. */
  function changed() {
    track();
    T.dirty = true;
  }
  function destroy() {
    stop();
    if (overlay) { kit.root.remove(overlay); overlay.geometry.dispose(); overlay.material.dispose(); otex.dispose(); overlay = null; T.overlayKey = ""; }
    if (T.tip) { T.tip.remove(); T.tip = null; }
  }

  // ---- The party on the floor: everyone on one base, one name tag ----------------------------------------------------------
  /** Where each party figure stands round the shared square: Map tokenId -> { dx, dz, s, tag }. */
  function layout() {
    const out = new Map(), P = party();
    if (!P.together) return out;
    const byCell = new Map();
    for (const t of P.toks) {
      const k = Math.round(t.x) + "," + Math.round(t.y);
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(t);
    }
    for (const list of byCell.values()) {
      if (list.length < 2) continue;
      const n = list.length, r = n <= 3 ? 0.55 : 0.62, s = n <= 3 ? 0.62 : 0.52;
      const head = list.find(t => P.leader && ownerOf(t) === P.leader) || list[0];
      list.forEach((t, i) => {
        const a = (i / n) * Math.PI * 2 + Math.PI / 4;
        out.set(t.id, { dx: Math.sin(a) * r, dz: Math.cos(a) * r, s, tag: t === head });
      });
    }
    return out;
  }

  return {
    get on() { return T.on; }, start, stop, frame, changed, destroy, overview, party, selection, layout,
    /** How far the camera is from the table (metres): name tags grow with it so they read the same at any zoom. */
    get dist() { return T.dist; },
    /** A token or door was clicked on this press: don't also walk there. */
    noteClick() { T.clickAt++; },
    /** The square in the middle of the view (where the camera looks; it can be just off the map's edge). */
    lookCell() {
      if (!L.cols) return null;
      const x = Math.floor((T.tx - L.ox) / CELL), y = Math.floor((T.tz - L.oz) / CELL);
      return [x, y];
    },
    redraw() { T.dirty = true; },
  };
}
