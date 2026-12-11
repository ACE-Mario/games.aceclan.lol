// The cinema's bingo board: a framed ACE Bingo card (bingo/) on the cinema's right-hand wall, near the screen.
// Jerry switches it on or off and picks the card (its /cinema_videos page). Everyone in the cinema sees the card
// live; click the board to step up to it, then click a square to stamp it (or take your stamp off). Stamps land on
// the real card, so people on bingo/?c=<card> see them too, and the server calls BINGO the same way.
// The server side is server/cinema_bingo.py. Nothing on the board blinks or flashes.

const POLL_MS = 2500;
const STAMPS = ["#ff4655", "#4dabf7", "#51cf66", "#fcc419", "#cc5de8", "#ff922b", "#22b8cf", "#f06595"];

/** Builds the board. place: {x (the wall), z (middle), y (middle), w, h, behind (meshes to hide while it's up)}. Returns { dim(0..1) } for the lights. */
export function bingoBoard(kit, place) {
  const { THREE } = kit;
  const Live = kit.live;
  const { x: wallX, z: midZ, y: midY } = place;
  const BW = place.w, BH = place.h;
  const ry = -Math.PI / 2;                          // on the east wall, facing into the room (west)
  const face = wallX - 0.17;                        // where the card's face is

  // ---- The frame (built once, hidden while the board is off) ----
  const group = new THREE.Group();
  kit.add(group);
  const gold = kit.mat("#c89b3c", { metalness: 0.75, roughness: 0.3 });
  const dark = kit.mat("#0d0810", { roughness: 0.9 });
  const add = m => { group.add(m); return m; };
  const box = (w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(d, h, w), mat);      // turned: width runs along z
    m.position.set(x, y, z);
    m.castShadow = false; m.receiveShadow = true;
    return add(m);
  };
  box(BW + 0.5, BH + 0.5, 0.08, wallX - 0.04, midY, midZ, dark);                       // backing board
  const T = 0.14;                                                                      // the gold frame's bars
  box(BW + 0.5, T, 0.14, wallX - 0.09, midY + BH / 2 + 0.18, midZ, gold);
  box(BW + 0.5, T, 0.14, wallX - 0.09, midY - BH / 2 - 0.18, midZ, gold);
  box(T, BH + 0.5, 0.14, wallX - 0.09, midY, midZ - BW / 2 - 0.18, gold);
  box(T, BH + 0.5, 0.14, wallX - 0.09, midY, midZ + BW / 2 + 0.18, gold);
  // A brass picture light over the top, glowing softly (steady: no flicker)
  box(1.8, 0.1, 0.12, wallX - 0.42, midY + BH / 2 + 0.42, midZ, gold);
  box(1.6, 0.03, 0.06, wallX - 0.42, midY + BH / 2 + 0.36, midZ, kit.glow("#ffe8a3", 1.1));
  for (const s of [-0.6, 0.6]) box(0.05, 0.05, 0.4, wallX - 0.22, midY + BH / 2 + 0.42, midZ + s, gold);
  // A small shelf under it with a stamp pad and a cup of dabbers (decoration)
  box(1.6, 0.06, 0.32, wallX - 0.2, midY - BH / 2 - 0.34, midZ, gold);
  const dabber = new THREE.CylinderGeometry(0.035, 0.045, 0.22, 10);
  STAMPS.slice(0, 4).forEach((c, i) => {
    const m = new THREE.Mesh(dabber, kit.mat(c, { roughness: 0.5 }));
    m.position.set(wallX - 0.22 - (i % 2) * 0.09, midY - BH / 2 - 0.2, midZ - 0.55 + i * 0.13);
    add(m);
  });
  group.visible = false;

  // ---- The card itself (a canvas) ----
  let card = null, on = false, hover = -1, pending = new Map(), seen = "", focused = null;
  const PX = 960;
  const board = kit.canvas({ w: BW, h: BH, px: PX, x: face, y: midY, z: midZ, ry, draw: (ctx, W, H) => draw(ctx, W, H) });
  board.mesh.visible = false;
  board.mesh.material.color = new THREE.Color(1, 1, 1);
  const layout = { top: 0, left: 0, cell: 0, gap: 0, n: 5, foot: 0 };

  function draw(ctx, W, H) {
    ctx.fillStyle = "#120a12"; ctx.fillRect(0, 0, W, H);
    if (!card) return;
    // soft warm vignette
    const g = ctx.createRadialGradient(W / 2, H * 0.45, 60, W / 2, H * 0.45, W * 0.85);
    g.addColorStop(0, "#2a1420"); g.addColorStop(1, "#0d070c");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(200,155,60,.55)"; ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, W - 28, H - 28);

    // Header: ACE BINGO and the card's title
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffd43b"; ctx.font = "700 34px Rajdhani, 'Segoe UI', system-ui, sans-serif";
    ctx.fillText("★  A C E   B I N G O  ★", W / 2, 66);
    let ts = 66;
    ctx.font = `700 ${ts}px Rajdhani, 'Segoe UI', system-ui, sans-serif`;
    const title = card.title || card.name || "Bingo";
    while (ts > 30 && ctx.measureText(title).width > W - 90) { ts -= 2; ctx.font = `700 ${ts}px Rajdhani, 'Segoe UI', system-ui, sans-serif`; }
    ctx.fillStyle = "#fff"; ctx.fillText(title, W / 2, 138);

    // Grid
    const n = card.size || 5, foot = 150, top = 170, side = 46;
    const span = Math.min(W - side * 2, H - top - foot);
    const gap = n >= 5 ? 10 : 14, cell = (span - gap * (n - 1)) / n, left = (W - span) / 2;
    Object.assign(layout, { top, left, cell, gap, n, foot });
    const lines = doneLines();
    card.grid.forEach((c, i) => {
      const r = Math.floor(i / n), k = i % n, x = left + k * (cell + gap), y = top + r * (cell + gap);
      const marked = c.free || !!c.by, inLine = lines.cells.has(i);
      ctx.save();
      ctx.beginPath(); ctx.roundRect(x, y, cell, cell, 14);
      ctx.fillStyle = c.free ? "#3a2a10" : marked ? "#2b1823" : c.text ? "#1f1420" : "#170f17";
      ctx.fill();
      ctx.lineWidth = inLine ? 6 : i === hover ? 5 : 2;
      ctx.strokeStyle = inLine ? "#ffd43b" : i === hover ? "#ffffff" : "rgba(255,255,255,.14)";
      ctx.stroke();
      ctx.clip();
      if (c.free) {
        ctx.fillStyle = "#ffd43b"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.font = `700 ${Math.round(cell * 0.46)}px Rajdhani, system-ui`; ctx.fillText("★", x + cell / 2, y + cell * 0.42);
        ctx.font = `700 ${Math.round(cell * 0.17)}px Rajdhani, system-ui`; ctx.fillText("FREE", x + cell / 2, y + cell * 0.8);
      } else {
        if (marked) {                               // the dabber stamp: a round blot in the stamper's colour
          const col = colourOf(c.pid || c.by);
          ctx.globalAlpha = 0.78; ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(x + cell / 2, y + cell / 2, cell * 0.4, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 0.35;
          ctx.beginPath(); ctx.arc(x + cell * 0.66, y + cell * 0.3, cell * 0.07, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = 1;
        }
        wrap(ctx, c.text || "", x + 8, y + 8, cell - 16, marked ? cell - 40 : cell - 16, marked);
        if (marked && c.by) {
          ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
          ctx.font = `600 ${Math.max(13, Math.round(cell * 0.1))}px system-ui, sans-serif`;
          ctx.fillText(short(c.by, 12), x + cell / 2, y + cell - 10);
        }
      }
      ctx.restore();
    });

    // Footer: how it's going, the latest BINGO, and what to do
    const fy = top + span + 20;
    const preds = card.grid.filter(c => !c.free && c.text), stamped = preds.filter(c => c.by).length;
    const last = card.calls[card.calls.length - 1];
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.font = "700 40px Rajdhani, 'Segoe UI', system-ui, sans-serif";
    ctx.fillStyle = lines.count ? "#ffd43b" : "#fff";
    ctx.fillText(lines.count ? `BINGO!  ${lines.count} line${lines.count === 1 ? "" : "s"}` : `${stamped} of ${preds.length} happened`, W / 2, fy + 36);
    ctx.font = "600 24px system-ui, sans-serif"; ctx.fillStyle = "#c4b5fd";
    ctx.fillText(lines.count && preds.length ? `${stamped} of ${preds.length} happened` : last ? `Last BINGO: ${last.lines} line${last.lines === 1 ? "" : "s"}` : "", W / 2, fy + 72);
    ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.font = "500 22px system-ui, sans-serif";
    ctx.fillText(focused ? "Click a square to stamp it  ·  click it again to take your stamp off" : "Click the board to step up and stamp", W / 2, fy + 108);
  }

  function doneLines() {
    const n = card.size, done = card.grid.map(c => c.free || !!c.by), cells = new Set();
    const all = [];
    for (let r = 0; r < n; r++) all.push([...Array(n)].map((_, k) => r * n + k));
    for (let k = 0; k < n; k++) all.push([...Array(n)].map((_, r) => r * n + k));
    all.push([...Array(n)].map((_, i) => i * n + i), [...Array(n)].map((_, i) => i * n + n - 1 - i));
    let count = 0;
    for (const l of all) if (l.every(i => done[i])) { count++; l.forEach(i => cells.add(i)); }
    return { count, cells };
  }

  // Word wrap, shrinking the text until it fits the square
  function wrap(ctx, text, x, y, w, h, onStamp) {
    if (!text) { ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "600 22px system-ui"; ctx.fillText("—", x + w / 2, y + h / 2); return; }
    let size = Math.round(w * 0.2), lines = [];
    for (; size >= 11; size -= 1) {
      ctx.font = `600 ${size}px system-ui, "Segoe UI", sans-serif`;
      lines = [];
      let line = "", ok = true;
      for (const word of text.split(/\s+/)) {
        const t = line ? line + " " + word : word;
        if (ctx.measureText(t).width <= w) line = t;
        else {
          if (line) lines.push(line);
          line = word;
          if (ctx.measureText(word).width > w) ok = false;
        }
      }
      if (line) lines.push(line);
      if (ok && lines.length * size * 1.15 <= h) break;
    }
    const lh = size * 1.15, y0 = y + h / 2 - (lines.length - 1) * lh / 2;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    if (onStamp) { ctx.shadowColor = "rgba(0,0,0,.7)"; ctx.shadowBlur = 6; }
    lines.forEach((l, i) => ctx.fillText(l, x + w / 2, y0 + i * lh));
    ctx.shadowBlur = 0;
  }
  const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  function colourOf(id) {
    let h = 0;
    for (const ch of String(id || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return STAMPS[h % STAMPS.length];
  }

  // ---- Which square is under the pointer ----
  function cellAt(hit) {
    if (!hit || !hit.uv || !card) return -1;
    const px = hit.uv.x * board.W, py = (1 - hit.uv.y) * board.H;
    const { top, left, cell, gap, n } = layout;
    const k = Math.floor((px - left) / (cell + gap)), r = Math.floor((py - top) / (cell + gap));
    if (k < 0 || r < 0 || k >= n || r >= n) return -1;
    if (px - left - k * (cell + gap) > cell || py - top - r * (cell + gap) > cell) return -1;
    return r * n + k;
  }

  // ---- Stepping up to it ----
  const stepUp = () => {
    if (!on || focused) return;
    // far enough back that the whole frame fits, straight in front of it
    // (with room at the top for the Step back button and at the bottom for the cinema's control bar)
    const fov = 58, dist = (BH + 2.95) / 2 / Math.tan((fov / 2) * Math.PI / 180), ly = midY + 0.2;
    focused = kit.focus({ x: wallX - dist, y: ly, z: midZ, look: [wallX, ly, midZ], fov,
      onExit: () => { focused = null; hover = -1; use.r = on ? 2.4 : 0; board.redraw(); } });
    use.r = 0;                                      // the "E Bingo card" prompt would sit over the board's footer
    board.redraw();
  };
  const stepBack = () => { if (focused) { focused.release(); focused = null; hover = -1; use.r = on ? 2.4 : 0; board.redraw(); } };
  const use = kit.use({ x: wallX - 2.2, z: midZ, r: 0, label: "Bingo card", onUse: stepUp });
  use.r = 0;                                        // off until the board is switched on (kit.use treats r: 0 as "default")

  kit.click(board.mesh, hit => {
    if (!on || !card) return;
    if (!focused) return stepUp();
    const i = cellAt(hit), c = card.grid[i];
    if (!c || c.free) return;
    if (!c.text) { kit.toast("That square's empty. Fill it in on the card's page."); return; }
    mark(c, !c.by);
  });
  kit.hover(board.mesh, hit => {
    let i = focused && hit ? cellAt(hit) : -1;
    if (i >= 0 && (card.grid[i].free || !card.grid[i].text)) i = -1;          // only squares you can stamp light up
    if (i !== hover) { hover = i; board.redraw(); }
  });

  async function mark(c, want) {
    const me = kit.me() || {};
    const before = { by: c.by, pid: c.pid };
    if (want) { c.by = me.name || "You"; c.pid = Live.playerId(); } else { delete c.by; delete c.pid; }
    pending.set(c.id, Date.now());
    board.redraw();
    if (want) window.AceFX?.sound?.("tick");
    try {
      const r = await fetch(Live.SERVER + "/api/cinema/bingo/mark", {
        method: "POST", headers: { "Content-Type": "text/plain" }, cache: "no-store",
        body: JSON.stringify({ playerId: Live.playerId(), name: me.name || Live.name() || "Someone", id: c.id, on: want }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) throw new Error(d.error || "The game server didn't take it.");
      pending.delete(c.id);
      if (d.card) apply(d.card, true);
    } catch (e) {
      pending.delete(c.id);
      Object.assign(c, before);
      if (!before.by) { delete c.by; delete c.pid; }
      board.redraw();
      kit.toast(e.message || "Couldn't stamp that. Try again.");
    }
  }

  // ---- Keeping it up to date (only while you're in the cinema) ----
  function show(yes) {
    if (on === yes) return;
    on = yes;
    group.visible = yes;
    board.mesh.visible = yes;
    for (const m of place.behind || []) m.visible = !yes;     // the wall lamp the board hangs over
    if (!yes) stepBack();
    use.r = yes && !focused ? 2.4 : 0;
  }
  let lastCall = null;
  function apply(c, force) {
    const key = JSON.stringify(c);
    if (!force && key === seen) return;
    seen = key;
    // a stamp still on its way keeps showing as you left it
    if (card && pending.size) for (const cell of c.grid) {
      const mine = card.grid.find(o => o.id === cell.id);
      if (mine && pending.has(cell.id)) Object.assign(cell, { by: mine.by, pid: mine.pid });
    }
    const call = c.calls[c.calls.length - 1];
    if (call && lastCall !== null && call.seq > lastCall) kit.toast(`🎉 BINGO on "${c.title || c.name}": ${call.lines} line${call.lines === 1 ? "" : "s"}!`, 4500);
    lastCall = call ? call.seq : 0;
    card = c;
    board.redraw();
  }
  let timer = 0, busy = false;
  async function poll() {
    if (busy) return;
    busy = true;
    try {
      const r = await fetch(Live.SERVER + "/api/cinema/bingo", { cache: "no-store" });
      const d = r.ok ? await r.json() : { on: false };
      if (d.on && d.card) { apply(d.card); show(true); }
      else show(false);
    } catch { /* the games server is off: leave the board as it is */ }
    busy = false;
  }
  kit.onEnter(() => { lastCall = null; poll(); clearInterval(timer); timer = setInterval(poll, POLL_MS); });
  kit.onLeave(() => { clearInterval(timer); timer = 0; focused = null; hover = -1; use.r = on ? 2.4 : 0; });

  return {
    /** The house lights went down (dim 0..1): the board dims a little with them, so it doesn't glare next to the film. */
    dim(d) { board.mesh.material.color.setScalar(1 - d * 0.35); },
  };
}
