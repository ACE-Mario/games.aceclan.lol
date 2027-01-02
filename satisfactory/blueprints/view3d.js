// 3D preview of one blueprint, drawn by the shared factory renderer (../3d/factory3d.js: ACE's own models,
// belts that curve and move) on a plain ground, with an orbit camera on top: drag = turn, right-drag / shift-drag =
// move, wheel / pinch = zoom, click = what's that. Unreal cm -> three metres as (x, z, y), rotation.y = -yaw.
import { createFactoryView } from "../3d/factory3d.js";
import { lookOf } from "../3d/paint.js";

// Named camera angles for pictures (the headless render, tools/satisfactory/render_blueprint.js and the Organiser's
// --render): yaw/pitch in radians round the build's middle. "front" looks along the blueprint's +Y (the Unreal Y axis,
// so a building whose door faces -Y is seen head on), "top" looks straight down, "low" is eye height from a corner.
export const VIEWS = {
  iso: { yaw: -0.8, pitch: 0.75 }, iso2: { yaw: 2.35, pitch: 0.6 }, iso3: { yaw: 0.8, pitch: 0.5 }, iso4: { yaw: -2.35, pitch: 0.5 },
  front: { yaw: -Math.PI / 2, pitch: 0.22 }, back: { yaw: Math.PI / 2, pitch: 0.22 }, left: { yaw: Math.PI, pitch: 0.22 }, right: { yaw: 0, pitch: 0.22 },
  top: { top: true }, low: { yaw: -0.8, pitch: 0.06 },
};

// models (optional): { get(cls) -> [{ geo, mat }] | null }, real per-class meshes (the Blueprint Organiser app reads them
// from the person's own game install on their PC; the website never passes any)
// keepFrame: keep the last frame for pictures taken between frames (headless renders). slots: the world's colour
// slots for "Slot0".."Slot17" paint (paint.js slotsFromSave), else the game's defaults.
export function createViewer(host, { onPick, models, keepFrame, slots } = {}) {
  const fv = createFactoryView(host, { ground: "plain", assets: new URL("../", import.meta.url).href, models, keepFrame });
  const { THREE, camera } = fv;
  const el = fv.renderer.domElement;
  const view = { target: new THREE.Vector3(), dist: 80, yaw: -0.8, pitch: 0.75, top: false };
  const touches = new Map();
  let drag = null, moved = 0, pinch = 0, current = null, spinning = 0;
  // how far out the wheel can go: a few times the build's own size (set by fit()), so zooming out can't shrink a
  // small blueprint to a speck in the middle of an empty field
  let maxDist = 900, radius = 20;
  let box = null;                              // the build's box in three metres ({ lo, hi }), set by fit()
  const zoomTo = (d) => { view.dist = clamp(d, 4, maxDist); };

  function place() {
    const p = view.top ? Math.PI / 2 - 0.001 : view.pitch;
    camera.position.set(
      view.target.x + view.dist * Math.cos(p) * Math.cos(view.yaw),
      view.target.y + view.dist * Math.sin(p),
      view.target.z + view.dist * Math.cos(p) * Math.sin(view.yaw));
    camera.lookAt(view.target);
    fv.setFocus(view.target, radius);          // keep the sun's shadows on the build, not round the camera
  }
  // the page's panel changes size without a window resize, so tell the renderer
  const ro = new ResizeObserver(() => dispatchEvent(new Event("resize")));
  ro.observe(host);

  el.style.touchAction = "none";
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    if (spinning) { cancelAnimationFrame(spinning); spinning = 0; el.dispatchEvent(new Event("spinstop")); }
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    drag = { pan: e.button === 2 || e.shiftKey || touches.size === 2 };
    moved = 0;
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const prev = touches.get(e.pointerId) || [e.clientX, e.clientY];
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) { zoomTo(view.dist * pinch / d); pinch = d; place(); }
      return;
    }
    const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
    moved += Math.abs(dx) + Math.abs(dy);
    if (drag.pan) {
      const s = view.dist / 600;
      const right = new THREE.Vector3(-Math.sin(view.yaw), 0, Math.cos(view.yaw));
      const fwd = new THREE.Vector3(Math.cos(view.yaw), 0, Math.sin(view.yaw));
      view.target.addScaledVector(right, -dx * s).addScaledVector(fwd, -dy * s);
    } else {
      view.yaw += dx * 0.008;
      view.pitch = clamp(view.pitch + dy * 0.006, 0.08, 1.5);
    }
    place();
  });
  const up = (e) => {
    touches.delete(e.pointerId);
    if (drag && moved < 5 && touches.size === 0) pick(e);
    if (!touches.size) drag = null;
    pinch = 0;
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("wheel", (e) => { e.preventDefault(); zoomTo(view.dist * Math.exp(e.deltaY * 0.0012)); place(); }, { passive: false });

  function pick(e) {
    const r = el.getBoundingClientRect();
    const hit = fv.pickAt(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1));
    fv.clearHighlight();
    if (!hit) { onPick && onPick(null); return; }
    if (hit.type === "building" && hit.it) { fv.highlight(hit.it, []); onPick && onPick(hit.it.b.block || null); return; }
    if (hit.entry) { onPick && onPick({ pts: true, cls: hit.type === "pipe" ? "Pipeline" : "ConveyorBelt", mk: hit.entry.data.tier, rate: hit.rate }); return; }
    onPick && onPick(null);
  }

  function world(a) {
    return {
      v: a.name,
      buildings: a.blocks.map((b) => {
        const o = { cls: "Build_" + b.cls + "_C", x: b.x, y: b.y, z: b.centre ? b.z - b.s[2] * 50 : b.z, pz: b.z, yaw: b.yaw, q: b.q, sc: b.sc, block: b,
          look: lookOf(b.paint, b.cls, slots) };
        // sizes for parts whose size is in their name (foundations, walls, ramps); machines use the renderer's own
        if (b.kind === "structure") Object.assign(o, { w: b.s[0] * 100, l: b.s[1] * 100, h: b.s[2] * 100 });
        return o;
      }),
      // analyze() lists every non-pipe spline as a belt: rails go to the rails list, hypertubes draw as pipes
      belts: a.belts.filter((l) => !/Lift|Railroad|Hypertube/.test(l.cls)).map((l, i) => ({ id: "b" + i, tier: l.mk || 1, pts: l.pts, look: l.paint ? lookOf(l.paint, l.cls, slots) : null })),
      rails: a.belts.filter((l) => /Railroad/.test(l.cls)).map((l, i) => ({ id: "r" + i, pts: l.pts })),
      lifts: a.belts.filter((l) => /Lift/.test(l.cls)).map((l, i) => ({ id: "l" + i, tier: l.mk || 1, x: l.pts[0][0], y: l.pts[0][1], z: l.pts[0][2], h: l.pts[1][2] - l.pts[0][2], yaw: 0 })),
      pipes: a.pipes.map((l, i) => ({ id: "p" + i, mk: l.mk || 1, pts: l.pts, look: l.paint ? lookOf(l.paint, l.cls, slots) : null }))
        .concat(a.belts.filter((l) => /Hypertube/.test(l.cls)).map((l, i) => ({ id: "h" + i, mk: 2, pts: l.pts }))),
    };
  }

  // frame the whole build: a sphere round every block (with its real size) and every belt/pipe point
  function fit(a) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const grow = (x, y, z) => { lo[0] = Math.min(lo[0], x); lo[1] = Math.min(lo[1], y); lo[2] = Math.min(lo[2], z); hi[0] = Math.max(hi[0], x); hi[1] = Math.max(hi[1], y); hi[2] = Math.max(hi[2], z); };
    ((a && a.blocks) || []).forEach((b) => {
      const r = Math.max(b.s[0], b.s[1]) * 50, z0 = b.centre ? b.z - b.s[2] * 50 : b.z;
      grow(b.x - r, b.y - r, z0); grow(b.x + r, b.y + r, z0 + b.s[2] * 100);
    });
    ((a && a.belts) || []).concat((a && a.pipes) || []).forEach((l) => l.pts.forEach((p) => grow(p[0], p[1], p[2])));
    if (!isFinite(lo[0])) {
      radius = ((a && a.designer && a.designer.metres) || 32) / 2; maxDist = Math.max(40, radius * 6);
      box = null; view.target.set(0, 0, 0); view.dist = radius * 3.2; place(); return;
    }
    box = { lo: [lo[0] / 100, lo[2] / 100, lo[1] / 100], hi: [hi[0] / 100, hi[2] / 100, hi[1] / 100] };
    view.target.set((lo[0] + hi[0]) / 200, Math.max(0, (lo[2] + hi[2]) / 200), (lo[1] + hi[1]) / 200);
    radius = Math.max(4, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 200);
    maxDist = clamp(radius * 6, 40, 900);
    const half = ((camera.fov || 60) * Math.PI) / 360;
    const aspect = camera.aspect || 1.5, hHalf = Math.atan(Math.tan(half) * aspect);
    view.dist = clamp((radius / Math.sin(Math.min(half, hHalf))) * 1.08, 8, 900);
    place();
  }

  // pictures only: fit() frames a sphere round the build, which leaves a lot of empty space from most angles. This
  // pulls the camera in as close as it can go while the box's 8 corners still sit inside about 90% of the picture.
  // It is a binary search on the distance (the fit from a sphere is the far end, which always fits), because
  // perspective makes the near corners grow quickly as the camera closes in. The build stays centred.
  function tighten() {
    if (!box) return;
    const c = new THREE.Vector3(), span = [0, 0, 0, 0];   // span = the corners' min x, max x, min y, max y on screen
    const fits = (d) => {
      view.dist = d; place(); camera.updateMatrixWorld();
      span[0] = span[2] = Infinity; span[1] = span[3] = -Infinity;
      for (let i = 0; i < 8; i++) {
        c.set(i & 1 ? box.hi[0] : box.lo[0], i & 2 ? box.hi[1] : box.lo[1], i & 4 ? box.hi[2] : box.lo[2]).project(camera);
        if (c.z > 1) return false;                                   // behind the camera
        span[0] = Math.min(span[0], c.x); span[1] = Math.max(span[1], c.x); span[2] = Math.min(span[2], c.y); span[3] = Math.max(span[3], c.y);
      }
      return span[0] >= -0.9 && span[1] <= 0.9 && span[2] >= -0.9 && span[3] <= 0.9;
    };
    const search = () => {
      let near = 4, far = view.dist;
      if (!fits(far)) { view.dist = far; place(); return; }
      for (let i = 0; i < 14; i++) { const mid = (near + far) / 2; if (fits(mid)) far = mid; else near = mid; }
      fits(far);                                                     // leave the camera (and span) at the answer
    };
    search();
    // the box's screen shape is lopsided from most angles, so slide the target sideways/up until it sits in the
    // middle, then search again (the far end is pushed back out first, so the search starts from a fit again)
    if (!isFinite(span[0])) return;
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * view.dist, halfW = halfH * camera.aspect;
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    view.target.addScaledVector(right, ((span[0] + span[1]) / 2) * halfW).addScaledVector(up, ((span[2] + span[3]) / 2) * halfH);
    view.dist *= 1.6; search();
  }

  // ---- designer frame: the Blueprint Designer's box (32/40/48 m cube by Mk), centred on the file's origin with the
  // designer floor at height 0, so you can see how much room is left and where the edges are
  let frameLines = null, frameOn = false, cutAt = null;
  function drawFrame(a) {
    if (frameLines) { fv.scene.remove(frameLines); frameLines.geometry.dispose(); frameLines.material.dispose(); frameLines = null; }
    if (!frameOn || !a || !a.designer) return;
    const d = a.designer, w = (d.x || 4) * 8, l = (d.y || 4) * 8, h = (d.z || 4) * 8;   // designer units are 8 m
    const geo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, l));
    frameLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xe0b354, transparent: true, opacity: 0.85 }));
    frameLines.position.set(0, h / 2, 0);
    fv.scene.add(frameLines);
  }
  // ---- floor cut: hide everything above a height (cm, file units) so stacked floors can be looked into.
  // Done with a clipping plane on the build's own materials (not the sky dome, which is a ShaderMaterial).
  function applyCut() {
    const planes = cutAt == null ? [] : [new THREE.Plane(new THREE.Vector3(0, -1, 0), cutAt / 100)];
    fv.renderer.localClippingEnabled = cutAt != null;
    fv.scene.traverse((o) => {
      if (!o.material || o === frameLines) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
        if (m.isShaderMaterial) return;
        m.clippingPlanes = planes; m.needsUpdate = true;
      });
    });
  }

  return {
    show(a) { current = a; fv.setWorld(world(a)); fv.fit(); fit(a); drawFrame(a); applyCut(); },
    // designer frame on/off
    setFrame(on) { frameOn = !!on; drawFrame(current); },
    // cut height in cm (file units, 0 = designer floor), or null for no cut
    setCut(cm) { cutAt = cm == null ? null : +cm; applyCut(); },
    setTop(on) { view.top = !!on; place(); },
    // slow turn on its own (the Blueprint Organiser app's Spin button); any drag stops it
    spin(on) {
      cancelAnimationFrame(spinning); spinning = 0;
      if (!on) return;
      let last = performance.now();
      const step = (t) => { view.yaw += (t - last) * 0.00025; last = t; place(); spinning = requestAnimationFrame(step); };
      spinning = requestAnimationFrame(step);
    },
    get spinning() { return !!spinning; },
    reset(a) { view.yaw = -0.8; view.pitch = 0.75; fit(a || current); },
    // move the camera in (f < 1) or out (f > 1) from where it is; card pictures use a closer framing than the preview
    zoomBy(f) { view.dist = clamp(view.dist * f, 4, 900); place(); },
    snapshot(type) { fv.renderOnce(); return type === "png" ? el.toDataURL("image/png") : el.toDataURL("image/jpeg", 0.85); },
    // the world's colour slots changed (a different save): takes effect on the next show()
    setSlots(s) { slots = s || null; },
    // point the camera from a named angle (VIEWS) or { yaw, pitch, zoom, top }, framing the whole build again
    setAngle(v) {
      v = typeof v === "string" ? VIEWS[v] || VIEWS.iso : v || VIEWS.iso;
      view.top = !!v.top; if (!v.top) { view.yaw = v.yaw; view.pitch = v.pitch; }
      fit(current); if (!v.loose) tighten(); if (v.zoom) view.dist = clamp(view.dist * v.zoom, 4, 900); place();
    },
    // pictures of the shown build from several angles: [{ view, data }] (data = PNG/JPEG data: URL)
    shots(views, type) {
      const out = [];
      for (const v of views && views.length ? views : ["iso", "top", "front", "iso2"]) { this.setAngle(v); out.push({ view: typeof v === "string" ? v : JSON.stringify(v), data: this.snapshot(type) }); }
      return out;
    },
    dispose() { ro.disconnect(); fv.dispose(); },
    // the renderer underneath (tests and the Organiser app's debug tools read its counters)
    get factory() { return fv; },
  };
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
