// ACE Dice in 3D: the felt tray on the table with the five dice thrown across it (each lands on the server's number),
// held dice pushed down to the HOLD row along the front, and everyone at the table standing behind the tray as a blocky
// person: whoever's turn it is steps up, and the whole table cheers an ACE. Tap a die to hold it (the 2D page's own
// hold buttons do the work). Reads the same state dice.js renders.
export function create(T) {
  const { THREE, K, scene, bmat, mat } = T;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const FW = 10.4, FD = 5.6, FY = 0.2;                 // felt size and height
  const DS = 0.92;

  // ---- the tray ----
  const tray = new THREE.Group();
  scene.add(tray);
  const felt = T.canvasTex(1024, 552, (g, W, H) => {
    const r = g.createRadialGradient(W / 2, H * 0.35, 20, W / 2, H / 2, W * 0.6);
    r.addColorStop(0, "#a3283a"); r.addColorStop(1, "#6e1424");
    g.fillStyle = r; g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(240,200,120,.35)"; g.setLineDash([14, 12]); g.lineWidth = 4;
    g.strokeRect(26, 26, W - 52, H - 52);
    g.setLineDash([]);
    g.strokeStyle = "rgba(240,200,120,.5)"; g.lineWidth = 3;
    const hy = H * (0.5 + 1.0 / FD);
    g.beginPath(); g.moveTo(40, hy); g.lineTo(W - 40, hy); g.stroke();
    g.fillStyle = "rgba(240,200,120,.55)"; g.font = "700 30px Rajdhani, Arial, sans-serif"; g.textAlign = "center";
    g.fillText("H O L D", W / 2, H - 40);
    g.fillStyle = "rgba(0,0,0,.14)"; g.font = "700 220px Rajdhani, Arial, sans-serif"; g.textBaseline = "middle";
    g.fillText("ACE", W / 2, H * 0.36);
  });
  {
    const bed = K.rbox(FW, 0.2, FD, 0.04, 2, 0.5).translate(0, FY - 0.1, 0);
    const p = bed.attributes.position, uv = bed.attributes.uv;
    for (let k = 0; k < p.count; k++) uv.setXY(k, p.getX(k) / FW + 0.5, 0.5 - p.getZ(k) / FD);
    tray.add(T.still(new THREE.Mesh(bed, bmat("#ffffff", { map: felt, roughness: 0.95 }))));
    const rim = [];
    const RW = 0.42, RH = 0.55;
    rim.push([K.rbox(FW + RW * 2, RH, RW, 0.12, 3, 0.5), K.T(0, RH / 2, -FD / 2 - RW / 2)]);
    rim.push([K.rbox(FW + RW * 2, RH, RW, 0.12, 3, 0.5), K.T(0, RH / 2, FD / 2 + RW / 2)]);
    rim.push([K.rbox(RW, RH, FD, 0.12, 3, 0.5), K.T(-FW / 2 - RW / 2, RH / 2, 0)]);
    rim.push([K.rbox(RW, RH, FD, 0.12, 3, 0.5), K.T(FW / 2 + RW / 2, RH / 2, 0)]);
    tray.add(T.still(new THREE.Mesh(K.merge(rim), bmat("#c08a3a", { roughness: 0.55, metalness: 0.25 }))));
    T.occluder([-FW / 2 - RW, 0, -FD / 2 - RW], [-FW / 2, RH, FD / 2 + RW]);
    T.occluder([FW / 2, 0, -FD / 2 - RW], [FW / 2 + RW, RH, FD / 2 + RW]);
    T.occluder([-FW / 2, 0, -FD / 2 - RW], [FW / 2, RH, -FD / 2]);
    T.occluder([-FW / 2, 0, FD / 2], [FW / 2, RH, FD / 2 + RW]);
    T.occluder([-FW / 2, 0, -FD / 2], [FW / 2, FY - 0.02, FD / 2]);
  }
  const HOLD_Z = 1.75;
  const heldPlates = [0, 1, 2, 3, 4].map(i => {
    const m = new THREE.Mesh(K.rbox(1.16, 0.03, 1.16, 0.06, 2, 1), mat("#b8913f", { roughness: 0.7 }));
    m.position.set(-3.6 + i * 1.8, FY, HOLD_Z);
    m.visible = false;
    scene.add(m);
    return m;
  });

  // ---- dice ----
  const dice = [0, 1, 2, 3, 4].map(i => {
    const d = new T.Die({ size: DS });
    scene.add(d.group);
    d.group.userData.pick = () => { const b = document.querySelectorAll("#dice .ad-slot")[i]; if (b && !b.disabled) b.click(); };
    d.group.userData.can = () => { const b = document.querySelectorAll("#dice .ad-slot")[i]; return !!b && !b.disabled; };
    T.pickables.push(d.group);
    d.set(i + 1, 0, V(-3.6 + i * 1.8, FY, -0.6));
    return d;
  });
  // where a free die rests after roll n (the same on every screen: seeded by the roll number)
  function freeSpot(i, n) {
    let s = (n * 7919 + i * 104729) >>> 0;
    const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    return { p: V(-3.6 + i * 1.8 + (r() - 0.5) * 0.45, FY, -0.7 + (r() - 0.5) * 1.3), yaw: (r() - 0.5) * 1.6 };
  }
  const holdSpot = i => V(-3.6 + i * 1.8, FY, HOLD_Z);

  // ---- the people at the table ----
  let people = [], cheerAt = 0, lastTurn = -1;
  function ensurePeople(s) {
    const names = s.seats.map(x => x.name).join("|");
    if (people.names === names) return;
    people.forEach(t => { scene.remove(t.group); t.dispose(); });
    const n = s.seats.length, gap = Math.min(1.7, 10.5 / Math.max(1, n));
    people = s.seats.map((x, i) => {
      const t = new T.Token({ name: x.name, seat: i, scale: 1.0 });
      t.home = V((i - (n - 1) / 2) * gap, 0, -FD / 2 - 1.25);
      t.place(t.home, 0);
      t.tag.visible = true;
      scene.add(t.group);
      return t;
    });
    people.names = names;
  }

  let lastRollN = null, rollN = 0, heldNow = [false, false, false, false, false], dicePresent = false, S = null, cheered = -1;
  function heldFlags() {
    const slots = document.querySelectorAll("#dice .ad-slot");
    return [0, 1, 2, 3, 4].map(i => !!(slots[i] && slots[i].classList.contains("held")));
  }
  function place(i, animate) {
    const d = dice[i];
    const h = heldNow[i] && dicePresent;
    const spot = h ? { p: holdSpot(i), yaw: 0 } : freeSpot(i, rollN);
    heldPlates[i].visible = h;
    if (d.busy && !d.anim.slide) return;
    if (d.group.position.distanceToSquared(spot.p) < 1e-4) return;
    if (animate) d.slide(spot.p, 0.35); else d.set(d.value, spot.yaw, spot.p);
  }

  function update(s, api) {
    S = s;
    ensurePeople(s);
    dicePresent = !!(s.dice && s.dice.length);
    if (s.started && lastRollN !== null && s.rollN !== lastRollN && dicePresent) {
      rollN = s.rollN;
      const rolled = s.rolled || [];
      rolled.forEach((i, k) => {
        const spot = freeSpot(i, rollN);
        dice[i].roll(s.dice[i], V(3.6 + k * 0.3, FY + 1.6, FD / 2 + 0.4), spot.p, { dur: 1.05, delay: k * 0.05, height: 1.2, yaw: spot.yaw });
      });
      const t = people[s.turn];
      if (t) t.av.play("point");
      if (new Set(s.dice).size === 1 && s.dice.length === 5) cheerAt = performance.now() + 1100;
      T.wake(2.5);
    } else if (!dice.some(d => d.busy && !d.anim.slide)) {
      if (dicePresent) s.dice.forEach((v, i) => { if (dice[i].value !== v) { const sp = freeSpot(i, rollN); dice[i].set(v, sp.yaw, heldNow[i] ? holdSpot(i) : sp.p); } });
    }
    if (lastRollN === null && s.started) rollN = s.rollN || 0;
    lastRollN = s.started ? s.rollN : null;
    if (!s.started) lastRollN = 0;
    heldNow = dicePresent ? heldFlags() : [false, false, false, false, false];
    for (let i = 0; i < 5; i++) place(i, true);

    // whoever's turn it is steps up to the tray
    if (s.turn !== lastTurn) {
      people.forEach((t, i) => t.to(i === s.turn && api.inGame ? t.home.clone().add(V(0, 0, 0.55)) : t.home, { kind: "walk", dur: 0.5 }));
      lastTurn = s.turn;
    }
    people.forEach((t, i) => t.setName(s.seats[i].name));
    T.cam.follow(api.inGame && people[s.turn] ? people[s.turn].group.position : null, 0.05, 1);
    const winners = s.over ? (s.winners || (s.winner != null ? [s.winner] : [])) : [];
    if (s.over && winners.length && cheered !== s.rollN) {
      cheered = s.rollN;
      setTimeout(() => winners.forEach(w => people[w] && people[w].av.play("cheer")), 600);
    }
  }

  T.cam.setHome({ box: [-5.7, -FD / 2 - 1.5, 5.7, FD / 2 + 0.5], theta: 0, phi: 0.86, fitH: 2.0 });
  T.cam.limits.phi = [0.2, 1.25];
  return {
    dice,
    update,
    tick(dt) {
      let busy = false;
      dice.forEach((d, i) => {
        const was = d.busy;
        if (d.update(dt)) busy = true;
        if (was && !d.busy) place(i, true);        // a hold that came in mid-throw: move it once it lands
      });
      for (const t of people) if (t.update(dt)) busy = true;
      // holds change on tap before the server answers: follow the page's own buttons
      if (dicePresent) {
        const h = heldFlags();
        for (let i = 0; i < 5; i++) if (h[i] !== heldNow[i]) { heldNow[i] = h[i]; place(i, true); busy = true; }
      }
      if (cheerAt && performance.now() > cheerAt) { cheerAt = 0; people.forEach(t => t.av.play("cheer")); }
      return busy;
    },
  };
}
