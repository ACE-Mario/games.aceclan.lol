// 3D preview of one blueprint, drawn by the shared factory renderer (../3d/factory3d.js: ACE's own models,
// belts that curve and move) on a plain ground, with an orbit camera on top: drag = turn, right-drag / shift-drag =
// move, wheel / pinch = zoom, click = what's that. Unreal cm -> three metres as (x, z, y), rotation.y = -yaw.
import { createFactoryView } from "../3d/factory3d.js";

// models (optional): { get(cls) -> [{ geo, mat }] | null }, real per-class meshes (the Blueprint Organiser app reads them
// from the person's own game install on their PC; the website never passes any)
export function createViewer(host, { onPick, models } = {}) {
  const fv = createFactoryView(host, { ground: "plain", assets: new URL("../", import.meta.url).href, models });
  const { THREE, camera } = fv;
  const el = fv.renderer.domElement;
  const view = { target: new THREE.Vector3(), dist: 80, yaw: -0.8, pitch: 0.75, top: false };
  const touches = new Map();
  let drag = null, moved = 0, pinch = 0, current = null, spinning = 0;
  // how far out the wheel can go: a few times the build's own size (set by fit()), so zooming out can't shrink a
  // small blueprint to a speck in the middle of an empty field
  let maxDist = 900, radius = 20;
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
        const o = { cls: "Build_" + b.cls + "_C", x: b.x, y: b.y, z: b.centre ? b.z - b.s[2] * 50 : b.z, pz: b.z, yaw: b.yaw, block: b };
        // sizes for parts whose size is in their name (foundations, walls, ramps); machines use the renderer's own
        if (b.kind === "structure") Object.assign(o, { w: b.s[0] * 100, l: b.s[1] * 100, h: b.s[2] * 100 });
        return o;
      }),
      // analyze() lists every non-pipe spline as a belt: rails go to the rails list, hypertubes draw as pipes
      belts: a.belts.filter((l) => !/Lift|Railroad|Hypertube/.test(l.cls)).map((l, i) => ({ id: "b" + i, tier: l.mk || 1, pts: l.pts })),
      rails: a.belts.filter((l) => /Railroad/.test(l.cls)).map((l, i) => ({ id: "r" + i, pts: l.pts })),
      lifts: a.belts.filter((l) => /Lift/.test(l.cls)).map((l, i) => ({ id: "l" + i, tier: l.mk || 1, x: l.pts[0][0], y: l.pts[0][1], z: l.pts[0][2], h: l.pts[1][2] - l.pts[0][2], yaw: 0 })),
      pipes: a.pipes.map((l, i) => ({ id: "p" + i, mk: l.mk || 1, pts: l.pts }))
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
      view.target.set(0, 0, 0); view.dist = radius * 3.2; place(); return;
    }
    view.target.set((lo[0] + hi[0]) / 200, Math.max(0, (lo[2] + hi[2]) / 200), (lo[1] + hi[1]) / 200);
    radius = Math.max(4, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 200);
    maxDist = clamp(radius * 6, 40, 900);
    const half = ((camera.fov || 60) * Math.PI) / 360;
    const aspect = camera.aspect || 1.5, hHalf = Math.atan(Math.tan(half) * aspect);
    view.dist = clamp((radius / Math.sin(Math.min(half, hHalf))) * 1.08, 8, 900);
    place();
  }

  return {
    show(a) { current = a; fv.setWorld(world(a)); fv.fit(); fit(a); },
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
    snapshot() { fv.renderOnce(); return el.toDataURL("image/jpeg", 0.85); },
    dispose() { ro.disconnect(); fv.dispose(); },
    // the renderer underneath (tests and the Organiser app's debug tools read its counters)
    get factory() { return fv; },
  };
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
