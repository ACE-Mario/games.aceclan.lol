// ACE Senseless props: the model for each level thing (doors, switches, keypads, dials, signs, lights, speakers,
// beams, crates...) and how it moves with its state. world.js calls buildThing for every thing in the level.
//
// A thing record: { t, grp, set(on, extra), tick(dt), solid?(), flash?(sym), setCell?(c, r), cells? }.
// Every mesh in grp gets the level's baked lighting unless mesh.userData.live is true (use that for parts that
// move a lot). Make materials with ctx.mat so the blind player's echo view still works.
import * as THREE from "../../shared/vendor/three-ace.min.js";

export function buildThing(t, ctx) {
  const { pal, blind, tex, mat, glow, sideMount, canvasPlane, along, root, addLight, metal, dark, CELL, WALL_H, SYMBOLS, drawSymbol, cellCentre } = ctx;
  const grp = new THREE.Group();
  grp.userData.thing = t.id;
  const rec = { t, grp, on: null, anim: 0, set: () => {}, tick: () => {} };
  const [cx, cz] = cellCentre(t.at[0], t.at[1]);
  if (t.type === "door") {
    const ax = along(t.at[0], t.at[1]);
    grp.position.set(cx, 0, cz);
    if (ax === "z") grp.rotation.y = Math.PI / 2;
    const slabM = mat({ ...tex.door, metalness: 0.5, roughness: 1 }, true);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(CELL - 0.06, WALL_H, 0.36), slabM);
    slab.position.y = WALL_H / 2;
    slab.userData.live = true;
    // hazard stripes and a status strip on both faces
    if (!blind) {
      const stripes = canvasPlane(1.6, 0.35, 256, (g, w, h) => {
        g.fillStyle = "#1a1a1a"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#e8b931";
        for (let x = -h; x < w + h; x += h) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h / 2, 0); g.lineTo(x + h, 0); g.lineTo(x + h / 2, h); g.fill(); }
      }, 0.15);
      for (const s of [1, -1]) { const p = stripes.clone(); p.position.set(0, -WALL_H / 2 + 0.35, s * 0.185); if (s < 0) p.rotation.y = Math.PI; slab.add(p); }
    }
    const strip = new THREE.Mesh(new THREE.BoxGeometry(CELL - 0.3, 0.06, 0.4), glow("#ff5a4f", 1.6));
    strip.position.y = WALL_H - 0.3; slab.add(strip);
    grp.add(slab);
    const frameM = mat({ color: pal.trim, metalness: 0.5, roughness: 0.5 });
    for (const x of [-CELL / 2 + 0.06, CELL / 2 - 0.06]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, WALL_H, 0.5), frameM); f.position.set(x, WALL_H / 2, 0); grp.add(f); }
    rec.open = 0;
    rec.set = on => {
      rec.on = on;
      if (!blind) strip.material.color.set(on ? "#3ddc84" : "#ff5a4f"), strip.material.emissive.set(on ? "#3ddc84" : "#ff5a4f");
    };
    rec.tick = dt => {
      const want = rec.on ? 1 : 0;
      rec.open += (want - rec.open) * Math.min(1, dt * 3.2);
      slab.position.y = WALL_H / 2 - rec.open * (WALL_H - 0.04);
      slab.visible = rec.open < 0.99;
    };
    rec.solid = () => rec.open < 0.6;
  } else if (t.type === "bridge") {
    const cells = t.cells && t.cells.length ? t.cells : [[t.at[0], t.at[1]]];
    const slabs = cells.map(([c, r]) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.18, CELL), mat({ ...tex.grate, metalness: 0.5, roughness: 1 }, true));
      s.position.set(c * CELL + 1, -0.09, r * CELL + 1);
    s.userData.live = true;
      root.add(s);
      return s;
    });
    rec.k = 0;
    rec.set = on => { rec.on = on; };
    rec.tick = dt => {
      rec.k += ((rec.on ? 1 : 0) - rec.k) * Math.min(1, dt * 4);
      for (const s of slabs) { s.scale.set(Math.max(0.001, rec.k), 1, 1); s.visible = rec.k > 0.02; }
    };
  } else if (t.type === "plate") {
    grp.position.set(cx, 0, cz);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.86, 0.06, 32), dark);
    base.position.y = 0.03; grp.add(base);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.06, 32), mat({ color: "#8a8f96", metalness: 0.6, roughness: 0.35 }));
    top.position.y = 0.08; grp.add(top);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.03, 8, 40), glow(pal.accent, 0.4));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.07; grp.add(ring);
    if (t.need > 1 && !blind) {
      const lab = canvasPlane(0.6, 0.3, 128, (g, w, h) => { g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.fillStyle = pal.accent; g.font = "700 60px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("×" + t.need, w / 2, h / 2); }, 0.8);
      lab.rotation.x = -Math.PI / 2; lab.position.y = 0.115; grp.add(lab);
    }
    rec.set = on => { rec.on = on; if (!blind) ring.material.emissiveIntensity = on ? 2.4 : 0.4; };
    rec.tick = () => { top.position.y = rec.on ? 0.05 : 0.08; };
  } else if (t.type === "button" || t.type === "lever" || t.type === "keypad" || t.type === "dial") {
    sideMount(t, grp);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(t.type === "keypad" ? 0.7 : 0.5, t.type === "keypad" ? 0.9 : 0.6, 0.08), dark);
    grp.add(panel);
    if (!t.at[2]) { grp.position.y = 0; panel.position.y = 1.2; }    // free-standing: on a post
    if (!t.at[2]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.2, 0.12), metal); post.position.y = 0.6; grp.add(post); }
    const py = panel.position.y;
    if (t.type === "button") {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 24), glow("#ff6b5a", 0.6));
      b.rotation.x = Math.PI / 2; b.position.set(0, py, 0.07); grp.add(b);
      rec.set = on => { rec.on = on; if (!blind) { const col = on ? "#3ddc84" : "#ff6b5a"; b.material.color.set(col); b.material.emissive.set(col); } };
      rec.tick = () => { b.position.z = rec.on ? 0.045 : 0.07; };
    } else if (t.type === "lever") {
      const pivot = new THREE.Group(); pivot.position.set(0, py, 0.06); grp.add(pivot);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.45, 12), metal); arm.position.y = 0.22; pivot.add(arm);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), glow("#e8b931", 0.4)); knob.position.y = 0.46; pivot.add(knob);
      rec.a = 0;
      rec.set = on => { rec.on = on; };
      rec.tick = dt => { rec.a += ((rec.on ? -0.7 : 0.7) - rec.a) * Math.min(1, dt * 8); pivot.rotation.x = rec.a; };
    } else if (t.type === "keypad") {
      const set = SYMBOLS[t.symbols || "shapes"];
      const cols = set.length > 6 ? 3 : 2, rows = Math.ceil(set.length / cols);
      const face = blind ? null : canvasPlane(0.6, 0.8, 256, () => {}, 0.6);
      const draw = (lit, entry) => face && face.userData.redraw((g, w, h) => {
        g.fillStyle = "#101418"; g.fillRect(0, 0, w, h);
        g.fillStyle = "#1b222a"; g.fillRect(8, 8, w - 16, 40);
        (entry || []).forEach((s, i) => drawSymbol(g, s, 30 + i * 34, 28, 26, "#bfe3ff"));
        set.forEach((s, i) => {
          const cx2 = (i % cols + 0.5) * (w / cols), cy2 = 60 + (Math.floor(i / cols) + 0.5) * ((h - 70) / rows);
          g.fillStyle = lit === s ? "#3a4d60" : "#222a33";
          g.fillRect(cx2 - 46, cy2 - 40, 92, 80);
          drawSymbol(g, s, cx2, cy2, 52, "#e6edf5");
          g.fillStyle = "#6b7785"; g.font = "600 16px Manrope, sans-serif"; g.fillText(String(i + 1), cx2 - 38, cy2 - 22);
        });
      });
      if (face) { face.position.set(0, py, 0.045); grp.add(face); draw(null, []); }
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), glow("#ff5a4f", 1.4));
      led.position.set(0.28, py + 0.4, 0.05); grp.add(led);
      rec.draw = draw;
      rec.set = (on, st) => {
        rec.on = on;
        if (!blind) { const col = on ? "#3ddc84" : "#ff5a4f"; led.material.color.set(col); led.material.emissive.set(col); }
        if (st && Array.isArray(st.entry)) draw(rec.lit, st.entry);
        rec.entry = st && st.entry;
      };
      rec.flash = sym => { rec.lit = sym; draw(sym, rec.entry); clearTimeout(rec.ft); rec.ft = setTimeout(() => { rec.lit = null; draw(null, rec.entry); }, 380); };
    } else if (t.type === "dial") {
      const n = t.positions || (SYMBOLS[t.symbols || "digits"] || []).length || 6;
      const set = SYMBOLS[t.symbols || "digits"];
      const face = blind ? null : canvasPlane(0.48, 0.48, 256, (g, w) => {
        g.fillStyle = "#14181d"; g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 2, 0, 7); g.fill();
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + i * Math.PI * 2 / n;
          const sym = n <= set.length ? set[i] : String(i);
          drawSymbol(g, sym, w / 2 + Math.cos(a) * w * 0.36, w / 2 + Math.sin(a) * w * 0.36, w * 0.13, "#e6edf5");
        }
      }, 0.5);
      if (face) { face.position.set(0, py, 0.045); grp.add(face); }
      const knob = new THREE.Group(); knob.position.set(0, py, 0.06); grp.add(knob);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 24), metal); hub.rotation.x = Math.PI / 2; knob.add(hub);
      const ptr = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.02), glow(pal.accent, 1.2)); ptr.position.y = 0.09; knob.add(ptr);
      rec.a = 0; rec.pos = 0; rec.n = n;
      rec.set = (on, st) => { rec.on = on; if (st && typeof st.pos === "number") rec.pos = st.pos; };
      rec.tick = dt => { const want = -rec.pos * Math.PI * 2 / n; let d = want - rec.a; d = Math.atan2(Math.sin(d), Math.cos(d)); rec.a += d * Math.min(1, dt * 12); knob.rotation.z = rec.a; };
    }
  } else if (t.type === "sign") {
    sideMount(t, grp, 0.02);
    const code = Array.isArray(t.show) ? t.show : [];
    const w = Math.max(1.1, Math.min(1.9, 0.5 + code.length * 0.38)), h = code.length ? 0.95 : 0.6;
    const p = canvasPlane(w, h, 512, (g, cw, chh) => {
      g.fillStyle = "#efe7d6"; g.fillRect(0, 0, cw, chh);
      g.strokeStyle = "#2a2420"; g.lineWidth = 10; g.strokeRect(5, 5, cw - 10, chh - 10);
      g.fillStyle = "#2a2420";
      g.font = `700 ${code.length ? 70 : 96}px Rajdhani, Manrope, sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(String(t.text || "").toUpperCase().slice(0, 28), cw / 2, code.length ? chh * 0.26 : chh / 2, cw - 30);
      const s = Math.min(110, (cw - 40) / Math.max(1, code.length));
      code.forEach((sym, i) => drawSymbol(g, sym, cw / 2 + (i - (code.length - 1) / 2) * s, chh * 0.66, s * 0.8, "#2a2420"));
      if (t.icon) { g.font = "64px serif"; g.fillText(String(t.icon).slice(0, 2), 50, chh / 2); }
    }, 0.35);
    grp.add(p);
    if (!t.at[2]) { grp.position.y = 1.5; }
  } else if (t.type === "light") {
    sideMount(t, grp, 0.06);
    if (!t.at[2]) grp.position.y = 2.6;
    const col = t.color || pal.accent;
    const bulbM = glow(col, 0.1);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 20, 14), bulbM); grp.add(bulb);
    const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 10, 1, true), mat({ color: "#2b3138", wireframe: true })); grp.add(cage);
    const L = addLight(col, 0, 7); grp.add(L);
    rec.set = on => { rec.on = on; bulbM.emissiveIntensity = on ? 3.2 : 0.08; L.intensity = on ? 6 : 0; };
  } else if (t.type === "speaker") {
    grp.position.set(cx, 0, cz);
    if (t.at[2]) sideMount(t, grp, 0.2);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.4), dark); box.position.y = t.at[2] ? 0 : 0.35; grp.add(box);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.06, 0.08, 20), metal); cone.rotation.x = Math.PI / 2; cone.position.set(0, box.position.y + 0.08, 0.21); grp.add(cone);
    rec.cone = cone;
    rec.set = on => { rec.on = on; };
    rec.kick = 0;
    rec.tick = dt => { rec.kick = Math.max(0, rec.kick - dt * 4); cone.position.z = 0.21 + Math.sin(performance.now() / 30) * 0.012 * rec.kick; };
  } else if (t.type === "beam") {
    grp.position.set(cx, 0, cz);
    if (t.side === "ew") grp.rotation.y = Math.PI / 2;
    const lines = [];
    for (const y of [0.3, 0.75, 1.2, 1.65]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.025, 0.025), glow("#ff2d2d", 3));
      l.position.y = y; grp.add(l); lines.push(l);
    }
    for (const x of [-CELL / 2 + 0.05, CELL / 2 - 0.05]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.8, 0.1), dark); e.position.set(x, 0.9, 0); grp.add(e); }
    rec.set = on => { rec.on = on; lines.forEach(l => { l.visible = on; }); };
    rec.tick = () => { if (rec.on && !blind) lines.forEach((l, i) => { l.material.emissiveIntensity = 2.4 + Math.sin(performance.now() / 70 + i) * 0.8; }); };
  } else if (t.type === "dark") {
    const cells = t.cells && t.cells.length ? t.cells : [[t.at[0], t.at[1]]];
    rec.cells = new Set(cells.map(([c, r]) => c + "," + r));
    rec.set = on => { rec.on = on; };
  } else if (t.type === "crate") {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), mat({ ...tex.crate, roughness: 0.85 }));
    box.userData.live = true;
    box.position.y = 0.8; grp.add(box);
    grp.position.set(cx, 0, cz);
    rec.want = [cx, cz];
    rec.setCell = (c, r) => { rec.want = cellCentre(c, r); rec.cell = [c, r]; };
    rec.cell = [t.at[0], t.at[1]];
    rec.tick = dt => { grp.position.x += (rec.want[0] - grp.position.x) * Math.min(1, dt * 8); grp.position.z += (rec.want[1] - grp.position.z) * Math.min(1, dt * 8); };
  }
  return rec;
}
