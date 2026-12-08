// Big dice for the Walk-in Dungeon: thrown on the floor in front of whoever rolled, they bounce, settle and a number
// rises over each one, then the total floats over the lot for a few seconds. The numbers come from the games server's
// roll (the same "roll" log entries as Tabletop), so everybody sees the same result.

const R = 0.32;                                  // die "radius" in metres

function geoFor(THREE, sides) {
  if (sides === 4) return new THREE.TetrahedronGeometry(R * 1.25);
  if (sides === 6) return new THREE.BoxGeometry(R * 1.3, R * 1.3, R * 1.3);
  if (sides === 8) return new THREE.OctahedronGeometry(R * 1.1);
  if (sides === 12) return new THREE.DodecahedronGeometry(R * 1.05);
  if (sides === 10 || sides === 100) return new THREE.OctahedronGeometry(R * 1.05).scale(1, 1.25, 1);
  return new THREE.IcosahedronGeometry(R * 1.08);
}
function label(THREE, text, { color = "#fff8e6", size = 0.5, glow = "#000" } = {}) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d");
  g.font = "800 92px Rajdhani, system-ui, sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.lineWidth = 12; g.strokeStyle = glow; g.strokeText(text, 128, 68);
  g.fillStyle = color; g.fillText(text, 128, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  s.scale.set(size * 2, size, 1);
  s.renderOrder = 20;
  return s;
}
function banner(THREE, title, line, crit) {
  const c = document.createElement("canvas");
  c.width = 768; c.height = 220;
  const g = c.getContext("2d");
  g.fillStyle = crit === "hit" ? "rgba(40,90,30,.88)" : crit === "miss" ? "rgba(110,25,25,.88)" : "rgba(14,12,10,.86)";
  g.beginPath(); g.roundRect(6, 6, 756, 208, 28); g.fill();
  g.strokeStyle = crit === "hit" ? "#8ce99a" : crit === "miss" ? "#ff8787" : "#c8892c"; g.lineWidth = 6; g.stroke();
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#e9d5aa"; g.font = "600 44px Rajdhani, system-ui, sans-serif";
  g.fillText(title.length > 30 ? title.slice(0, 29) + "…" : title, 384, 62);
  g.fillStyle = "#fff"; g.font = "800 84px Rajdhani, system-ui, sans-serif";
  g.fillText(line.length > 20 ? line.slice(0, 19) + "…" : line, 384, 150);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  s.scale.set(3.5, 1.0, 1);
  s.renderOrder = 21;
  return s;
}

/** onHit(x, z, speed): a die hit the floor (for its clack). */
export function makeDice(THREE, root, onHit) {
  let live = [];
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), axis = new THREE.Vector3();
  /** Throw the dice of one roll log entry from (x, z) towards facing f. colour: the roller's colour. */
  function throwRoll(e, x, z, f, colour) {
    const list = [];
    for (const p of (e.roll && e.roll.parts) || []) {
      if (!p.d) continue;
      const m = /(\d+)d(\d+)/.exec(String(p.d).replace("%", "100"));
      const sides = m ? Number(m[2]) : 20;
      (p.r || []).forEach((r, i) => list.push({ sides, value: r, kept: !p.k || p.k.includes(i) }));
    }
    if (!list.length) return;
    while (live.length > 3) drop(live[0]);
    const g = new THREE.Group();
    root.add(g);
    const fx = Math.sin(f), fz = Math.cos(f);
    const dice = list.slice(0, 10).map((d, i) => {
      const mesh = new THREE.Mesh(geoFor(THREE, d.sides), new THREE.MeshStandardMaterial({ color: colour, roughness: 0.3, metalness: 0.15, flatShading: true,
        transparent: !d.kept, opacity: d.kept ? 1 : 0.45, emissive: colour, emissiveIntensity: 0.15 }));
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 10), new THREE.LineBasicMaterial({ color: "#fff3d6", transparent: true, opacity: 0.6 })));
      mesh.castShadow = true;
      mesh.position.set(x + fx * 1.2 + (Math.random() - 0.5) * 0.4, 1.3 + i * 0.1, z + fz * 1.2 + (Math.random() - 0.5) * 0.4);
      const sp = 4 + Math.random() * 1.5, side = (Math.random() - 0.5) * 0.9;
      const v = new THREE.Vector3((fx + -fz * side) * sp, 1.5 + Math.random(), (fz + fx * side) * sp);
      const w = new THREE.Vector3(Math.random() * 16 - 8, Math.random() * 16 - 8, Math.random() * 16 - 8);
      g.add(mesh);
      return { mesh, v, w, ...d, done: false, tag: null };
    });
    const total = `${e.roll.expr} = ${e.roll.total}`;
    const who = `${e.who || "Someone"}${e.text ? " · " + e.text : ""}${e.to === "dm" ? " (DM only)" : ""}`;
    live.push({ g, dice, t: 0, t0: performance.now(), banner: null, title: who, line: total, crit: e.roll.crit });
  }
  function drop(r) {
    root.remove(r.g);
    r.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
    live = live.filter(x => x !== r);
  }
  function step(dt) {
    for (const r of [...live]) {
      r.t = (performance.now() - r.t0) / 1000;            // real time: a slow frame rate doesn't hold the result back
      for (const d of r.dice) {
        if (d.done) continue;
        const n = Math.ceil(Math.min(dt, 0.5) / 0.03), h = Math.min(dt, 0.5) / n;   // slow frames still fly the whole way
        for (let i = 0; i < n; i++) {
        d.v.y -= 12 * h;
        d.mesh.position.addScaledVector(d.v, h);
        const ang = d.w.length();
        if (ang > 1e-3) { q.setFromAxisAngle(axis.copy(d.w).divideScalar(ang), ang * h); d.mesh.quaternion.premultiply(q); }
        if (d.mesh.position.y < R) {
          d.mesh.position.y = R;
          if (onHit && d.v.y < -0.9) onHit(d.mesh.position.x, d.mesh.position.z, Math.hypot(d.v.x, d.v.y, d.v.z));
          d.v.y = Math.abs(d.v.y) * 0.4;
          d.v.x *= 0.7; d.v.z *= 0.7; d.w.multiplyScalar(0.7);
        }
        }
        if (r.t > 1.4) {                          // settled: the number comes up over it
          d.done = true;
          d.mesh.position.y = Math.max(R, Math.min(d.mesh.position.y, R));
          d.tag = label(THREE, String(d.value), { color: d.kept ? "#fff8e6" : "#a8a29a" });
          d.tag.position.copy(d.mesh.position).add(up.clone().multiplyScalar(0.75));
          r.g.add(d.tag);
        }
      }
      if (r.t > 1.6 && !r.banner) {
        r.banner = banner(THREE, r.title, r.line, r.crit);
        const c = r.dice.reduce((a, d) => a.add(d.mesh.position), new THREE.Vector3()).divideScalar(r.dice.length);
        r.banner.position.set(c.x, 2.6, c.z);
        r.g.add(r.banner);
        if (r.crit === "hit") window.AceFX?.sound?.("win");
        else if (r.crit === "miss") window.AceFX?.sound?.("lose");
      }
      if (r.banner) r.banner.position.y = 2.6 + Math.min(0.4, (r.t - 1.6) * 0.5);
      if (r.t > 8) drop(r);
    }
  }
  return { throwRoll, step, clear: () => [...live].forEach(drop) };
}
