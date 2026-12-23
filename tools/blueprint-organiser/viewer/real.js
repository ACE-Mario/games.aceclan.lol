// Real game models for the Blueprint Organiser app only. The app reads them from the person's own Satisfactory
// install on their PC (Models/GameModels.cs) into a local cache and serves that folder at https://models.ace/.
// Nothing here is bundled, committed or put on the website.
import * as THREE from "./shared/vendor/three-ace.min.js";

let base = "", manifest = null, fix = new THREE.Matrix4();
const loaded = new Map(), loading = new Map();
const loader = new THREE.GLTFLoader();

// m = { base: "https://models.ace/<build>/", manifest: {...} } or null to turn them off
export function setModels(m) {
  base = (m && m.base) || ""; manifest = (m && m.manifest) || null;
  fix = new THREE.Matrix4(); if (manifest && Array.isArray(manifest.fix) && manifest.fix.length === 16) fix.fromArray(manifest.fix);
  loaded.clear(); loading.clear();
}
export const on = () => !!(base && manifest);
const entry = (cls) => manifest && manifest.classes && manifest.classes[cls];

// one model = its meshes flattened into the actor's own frame (metres, y up, pivot at 0)
function load(cls) {
  if (loading.has(cls)) return loading.get(cls);
  const e = entry(cls);
  const p = !e ? Promise.resolve(null) : new Promise((res) => {
    loader.load(base + encodeURIComponent(e.file), (g) => {
      const parts = []; g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        const geo = o.geometry.clone(); geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(fix, o.matrixWorld));
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) { if (m.map) m.map.anisotropy = 8; }
        parts.push({ geo, mat: o.material });
      });
      res(parts.length ? parts : null);
    }, undefined, () => res(null));
  });
  p.then((v) => loaded.set(cls, v)); loading.set(cls, p); return p;
}
// load every class a blueprint uses (at most ~8 s, then whatever is ready)
export async function need(classes) {
  if (!on()) return;
  const all = Promise.all([...new Set(classes)].map(load));
  await Promise.race([all, new Promise((r) => setTimeout(r, 8000))]);
}
export const models = { get: (cls) => (on() && loaded.get(cls)) || null };
