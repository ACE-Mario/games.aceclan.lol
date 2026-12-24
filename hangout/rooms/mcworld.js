// Minecraft World: a piece of the clan's Minecraft server, live in the Hangout, both ways.
//
// The ACE Link plugin on the Minecraft server (minecraft/ace-link) sends the games server a box of the world (the
// "region") and every block that changes in it; server/games/mcworld.py keeps it and passes changes on. This room
// draws the region with the Minecraft Import Room's block renderer (rooms/_vox.js), one 16 x 16 chunk at a time so a
// change only redraws its chunk, and you can walk round it, climb it and stand on roofs.
//
// Build mode (B, or the pickaxe button): a hotbar of blocks at the bottom. Click a block face to place the block in
// your hand next to it, or pick the pickaxe and click to break. X breaks what you're pointing at, middle click picks
// up the block you're pointing at, 1-9 choose a slot, "Blocks" opens the block picker. What you do is sent to the
// Minecraft server straight away, so people in Minecraft see it, and what they do shows up here.
//
// Minecraft players walk around here (avatars in their real skin's colours, a pickaxe on their name), and you show up
// in Minecraft as a player-shaped mannequin with your name over it, dressed in your avatar's colours. The sky follows
// Minecraft's time of day and weather (night, sunset, rain), and Minecraft chat shows in the Hangout's chat.
//
// Coordinates: region block (x, y, z) is drawn at Hangout (x - sx/2, y - 1, z - sz/2): the region's bottom layer is
// the ground, and its top is the Hangout's floor.

import { decode, buildGeometry, makeCollider, lookOf } from "./_vox.js?v=20261223dt";
import { buildShell } from "./_data.js?v=20261223dt";

const ROOM = "hangout-mc";
const CH = 16;                         // chunk size (columns) for redrawing
const REACH = 12;                      // metres from you to a block you can change
const AIR = "minecraft:air";
// what a placed block may go into (the same list as server/games/mcworld.py): cave air underground, water, grass, snow
const REPLACEABLE = /^minecraft:(air|cave_air|void_air|water|short_grass|grass|tall_grass|fern|large_fern|snow|dead_bush|seagrass|tall_seagrass)(\[.*)?$/;
const MC_LOOK = { body: "#3e7bfa", accent: "#212529", skin: "#c68642", hat: "none", face: "smile", style: "buzz" };   // Minecraft players
const RBX_LOOK = { body: "#e5484d", accent: "#212529", skin: "#ffd43b", hat: "none", face: "smile", style: "spiky" };   // Roblox players (rbxlink)
const HOTBAR0 = ["oak_planks", "cobblestone", "stone_bricks", "glass", "oak_log", "white_wool", "bricks", "grass_block", "glowstone"];

const avatarUrl = (performance.getEntriesByType("resource").map(e => e.name).find(n => /\/hangout\/avatar\.js(\?|$)/.test(n)))
  || new URL("../avatar.js?v=20261223ss2", import.meta.url).href;
const AV = await import(avatarUrl);

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked storage */ } },
};
const pretty = s => s.replace(/^minecraft:/, "").replace(/\[.*$/, "").replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
const hex = n => "#" + n.toString(16).padStart(6, "0");

async function fetchWorld() {
  const base = window.AceLive?.SERVER || "";
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    const r = await fetch(`${base}/api/mcworld/lookup/world`, { cache: "no-store", signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return { error: r.status === 404 ? "The games server doesn't have the Minecraft World yet (it needs a restart)." : "The games server didn't answer." };
    return await r.json();
  } catch { return { error: "The games server is offline." }; }
}

export default {
  id: "mcworld",
  name: "Minecraft World",
  async build(kit) {
    const { THREE } = kit;
    const vox = await fetchWorld();
    const M = vox && vox.rle ? decode(vox) : null;
    const sx = M ? M.sx : 48, sy = M ? M.sy : 16, sz = M ? M.sz : 48;
    const W = sx + 16, D = sz + 16;
    kit.probe({ intensity: 0.15 });   // outdoors the bright sky makes the light probe strong: kept low so Medium/High match Low

    // ---- The shell: the garden's sky, light and fence round a patch of grass bigger than the region ---------------------
    buildShell(kit, { theme: "grass", size: [W, D], items: [{ kind: "mcbuild", y: 0, props: { vh: sy, scale: 1 } }] }, false);
    kit.music("chill");
    const exitTo = kit.engine.hasArea && kit.engine.hasArea("hallway") ? "hallway" : "lounge";
    kit.door({ to: exitTo, id: "mcworld.main", x: 0, z: D / 2, facing: Math.PI, label: "Hallway" });
    kit.spawn({ x: 0, z: D / 2 - 3, facing: Math.PI });
    const sign = kit.sign ? kit.sign({ text: "Minecraft World", sub: "Connecting...", x: 4.2, y: 1.6, z: D / 2 - 0.15, ry: Math.PI, w: 3.4, h: 1, style: "plaque" }) : null;

    const holder = new THREE.Group();
    holder.name = "minecraft-world";
    holder.userData.live = true;
    const LIFT = -0.985;                          // a touch above the garden's floor, so the two grasses don't flicker
    holder.position.y = LIFT;
    kit.add(holder);
    const mats = {
      solid: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      clear: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    };

    // ---- The sky follows Minecraft's time of day and weather ---------------------------------------------------------------
    const sky = { dome: null, lights: [], k: 1, rain: 0, want: { k: 1, rain: 0 } };
    kit.root.traverse(o => {
      if (o.isLight) sky.lights.push([o, o.intensity]);
      else if (o.isMesh && o.geometry?.type === "SphereGeometry" && o.geometry.parameters?.radius >= 150 && o.material?.side === THREE.BackSide) sky.dome = o;
    });
    const nightTint = new THREE.Color("#1b2440"), rainTint = new THREE.Color("#8d949c"), white = new THREE.Color("#ffffff"), tint = new THREE.Color();
    function skyFrom(S) {                           // Minecraft ticks: 0 sunrise, 6000 noon, 12000 sunset, 18000 midnight
      if (!S) { sky.want = { k: 1, rain: 0 }; return; }
      const e = Math.sin((S.t || 0) / 24000 * Math.PI * 2);
      const k = Math.min(1, Math.max(0, (e + 0.12) / 0.4));
      sky.want = { k: 0.18 + 0.82 * k * k * (3 - 2 * k), rain: S.thunder ? 1 : S.rain ? 0.7 : 0 };
    }
    // rain: streaks round you while it rains in Minecraft
    const RAIN_N = 900;
    const rainGeo = new THREE.BufferGeometry();
    const rainPos = new Float32Array(RAIN_N * 6);
    for (let i = 0; i < RAIN_N; i++) { const x = (Math.random() - 0.5) * 40, y = Math.random() * 24, z = (Math.random() - 0.5) * 40; rainPos.set([x, y, z, x, y - 0.6, z], i * 6); }
    rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
    const rainMesh = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: "#a9c4e0", transparent: true, opacity: 0, depthWrite: false }));
    rainMesh.frustumCulled = false; rainMesh.raycast = () => {}; rainMesh.userData.noShadow = true;
    kit.add(rainMesh);
    function skyFrame(dt) {
      const a = Math.min(1, dt * 0.8);
      sky.k += (sky.want.k - sky.k) * a; sky.rain += (sky.want.rain - sky.rain) * a;
      const dim = sky.k * (1 - sky.rain * 0.35);
      for (const [l, base] of sky.lights) l.intensity = base * (l.isAmbientLight || l.isHemisphereLight ? 0.35 + 0.65 * dim : dim);
      tint.copy(nightTint).lerp(white, sky.k).lerp(rainTint, sky.rain * 0.6);
      if (sky.dome) sky.dome.material.color.copy(tint);
      const H = window.hangout;
      if (H?.scene && window.hangout.area === "mcworld") {
        if (H.scene.background?.isColor) H.scene.background.copy(tint).multiply(nightTint.clone().lerp(white, 0.75));
        if (H.scene.fog) H.scene.fog.color.copy(tint);
      }
      rainMesh.visible = sky.rain > 0.02;
      if (rainMesh.visible) {
        rainMesh.material.opacity = 0.45 * sky.rain;
        const pl = H?.player;
        if (pl) rainMesh.position.set(pl.x, 0, pl.z);
        const p = rainGeo.attributes.position.array, fall = dt * 22;
        for (let i = 0; i < RAIN_N; i++) {
          let y = p[i * 6 + 1] - fall;
          if (y < 0) y += 24;
          p[i * 6 + 1] = y; p[i * 6 + 4] = y - 0.6;
        }
        rainGeo.attributes.position.needsUpdate = true;
      }
    }

    // ---- Walking on it: _vox.js's collider, made again when new kinds of block arrive ------------------------------------
    const col = { impl: null,
      ok() { const I = col.impl; if (I) { I.x = 0; I.y = LIFT; I.z = 0; I.rot = 0; I.scale = 1; I.on = true; } return I; },
      collide: (x, z, y, st, r) => col.ok()?.collide(x, z, y, st, r) ?? [x, z],
      groundAt: (x, z, y, m) => col.ok()?.groundAt(x, z, y, m) ?? -Infinity,
      ceilingAt: (x, z, y, r) => col.ok()?.ceilingAt(x, z, y, r) ?? Infinity,
      ray: (p, d, far) => col.ok()?.ray(p, d, far) ?? far,
    };
    kit.collider(col);

    // ---- The blocks -----------------------------------------------------------------------------------------------------
    const index = new Map();                       // block state -> palette index
    const chunks = new Map();                      // "cx,cz" -> [meshes]
    const dirty = new Set();
    let palLen = 0;
    function useModel(m) {
      for (const meshes of chunks.values()) for (const ms of meshes) { ms.removeFromParent(); ms.geometry.dispose(); }
      chunks.clear(); dirty.clear(); index.clear();
      if (!m) { col.impl = null; return; }
      m.palette.forEach((s, i) => index.set(s, i));
      palLen = m.palette.length;
      col.impl = makeCollider(m);
      for (let cx = 0; cx * CH < m.sx; cx++) for (let cz = 0; cz * CH < m.sz; cz++) dirty.add(cx + "," + cz);
      while (dirty.size) redraw(64);
    }
    function redraw(max) {
      if (!N.M) return;
      let n = 0;
      for (const key of [...dirty]) {
        if (n++ >= max) break;
        dirty.delete(key);
        for (const ms of chunks.get(key) || []) { ms.removeFromParent(); ms.geometry.dispose(); }
        const [cx, cz] = key.split(",").map(Number);
        const { geos } = buildGeometry(THREE, N.M, { x0: cx * CH, x1: cx * CH + CH, z0: cz * CH, z1: cz * CH + CH });
        const meshes = geos.map(({ geo, kind }) => {
          const ms = new THREE.Mesh(geo, mats[kind]);
          ms.userData.live = true;                  // chunks redraw as blocks change, and carry their own colours: never baked
          ms.castShadow = kind === "solid"; ms.receiveShadow = kind !== "glow";
          holder.add(ms);
          return ms;
        });
        chunks.set(key, meshes);
      }
    }
    function stateAt(x, y, z) {
      const m = N.M;
      if (!m || x < 0 || y < 0 || z < 0 || x >= m.sx || y >= m.sy || z >= m.sz) return null;
      return m.palette[m.cells[(y * m.sz + z) * m.sx + x]];
    }
    function setBlock(x, y, z, state) {
      const m = N.M;
      if (!m || x < 0 || y < 0 || z < 0 || x >= m.sx || y >= m.sy || z >= m.sz) return;
      let i = index.get(state);
      if (i == null) {
        i = m.palette.length;
        m.palette.push(state); m.looks.push(lookOf(state)); index.set(state, i);
      }
      const k = (y * m.sz + z) * m.sx + x;
      if (m.cells[k] === i) return;
      m.cells[k] = i;
      const cx = Math.floor(x / CH), cz = Math.floor(z / CH);
      dirty.add(cx + "," + cz);                     // the chunks next door too when it's on an edge (their faces and shading)
      if (x % CH === 0 && cx > 0) dirty.add(cx - 1 + "," + cz);
      if (x % CH === CH - 1 && (cx + 1) * CH < m.sx) dirty.add(cx + 1 + "," + cz);
      if (z % CH === 0 && cz > 0) dirty.add(cx + "," + (cz - 1));
      if (z % CH === CH - 1 && (cz + 1) * CH < m.sz) dirty.add(cx + "," + (cz + 1));
    }
    const N = { M, sock: null, st: null, link: vox?.link || null, epoch: vox?.epoch || 0, err: vox?.error || "", mcAt: 0, posT: 0, size: [sx, sy, sz] };
    useModel(M);

    // ---- Minecraft players ------------------------------------------------------------------------------------------------
    const mcPeople = new Map();                    // name -> { av, cur, target, seen }
    function onPlayers(list) {
      const now = performance.now();
      for (const p of list || []) {
        const key = (p.src || "mc") + ":" + p.n;
        let o = mcPeople.get(key);
        const tx = p.x - sx / 2, ty = Math.max(0, p.y + LIFT), tz = p.z - sz / 2, tf = -p.f * Math.PI / 180;
        if (!o) {
          const rbx = p.src === "rbx";
          const av = new AV.Avatar(rbx ? RBX_LOOK : { ...MC_LOOK, ...(p.look || {}) }, (rbx ? "◆ " : "⛏ ") + p.n);
          kit.add(av.group);
          o = { av, cur: { x: tx, y: ty, z: tz, f: tf }, target: {}, seen: now, src: p.src || "mc", skin: !!p.look };
          mcPeople.set(key, o);
        } else if (p.look && !o.skin && o.av.setLook) { o.skin = true; o.av.setLook({ ...MC_LOOK, ...p.look }); }   // their skin was fetched
        o.target = { x: tx, y: ty, z: tz, f: tf, s: p.s };
        o.seen = now;
      }
      for (const [n, o] of mcPeople) if (now - o.seen > 3000) { o.av.group.removeFromParent(); o.av.dispose?.(); mcPeople.delete(n); }
    }

    // ---- The link to the games server ------------------------------------------------------------------------------------
    const me = () => kit.me();
    function connect() {
      if (N.sock) return;
      const s = N.sock = kit.live.connect();
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: ROOM }, r => {
        if (r && r.error) { N.err = "The Minecraft World isn't on this games server yet (it needs a restart)."; status(); }
      }));
      s.on("state", st => {
        N.st = st; N.link = st.link; N.err = "";
        skyFrom(st.link?.online ? st.link.sky : null);
        if (st.placeable) picker.list = st.placeable;
        if (!st.link?.online) onPlayers([]);
        if (st.link && st.link.epoch && st.link.epoch !== N.epoch) reloadWorld();
        status();
      });
      s.on("live", d => {
        if (!d) return;
        if (d.t === "blocks") {
          for (const [x, y, z, st] of d.c || []) setBlock(x, y, z, st);
          if (N.M && palLen !== N.M.palette.length) { col.impl = makeCollider(N.M); palLen = N.M.palette.length; }
          if (d.err) kit.toast(d.err, 3500);
        } else if (d.t === "mc") {
          N.mcAt = performance.now();
          if (N.link && !N.link.online) { N.link.online = true; status(); }
          skyFrom(d.sky);
          onPlayers(d.p);
        } else if (d.t === "reload") reloadWorld(d.epoch);
      });
      s.on("connect_error", () => { N.err = "The games server is offline."; status(); });
    }
    let reloading = false, again = false;
    async function reloadWorld(epoch) {
      if (epoch && epoch === N.epoch) return;
      if (reloading) { again = true; return; }
      reloading = true;
      const v = await fetchWorld();
      reloading = false;
      if (again) { again = false; setTimeout(() => reloadWorld(), 0); }
      if (!v || !v.rle) return;
      N.epoch = v.epoch; N.link = v.link || N.link;
      const m = decode(v);
      if (!N.M || m.sx !== N.size[0] || m.sy !== N.size[1] || m.sz !== N.size[2]) {
        // a different size of region: build the room again round it
        if (window.hangout?.area === "mcworld") window.hangout.reload("mcworld");
        return;
      }
      N.M = m;
      useModel(m);
      status();
    }

    // ---- The HUD: link status, hotbar, block picker ---------------------------------------------------------------------
    const css = document.createElement("style");
    css.textContent = `
      .mcw-hud{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);display:flex;gap:6px;align-items:flex-end;z-index:30;font:600 12px system-ui,sans-serif;color:#f4f1ea;pointer-events:none}
      .mcw-hud>*{pointer-events:auto}
      .mcw-bar{display:flex;gap:4px;padding:5px;border-radius:12px;background:rgba(22,18,30,.78);box-shadow:0 4px 18px rgba(0,0,0,.35)}
      .mcw-slot{width:42px;height:42px;border-radius:8px;border:2px solid rgba(255,255,255,.12);display:grid;place-items:center;cursor:pointer;position:relative;background:#2a2433}
      .mcw-slot i{width:26px;height:26px;border-radius:4px;box-shadow:inset 0 -6px 0 rgba(0,0,0,.22),inset 0 6px 0 rgba(255,255,255,.12)}
      .mcw-slot b{position:absolute;left:4px;top:1px;font-size:10px;opacity:.7}
      .mcw-slot.on{border-color:#ffd43b;background:#3a3145}
      .mcw-btn{height:42px;padding:0 12px;border-radius:10px;border:0;background:rgba(22,18,30,.78);color:#f4f1ea;font:inherit;cursor:pointer}
      .mcw-btn.on{background:#c89b3c;color:#1a1424}
      .mcw-status{position:fixed;left:14px;top:64px;z-index:30;padding:7px 11px;border-radius:10px;background:rgba(22,18,30,.78);color:#f4f1ea;font:600 12px system-ui,sans-serif;max-width:340px}
      .mcw-status .dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:#e5484d}
      .mcw-status .dot.on{background:#40c057}
      .mcw-tip{position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:30;padding:4px 10px;border-radius:8px;background:rgba(22,18,30,.7);color:#f4f1ea;font:600 12px system-ui,sans-serif;pointer-events:none}
      .mcw-pick{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:6px;max-height:60vh;overflow:auto}
      .mcw-pick button{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 4px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:inherit;font:600 11px system-ui,sans-serif;cursor:pointer}
      .mcw-pick button:hover{background:rgba(255,255,255,.12)}
      .mcw-pick i{width:28px;height:28px;border-radius:4px;box-shadow:inset 0 -6px 0 rgba(0,0,0,.22),inset 0 6px 0 rgba(255,255,255,.12)}
      .mcw-find{width:100%;margin-bottom:8px;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.25);color:inherit;font:inherit}
      @media (max-width:640px){.mcw-slot{width:32px;height:32px}.mcw-slot i{width:20px;height:20px}.mcw-status{top:auto;bottom:110px}}`;
    const hud = document.createElement("div");
    hud.className = "mcw-hud";
    const statusEl = document.createElement("div");
    statusEl.className = "mcw-status";
    const tip = document.createElement("div");
    tip.className = "mcw-tip"; tip.hidden = true;

    const B = { on: false, slot: 1, hotbar: (store.get("ace-mcw-hotbar") || HOTBAR0).slice(0, 9) };
    while (B.hotbar.length < 9) B.hotbar.push(HOTBAR0[B.hotbar.length]);
    const picker = { list: null };
    const swatch = id => hex(lookOf("minecraft:" + id).col[1]);
    const buildBtn = document.createElement("button");
    buildBtn.className = "mcw-btn"; buildBtn.textContent = "⛏ Build (B)";
    buildBtn.onclick = () => setBuild(!B.on);
    const bar = document.createElement("div");
    bar.className = "mcw-bar"; bar.hidden = true;
    const pickBtn = document.createElement("button");
    pickBtn.className = "mcw-btn"; pickBtn.textContent = "Blocks"; pickBtn.hidden = true;
    pickBtn.onclick = () => openPicker();
    hud.append(buildBtn, bar, pickBtn);
    function drawBar() {
      bar.innerHTML = "";
      const slot = (n, inner, title) => {
        const el = document.createElement("div");
        el.className = "mcw-slot" + (B.slot === n ? " on" : "");
        el.title = title;
        el.innerHTML = inner + `<b>${n === 0 ? "X" : n}</b>`;
        el.onclick = () => { B.slot = n; drawBar(); };
        bar.appendChild(el);
      };
      slot(0, `<span style="font-size:20px">⛏</span>`, "Break blocks");
      B.hotbar.forEach((id, k) => slot(k + 1, `<i style="background:${swatch(id)}"></i>`, pretty(id)));
    }
    function openPicker() {
      const list = picker.list || HOTBAR0;
      const p = kit.panel({ title: `Pick a block for slot ${Math.max(1, B.slot)}`, wide: true,
        html: `<input class="mcw-find" placeholder="Find a block"><div class="mcw-pick"></div>` });
      const grid = p.el.querySelector(".mcw-pick"), find = p.el.querySelector(".mcw-find");
      const fill = () => {
        const q = find.value.trim().toLowerCase().replace(/ /g, "_");
        grid.innerHTML = "";
        for (const id of list.filter(id => !q || id.includes(q))) {
          const b = document.createElement("button");
          b.innerHTML = `<i style="background:${swatch(id)}"></i>${pretty(id)}`;
          b.onclick = () => { if (!B.slot) B.slot = 1; B.hotbar[B.slot - 1] = id; store.set("ace-mcw-hotbar", B.hotbar); drawBar(); p.close(); };
          grid.appendChild(b);
        }
      };
      find.oninput = fill;
      fill();
    }
    function status() {
      const L = N.link;
      const on = !!(L && L.online) && performance.now() - N.mcAt < 9000 + (N.mcAt ? 0 : 1e9);
      const people = mcPeople.size;
      let text;
      if (N.err && !L) text = N.err;
      else if (!N.M) text = "Waiting for the Minecraft server to send its world. Start the server with the ACE Link plugin.";
      else if (on) { const nm = [...mcPeople.values()].filter(o => o.src === "mc").length; text = `Live with ${L.server || "the Minecraft server"}${L.version ? ` (${L.version})` : ""} · ${nm ? nm + " in Minecraft here" : "nobody in Minecraft here"}${people - nm ? ` · ${people - nm} in Roblox` : ""}`; }
      else text = "The Minecraft server is offline. This is the world as it was last seen, and building is paused.";
      statusEl.innerHTML = `<span class="dot${on ? " on" : ""}"></span>`;
      statusEl.append(text);                        // as text: the server name and version come from the Minecraft plugin
      if (sign) sign.set("Minecraft World", on ? "Live" : N.M ? "Offline" : "Waiting for the server");
    }

    // ---- Pointing at blocks and changing them ------------------------------------------------------------------------
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let mouse = null;
    const target = { hit: null, brk: null, put: null };
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01)), new THREE.LineBasicMaterial({ color: "#1a1424", transparent: true, opacity: 0.85 }));
    const ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.28, depthWrite: false }));
    edge.visible = ghost.visible = false;
    kit.add(edge); kit.add(ghost);
    const canvasEl = () => window.hangout?.renderer?.domElement;
    const onMouse = e => { mouse = e; };
    function aim() {
      target.hit = target.brk = target.put = null;
      const H = window.hangout;
      if (!B.on || !H || !N.M) return;
      const c = canvasEl();
      if (document.pointerLockElement || !mouse) ndc.set(0, 0);
      else { const r = c.getBoundingClientRect(); ndc.set((mouse.clientX - r.left) / r.width * 2 - 1, -(mouse.clientY - r.top) / r.height * 2 + 1); }
      ray.setFromCamera(ndc, H.camera);
      ray.far = 40;
      const h = ray.intersectObject(holder, true)[0];
      if (!h || !h.face) return;
      const n = h.face.normal;                     // local block coords: world x + sx/2, y + 1, z + sz/2
      const p = h.point, lx = p.x + sx / 2, ly = p.y - LIFT, lz = p.z + sz / 2;
      const brk = [Math.floor(lx - n.x * 0.01), Math.floor(ly - n.y * 0.01), Math.floor(lz - n.z * 0.01)];
      // a face inside a block's own cell (a slab top, a fence): place goes on the far side of it
      let put = [Math.floor(lx + n.x * 0.01), Math.floor(ly + n.y * 0.01), Math.floor(lz + n.z * 0.01)];
      if (put[0] === brk[0] && put[1] === brk[1] && put[2] === brk[2]) put = [brk[0] + Math.round(n.x), brk[1] + Math.round(n.y), brk[2] + Math.round(n.z)];
      const pl = H.player, far = (b) => Math.hypot(b[0] + 0.5 - sx / 2 - pl.x, b[1] + LIFT + 0.5 - (pl.y + 1), b[2] + 0.5 - sz / 2 - pl.z) > REACH;
      if (far(brk)) return;
      target.hit = h; target.brk = brk; target.put = put;
    }
    function showAim() {
      const b = B.slot === 0 ? target.brk : target.put;
      edge.visible = !!target.brk;
      if (target.brk) edge.position.set(target.brk[0] + 0.5 - sx / 2, target.brk[1] + LIFT + 0.5, target.brk[2] + 0.5 - sz / 2);
      ghost.visible = !!b && B.slot !== 0;
      if (ghost.visible) { ghost.position.set(b[0] + 0.5 - sx / 2, b[1] + LIFT + 0.5, b[2] + 0.5 - sz / 2); ghost.material.color.set(swatch(B.hotbar[B.slot - 1])); }
    }
    function send(x, y, z, s) {
      if (!N.sock || !N.sock.connected) { kit.toast("Not connected to the games server."); return; }
      if (!(N.link && N.link.online)) { kit.toast("The Minecraft server is offline, so building is paused.", 3500); return; }
      const before = stateAt(x, y, z);
      if (before == null) { kit.toast("That's outside the part of the world that's linked."); return; }
      setBlock(x, y, z, s === AIR ? AIR : "minecraft:" + s.replace(/^minecraft:/, ""));
      if (palLen !== N.M.palette.length) { col.impl = makeCollider(N.M); palLen = N.M.palette.length; }
      N.sock.emit("live", { t: "set", x, y, z, s: s === AIR ? AIR : "minecraft:" + s.replace(/^minecraft:/, "") });
    }
    function inMe(b) {                              // don't build a block inside yourself
      const pl = window.hangout.player;
      const wx = b[0] - sx / 2, wy = b[1] + LIFT, wz = b[2] - sz / 2;
      return pl.x > wx - 0.3 && pl.x < wx + 1.3 && pl.z > wz - 0.3 && pl.z < wz + 1.3 && pl.y < wy + 1 && pl.y + 1.8 > wy;
    }
    function useTool(breakIt) {
      aim();
      if (!target.brk) return;
      if (breakIt || B.slot === 0) { const [x, y, z] = target.brk; if (!lookOf(stateAt(x, y, z)).air) send(x, y, z, AIR); return; }
      const b = target.put;
      const cur = stateAt(...b);
      if (cur == null) { kit.toast("That's outside the part of the world that's linked."); return; }
      if (!REPLACEABLE.test(cur)) return;
      if (inMe(b)) return;
      send(b[0], b[1], b[2], B.hotbar[B.slot - 1]);
    }
    const clickEntry = { mesh: holder, fn: (hit, e) => { if (e && e.button === 1) return pickUp(); useTool(false); } };
    function pickUp() {
      aim();
      if (!target.brk) return;
      const s = stateAt(...target.brk).replace(/^minecraft:/, "").replace(/\[.*$/, "");
      const list = picker.list || HOTBAR0;
      if (!list.includes(s)) { kit.toast(`${pretty(s)} can't be placed from the Hangout.`); return; }
      if (!B.slot) B.slot = 1;
      B.hotbar[B.slot - 1] = s; store.set("ace-mcw-hotbar", B.hotbar); drawBar();
    }
    function setBuild(on) {
      B.on = on;
      buildBtn.classList.toggle("on", on);
      bar.hidden = pickBtn.hidden = !on;
      const R = window.hangout?.room;
      if (R) {
        const i = R.clicks.indexOf(clickEntry);
        if (on && i < 0) R.clicks.push(clickEntry);
        if (!on && i >= 0) R.clicks.splice(i, 1);
      }
      if (!on) { edge.visible = ghost.visible = false; tip.hidden = true; }
      else { drawBar(); tip.hidden = false; tip.textContent = kit.mobile ? "Tap a block to use what's in your hand" : "Click: place · ⛏ or X: break · Middle click: pick block · 1-9: slots"; setTimeout(() => { tip.hidden = true; }, 6000); }
    }
    const typing = () => { const a = document.activeElement; return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable); };
    const onKey = e => {
      if (typing() || document.querySelector(".panel-wrap") || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "b" && !e.repeat) { e.preventDefault(); setBuild(!B.on); return; }
      if (!B.on) return;
      if (/^[0-9]$/.test(k)) { e.preventDefault(); e.stopImmediatePropagation(); B.slot = Number(k); drawBar(); return; }   // not the emotes while building
      if (k === "x" && !e.repeat) { e.preventDefault(); useTool(true); }
      if (k === "q" && !e.repeat) { e.preventDefault(); openPicker(); }
    };
    const onAux = e => { if (B.on && e.button === 1 && e.target === canvasEl()) { e.preventDefault(); pickUp(); } };

    // ---- Minecraft chat: a speech bubble over the one who said it (the line itself is in the Hangout's chat) ---------------
    let chatSeen = -1;
    window.hangout?.on?.("state", st => {
      const lines = st?.chat || [];
      for (const c of lines) {
        if (c.n <= chatSeen || chatSeen < 0 || c.src !== "mc") continue;
        mcPeople.get("mc:" + c.by)?.av.say?.(c.text);
      }
      chatSeen = Math.max(chatSeen, 0, ...lines.map(c => c.n));
    });

    // ---- Coming and going -------------------------------------------------------------------------------------------
    kit.onEnter(() => {
      if (!css.isConnected) document.head.appendChild(css);
      document.body.append(hud, statusEl, tip);
      addEventListener("keydown", onKey, true);
      addEventListener("mousemove", onMouse);
      addEventListener("mousedown", onAux);
      drawBar();
      connect();
      status();
    });
    kit.onLeave(() => {
      setBuild(false);
      hud.remove(); statusEl.remove(); tip.remove();
      removeEventListener("keydown", onKey, true);
      removeEventListener("mousemove", onMouse);
      removeEventListener("mousedown", onAux);
      if (N.sock) { N.sock.emit("live", { t: "gone" }); N.sock.disconnect(); N.sock = null; }
      for (const [, o] of mcPeople) { o.av.group.removeFromParent(); o.av.dispose?.(); }
      mcPeople.clear();
      const H = window.hangout;                    // the next room sets its own sky; put the lights back as they were
      for (const [l, base] of sky.lights) l.intensity = base;
    });

    // ---- Every frame -----------------------------------------------------------------------------------------------
    let statusT = 0;
    kit.onFrame((dt, t) => {
      if (dirty.size) {
        redraw(6);
      }
      if (B.on) { aim(); showAim(); }
      skyFrame(dt);
      for (const o of mcPeople.values()) {
        const c = o.cur, g = o.target, k = Math.min(1, dt * 10);
        const dx = g.x - c.x, dz = g.z - c.z;
        c.x += dx * k; c.y += (g.y - c.y) * k; c.z += dz * k;
        let df = g.f - c.f; df = Math.atan2(Math.sin(df), Math.cos(df)); c.f += df * k;
        o.av.group.position.set(c.x, c.y, c.z);
        o.av.group.rotation.y = c.f;
        const speed = Math.hypot(dx, dz) / Math.max(dt, 1e-3) * k;
        o.av.update(dt, Math.min(1, speed / 3), 0, { crouch: g.s });
      }
      N.posT -= dt;
      if (N.posT <= 0 && N.sock && N.sock.connected) {
        N.posT = 0.25;
        const pl = window.hangout?.player;
        if (pl) N.sock.emit("live", { t: "pos", x: +(pl.x + sx / 2).toFixed(2), y: +(pl.y - LIFT).toFixed(2), z: +(pl.z + sz / 2).toFixed(2),
          f: +(-pl.f * 180 / Math.PI).toFixed(1), c: me().look?.body, c2: me().look?.accent });
      }
      statusT -= dt;
      if (statusT <= 0) { statusT = 1; status(); }
    });
  },
};
