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

// Glass the way the game draws it: clear, a little reflective, see-through from both sides (the game's glass
// material is translucent with about 40 % opacity and a white glass colour).
function glassLook(m) {
  const g = new THREE.MeshPhysicalMaterial({ color: 0xeef6fa, transparent: true, opacity: 0.38, roughness: 0.04, metalness: 0,
    envMapIntensity: 1.5, depthWrite: false, side: THREE.DoubleSide });
  g.name = m.name; return g;
}

// Paint the way the game does it: the part's own texture is MULTIPLIED by its paint colour. With the game's paint mask
// (AOMasks: green = primary paint, blue = secondary paint, red = ambient occlusion) primary and secondary go where the
// game puts them; without one the whole material takes the primary colour. Colours come per instance from
// factory3d.js (aPaintP / aPaintS; aPaintP.w = 0 leaves an instance unpainted). S.w packs the finish:
// metal (0..1, +0.01) + roughness * 1000.
function paintable(src, mask) {
  const m = src.clone();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 aPaintP; attribute vec4 aPaintS; varying vec4 vPaintP; varying vec4 vPaintS;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPaintP = aPaintP; vPaintS = aPaintS;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vPaintP; varying vec4 vPaintS;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        if (vPaintP.w > 0.5) {
          ${mask ? "vec4 pm = texture2D(aoMap, vAoMapUv); float mp = pm.g, ms = pm.b;" : "float mp = 1.0, ms = 0.0;"}
          vec3 tintC = mix(vec3(1.0), vPaintP.rgb, clamp(mp, 0.0, 1.0));
          tintC = mix(tintC, vPaintS.rgb, clamp(ms, 0.0, 1.0));
          diffuseColor.rgb *= tintC;
        }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        if (vPaintS.w > 0.0) { float fr = floor(vPaintS.w / 10.0) / 100.0; if (fr > 0.0) roughnessFactor = fr; }`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
        if (vPaintS.w > 0.0) metalnessFactor = max(0.0, mod(vPaintS.w, 10.0) - 0.01);`);
  };
  m.customProgramCacheKey = () => "acePaint" + (mask ? 1 : 0);
  return m;
}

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
        let paint = false, glass = false;
        const mats = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
          if (m.map) m.map.anisotropy = 8;
          const x = m.userData || {};                  // glTF extras written by Models/GlbWriter.cs
          if (x.aceGlass) { glass = true; return glassLook(m); }
          if (x.acePaint) { paint = true; return paintable(m, !!x.aceMask); }
          return m;
        });
        parts.push({ geo, mat: Array.isArray(o.material) ? mats : mats[0], paint, glass });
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
// the headless renderer (tools/satisfactory/render_blueprint.js) hands the model cache over this way
if (typeof window !== "undefined") window.aceSetModels = (m) => setModels(m);
