// Far-away terrain for the world viewer: a low-detail landscape that carries on past the draw distance, so you can
// see mountains, coasts and builds on the horizon instead of the world stopping in a hard edge (the same trick as
// BlueMap's low-res tiles and the Distant Horizons mod).
//
// It's made from the region overview maps the games server already draws for the Map (server/mcsave.py
// build_region_map: top block + height + water depth for every column). Each 512 x 512 region becomes one
// height-field mesh with a point every STEP blocks, coloured with the same block colours as everything else.
//
// The real chunks near you are drawn on top: the far mesh sits a hair lower and the shader throws away every bit of
// it inside the draw distance, so the two never fight. Only worlds on the games server have region maps; a world
// opened from your own computer has no far terrain.

import * as THREE from "../shared/vendor/three-ace.min.js";

export const STEP = 4;                     // blocks between points: 129 x 129 points per region
const N = 512 / STEP + 1;

/**
 * Turns a decoded region map into the small grid the mesh is made from.
 * cells: the 512 x 512 x 5-byte map cells, names: its block-name palette, colourOf(name) -> [r, g, b] of the top face.
 * Returns { y: Float32Array(N * N) (NaN = nothing saved there), rgb: Uint8Array(N * N * 3) }.
 */
export function lodFromMap(cells, names, colourOf) {
  const dv = new DataView(cells.buffer, cells.byteOffset, cells.byteLength);
  const y = new Float32Array(N * N).fill(NaN);
  const rgb = new Uint8Array(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = Math.min(511, i * STEP), z = Math.min(511, j * STEP);
    const o = (z * 512 + x) * 5, pid = dv.getUint16(o);
    if (!pid) continue;
    const h = dv.getInt16(o + 2), w = cells[o + 4];
    const name = names[pid] || "";
    let [r, g, b] = colourOf(name);
    let top = h + 1;
    if (w) {                                // water over the top block: draw the water's surface, tinted like the map
      const a = Math.min(0.85, 0.45 + w * 0.05);
      r = r * (1 - a) + 0x3f * a; g = g * (1 - a) + 0x76 * a; b = b * (1 - a) + 0xe4 * a;
      // h is the block under the water, or for deep water (the map stops counting at 12) the 12th water block down
      top = /water|bubble_column/.test(name) ? h + w : h + 1 + w;
    }
    const k = j * N + i;
    y[k] = top;
    rgb[k * 3] = r; rgb[k * 3 + 1] = g; rgb[k * 3 + 2] = b;
  }
  return { y, rgb };
}

/** One region's mesh from its grid. Light comes from the north-west, like the hill shading on the Map. */
function regionMesh(rx, rz, lod, material) {
  const pos = [], col = [], idx = [];
  const vid = new Int32Array(N * N).fill(-1);
  const at = (i, j) => lod.y[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, h = lod.y[k];
    if (Number.isNaN(h)) continue;
    // slope shading from the neighbours (missing ones count as flat)
    const hw = at(i - 1, j), he = at(i + 1, j), hn = at(i, j - 1), hs = at(i, j + 1);
    const dx = ((Number.isNaN(he) ? h : he) - (Number.isNaN(hw) ? h : hw)) / (2 * STEP);
    const dz = ((Number.isNaN(hs) ? h : hs) - (Number.isNaN(hn) ? h : hn)) / (2 * STEP);
    const shade = Math.max(0.62, Math.min(1.12, 0.92 - dx * 0.35 - dz * 0.35));
    vid[k] = pos.length / 3;
    pos.push(i * STEP, h - 0.35, j * STEP);
    col.push(Math.min(255, lod.rgb[k * 3] * shade) | 0, Math.min(255, lod.rgb[k * 3 + 1] * shade) | 0, Math.min(255, lod.rgb[k * 3 + 2] * shade) | 0);
  }
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a = vid[j * N + i], b = vid[j * N + i + 1], c = vid[(j + 1) * N + i + 1], d = vid[(j + 1) * N + i];
    if (a < 0 || b < 0 || c < 0 || d < 0) continue;      // an edge of the saved area: leave the gap
    idx.push(a, d, c, a, c, b);
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(col), 3, true));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, material);
  m.position.set(rx * 512, 0, rz * 512);
  m.updateMatrix();
  m.matrixAutoUpdate = false;
  m.renderOrder = -1;
  return m;
}

const VERT = `
  uniform float cutY;
  attribute vec3 color;
  varying vec3 vColor; varying vec3 vWorld; varying float vDepth; varying float vCut;
  void main() {
    vColor = color;
    vec4 w = modelMatrix * vec4(position, 1.0);
    // cut-away view: land above the cut is flattened onto it and drawn as sliced dark stone
    vCut = w.y > cutY ? 1.0 : 0.0;
    w.y = min(w.y, cutY);
    vWorld = w.xyz;
    vec4 mv = viewMatrix * w;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = `
  uniform float farLight, fogNear, fogFar, nearR, cutY; uniform vec2 centre; uniform vec3 fogColor;
  varying vec3 vColor; varying vec3 vWorld; varying float vDepth; varying float vCut;
  void main() {
    if (distance(vWorld.xz, centre) < nearR) discard;      // the real chunks are drawn here
    vec3 c = vCut > 0.5 ? vec3(0.13, 0.12, 0.14) : vColor * farLight;
    float f = smoothstep(fogNear, fogFar, vDepth);
    gl_FragColor = vec4(mix(c, fogColor, f), 1.0);
  }`;

/** Keeps far meshes around the camera: makes the ones that come into range, drops the ones that leave it. */
export class FarTerrain {
  /** shared: the viewer's uniforms (fogColor, fogNear, fogFar, cutY are shared with the chunk shader). */
  constructor(scene, shared) {
    this.scene = scene;
    this.uniforms = {
      farLight: { value: 1 }, nearR: { value: 0 }, centre: { value: new THREE.Vector2() },
      fogNear: shared.fogNear, fogFar: shared.fogFar, fogColor: shared.fogColor, cutY: shared.cutY,
    };
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG });
    this.meshes = new Map();               // "rx,rz" -> mesh (or null: that region has nothing to draw)
  }

  /** Removes every far mesh (new world or dimension). */
  clear() {
    for (const m of this.meshes.values()) if (m) { this.scene.remove(m); m.geometry.dispose(); }
    this.meshes.clear();
  }

  /**
   * Call a few times a second.
   *   x, z       camera position;  nearR: the radius the real chunks cover;  radius: how far to draw (0 = off)
   *   regions    [[rx, rz], ...] saved regions in this dimension
   *   lodOf(rx, rz) -> the region's grid, or null while its map isn't ready (and asks for it)
   * Returns how many regions in range are still waiting for their map.
   */
  update(x, z, cx, cz, nearR, radius, regions, lodOf) {
    this.uniforms.nearR.value = nearR;
    this.uniforms.centre.value.set(cx, cz);
    let waiting = 0, built = 0;
    const keep = new Set();
    if (radius > 0) {
      const near = regions.map(([rx, rz]) => [rx, rz, Math.hypot(rx * 512 + 256 - x, rz * 512 + 256 - z)])
        .filter(r => r[2] < radius + 362).sort((a, b) => a[2] - b[2]);
      for (const [rx, rz] of near) {
        const k = rx + "," + rz;
        keep.add(k);
        if (this.meshes.has(k)) continue;
        const lod = lodOf(rx, rz);
        if (!lod) { waiting++; continue; }
        if (built >= 2) continue;          // a couple per call keeps the frame rate steady
        const m = regionMesh(rx, rz, lod, this.material);
        if (m) this.scene.add(m);
        this.meshes.set(k, m);
        built++;
      }
    }
    for (const [k, m] of this.meshes) {
      if (keep.has(k)) continue;
      if (m) { this.scene.remove(m); m.geometry.dispose(); }
      this.meshes.delete(k);
    }
    return waiting;
  }
}
