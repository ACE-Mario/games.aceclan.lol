// Build mode for the Walk-in Dungeon: the DM builds the Tabletop map while walking round it in 3D.
//
// Paint floors (stone, wood, grass, dirt, water, lava, pits), put up walls and hidden walls, knock them down, hang doors
// and secret doors, drop props, traps and stairs, and place monsters from the DM's ready list. Point at a square and
// click (or drag to paint); on a phone, tap. Press V for the bird's-eye view and build from above.
//
// Nothing here is kept in 3D: every edit is the same Tabletop action the 2D map maker sends ("tiles", "prop_add",
// "tok_add"...), so the scene changes for everyone, it shows in the 2D map maker straight away, and edits made in 2D
// show here. The level rebuilds itself from the scene, as it always has.

const FLOORS = [["f", "Stone", "#b9b3a6"], ["o", "Wood", "#9a7046"], ["g", "Grass", "#6f9a4a"], ["d", "Dirt", "#a48a5e"],
  ["s", "Water", "#3f7fae"], ["l", "Lava", "#e06a1f"], ["p", "Pit", "#1d1a17"]];
const PROPS = [["table", "Table"], ["chair", "Chair"], ["bed", "Bed"], ["shelf", "Shelf"], ["rug", "Rug"], ["chest", "Chest"],
  ["barrel", "Barrel"], ["crate", "Crate"], ["pillar", "Pillar"], ["statue", "Statue"], ["altar", "Altar"], ["torch", "Torch"],
  ["campfire", "Fire"], ["well", "Well"], ["tree", "Tree"], ["bush", "Bush"], ["rock", "Rock"], ["rubble", "Rubble"], ["web", "Web"],
  ["lever", "Lever"], ["plate", "Pressure plate"]];
// pick: which square a click on the side of a wall means. "in" = that wall square (to replace it), "out" = the square
// in front of it (to build onto it). Clicking the floor is always the square you point at.
const TOOLS = [
  { id: "floor", name: "Floor", key: "1", pick: "in", icon: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18M12 3v18"/>' },
  { id: "wall", name: "Wall", key: "2", pick: "out", icon: '<path d="M3 6h18v12H3zM3 12h18M9 6v6M15 12v6"/>' },
  { id: "door", name: "Door", key: "3", pick: "in", icon: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18"/><circle cx="14.5" cy="12" r="1"/>' },
  { id: "prop", name: "Props", key: "4", pick: "out", icon: '<path d="M4 9h16v3H4zM6 12v8M18 12v8M8 9V6h8v3"/>' },
  { id: "trap", name: "Trap", key: "5", pick: "out", icon: '<path d="M4 18h16M6 18l2-7 2 7M11 18l2-9 2 9M16 18l1.5-5 1.5 5"/>' },
  { id: "stairs", name: "Stairs", key: "6", pick: "out", icon: '<path d="M4 20h4v-4h4v-4h4V8h4"/>' },
  { id: "monster", name: "Monster", key: "7", pick: "out", icon: '<path d="M12 3c-4 0-7 3-7 7v4l-2 3h4l1 3h8l1-3h4l-2-3v-4c0-4-3-7-7-7z"/><circle cx="9.5" cy="10.5" r="1"/><circle cx="14.5" cy="10.5" r="1"/>' },
  { id: "erase", name: "Erase", key: "8", pick: "in", icon: '<path d="M20 20H9L4 15l10-10 7 7-6 6M8 11l6 6"/>' },
];
const ICON = {
  build: '<path d="m15 12-8.5 8.5a2.1 2.1 0 0 1-3-3L12 9"/><path d="M17.6 6.4 15 4l3-1 3 3-1 3-2.4-2.6zM12 9l3 3"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  done: '<path d="M20 6 9 17l-5-5"/>',
};
const BLOCKING = ".wHhp";

export function makeBuilder(ctx) {
  const { THREE, kit, st, level, L, CELL, WALLH, cx, cz, curScene, esc, propModel } = ctx;
  const engine = window.hangout || null;
  const store = kit.live.store;
  const B = {
    on: false, tool: "floor", tile: store.get("ace-dg-b-tile") || "f", walls: store.get("ace-dg-b-walls") !== "0",
    brush: Number(store.get("ace-dg-b-brush")) || 1, prop: store.get("ace-dg-b-prop") || "torch", rot: 0, hiddenProp: false,
    secret: false, monster: null, monHidden: false, stroke: null, hover: null, undo: [], redo: [], busy: false,
  };
  let bar = null, touch = null;

  // ---- What the pointer is on ------------------------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), nrm = new THREE.Vector3(), pt = new THREE.Vector3();
  const canvas = () => engine && engine.renderer && engine.renderer.domElement;
  const tool = () => TOOLS.find(t => t.id === B.tool) || TOOLS[0];
  function shown(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
  /** The map square under the pointer (or the middle of the screen when the mouse is locked), or null. */
  function aim(e) {
    const cam = engine && engine.camera, cv = canvas();
    if (!cam || !cv || !st.sig) return null;
    if (document.pointerLockElement === cv || !e) ndc.set(0, 0);
    else { const r = cv.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); }
    ray.setFromCamera(ndc, cam);
    ray.camera = cam;
    const hits = ray.intersectObject(level, true);
    const h = hits.find(x => !x.object.isSprite && !(x.object.material && x.object.material.depthWrite === false) && shown(x.object) && !x.object.userData.dgGhost);
    if (!h) return null;
    nrm.copy(h.face ? h.face.normal : new THREE.Vector3(0, 1, 0)).transformDirection(h.object.matrixWorld);
    const side = Math.abs(nrm.y) < 0.5 && h.object.isInstancedMesh;              // the side of a wall or a rock
    pt.copy(h.point).addScaledVector(nrm, side && tool().pick === "out" ? CELL * 0.25 : -0.02);
    const x = Math.floor((pt.x - L.ox) / CELL), y = Math.floor((pt.z - L.oz) / CELL);
    const sc = curScene();
    if (!sc || x < 0 || y < 0 || x >= sc.cols || y >= sc.rows) return null;
    return { x, y };
  }

  // ---- The ghost: what you're about to build, where -----------------------------------------------------------------------
  const ghostMat = new THREE.MeshBasicMaterial({ color: "#ffd36b", transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false });
  const edgeMat = new THREE.LineBasicMaterial({ color: "#ffe9a8", transparent: true, opacity: 0.9, toneMapped: false });
  const ghost = new THREE.Group();
  ghost.userData.dgGhost = true;
  ghost.visible = false;
  const MAXG = 25;
  const gBox = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, 1, CELL), ghostMat, MAXG);
  gBox.userData.dgGhost = true;
  gBox.frustumCulled = false;
  ghost.add(gBox);
  const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(CELL, 1, CELL)), edgeMat);
  outline.userData.dgGhost = true;
  ghost.add(outline);
  let gModel = null, gModelKey = "";
  // squares painted in the stroke you're dragging (sent when you let go)
  const MAXS = 3000;
  const sMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false });
  const sBox = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL * 0.96, 1, CELL * 0.96), sMat, MAXS);
  sBox.userData.dgGhost = true;
  sBox.frustumCulled = false;
  sBox.count = 0;
  const m4 = new THREE.Matrix4();
  function addGhosts() { if (!ghost.parent) kit.root.add(ghost); if (!sBox.parent) kit.root.add(sBox); }
  function dropGhosts() { kit.root.remove(ghost); kit.root.remove(sBox); }

  function tileOf() { return B.tool === "wall" ? (B.secret ? "h" : "w") : B.tile; }
  const isTall = t => t === "w" || t === "h";
  function brushCells(c) {
    const sc = curScene(), n = (B.tool === "floor" || B.tool === "wall" || B.tool === "erase") ? B.brush : 1, out = [];
    const o = Math.floor((n - 1) / 2);
    for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) {
      const x = c.x - o + dx, y = c.y - o + dy;
      if (sc && x >= 0 && y >= 0 && x < sc.cols && y < sc.rows) out.push([x, y]);
    }
    return out;
  }
  function ghostColour() {
    if (B.tool === "erase") return "#ff6b6b";
    if (B.tool === "floor") return (FLOORS.find(f => f[0] === B.tile) || FLOORS[0])[2];
    if (B.tool === "wall") return B.secret ? "#b197fc" : "#d8d0c4";
    if (B.tool === "door") return B.secret ? "#b197fc" : "#c8892c";
    if (B.tool === "trap") return "#e5484d";
    if (B.tool === "monster") return (B.monster && B.monster.c) || "#e5484d";
    return "#ffd36b";
  }
  function setModel(key, make) {
    if (key === gModelKey) return;
    if (gModel) { ghost.remove(gModel); gModel.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); gModel = null; }
    gModelKey = key;
    if (!make) return;
    gModel = make();
    if (!gModel) return;
    gModel.traverse(o => {
      o.userData.dgGhost = true;
      if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.55; o.material.depthWrite = false; o.castShadow = false; }
    });
    ghost.add(gModel);
  }
  function drawGhost(c) {
    B.hover = c;
    if (!B.on || !c) { ghost.visible = false; return; }
    ghost.visible = true;
    const cells = brushCells(c);
    const sc = curScene(), T = sc ? sc.tiles : "";
    const col = ghostColour();
    ghostMat.color.set(col);
    const tall = B.tool === "wall" || B.tool === "door";
    const h = tall ? WALLH : 0.14;
    gBox.count = Math.min(MAXG, cells.length);
    cells.slice(0, MAXG).forEach(([x, y], i) => {
      const hh = B.tool === "erase" && T && "wHh.".includes(T[y * sc.cols + x]) ? WALLH : h;
      m4.makeScale(1, hh, 1).setPosition(cx(x) + CELL / 2, hh / 2 + 0.01, cz(y) + CELL / 2);
      gBox.setMatrixAt(i, m4);
    });
    gBox.instanceMatrix.needsUpdate = true;
    const n = Math.sqrt(cells.length) | 0 || 1;
    const [x0, y0] = cells[0] || [c.x, c.y];
    outline.scale.set(n, tall ? WALLH : 0.3, n);
    outline.position.set(cx(x0) + n * CELL / 2, (tall ? WALLH : 0.3) / 2 + 0.01, cz(y0) + n * CELL / 2);
    // a see-through model of the prop you'd drop, turned the way it'll go
    if (B.tool === "prop" || B.tool === "trap" || B.tool === "stairs") {
      const k = B.tool === "prop" ? B.prop : B.tool;
      setModel("p:" + k, () => propModel(THREE, kit, k, {}));
      if (gModel) { gModel.position.set(cx(c.x) + CELL / 2, 0, cz(c.y) + CELL / 2); gModel.rotation.y = -B.rot * Math.PI / 2; }
    } else if (B.tool === "monster") {
      const m = B.monster, size = Math.max(1, Math.round((m && m.size) || 1));
      setModel("m:" + ((m && m.c) || "") + size, () => {
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.45, size * 0.55, 1.7 * Math.min(2, size), 14), new THREE.MeshStandardMaterial({ color: (m && m.c) || "#e5484d" }));
        body.position.y = 0.85 * Math.min(2, size);
        g.add(body);
        return g;
      });
      if (gModel) gModel.position.set(cx(c.x) + size * CELL / 2, 0, cz(c.y) + size * CELL / 2);
    } else setModel("", null);
  }
  function drawStroke() {
    const s = B.stroke;
    if (!s) { sBox.count = 0; return; }
    const tall = isTall(s.code) || s.code === ".";
    sMat.color.set(s.code === "." ? "#ff6b6b" : ghostColour());
    let i = 0;
    for (const [idx] of s.cells) {
      if (i >= MAXS) break;
      const sc = curScene(), x = idx % sc.cols, y = Math.floor(idx / sc.cols), h = tall ? WALLH : 0.1;
      m4.makeScale(1, h, 1).setPosition(cx(x) + CELL / 2, h / 2 + 0.02, cz(y) + CELL / 2);
      sBox.setMatrixAt(i++, m4);
    }
    sBox.count = i;
    sBox.instanceMatrix.needsUpdate = true;
  }

  // ---- Sending edits (each the same action the 2D map maker sends) --------------------------------------------------------
  function ask(type, data) {
    return new Promise(res => {
      if (!st.socket) { kit.toast("Not connected to the game server."); return res(false); }
      st.socket.timeout(10000).emit("action", { type, ...data }, (err, r) => {
        if (err) { kit.toast("The game server didn't answer."); return res(false); }
        if (r && r.error) { kit.toast(r.error, 4000); return res(false); }
        res(true);
      });
    });
  }
  /** Wait (up to ms) for the campaign to show something: fn(scene, state) returns it once it's there. */
  function waitFor(fn, ms = 4000) {
    return new Promise(res => {
      const t0 = performance.now();
      const tick = () => {
        const sc = curScene(), v = sc && st.S && fn(sc, st.S);
        if (v) return res(v);
        if (performance.now() - t0 > ms) return res(null);
        setTimeout(tick, 90);
      };
      tick();
    });
  }
  function remember(u) {
    B.undo.push(u);
    if (B.undo.length > 80) B.undo.shift();
    B.redo = [];
    drawBar();
  }
  async function undo(back) {
    const from = back ? B.undo : B.redo, to = back ? B.redo : B.undo;
    const u = from.pop();
    if (!u) { kit.toast(back ? "Nothing to undo." : "Nothing to redo.", 1500); return; }
    if (u.sc !== (curScene() || {}).id) { kit.toast("That was on another scene.", 2500); from.length = 0; drawBar(); return; }
    await (back ? u.undo() : u.redo());
    to.push(u);
    kit.toast((back ? "Undid " : "Redid ") + u.what, 1400);
    drawBar();
  }
  const myCell = () => {
    const me = engine && engine.player;
    return me ? [Math.floor((me.x - L.ox) / CELL), Math.floor((me.z - L.oz) / CELL)] : [-9, -9];
  };
  /** Paint squares: [[x, y], ...] all with one tile. The square you stand on never turns solid (you'd be stuck in it). */
  function paint(sc, cells, code) {
    const T = sc.tiles, W = sc.wl || "1".repeat(T.length), [mx, my] = myCell();
    const w = code === "." || isTall(code) ? true : B.walls;
    const edits = [], before = [];
    let skipped = false;
    for (const [x, y] of cells) {
      const i = y * sc.cols + x;
      if (BLOCKING.includes(code) && x === mx && y === my && st.inLevel && !st.viewing) { skipped = true; continue; }
      if (T[i] === code && (W[i] === "1") === w) continue;
      edits.push([x, y, code, w ? 1 : 0]);
      before.push([x, y, T[i], W[i] === "1" ? 1 : 0]);
    }
    if (skipped && !edits.length) kit.toast("Step off that square first: you're standing on it.", 2200);
    if (!edits.length) return;
    const id = sc.id;
    ask("tiles", { sc: id, edits });
    remember({ sc: id, what: code === "." ? "erasing" : "painting", undo: () => ask("tiles", { sc: id, edits: before }), redo: () => ask("tiles", { sc: id, edits }) });
  }
  const propsAt = (sc, x, y) => (sc.props || []).filter(p => p.x === x && p.y === y);
  const tokenAt = (sc, x, y) => (sc.tokens || []).find(t => { const s = Math.max(1, Math.round(t.size || 1)); return x >= Math.round(t.x) && x < Math.round(t.x) + s && y >= Math.round(t.y) && y < Math.round(t.y) + s; });
  const isPc = t => !!(t.owner || t.char);
  async function addProp(sc, k, x, y, r, hidden) {
    const had = new Set((sc.props || []).map(p => p.id));
    if (!await ask("prop_add", { sc: sc.id, k, x, y, r, hidden: !!hidden })) return null;
    return waitFor(s => s.id === sc.id && (s.props || []).find(p => !had.has(p.id) && p.k === k && p.x === x && p.y === y));
  }
  async function delPropLike(scId, snap) {
    const sc = curScene();
    const p = sc && sc.id === scId && (sc.props || []).find(q => q.k === snap.k && q.x === snap.x && q.y === snap.y);
    if (p) await ask("prop_del", { sc: scId, id: p.id });
  }
  function doorFloor(sc, x, y) {
    const near = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => { const X = x + a, Y = y + b; return X >= 0 && Y >= 0 && X < sc.cols && Y < sc.rows ? sc.tiles[Y * sc.cols + X] : "."; });
    return near.includes("o") ? "o" : "f";
  }

  async function clickAt(c) {
    const sc = curScene();
    if (!sc || !c || B.busy) return;
    const T = sc.tiles, t = T[c.y * sc.cols + c.x];
    if (B.tool === "door") {
      const want = B.secret ? "S" : "D";
      paint(sc, [[c.x, c.y]], t === want ? doorFloor(sc, c.x, c.y) : want);
      return;
    }
    if (B.tool === "prop" || B.tool === "trap" || B.tool === "stairs") {
      const k = B.tool === "prop" ? B.prop : B.tool;
      const there = propsAt(sc, c.x, c.y).find(p => p.k === k);
      if (there) {                                       // the same thing again: turn it
        const r0 = there.r || 0, r1 = (r0 + 1) % 4, id = sc.id;
        ask("prop_edit", { sc: id, id: there.id, r: r1 });
        remember({ sc: id, what: "turning it", undo: () => ask("prop_edit", { sc: id, id: there.id, r: r0 }), redo: () => ask("prop_edit", { sc: id, id: there.id, r: r1 }) });
        if (k === "stairs") stairsPanel(there);
        if (k === "trap") trapPanel(there);
        return;
      }
      if ("wHh.?".includes(t)) { kit.toast("Props go on the floor. Paint some floor there first.", 2500); return; }
      B.busy = true;
      const snap = { k, x: c.x, y: c.y, r: B.rot, hidden: B.tool === "prop" && B.hiddenProp };
      const p = await addProp(sc, k, c.x, c.y, B.rot, snap.hidden);
      B.busy = false;
      if (!p) return;
      const id = sc.id;
      remember({ sc: id, what: "adding " + (B.tool === "prop" ? (PROPS.find(q => q[0] === k) || [0, k])[1].toLowerCase() : k), undo: () => delPropLike(id, snap), redo: () => addProp(curScene(), k, snap.x, snap.y, snap.r, snap.hidden) });
      if (k === "stairs") stairsPanel(p);
      if (k === "trap") trapPanel(p);
      return;
    }
    if (B.tool === "monster") {
      const m = B.monster;
      if (!m) { monsterPanel(); return; }
      if ("wHh.?".includes(t)) { kit.toast("Monsters stand on the floor. Paint some floor there first.", 2500); return; }
      const base = m.name || "Monster";
      const same = (sc.tokens || []).filter(x => x.name.replace(/\s+\d+$/, "") === base).length;
      const tok = { name: same ? `${base} ${same + 1}` : base, c: m.c || "#e5484d", size: m.size || 1, x: c.x, y: c.y, hp: m.mhp ?? null, mhp: m.mhp ?? null, ac: m.ac ?? null, init: m.init ?? null };
      for (const k of ["sight", "aura", "speed", "elev", "ac2", "img", "stats"]) if (m[k] != null) tok[k] = m[k];
      if (B.monHidden) tok.hidden = true;
      const id = sc.id;
      const had = new Set((sc.tokens || []).map(x => x.id));
      if (!await ask("tok_add", { sc: id, tok })) return;
      const made = await waitFor(s => s.id === id && (s.tokens || []).find(x => !had.has(x.id) && x.name === tok.name));
      if (made) {
        let tid = made.id;
        remember({ sc: id, what: "adding " + tok.name, undo: () => ask("tok_del", { sc: id, id: tid }),
          redo: async () => { const h2 = new Set((curScene().tokens || []).map(x => x.id)); await ask("tok_add", { sc: id, tok }); const t2 = await waitFor(s => (s.tokens || []).find(x => !h2.has(x.id))); if (t2) tid = t2.id; } });
      }
      return;
    }
    if (B.tool === "erase") {                            // a monster, then a prop, then the square itself
      const tk = tokenAt(sc, c.x, c.y);
      if (tk && !isPc(tk)) {
        const id = sc.id, keep = { ...tk };
        for (const k of ["id", "look"]) delete keep[k];
        ask("tok_del", { sc: id, id: tk.id });
        let tid = tk.id;
        remember({ sc: id, what: "removing " + tk.name, undo: async () => { const h2 = new Set((curScene().tokens || []).map(x => x.id)); await ask("tok_add", { sc: id, tok: keep }); const t2 = await waitFor(s => (s.tokens || []).find(x => !h2.has(x.id))); if (t2) tid = t2.id; },
          redo: () => ask("tok_del", { sc: id, id: tid }) });
        return;
      }
      if (tk && isPc(tk)) { kit.toast(`${tk.name} is a player's token: move it, don't erase it.`, 2500); return; }
      const ps = propsAt(sc, c.x, c.y);
      if (ps.length) {
        const p = ps[ps.length - 1], id = sc.id, snap = { k: p.k, x: p.x, y: p.y, r: p.r || 0, hidden: !!p.hidden };
        ask("prop_del", { sc: id, id: p.id });
        remember({ sc: id, what: "removing a " + p.k, undo: () => addProp(curScene(), snap.k, snap.x, snap.y, snap.r, snap.hidden), redo: () => delPropLike(id, snap) });
        return;
      }
    }
    // floors, walls, erasing squares: a one-click stroke
    startStroke(c);
    endStroke();
  }
  function strokeCode() { return B.tool === "erase" ? "." : tileOf(); }
  function startStroke(c) {
    B.stroke = { code: strokeCode(), cells: new Map(), last: c };
    strokeAdd(c);
  }
  function strokeAdd(c) {
    const s = B.stroke, sc = curScene();
    if (!s || !sc || !c) return;
    // fill in the squares between the last one and this one, so a fast drag doesn't leave gaps
    const a = s.last || c, n = Math.max(Math.abs(c.x - a.x), Math.abs(c.y - a.y));
    for (let i = 0; i <= n; i++) {
      const p = { x: Math.round(a.x + (c.x - a.x) * (n ? i / n : 1)), y: Math.round(a.y + (c.y - a.y) * (n ? i / n : 1)) };
      for (const [x, y] of brushCells(p)) s.cells.set(y * sc.cols + x, [x, y]);
    }
    s.last = c;
    drawStroke();
  }
  function endStroke() {
    const s = B.stroke, sc = curScene();
    B.stroke = null;
    if (s && sc && s.cells.size) {
      // erasing over a door, a prop or a monster takes the square back to rock as well; props stay (erase them by clicking)
      paint(sc, [...s.cells.values()], s.code);
    }
    drawStroke();
  }

  // ---- Mouse, touch and keys (only while building, and only on the 3D view itself) ---------------------------------------
  const STROKE_TOOLS = ["floor", "wall", "erase"];
  function onDown(e) {
    if (!B.on || e.target !== canvas()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;          // the right button still turns the camera
    if (e.pointerType !== "mouse") { touch = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }; return; }
    e.stopImmediatePropagation(); e.preventDefault();
    const c = aim(e);
    if (!c) return;
    if (STROKE_TOOLS.includes(B.tool) && !(B.tool === "erase" && (tokenAt(curScene(), c.x, c.y) || propsAt(curScene(), c.x, c.y).length))) {
      startStroke(c);
      return;
    }
    clickAt(c);
  }
  function onMove(e) {
    if (!B.on || e.target !== canvas()) return;
    if (e.pointerType !== "mouse") return;
    const c = aim(e);
    if (B.stroke && c) strokeAdd(c);
    drawGhost(c);
  }
  function onUp(e) {
    if (!B.on) return;
    if (touch && e.pointerId === touch.id) {                           // a tap (not a drag to look round) builds there
      const tap = Math.hypot(e.clientX - touch.x, e.clientY - touch.y) < 12 && performance.now() - touch.t < 450;
      touch = null;
      if (tap && e.target === canvas()) { const c = aim(e); drawGhost(c); if (c) clickAt(c); }
      return;
    }
    if (B.stroke && e.button === 0) endStroke();
  }
  function onKey(e) {
    if (!B.on) return;
    const a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable)) return;
    if (document.querySelector(".panel-wrap:not([hidden])")) return;
    const k = e.key.toLowerCase();
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if ((e.ctrlKey || e.metaKey) && k === "z") { stop(); undo(!e.shiftKey); return; }
    if ((e.ctrlKey || e.metaKey) && k === "y") { stop(); undo(false); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = TOOLS.find(x => x.key === k);
    if (t) { stop(); setTool(t.id); return; }
    if (k === "r") { stop(); B.rot = (B.rot + 1) % 4; drawGhost(B.hover); return; }
    if (k === "[" || k === "]") { stop(); setBrush(k === "]" ? Math.min(5, B.brush + 2) : Math.max(1, B.brush - 2)); return; }
    if (k === "escape" && !st.viewing) { stop(); stop_(); }
  }
  // the pointer can be locked (shift lock, first person): then the ghost follows the middle of the screen
  let lastAimT = 0;
  let barScene = "";
  function frame() {
    if (!B.on) return;
    const sc = curScene();
    if (sc && sc.id !== barScene) { barScene = sc.id; B.stroke = null; drawStroke(); drawBar(); }   // walking another scene now
    const cv = canvas();
    if (cv && document.pointerLockElement === cv) {
      const now = performance.now();
      if (now - lastAimT > 60) { lastAimT = now; const c = aim(null); if (B.stroke && c) strokeAdd(c); drawGhost(c); }
    }
    if (!st.inLevel || !st.S || !st.S.dm || st.flat) stop_();
  }

  // ---- The build bar -------------------------------------------------------------------------------------------------------
  function setTool(id) {
    if (id !== B.tool) B.secret = false;
    B.tool = id;
    if (id === "monster" && !B.monster) monsterPanel();
    setModel("", null);
    drawBar();
    drawGhost(B.hover);
  }
  function setBrush(n) { B.brush = n; store.set("ace-dg-b-brush", String(n)); drawBar(); drawGhost(B.hover); }
  const svg = p => `<svg viewBox="0 0 24 24">${p}</svg>`;
  function opts() {
    const seg = (items, cur, attr) => `<div class="db-seg">${items.map(([v, label, col]) => `<button type="button" class="${String(v) === String(cur) ? "on" : ""}" data-${attr}="${esc(v)}">${col ? `<i style="background:${col}"></i>` : ""}${esc(label)}</button>`).join("")}</div>`;
    const brush = seg([[1, "1×1"], [3, "3×3"], [5, "5×5"]], B.brush, "brush");
    const walls = `<label class="db-chk" title="Walls go up by themselves where this floor meets rock"><input type="checkbox" data-walls${B.walls ? " checked" : ""}> Walls round it</label>`;
    switch (B.tool) {
      case "floor": return seg(FLOORS, B.tile, "tile") + brush + walls;
      case "wall": return seg([[0, "Wall"], [1, "Hidden wall (players see floor)"]], B.secret ? 1 : 0, "secret") + brush;
      case "door": return seg([[0, "Door"], [1, "Secret door"]], B.secret ? 1 : 0, "secret") + `<span class="db-hint">Click a wall or a gap. Click a door again to take it out.</span>`;
      case "prop": return `<button type="button" class="db-pick" data-more="props">${esc((PROPS.find(p => p[0] === B.prop) || [0, B.prop])[1])} ▾</button>
        <label class="db-chk"><input type="checkbox" data-hiddenprop${B.hiddenProp ? " checked" : ""}> Hidden (reveal it later)</label><span class="db-hint">R turns it. Click one to turn it.</span>`;
      case "trap": return `<span class="db-hint">Only you see traps until they're found. Click one to change what it does.</span>`;
      case "stairs": return `<span class="db-hint">Click stairs to choose which scene they lead to. R turns them.</span>`;
      case "monster": return `<button type="button" class="db-pick" data-more="monsters">${B.monster ? esc(B.monster.name) : "Choose a monster"} ▾</button>
        <label class="db-chk"><input type="checkbox" data-monhidden${B.monHidden ? " checked" : ""}> Hidden from players</label>`;
      case "erase": return brush + `<span class="db-hint">Takes away a monster, then a prop, then the square.</span>`;
    }
    return "";
  }
  function drawBar() {
    if (!B.on) { if (bar) bar.hidden = true; return; }
    css();
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "db-bar";
      document.body.appendChild(bar);
      bar.addEventListener("click", onBar);
      bar.addEventListener("change", onBar);
    }
    bar.hidden = false;
    const sc = curScene();
    bar.innerHTML = `<div class="db-row">
        <span class="db-title">${svg(ICON.build)}<b>Building</b><small>${esc(sc ? sc.name : "")}</small></span>
        ${TOOLS.map(t => `<button type="button" class="db-tool${t.id === B.tool ? " on" : ""}" data-tool="${t.id}" title="${t.name} (${t.key})">${svg(t.icon)}<span>${t.name}</span></button>`).join("")}
        <span class="db-gap"></span>
        <button type="button" class="db-tool" data-do="undo" title="Undo (Ctrl+Z)"${B.undo.length ? "" : " disabled"}>${svg(ICON.undo)}</button>
        <button type="button" class="db-tool" data-do="redo" title="Redo (Ctrl+Y)"${B.redo.length ? "" : " disabled"}>${svg(ICON.redo)}</button>
        <button type="button" class="db-tool" data-more="scene" title="Map size, new scene">${svg(ICON.more)}</button>
        <button type="button" class="db-tool db-done" data-do="done" title="Stop building (B)">${svg(ICON.done)}<span>Done</span></button>
      </div>
      <div class="db-row db-opts">${opts()}</div>`;
  }
  function onBar(e) {
    const g = e.target.closest("[data-tool],[data-tile],[data-brush],[data-secret],[data-more],[data-do],[data-walls],[data-hiddenprop],[data-monhidden]");
    if (!g) return;
    if (e.type === "click" && g.matches("input")) return;           // checkboxes are handled on change
    const d = g.dataset;
    if (d.tool) setTool(d.tool);
    else if (d.tile) { B.tile = d.tile; store.set("ace-dg-b-tile", d.tile); }
    else if (d.brush) setBrush(Number(d.brush));
    else if (d.secret !== undefined && !g.matches("input")) B.secret = d.secret === "1";
    else if ("walls" in d) { B.walls = g.checked; store.set("ace-dg-b-walls", g.checked ? "1" : "0"); }
    else if ("hiddenprop" in d) B.hiddenProp = g.checked;
    else if ("monhidden" in d) B.monHidden = g.checked;
    else if (d.more === "props") propPanel();
    else if (d.more === "monsters") monsterPanel();
    else if (d.more === "scene") scenePanel();
    else if (d.do === "undo") undo(true);
    else if (d.do === "redo") undo(false);
    else if (d.do === "done") stop_();
    if (!g.matches("input")) drawBar();
    drawGhost(B.hover);
    if (g.blur && !g.matches("input")) g.blur();
  }

  // ---- Panels: props, monsters, stairs, traps, the scene ------------------------------------------------------------------
  function propPanel() {
    const p = kit.panel({ title: "Which prop?", html: `<div class="db-grid">${PROPS.map(([k, n]) => `<button type="button" class="btn ${k === B.prop ? "primary" : "ghost"}" data-k="${k}">${esc(n)}</button>`).join("")}</div>` });
    p.el.addEventListener("click", e => {
      const b = e.target.closest("[data-k]");
      if (!b) return;
      B.prop = b.dataset.k; store.set("ace-dg-b-prop", B.prop);
      B.tool = "prop";
      p.close(); drawBar(); drawGhost(B.hover);
    });
  }
  function monsterPanel() {
    const S = st.S;
    const lib = ((S && S.lib) || []).slice().sort((a, b) => (a.cat || "").localeCompare(b.cat || "") || a.name.localeCompare(b.name));
    const CAT = { enemy: "Enemies", boss: "Bosses", npc: "People" };
    const row = m => `<button type="button" class="db-mon" data-id="${esc(m.id)}"><i style="background:${esc(m.c || "#e5484d")}"></i><b>${esc(m.name)}</b><small>${[m.mhp != null ? `${m.mhp} HP` : "", m.ac != null ? `AC ${m.ac}` : "", (m.size || 1) > 1 ? `size ${m.size}` : ""].filter(Boolean).join(" · ")}</small></button>`;
    const groups = Object.keys(CAT).map(c => { const l = lib.filter(m => (m.cat || "enemy") === c); return l.length ? `<h4 class="db-h">${CAT[c]}</h4><div class="db-mons">${l.map(row).join("")}</div>` : ""; }).join("");
    const p = kit.panel({ title: "Which monster?", html: `
      <input class="db-find" data-find placeholder="Find…" maxlength="40">
      <div data-list class="db-monlist">${groups || `<p class="muted">The DM's ready list is empty. Add monsters in Tabletop (Tokens tab), or make one here.</p>`}</div>
      <h4 class="db-h">Or make one</h4>
      <div class="db-make"><input data-name placeholder="Name" maxlength="40"><input data-hp type="number" min="1" max="999" placeholder="HP"><input data-ac type="number" min="1" max="40" placeholder="AC">
        <select data-size><option value="1">Medium</option><option value="2">Large</option><option value="3">Huge</option><option value="4">Gargantuan</option></select>
        <button type="button" class="btn primary" data-make>Use it</button></div>` });
    const pickIt = m => { B.monster = m; B.tool = "monster"; p.close(); drawBar(); drawGhost(B.hover); kit.toast(`Click the floor to place ${m.name}.`, 2200); };
    p.el.addEventListener("click", e => {
      const b = e.target.closest("[data-id]");
      if (b) { const m = lib.find(x => x.id === b.dataset.id); if (m) pickIt(m); return; }
      if (e.target.closest("[data-make]")) {
        const name = p.el.querySelector("[data-name]").value.trim();
        if (!name) { p.el.querySelector("[data-name]").focus(); return; }
        const hp = parseInt(p.el.querySelector("[data-hp]").value, 10), ac = parseInt(p.el.querySelector("[data-ac]").value, 10);
        pickIt({ name, c: "#e5484d", size: Number(p.el.querySelector("[data-size]").value) || 1, mhp: hp > 0 ? hp : null, ac: ac > 0 ? ac : null });
      }
    });
    const find = p.el.querySelector("[data-find]");
    find.addEventListener("input", () => {
      const q = find.value.trim().toLowerCase();
      for (const b of p.el.querySelectorAll(".db-mon")) b.hidden = !!q && !b.textContent.toLowerCase().includes(q);
      for (const h of p.el.querySelectorAll("[data-list] .db-h")) { const box = h.nextElementSibling; h.hidden = box && ![...box.children].some(x => !x.hidden); }
    });
    setTimeout(() => find.focus(), 50);
  }
  function stairsPanel(pr) {
    const S = st.S, sc = curScene();
    if (!S || !sc) return;
    const others = S.scenes.filter(s => s.id !== sc.id);
    const p = kit.panel({ title: "Where do these stairs go?", html: `
      <p class="muted" style="margin:0 0 10px">Pick the scene they lead to. The party lands by that scene's way back (or its spawn).</p>
      <ul class="dg-list">${others.map(s => `<li${pr.to === s.id ? ' class="on"' : ""}><div><b>${esc(s.name)}</b><small>${s.cols} × ${s.rows}</small></div><button type="button" class="btn ${pr.to === s.id ? "ghost" : "primary"}" data-to="${esc(s.id)}">${pr.to === s.id ? "Goes here" : "Lead here"}</button></li>`).join("")}</ul>
      <div class="db-make" style="margin-top:10px"><input data-new placeholder="A new scene, e.g. Level 2" maxlength="40"><button type="button" class="btn primary" data-newgo>Make it and lead there</button></div>
      <label class="db-chk" style="margin-top:10px"><input type="checkbox" data-open${pr.open || !pr.to ? " checked" : ""}> Players can walk down them by themselves (otherwise they ask you)</label>
      ${pr.to ? `<button type="button" class="btn ghost" data-to="" style="margin-top:8px">Lead nowhere</button>` : ""}` });
    const link = async (to) => {
      const open = p.el.querySelector("[data-open]").checked;
      p.close();
      if (await ask("prop_link", { sc: sc.id, id: pr.id, to, open })) kit.toast(to ? `The stairs lead to ${(S.scenes.find(s => s.id === to) || {}).name || "the new scene"}.` : "The stairs lead nowhere now.", 2500);
    };
    p.el.addEventListener("click", async e => {
      const b = e.target.closest("[data-to]");
      if (b) { link(b.dataset.to); return; }
      if (e.target.closest("[data-newgo]")) {
        const name = p.el.querySelector("[data-new]").value.trim() || `Below ${sc.name}`.slice(0, 40);
        const ns = await newScene(name, sc.cols, sc.rows);
        if (ns) link(ns.id);
      }
    });
  }
  function trapPanel(pr) {
    const sc = curScene();
    if (!sc) return;
    const p = kit.panel({ title: "The trap", html: `
      <div class="db-form">
        <label>What it is <input data-f="name" maxlength="40" value="${esc(pr.name || "")}" placeholder="Pit trap, poison darts…"></label>
        <label>What the player on it is told <textarea data-f="text" maxlength="1000" rows="3" placeholder="Click! The floor drops away…">${esc(pr.text || "")}</textarea></label>
        <label>Your notes (DCs, damage) <textarea data-f="dm" maxlength="1000" rows="2" placeholder="DC 13 Dex save, 2d6 piercing">${esc(pr.dm || "")}</textarea></label>
        <button type="button" class="btn primary" data-save>Save</button>
      </div>` });
    p.el.querySelector("[data-save]").addEventListener("click", () => {
      const v = k => p.el.querySelector(`[data-f="${k}"]`).value;
      ask("prop_edit", { sc: sc.id, id: pr.id, name: v("name"), text: v("text"), dm: v("dm") });
      p.close();
    });
  }
  async function newScene(name, cols = 30, rows = 22) {
    const had = new Set((st.S.scenes || []).map(s => s.id));
    if (!await ask("scene_add", { name, cols, rows })) return null;
    return new Promise(res => {
      const t0 = performance.now();
      const tick = () => {
        const s = st.S && st.S.scenes.find(x => !had.has(x.id));
        if (s) return res(s);
        if (performance.now() - t0 > 4000) return res(null);
        setTimeout(tick, 90);
      };
      tick();
    });
  }
  function scenePanel() {
    const sc = curScene();
    if (!sc) return;
    const p = kit.panel({ title: "This map", html: `
      <div class="db-form">
        <label>Size (squares across × down)</label>
        <div class="db-make"><input data-c type="number" min="5" max="120" value="${sc.cols}"><span>×</span><input data-r type="number" min="5" max="120" value="${sc.rows}">
          <button type="button" class="btn primary" data-size>Resize</button></div>
        <p class="muted" style="margin:0">Squares are added or cut on the right and the bottom (the side by the entrance).</p>
        <hr style="border:0;border-top:1px solid rgba(255,255,255,.1);width:100%">
        <label>Build a new scene from nothing</label>
        <div class="db-make"><input data-name placeholder="Name" maxlength="40"><button type="button" class="btn primary" data-new>Make it and build it</button></div>
      </div>` });
    p.el.addEventListener("click", async e => {
      if (e.target.closest("[data-size]")) {
        const c = Math.max(5, Math.min(120, parseInt(p.el.querySelector("[data-c]").value, 10) || sc.cols));
        const r = Math.max(5, Math.min(120, parseInt(p.el.querySelector("[data-r]").value, 10) || sc.rows));
        if (c < sc.cols || r < sc.rows) {
          const b = e.target.closest("[data-size]");
          if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Sure? Squares past the edge go"; return; }
        }
        p.close();
        await ask("scene_edit", { sc: sc.id, cols: c, rows: r });
        return;
      }
      if (e.target.closest("[data-new]")) {
        const name = p.el.querySelector("[data-name]").value.trim() || "New scene";
        p.close();
        const ns = await newScene(name);
        if (ns) ctx.walkScene(ns.id), startBlank();
      }
    });
  }

  /** A scene with nothing painted yet can't be walked: paint a small room in the middle, walk into it and start building. */
  async function startBlank() {
    const sc = curScene();
    if (!sc || !st.S || !st.S.dm) return;
    if (sc.tiles && sc.tiles.replace(/[.?]/g, "")) { ctx.enter(); start(); return; }
    const w = Math.min(6, sc.cols), h = Math.min(6, sc.rows), x0 = Math.floor((sc.cols - w) / 2), y0 = Math.floor((sc.rows - h) / 2), edits = [];
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) edits.push([x, y, "f", 1]);
    kit.toast(`Starting ${sc.name} with a small room…`, 2500);
    if (!await ask("tiles", { sc: sc.id, edits })) return;
    const ok = await waitFor(() => st.sig, 5000);
    if (!ok) { kit.toast("The map didn't come back from the server. Try again.", 3500); return; }
    ctx.enter();
    start();
  }

  // ---- On and off ------------------------------------------------------------------------------------------------------------
  function start() {
    if (!st.S || !st.S.dm) { kit.toast("Only the DM can build."); return; }
    if (!st.inLevel) { if (st.sig) ctx.enter(); else { startBlank(); return; } }
    if (B.on) return;
    B.on = true;
    addGhosts();
    addEventListener("pointerdown", onDown, true);
    addEventListener("pointermove", onMove, true);
    addEventListener("pointerup", onUp, true);
    addEventListener("keydown", onKey, true);
    drawBar();
    if (!store.get("ace-dg-b-help")) {
      store.set("ace-dg-b-help", "1");
      kit.toast("Point at a square and click to build (drag to paint). 1-8 pick a tool, R turns props, Ctrl+Z undoes, V builds from above.", 7000);
    }
    ctx.changed();
  }
  function stop_() {
    if (!B.on) return;
    B.on = false;
    if (B.stroke) endStroke();
    touch = null;
    removeEventListener("pointerdown", onDown, true);
    removeEventListener("pointermove", onMove, true);
    removeEventListener("pointerup", onUp, true);
    removeEventListener("keydown", onKey, true);
    ghost.visible = false;
    setModel("", null);
    dropGhosts();
    drawBar();
    ctx.changed();
  }
  function destroy() {
    stop_();
    if (bar) { bar.remove(); bar = null; }
  }

  function css() {
    if (document.getElementById("db-css")) return;
    const s = document.createElement("style");
    s.id = "db-css";
    s.textContent = `
.db-bar{position:fixed;left:50%;bottom:calc(max(14px,env(safe-area-inset-bottom)) + 66px);transform:translateX(-50%);z-index:31;display:flex;flex-direction:column;gap:6px;
  padding:7px;border-radius:16px;background:rgba(12,11,10,.9);border:1px solid rgba(200,137,44,.55);box-shadow:0 10px 30px rgba(0,0,0,.45);backdrop-filter:blur(8px);
  color:#f1e2c4;font:600 14px Rajdhani,system-ui,sans-serif;width:max-content;max-width:calc(100vw - 20px);box-sizing:border-box}
.db-bar[hidden]{display:none}
.db-bar button{font:inherit;color:inherit;cursor:pointer}
.db-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.db-title{display:flex;align-items:center;gap:6px;padding:0 8px 0 4px;color:#f0b463}
.db-title small{color:#a8957a;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.db-title svg,.db-tool svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round}
.db-tool{display:inline-flex;align-items:center;gap:5px;height:36px;padding:0 10px;border-radius:10px;border:1px solid rgba(200,137,44,.3);background:rgba(255,255,255,.05);white-space:nowrap}
.db-tool.on{background:linear-gradient(#d99a43,#a8661f);color:#1d1006;border-color:#f0b463}
.db-tool:disabled{opacity:.35;cursor:default}
.db-tool:not(:disabled):hover{border-color:#f0b463}
.db-done{background:rgba(140,233,154,.12);border-color:rgba(140,233,154,.5)}
.db-gap{flex:1;min-width:6px}
.db-opts{padding:2px 2px 0;gap:8px}
.db-seg{display:inline-flex;border-radius:9px;overflow:hidden;border:1px solid rgba(255,255,255,.12)}
.db-seg button{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 10px;border:0;background:rgba(255,255,255,.04);border-right:1px solid rgba(255,255,255,.08)}
.db-seg button:last-child{border-right:0}
.db-seg button.on{background:rgba(240,180,99,.3);color:#fff}
.db-seg i,.db-mon i{display:inline-block;width:12px;height:12px;border-radius:3px;border:1px solid rgba(0,0,0,.4)}
.db-pick{height:30px;padding:0 12px;border-radius:9px;border:1px solid #c8892c;background:rgba(200,137,44,.15)}
.db-chk{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.db-hint{color:#a8957a;font-weight:500}
.db-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:6px}
.db-find{width:100%;box-sizing:border-box;font:600 16px Rajdhani,system-ui,sans-serif;padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.25);color:inherit;margin-bottom:8px}
.db-monlist{max-height:44vh;overflow:auto}
.db-h{margin:10px 0 6px;font:700 12px system-ui;letter-spacing:.08em;text-transform:uppercase;color:#c8892c}
.db-h[hidden],.db-mon[hidden]{display:none}
.db-mons{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:6px}
.db-mon{display:grid;grid-template-columns:14px 1fr;column-gap:8px;align-items:center;text-align:left;padding:7px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:inherit;font:inherit;cursor:pointer}
.db-mon:hover{border-color:#c8892c}
.db-mon small{grid-column:2;opacity:.7}
.db-make{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.db-make input,.db-make select,.db-form input,.db-form textarea{font:600 15px Rajdhani,system-ui,sans-serif;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.25);color:inherit;min-width:0}
.db-make input[type=number]{width:72px}
.db-form{display:flex;flex-direction:column;gap:9px}
.db-form label{display:flex;flex-direction:column;gap:4px}
body.touch .db-bar{bottom:auto;top:124px}
body.touch .db-tool span,body.touch .db-hint{display:none}
@media (max-width:980px){.db-tool span,.db-title small{display:none}}`;
    document.head.appendChild(s);
  }

  return {
    get on() { return B.on; },
    toggle() { if (B.on) stop_(); else start(); },
    start, stop: stop_, destroy, frame, startBlank,
  };
}
