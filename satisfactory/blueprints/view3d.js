// 3D preview of one blueprint: every building as a block in its real spot, belts and pipes as tubes.
// Unreal is centimetres, Z up; three.js here is metres, Y up (x -> x, z -> y, y -> z). Renders only when something changes.
import * as THREE from "../../shared/vendor/three-ace.min.js";

const KIND_COLOR = { machine: 0xe0b354, extractor: 0xd98a4a, power: 0x8b7bff, pole: 0x8b7bff, storage: 0x4ea8ff,
  logistics: 0x45c58a, structure: 0x5b5c6b, other: 0x9a98aa };
const BELT_COLOR = [0, 0xc9c7d6, 0x8fd16a, 0x5aa9ff, 0xb48cff, 0xff8a5c, 0xff5c8a];

export function createViewer(host, { onPick } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x0e0f15);
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0e0f15, 400, 900);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 3000);
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x24242f, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(60, 120, 40);
  scene.add(sun);
  const world = new THREE.Group();
  scene.add(world);

  // camera orbit: drag = turn, right-drag / shift-drag = move, wheel / pinch = zoom
  const view = { target: new THREE.Vector3(), dist: 80, yaw: -0.8, pitch: 0.75, top: false };
  const pickables = [];
  let dirty = true;
  const touches = new Map();
  let drag = null, moved = 0, pinch = 0;

  function place() {
    const p = view.top ? Math.PI / 2 - 0.001 : view.pitch;
    camera.position.set(
      view.target.x + view.dist * Math.cos(p) * Math.cos(view.yaw),
      view.target.y + view.dist * Math.sin(p),
      view.target.z + view.dist * Math.cos(p) * Math.sin(view.yaw));
    camera.lookAt(view.target);
    dirty = true;
  }
  function resize() {
    const w = host.clientWidth || 300, h = host.clientHeight || 200;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + "px";
    renderer.domElement.style.height = h + "px";
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  const el = renderer.domElement;
  el.style.touchAction = "none";
  el.addEventListener("contextmenu", (e) => e.preventDefault());
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey || touches.size === 2 };
    moved = 0;
    if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const prev = touches.get(e.pointerId) || [e.clientX, e.clientY];
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) { view.dist = clamp(view.dist * pinch / d, 4, 900); pinch = d; place(); }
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
  el.addEventListener("wheel", (e) => { e.preventDefault(); view.dist = clamp(view.dist * Math.exp(e.deltaY * 0.0012), 4, 900); place(); }, { passive: false });

  const ray = new THREE.Raycaster();
  let picked = null;
  function pick(e) {
    const r = el.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(pickables, false)[0];
    if (picked) { picked.material.emissive.setHex(0x000000); picked = null; }
    if (hit) { picked = hit.object; picked.material.emissive.setHex(0x3a2c08); }
    dirty = true;
    onPick && onPick(hit ? hit.object.userData : null);
  }

  const mats = new Map();
  const mat = (hex, opts = {}) => {
    const k = hex + JSON.stringify(opts);
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, metalness: 0.05, ...opts }));
    return mats.get(k);
  };

  function clear() {
    pickables.length = 0;
    picked = null;
    world.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.userData && o.material.userData.own) o.material.dispose(); });
    world.clear();
  }

  function show(a) {
    clear();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const edges = new THREE.EdgesGeometry(box);
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 });
    // designer floor
    const metres = (a.designer && a.designer.metres) || 32;
    const grid = new THREE.GridHelper(metres, Math.max(1, Math.round(metres / 8)), 0x4a4a5c, 0x2a2a36);
    grid.position.y = 0.01;
    world.add(grid);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(metres, metres), new THREE.MeshBasicMaterial({ color: 0x15161e }));
    floor.rotation.x = -Math.PI / 2;
    world.add(floor);

    a.blocks.forEach((b) => {
      const [sx, sy, sz] = b.s;
      const own = b.kind === "structure" ? mat(KIND_COLOR.structure, { transparent: true, opacity: b.ramp ? 0.55 : 0.8 }).clone() : mat(KIND_COLOR[b.kind] || KIND_COLOR.other).clone();
      own.userData.own = true;
      const m = new THREE.Mesh(box, own);
      m.scale.set(sx, sz, sy);
      m.position.set(b.x / 100, b.z / 100 + (b.centre ? 0 : sz / 2), b.y / 100);
      m.rotation.y = -b.yaw * Math.PI / 180;
      m.userData = b;
      if (b.kind !== "structure") {
        const e = new THREE.LineSegments(edges, edgeMat);
        m.add(e);
      }
      world.add(m);
      pickables.push(m);
    });
    const tube = (l, radius, color) => {
      const pts = l.pts.map((p) => new THREE.Vector3(p[0] / 100, p[2] / 100 + radius + 0.3, p[1] / 100));
      if (pts.length < 2) return;
      const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 8), radius, 8, false), mat(color));
      m.userData = l;
      world.add(m);
      pickables.push(m);
    };
    a.belts.forEach((l) => tube(l, 0.45, BELT_COLOR[l.mk] || BELT_COLOR[1]));
    a.pipes.forEach((l) => tube(l, 0.6, 0xff9b3d));
    fit(a);
  }

  function fit(a) {
    const b = a && a.bounds;
    const metres = (a && a.designer && a.designer.metres) || 32;
    if (b) {
      view.target.set((b.min[0] + b.max[0]) / 200, Math.max(0, (b.min[2] + b.max[2]) / 200), (b.min[1] + b.max[1]) / 200);
      const span = Math.max((b.max[0] - b.min[0]) / 100, (b.max[1] - b.min[1]) / 100, (b.max[2] - b.min[2]) / 100, 16);
      view.dist = clamp(span * 1.6 + 12, 20, 600);
    } else { view.target.set(0, 0, 0); view.dist = metres * 1.6; }
    place();
  }

  let raf = 0;
  function loop() {
    raf = requestAnimationFrame(loop);
    if (!dirty) return;
    dirty = false;
    renderer.render(scene, camera);
  }
  resize();
  place();
  loop();

  return {
    show,
    setTop(on) { view.top = !!on; place(); },
    reset(a) { view.yaw = -0.8; view.pitch = 0.75; fit(a); },
    snapshot() { renderer.render(scene, camera); return renderer.domElement.toDataURL("image/jpeg", 0.85); },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); clear(); renderer.dispose(); el.remove(); },
  };
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
