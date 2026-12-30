// The Lounge's pool table, playable and shared by everyone in the room.
//
// How to play: walk up to the table and press E ("Play pool"). The camera moves over the table. Point at the cloth:
// the cue lines up behind the white ball, aiming at where you point; the further you point from the white, the harder
// the shot (the dotted line grows and turns from cream to orange). Click to shoot. On a phone, tap once to aim and tap
// the same spot again to shoot. Esc or "Step back" leaves. Anyone in the Lounge can take the next shot once the balls
// have stopped (house rules: free play, winner stays on is up to you), and "Rack them" starts a new rack.
// The chalkboard on the wall keeps this rack's score: balls each player sank (the white and the 8 don't count).
//
// How it stays in sync (kit.net, quick messages to everyone in the room, nothing on the server):
//   - "pool.shot" {seq, from: balls at the start, vx, vz: the white's speed, by}: everyone sets the balls to `from` and runs
//     the same simulation. The maths uses only + - * / and sqrt, which every browser does identically, so the balls
//     end up in the same places; positions are rounded to 0.1 mm before the shot so everyone starts from the same numbers.
//   - "pool.rest" {seq, balls, score}: the shooter sends where everything stopped, as a safety net against drift.
//   - "pool.rack" {seq}: a fresh rack.  "pool.aim" {a, p, by}: while someone aims, others see their cue (8 a second).
//   - "pool.ask" / "pool.state": someone who walks in asks, anyone who has a table that's been played answers.
// `seq` counts shots and racks; a message older than what you have is ignored.

const R = 0.05;                        // ball radius (a little chunky, like the rest of the Hangout)
const XL = 1.16, ZL = 0.61;            // half the playing area inside the cushions (table-local metres)
const CORNER_R = 0.09, MIDDLE_R = 0.1; // how close a ball's centre must get to a pocket's centre to drop
const POCKETS = [[-XL, -ZL, CORNER_R], [XL, -ZL, CORNER_R], [-XL, ZL, CORNER_R], [XL, ZL, CORNER_R], [0, -ZL - 0.03, MIDDLE_R], [0, ZL + 0.03, MIDDLE_R]];
const STEP = 1 / 240;                  // physics step (seconds); fixed so every browser takes the same steps
const MAX_SPEED = 4.2;                 // the hardest shot (m/s)
const ROLL = 0.32, DRAG = 0.55;        // slowing: a constant part (cloth) and one that grows with speed (air + cloth)
const CUSHION = 0.76, KISS = 0.94;     // how much speed a ball keeps off a cushion / off another ball
// Ball colours: 1-7 solids, 8 black, 9-15 the same colours striped.
const COLS = ["#f2ead8", "#e0b84a", "#3e6bb0", "#b5403a", "#6a3a8a", "#d8862a", "#2f7a44", "#6a2020", "#151515"];
// The rack, front to back, row by row: the 8 in the middle of the third row, a solid and a stripe in the back corners.
const RACK = [1, 9, 2, 10, 8, 3, 11, 7, 14, 4, 5, 13, 15, 6, 12];

/**
 * Build the pool table's moving parts and its game on top of the static table drawn in lounge.js.
 * cx, cz: the table's centre in the room; top: the cloth's height; board: the chalkboard canvas (frame()) for the score.
 */
export function poolTable(kit, { cx, cz, top, board }) {
  const { THREE } = kit;
  const Y = top + R;                                  // ball centres sit one radius above the cloth

  // ---- Pockets: dark cups on the rail corners and middles, so you can see where to aim ----
  for (const [px, pz, pr] of POCKETS) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(pr * 0.95, pr * 0.8, 0.02, 18), new THREE.MeshBasicMaterial({ color: "#0b0806" }));   // unlit: a hole reads as dark under any lamp
    cup.position.set(cx + px, top + 0.07, cz + pz);
    kit.add(cup);
  }

  // ---- The balls: real meshes that roll (never baked or batched: they move) ----
  const geo = new THREE.SphereGeometry(R, 20, 14);
  const balls = [];
  for (let n = 0; n <= 15; n++) {
    const mesh = new THREE.Mesh(geo, ballMaterial(kit, n));
    mesh.castShadow = true;
    kit.moving(mesh);
    kit.add(mesh);
    balls.push({ n, x: 0, z: 0, vx: 0, vz: 0, on: true, mesh });
  }

  // ---- The cue stick (yours while aiming, or whoever else is aiming) and the aim line ----
  const cue = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.016, 1.3, 10), kit.mat("#c89a5a", { flat: false, roughness: 0.6 }));
  stick.rotation.z = Math.PI / 2; stick.position.x = -0.65 - R - 0.03;   // lies along -x, tip just behind the ball
  const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.0165, 0.0165, 0.35, 10), kit.mat("#3a2214", { flat: false, roughness: 0.6 }));
  butt.rotation.z = Math.PI / 2; butt.position.x = -1.3 - R - 0.03 + 0.175;
  cue.add(stick, butt);
  cue.visible = false;
  kit.moving(cue);
  kit.add(cue);
  // The aim line: a row of small dots from the white ball, longer and warmer the harder the shot.
  const dotMat = new THREE.MeshBasicMaterial({ color: "#f3e2b8", transparent: true, opacity: 0.85 });
  const dots = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.007, 0.007, 0.002, 8), dotMat, 24);
  dots.visible = false;
  kit.add(dots);

  // ---- An invisible sheet over the cloth for pointing at (kit.hover / kit.click raycast against it) ----
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(XL * 2 + 0.6, ZL * 2 + 0.6), new THREE.MeshBasicMaterial({ visible: false }));
  sheet.rotation.x = -Math.PI / 2;
  sheet.position.set(cx, Y, cz);
  kit.add(sheet);

  // ---- Game state ----
  let seq = 0;                        // shots + racks so far; the newest wins
  let moving = false, acc = 0;        // balls rolling, and leftover time for the fixed steps
  let shooter = null;                 // { id, name } of the shot that's rolling
  let mine = false;                   // I took the shot that's rolling (so I send pool.rest)
  let score = {};                     // name -> balls sunk this rack
  let lastBy = "";                    // who shot last (for the board)
  let aiming = null;                  // my aim while I'm at the table: { a, p, touch }
  let focus = null, hud = null;
  let remote = null;                  // someone else's cue: { a, p, by, until }
  let aimSent = 0;

  rack();
  // For tests and the console: the table's state (window.hangout tests read it; nothing in the game uses it).
  window.acePool = { get seq() { return seq; }, get moving() { return moving; }, get score() { return score; }, balls: () => snapshot(), shoot: (a, p) => shoot(a, p) };

  function rack() {
    const gap = 2 * R + 0.002;
    let i = 0;
    for (let row = 0; row < 5; row++) for (let j = 0; j <= row; j++) {
      const b = balls[RACK[i++]];
      Object.assign(b, { x: 0.58 + row * gap * 0.866, z: (j - row / 2) * gap, vx: 0, vz: 0, on: true });
    }
    Object.assign(balls[0], { x: -0.58, z: 0, vx: 0, vz: 0, on: true });
    score = {}; lastBy = ""; moving = false;
    place(); drawBoard();
  }

  /** Put the meshes where the balls are (and hide sunk ones). */
  function place() {
    for (const b of balls) {
      b.mesh.visible = b.on;
      b.mesh.position.set(cx + b.x, Y, cz + b.z);
    }
  }

  /** The balls on the table as short numbers, for messages: [[n, x, z], ...] rounded to 0.1 mm. */
  const snapshot = () => balls.filter(b => b.on).map(b => [b.n, round(b.x), round(b.z)]);
  function restore(list) {
    const on = new Map(list.map(([n, x, z]) => [n, [x, z]]));
    for (const b of balls) {
      const p = on.get(b.n);
      b.on = !!p; b.vx = 0; b.vz = 0;
      if (p) { b.x = p[0]; b.z = p[1]; }
    }
    place();
  }

  // ---- Physics: one fixed step for every ball ----
  function step() {
    let any = false;
    for (const b of balls) {
      if (!b.on) continue;
      const s = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
      if (s < 0.008) { b.vx = 0; b.vz = 0; continue; }
      any = true;
      const k = Math.max(0, s - (ROLL + DRAG * s) * STEP) / s;          // slow down a little each step
      b.vx *= k; b.vz *= k;
      const ox = b.x, oz = b.z;
      b.x += b.vx * STEP; b.z += b.vz * STEP;
      // a pocket?
      for (const [px, pz, pr] of POCKETS) {
        const dx = b.x - px, dz = b.z - pz;
        if (dx * dx + dz * dz < pr * pr) { sink(b); break; }
      }
      if (!b.on) continue;
      // cushions bounce it back in
      if (b.x > XL - R) { b.x = 2 * (XL - R) - b.x; b.vx = -b.vx * CUSHION; }
      if (b.x < -XL + R) { b.x = 2 * (-XL + R) - b.x; b.vx = -b.vx * CUSHION; }
      if (b.z > ZL - R) { b.z = 2 * (ZL - R) - b.z; b.vz = -b.vz * CUSHION; }
      if (b.z < -ZL + R) { b.z = 2 * (-ZL + R) - b.z; b.vz = -b.vz * CUSHION; }
      // roll the mesh: turn about the axis across its path by distance / radius
      const mx = b.x - ox, mz = b.z - oz, d = Math.sqrt(mx * mx + mz * mz);
      if (d > 0) b.mesh.rotateOnWorldAxis(axis.set(mz / d, 0, -mx / d), d / R);
    }
    // balls hitting balls: equal masses, so swap the part of their speeds along the line between them
    for (let i = 0; i < 16; i++) {
      const a = balls[i];
      if (!a.on) continue;
      for (let j = i + 1; j < 16; j++) {
        const b = balls[j];
        if (!b.on) continue;
        const dx = b.x - a.x, dz = b.z - a.z, dd = dx * dx + dz * dz;
        if (dd >= 4 * R * R || dd === 0) continue;
        const d = Math.sqrt(dd), nx = dx / d, nz = dz / d;
        const push = (2 * R - d) / 2;                          // pull them apart so they don't stick
        a.x -= nx * push; a.z -= nz * push; b.x += nx * push; b.z += nz * push;
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;   // closing speed along the line
        if (rel <= 0) continue;
        const j2 = rel * (1 + KISS) / 2;
        a.vx -= j2 * nx; a.vz -= j2 * nz; b.vx += j2 * nx; b.vz += j2 * nz;
        any = true;
      }
    }
    return any;
  }
  const axis = new THREE.Vector3();

  function sink(b) {
    b.on = false; b.vx = 0; b.vz = 0;
    window.AceFX?.sound?.("chip");                  // a soft clack as it drops
    if (b.n !== 0 && b.n !== 8 && shooter) score[shooter.name] = (score[shooter.name] || 0) + 1;
  }

  /** The balls stopped: the white comes back if it went down, and the shooter tells everyone where things are. */
  function settle() {
    moving = false;
    const white = balls[0];
    if (!white.on) {                                   // scratch: back on the head spot (or the nearest free spot)
      white.on = true;
      let x = -0.58;
      while (balls.some(o => o !== white && o.on && Math.hypot(o.x - x, o.z) < 2 * R + 0.01) && x > -XL + R) x -= 0.06;
      Object.assign(white, { x, z: 0, vx: 0, vz: 0 });
      if (mine) kit.toast("Scratch! The white is back on the spot.");
    }
    const eight = balls[8];
    place(); drawBoard();
    if (mine) {
      kit.net.send("pool.rest", { seq, balls: snapshot(), score, by: lastBy });
      if (!eight.on) kit.toast("The 8 went down. Press Rack them for a new game.", 5000);
    }
    mine = false;
    if (asked) { asked = false; tell(); }
    if (focus) showAim();
  }

  // ---- Shooting ----
  function shoot(a, p) {
    if (moving || p < 0.05) return;
    const me = kit.me();
    seq++;
    const from = snapshot();
    restore(from);                                     // start from the same rounded numbers everyone else gets
    // Send the white's speed itself (not the angle): cos/sin can differ in the last bit between browsers, + - * / can't.
    const vx = round(Math.cos(a) * p * MAX_SPEED), vz = round(Math.sin(a) * p * MAX_SPEED);
    kit.net.send("pool.shot", { seq, from, vx, vz, by: me.name || "Someone" });
    start(vx, vz, { id: me.id, name: me.name || "You" });
    mine = true;
  }
  function start(vx, vz, who) {
    const w = balls[0];
    w.vx = vx; w.vz = vz;
    shooter = who; lastBy = who.name; moving = true; acc = 0;
    window.AceFX?.sound?.("tick");
    cue.visible = false; dots.visible = false;
    drawBoard();
  }

  // ---- Messages from everyone else in the Lounge ----
  kit.net.on("pool.shot", (d, from) => {
    if (!d || typeof d.seq !== "number" || d.seq <= seq || !Array.isArray(d.from)) return;
    seq = d.seq;
    restore(d.from);
    const vx = clamp(+d.vx || 0, -MAX_SPEED, MAX_SPEED), vz = clamp(+d.vz || 0, -MAX_SPEED, MAX_SPEED);
    start(vx, vz, { id: from, name: String(d.by || "Someone").slice(0, 32) });
    mine = false;
    remote = null;
  });
  kit.net.on("pool.rest", d => {
    if (!d || typeof d.seq !== "number" || d.seq < seq || !Array.isArray(d.balls)) return;
    seq = d.seq; moving = false;
    restore(d.balls);
    score = cleanScore(d.score); lastBy = String(d.by || "").slice(0, 32);
    drawBoard();
  });
  kit.net.on("pool.rack", d => {
    if (!d || typeof d.seq !== "number" || d.seq <= seq) return;
    seq = d.seq; rack();
  });
  kit.net.on("pool.aim", d => {
    if (!d || moving) return;
    remote = { a: +d.a || 0, p: clamp(+d.p || 0, 0, 1), by: String(d.by || "").slice(0, 32), until: performance.now() + 1500 };
  });
  let asked = false;                  // someone walked in while the balls were rolling: answer once they stop
  const tell = () => kit.net.send("pool.state", { seq, balls: snapshot(), score, by: lastBy });
  kit.net.on("pool.ask", () => {
    if (seq === 0) return;
    if (moving) asked = true; else tell();
  });
  kit.net.on("pool.state", d => {
    if (!d || typeof d.seq !== "number" || d.seq <= seq || !Array.isArray(d.balls)) return;
    seq = d.seq; restore(d.balls); score = cleanScore(d.score); lastBy = String(d.by || "").slice(0, 32); drawBoard();
  });
  // Walking in: ask the room how the table looks (after the room has settled in).
  // The first room can be entered before the connection is up, and the server only counts you in the Lounge once it
  // has heard where you are, so keep asking every 2.5 s (up to 5 times) until a table arrives or someone shoots.
  let askAt = 0, asksLeft = 0;
  kit.onEnter(() => { asksLeft = 5; askAt = performance.now() + 1500; });
  kit.onLeave(() => leave());

  // ---- Every frame: run the physics while balls roll, draw the cues ----
  kit.onFrame(dt => {
    if (asksLeft > 0 && performance.now() > askAt) {
      if (seq > 0) asksLeft = 0;
      else if (window.hangout?.connected) { asksLeft--; askAt = performance.now() + 2500; kit.net.send("pool.ask", {}); }
    }
    if (moving) {
      acc = Math.min(acc + dt, 0.25);                  // a long frame doesn't make the balls jump ahead forever
      let still = false;
      while (acc >= STEP) { acc -= STEP; if (!step()) { still = true; break; } }
      place();
      if (still) settle();
    }
    if (!moving && !aiming && remote && performance.now() < remote.until) drawCue(remote.a, remote.p);
    else if (!moving && !aiming && cue.visible) { cue.visible = false; dots.visible = false; }
  });

  // ---- Playing: the camera over the table, point and click ----
  kit.use({ x: cx, z: cz + 1.15, r: 1.3, label: "Play pool", onUse: play });
  kit.use({ x: cx, z: cz - 1.15, r: 1.3, label: "Play pool", onUse: play });
  kit.use({ x: cx - 1.75, z: cz, r: 1.1, label: "Play pool", onUse: play });

  function play() {
    if (focus) return;
    const me = kit.me();
    // Look down over the long side nearest you, a bit above head height, so the whole table fits.
    const side = (window.hangout?.player?.z ?? cz + 1) < cz ? -1 : 1;
    focus = kit.focus({ x: cx, y: top + 2.25, z: cz + side * 1.75, look: [cx, top, cz + side * 0.1], fov: 50, onExit: leave });
    hud = document.createElement("div");
    hud.className = "pool-hud";
    hud.style.cssText = "position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:40;display:flex;gap:10px;align-items:center;" +
      "padding:10px 14px;border-radius:14px;background:rgba(29,21,16,.92);border:1px solid rgba(232,200,140,.18);color:#f6ead6;font:600 15px system-ui,sans-serif";
    hud.innerHTML = `<span data-tip>Point where the white should go. Further away = harder. Click to shoot.</span>` +
      `<button type="button" class="btn ghost" data-rack>Rack them</button>`;
    hud.querySelector("[data-rack]").addEventListener("click", () => {
      if (moving) return;
      seq++; rack();
      kit.net.send("pool.rack", { seq });
      kit.toast(`${me.name || "You"} racked them up.`);
    });
    document.body.appendChild(hud);
    showAim();
  }
  function showAim() {
    const tip = hud?.querySelector("[data-tip]");
    if (tip) tip.textContent = moving ? "Rolling…" : (matchMedia("(pointer: coarse)").matches
      ? "Tap where the white should go (further = harder), tap the same spot again to shoot."
      : "Point where the white should go. Further away = harder. Click to shoot.");
  }
  function leave() {
    if (focus) { const f = focus; focus = null; f.release(); }
    hud?.remove(); hud = null;
    aiming = null;
    if (!remote) { cue.visible = false; dots.visible = false; }
  }

  /** Aim from the white ball towards a point on the cloth (room coordinates). */
  function aimAt(px, pz) {
    const w = balls[0];
    const dx = px - (cx + w.x), dz = pz - (cz + w.z), d = Math.sqrt(dx * dx + dz * dz);
    if (d < 0.02) return null;
    return { a: Math.atan2(dz, dx), p: clamp((d - 0.06) / 0.9, 0.05, 1) };     // 1 m away = full power
  }
  kit.hover(sheet, hit => {
    if (!focus || moving || !hit) return;
    if (aiming?.touch) return;                         // phones keep the tapped aim until the second tap
    const a = aimAt(hit.point.x, hit.point.z);
    if (!a) return;
    aiming = a;
    drawCue(a.a, a.p);
    const now = performance.now();
    if (now - aimSent > 125) { aimSent = now; kit.net.send("pool.aim", { a: round(a.a), p: round(a.p), by: kit.me().name || "" }); }
  });
  kit.click(sheet, (hit, e) => {
    if (!focus) { play(); return; }                    // clicking the table from the room walks you into play
    if (moving || !hit) return;
    const a = aimAt(hit.point.x, hit.point.z);
    if (!a) return;
    const touch = e?.pointerType === "touch";
    if (touch && !(aiming?.touch && Math.abs(aiming.a - a.a) < 0.08 && Math.abs(aiming.p - a.p) < 0.08)) {
      aiming = { ...a, touch: true };                  // first tap: aim
      drawCue(a.a, a.p);
      return;
    }
    aiming = null;
    shoot(a.a, a.p);
  });

  /** Lay the cue behind the white ball pointing along angle a, pulled back by power p, with the dotted aim line. */
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0);
  const warm = new THREE.Color("#f3e2b8"), hot = new THREE.Color("#e8894a");
  function drawCue(a, p) {
    const w = balls[0];
    cue.visible = true;
    cue.position.set(cx + w.x - Math.cos(a) * p * 0.18, Y + 0.012, cz + w.z - Math.sin(a) * p * 0.18);
    cue.rotation.set(0, -a, -0.06);                    // a slight tilt, butt raised, like a real cue
    const n = Math.round(6 + p * 18);
    q.setFromAxisAngle(up, 0);
    for (let i = 0; i < 24; i++) {
      const t = (i + 1) * 0.045;
      v3.set(cx + w.x + Math.cos(a) * (R + t), Y - R + 0.004, cz + w.z + Math.sin(a) * (R + t));
      dots.setMatrixAt(i, m4.compose(v3, q, i < n ? one : zero));   // unused dots shrink to nothing
    }
    dots.instanceMatrix.needsUpdate = true;
    dotMat.color.copy(warm).lerp(hot, p);
    dots.visible = true;
  }

  // ---- The chalkboard: this rack's score ----
  function drawBoard() {
    if (!board) return;
    board.redraw();
  }
  /** Draw the board (lounge.js hands this to frame() as its draw function). */
  poolBoard.draw = (ctx, w, h) => {
    ctx.fillStyle = "#1e2a22"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,.04)"; for (let i = 0; i < 40; i++) ctx.fillRect((i * 97) % w, (i * 53) % h, 30, 2);
    ctx.fillStyle = "#e8e4d8"; ctx.textAlign = "center"; ctx.font = "700 44px Rajdhani, sans-serif";
    ctx.fillText("THIS RACK", w / 2, 58);
    const rows = Object.entries(score).sort((a, b) => b[1] - a[1]).slice(0, 5);
    ctx.textAlign = "left"; ctx.font = "600 30px Rajdhani, sans-serif";
    if (!rows.length) {
      ["Press E at the table", "to play. Anyone can", "take the next shot."].forEach((t, i) => ctx.fillText(t, 26, 120 + i * 40));
    } else rows.forEach(([name, n], i) => {
      ctx.fillText(name.length > 12 ? name.slice(0, 11) + "…" : name, 26, 118 + i * 44);
      // tally marks, the way you'd chalk it
      ctx.strokeStyle = "#e8e4d8"; ctx.lineWidth = 3;
      for (let k = 0; k < Math.min(n, 15); k++) {
        const gx = 215 + Math.floor(k / 5) * 46 + (k % 5) * 8, gy = 96 + i * 44;
        ctx.beginPath();
        if (k % 5 === 4) { ctx.moveTo(gx - 34, gy + 24); ctx.lineTo(gx + 2, gy + 2); } else { ctx.moveTo(gx, gy); ctx.lineTo(gx, gy + 26); }
        ctx.stroke();
      }
    });
    const left = balls.filter(b => b.on && b.n !== 0).length;
    ctx.fillStyle = "#b9c4b2"; ctx.font = "500 24px Rajdhani, sans-serif";
    ctx.fillText(`${left} ball${left === 1 ? "" : "s"} left${lastBy ? " · last shot " + (lastBy.length > 10 ? lastBy.slice(0, 9) + "…" : lastBy) : ""}`, 26, h - 26);
  };
  drawBoard();
}

/** The chalkboard's draw function, filled in once the table exists (frame() needs it before poolTable runs). */
export function poolBoard(ctx, w, h) { if (poolBoard.draw) poolBoard.draw(ctx, w, h); else { ctx.fillStyle = "#1e2a22"; ctx.fillRect(0, 0, w, h); } }

/** A ball's material: solids are one colour, stripes (9-15) get a white ball with a coloured band, all with a number spot. */
const ballMats = new Map();
function ballMaterial(kit, n) {
  if (ballMats.has(n)) return ballMats.get(n);
  const { THREE } = kit;
  const c = document.createElement("canvas");
  c.width = 128; c.height = 64;
  const g = c.getContext("2d");
  const col = COLS[n > 8 ? n - 8 : n];
  if (n > 8) { g.fillStyle = "#f2ead8"; g.fillRect(0, 0, 128, 64); g.fillStyle = col; g.fillRect(0, 18, 128, 28); }
  else { g.fillStyle = col; g.fillRect(0, 0, 128, 64); }
  if (n > 0) {                                        // the number in a small cream circle, front and back
    for (const x of [32, 96]) {
      g.fillStyle = "#f2ead8"; g.beginPath(); g.arc(x, 32, 9, 0, 7); g.fill();
      g.fillStyle = "#1a1410"; g.font = "700 11px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(String(n), x, 33);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Matte-ish (the Hangout's no-gloss rule): a soft sheen, nothing mirror-like.
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0 });
  ballMats.set(n, m);
  return m;
}

const round = v => Math.round(v * 10000) / 10000;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** A score object from someone else's message, kept small and plain. */
function cleanScore(s) {
  const out = {};
  if (s && typeof s === "object") for (const [k, v] of Object.entries(s).slice(0, 16)) if (typeof v === "number") out[String(k).slice(0, 32)] = Math.max(0, Math.min(15, v | 0));
  return out;
}
