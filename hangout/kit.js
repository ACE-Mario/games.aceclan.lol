// ACE Hangout room kit: everything a room module gets to build its space with.
// A room module (hangout/rooms/<id>.js) exports  { id, name, build(kit) }  and build() uses this kit.
// The full guide is hangout/ROOMS.md. Units are metres, the floor is y = 0, and "facing" is an angle in
// radians around the up axis: 0 faces +z (towards the camera at the start), Math.PI/2 faces +x.
import * as THREE from "../shared/vendor/three-ace.min.js";

import { MeshoptDecoder } from "../shared/vendor/three-extras.min.js";
import { makeDecor } from "./decor.js?v=20261224hq";
import { propKit } from "./propkit.js?v=20261223a";

const PK = propKit(THREE);
// A rounded box that the map export (tools/hangout_map_export.mjs) still sees as a plain box.
function roundBox(w, h, d, r) {
  const g = PK.rbox(w, h, d, r ?? Math.min(0.06, Math.min(w, h, d) * 0.04));
  g.userData.aceSrc = { type: "BoxGeometry", params: { width: w, height: h, depth: d } };
  return g;
}

const loader = new THREE.TextureLoader();
let gltfLoader = null;
const getLoader = () => { if (!gltfLoader) { gltfLoader = new THREE.GLTFLoader(); gltfLoader.setMeshoptDecoder(MeshoptDecoder); } return gltfLoader; };
const PROPS = new URL("assets/props/", import.meta.url).href;
const props = new Map();          // name -> Promise<gltf scene>, shared by every room

// Text and pictures on kit.canvas surfaces: the graphics card normally fades a texture to a smaller, softer copy as
// soon as it covers fewer pixels than it has, which turns small writing to mush (worst in a small window such as a
// Discord activity). These surfaces lean towards the sharp copy instead, and stepping up to one (kit.focus) uses the
// full-size one. One shared value, so switching it costs nothing.
export const canvasSharp = { value: -0.6 };
export const CANVAS_SHARP = { normal: -0.6, focused: -2 };
function sharpen(mat) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uCanvasSharp = canvasSharp;
    sh.fragmentShader = "uniform float uCanvasSharp;\n" + sh.fragmentShader.replace(
      "#include <map_fragment>",
      "#ifdef USE_MAP\n  vec4 sampledDiffuseColor = texture2D( map, vMapUv, uCanvasSharp );\n  diffuseColor *= sampledDiffuseColor;\n#endif");
  };
  mat.customProgramCacheKey = () => "ace-canvas-sharp";
  return mat;
}

export function makeKit(engine, area) {
  const root = new THREE.Group();
  root.name = "room:" + area.id;
  const mats = new Map();
  const R = {
    root, blocks: [], doors: [], uses: [], seats: [], spawns: [], frames: [], enters: [], leaves: [], camBlockers: [],
    listeners: new Map(), screens: [], lights: 0, lamps: [], liveLights: 0, bounds: null, clicks: [], hovers: [], states: [], doorways: [], colliders: [],
  };
  const mobile = engine.mobile;

  const place = (o, p = {}) => {
    o.position.set(p.x || 0, p.y || 0, p.z || 0);
    if (p.ry || p.facing) o.rotation.y = p.ry ?? p.facing;
    if (p.rx) o.rotation.x = p.rx;
    if (p.rz) o.rotation.z = p.rz;
    if (p.scale) typeof p.scale === "number" ? o.scale.setScalar(p.scale) : o.scale.set(...p.scale);
    return o;
  };
  const shadows = (o, p) => {
    o.traverse(m => {
      if (!m.isMesh) return;
      m.castShadow = p.shadow !== false && p.castShadow !== false;      // the graphics setting decides if shadows draw at all
      m.receiveShadow = p.receiveShadow !== false;
    });
  };

  const kit = {
    THREE, engine, area, root,
    mobile,
    /** The graphics setting when the room was built: "low", "medium" or "high". Skip pricey extras on "low". */
    quality: engine.quality || "medium",
    /** Add any three.js object to the room. Returns it. */
    add(o) { root.add(o); return o; },

    // ---- Materials --------------------------------------------------------------------------------------
    /** A flat-shaded standard material, shared for the same colour and options. */
    mat(color, opts = {}) {
      const key = color + JSON.stringify(opts);
      if (!mats.has(key)) {
        const { flat = true, ...rest } = opts;
        mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.02, flatShading: flat, ...rest }));
      }
      return mats.get(key);
    },
    /** Something that glows (neon tubes, screens, lamps). Not affected by lights; blooms a little via tone mapping. */
    glow(color, strength = 1) {
      const key = "glow" + color + strength;
      if (!mats.has(key)) { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), toneMapped: strength <= 1 }); m.userData.glow = true; mats.set(key, m); }
      return mats.get(key);
    },
    /** A picture from a URL as a texture (repeat: [x, y] tiles it). */
    texture(url, { repeat } = {}) {
      const t = loader.load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
      return t;
    },

    // ---- Shapes (all take x, y, z, ry and solid; y is the BOTTOM of the shape) ----------------------------
    /** A box. {w, h, d, color | material, x, y, z, ry, solid} */
    box(p) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(p.w || 1, p.h || 1, p.d || 1), p.material || kit.mat(p.color || "#888", p.matOpts));
      place(m, p);
      m.position.y = (p.y || 0) + (p.h || 1) / 2;
      shadows(m, p);
      root.add(m);
      if (p.solid) kit.block({ x: p.x, z: p.z, w: p.w || 1, d: p.d || 1, ry: p.ry, h: (p.y || 0) + (p.h || 1) });
      if (p.camera) R.camBlockers.push(m);
      return m;
    },
    /** A cylinder (or a cone with rTop 0). {r, rTop, h, sides, color | material, x, y, z, solid} */
    cyl(p) {
      const r = p.r ?? 0.5;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(p.rTop ?? r, r, p.h || 1, p.sides || 10), p.material || kit.mat(p.color || "#888", p.matOpts));
      place(m, p);
      m.position.y = (p.y || 0) + (p.h || 1) / 2;
      shadows(m, p);
      root.add(m);
      if (p.solid) kit.block({ x: p.x, z: p.z, w: r * 2, d: r * 2, h: (p.y || 0) + (p.h || 1) });
      return m;
    },
    /** A ball. {r, detail, color | material, x, y, z} (y is the centre here) */
    ball(p) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(p.r ?? 0.5, p.detail ?? 1), p.material || kit.mat(p.color || "#888", p.matOpts));
      place(m, p);
      shadows(m, p);
      root.add(m);
      return m;
    },
    /** A flat rectangle lying on the floor (rugs, markings). {w, d, color | material, x, z, y}
     *  Rugs stack in the order they're added: each one gets a slightly bigger depth offset than the one before, so a
     *  rug laid over another rug (or a runner that meets a doormat) never flickers through it, even at the same height. */
    rug(p) {
      const base = p.material || kit.mat(p.color || "#444", p.matOpts);
      const layer = Math.min(12, R.rugs = (R.rugs || 0) + 1);
      // kit.mat is shared by colour (and a caller may pass one material to several rugs): those get their own copy so
      // the offset stays on this rug; a material made just for this rug is used as it is.
      const mat = !p.material || base.polygonOffset ? base.clone() : base;
      Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -1 - layer * 0.15, polygonOffsetUnits: -2 - layer * 2 });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(p.w || 1, p.d || 1), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(p.x || 0, (p.y || 0) + 0.006, p.z || 0);
      if (p.ry) m.rotation.z = p.ry;
      m.receiveShadow = true;
      root.add(m);
      return m;
    },
    /** A model file (glTF / .glb). Resolves to the loaded scene once it's in the room.
     *  {x, y, z, ry, scale, solid: true (a block the size of the model's footprint)} */
    async gltf(url, p = {}) {
      const g = await getLoader().loadAsync(url);
      const o = g.scene;
      place(o, p);
      shadows(o, p);
      root.add(o);
      R.bakeLater?.(o);
      if (p.solid) kit.solid(o);
      return o;
    },

    /** A piece of furniture or decor from the Hangout's model library (Kenney Furniture Kit, CC0; the names are the files
     *  in hangout/assets/props/: loungeSofa, loungeSofaCorner, loungeChairRelax, tableCoffee, tableRound, lampRoundFloor,
     *  lampSquareTable, pottedPlant, plantSmall1, plantSmall2, bookcaseOpen, bookcaseClosedWide, books, speaker,
     *  televisionModern, radio, rugRound, rugRectangle). It appears as soon as it has loaded (they're tiny), so build()
     *  doesn't wait. {x, y, z, ry, scale (default 2.2: the kit is small), colors: { materialName: "#hex" } to restyle
     *  (sofas: carpet, wood; plants: plant, wood, woodDark; most things: metal, metalDark, wood, carpet ...), solid,
     *  block: {w, d, h} (a known footprint, so solid works before it loads)}. Returns the group it goes in. */
    prop(name, p = {}) {
      const g = new THREE.Group();
      place(g, { ...p, scale: undefined });
      g.scale.setScalar(p.scale ?? 2.2);
      root.add(g);
      if (p.block) kit.block({ x: p.x, z: p.z, ry: p.ry, ...p.block });
      if (!/^[A-Za-z0-9_-]+$/.test(name)) return g;
      if (!props.has(name)) props.set(name, getLoader().loadAsync(PROPS + name + ".glb").then(x => {
        // centre the model on its footprint, standing on the floor (the kit's models sit off to one side)
        const box = new THREE.Box3().setFromObject(x.scene), c = box.getCenter(new THREE.Vector3());
        const w = new THREE.Group();
        x.scene.position.set(-c.x, -box.min.y, -c.z);
        w.add(x.scene);
        return w;
      }));
      props.get(name).then(src => {
        const o = src.clone(true);
        if (p.colors) o.traverse(m => {
          if (!m.isMesh || !p.colors[m.material.name]) return;
          const k = "prop:" + m.material.name + p.colors[m.material.name];
          if (!mats.has(k)) { const c = m.material.clone(); c.color.set(p.colors[m.material.name]); mats.set(k, c); }
          m.material = mats.get(k);
        });
        shadows(o, p);
        g.add(o);
        if (R.dress) R.dress(g); else (R.props ||= []).push(g);       // look.js: palette + a soft shadow underneath
        engine.shadowsChanged?.();
        R.bakeLater?.(g);
        if (p.solid && !p.block) kit.solid(g);
      }).catch(e => console.warn("Hangout: prop", name, e));
      return g;
    },

    // ---- Rooms and walls ------------------------------------------------------------------------------------
    /** Floor, four walls (and ceiling) for a w x d room centred on 0,0, with collision. Returns the meshes.
     *  {w, d, h, floor, wall, ceiling (colour or false), trim (skirting colour), floorMaterial, wallMaterial,
     *  shine (0..1, how much the floor reflects on High graphics; default 0.22 for smooth floors, less for rough ones, 0 for none)} */
    room(p) {
      const w = p.w || 20, d = p.d || 20, h = p.h || 5, t = 0.4;
      R.height = h;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), p.floorMaterial || kit.mat(p.floor || "#3a3445", { flat: false, roughness: 0.85 }));
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      root.add(floor);
      const wm = p.wallMaterial || kit.mat(p.wall || "#2a2438", { flat: false, roughness: 0.9 });
      const walls = [[0, -d / 2 - t / 2, w + t * 2, t], [0, d / 2 + t / 2, w + t * 2, t], [-w / 2 - t / 2, 0, t, d], [w / 2 + t / 2, 0, t, d]].map(([x, z, ww, dd]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(ww, h, dd), wm);
        m.position.set(x, h / 2, z);
        m.receiveShadow = true;
        root.add(m);
        R.camBlockers.push(m);
        kit.block({ x, z, w: ww, d: dd, h });
        return m;
      });
      if (p.trim) {
        [[0, -d / 2 + 0.04, w, 0.08], [0, d / 2 - 0.04, w, 0.08], [-w / 2 + 0.04, 0, 0.08, d], [w / 2 - 0.04, 0, 0.08, d]].forEach(([x, z, ww, dd]) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.16, dd), kit.mat(p.trim));
          m.position.set(x, 0.08, z);
          root.add(m);
        });
      }
      let ceiling = null;
      if (p.ceiling !== false) {
        ceiling = new THREE.Mesh(new THREE.PlaneGeometry(w, d), kit.mat(p.ceiling || "#17131f", { flat: false, roughness: 1 }));
        ceiling.rotation.x = Math.PI / 2;
        ceiling.position.y = h;
        root.add(ceiling);
      }
      R.bounds = { w, d, h };
      R.shell = { floor, walls, ceiling, beams: p.beams !== false };  // look.js warms these (beams: false = the room has its own ceiling beams)
      const rough = floor.material.roughness ?? 0.85;               // carpets and rough floors barely reflect
      R.floor = { mesh: floor, w, d, shine: p.shine ?? (rough <= 0.6 ? 0.22 : rough <= 0.8 ? 0.1 : 0.04) };
      return { floor, walls, ceiling };
    },
    /** A square of floor nobody can walk through: {x, z, w, d, ry (only 0 or ±π/2 turn it)}. */
    block(p) {
      let w = p.w || 1, d = p.d || 1;
      if (p.ry && Math.abs(Math.sin(p.ry)) > 0.7) [w, d] = [d, w];
      const b = { x: p.x || 0, z: p.z || 0, hw: w / 2, hd: d / 2, h: p.h ?? 3 };
      R.blocks.push(b);
      return b;
    },
    /** Your own collision shape, for things boxes can't describe (a Minecraft build you walk around inside).
     *  c: { collide(x, z, y, stepUp, radius) -> [x, z], groundAt(x, z, y, margin) -> height or -Infinity,
     *       ceilingAt(x, z, y, radius) -> height or Infinity (optional), ray(from, dir, far) -> distance (optional, for the camera) } */
    collider(c) { R.colliders.push(c); return c; },
    /** The room's size ({ w, d, h }), set by kit.room. Rooms may raise h so the camera can go higher. */
    bounds() { return R.bounds; },
    /** Block the floor under an object (its bounding box), e.g. a loaded model. */
    solid(o) {
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(o);
      return kit.block({ x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2, w: box.max.x - box.min.x, d: box.max.z - box.min.z, h: box.max.y });
    },

    // ---- Chunky rounded shapes (the Senseless look, STYLE.md) -------------------------------------------------
    /** The raw modelling helpers (propkit.js): rbox, lathe, cyl, T, merge, boxUV, canvasTex. */
    pk: PK,
    /** A box with rounded edges and corners. {w, h, d, r (bevel, default 4% of the smallest side, max 6 cm), color |
     *  material, matOpts, x, y, z, rx, ry, rz, solid, camera}. y is the bottom. */
    rbox(p) {
      const w = p.w || 1, h = p.h || 1, d = p.d || 1;
      const m = new THREE.Mesh(roundBox(w, h, d, p.r), p.material || kit.mat(p.color || "#888", { flat: false, ...p.matOpts }));
      place(m, p);
      m.position.y = (p.y || 0) + h / 2;
      shadows(m, p);
      root.add(m);
      if (p.solid) kit.block({ x: p.x, z: p.z, w, d, ry: p.ry, h: (p.y || 0) + h });
      if (p.camera) R.camBlockers.push(m);
      return m;
    },
    /** One piece of furniture from parts, merged into one mesh per colour (few draw calls). {x, y, z, ry, scale, solid,
     *  block: {w, d, h}, parts: [{shape: "rbox" | "box" | "cyl" | "ball" | "lathe", w, h, d, r, rTop, sides, points,
     *  x, y, z, rx, ry, rz, color, matOpts, glow}]}: parts in the model's own space, y the bottom of each part (ball:
     *  the centre). Returns the group. */
    model(p) {
      const g = new THREE.Group();
      place(g, p);
      const bins = new Map();
      for (const q of p.parts || []) {
        let geo, cy = 0;
        const sh = q.shape || "rbox";
        if (sh === "box") { geo = new THREE.BoxGeometry(q.w || 1, q.h || 1, q.d || 1); cy = (q.h || 1) / 2; }
        else if (sh === "cyl") { const r = q.r ?? 0.5; geo = new THREE.CylinderGeometry(q.rTop ?? r, r, q.h || 1, q.sides || 20); cy = (q.h || 1) / 2; }
        else if (sh === "ball") geo = new THREE.SphereGeometry(q.r ?? 0.5, q.sides || 16, Math.max(8, (q.sides || 16) >> 1));
        else if (sh === "lathe") geo = PK.lathe(q.points || [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], q.sides || 24);
        else { geo = roundBox(q.w || 1, q.h || 1, q.d || 1, q.r); cy = (q.h || 1) / 2; }
        const key = q.glow ? "glow" + q.color + q.glow : (q.color || "#888") + JSON.stringify(q.matOpts || {});
        if (!bins.has(key)) bins.set(key, { parts: [], mat: q.glow ? kit.glow(q.color || "#fff", q.glow) : kit.mat(q.color || "#888", { flat: false, ...q.matOpts }) });
        bins.get(key).parts.push([geo, PK.T(q.x || 0, (q.y || 0) + cy, q.z || 0, q.rx || 0, q.ry || 0, q.rz || 0)]);
      }
      for (const { parts, mat } of bins.values()) g.add(new THREE.Mesh(PK.merge(parts), mat));
      shadows(g, p);
      root.add(g);
      if (p.block) kit.block({ x: p.x, z: p.z, ry: p.ry, ...p.block });
      else if (p.solid) kit.solid(g);
      return g;
    },
    /** A baked light: never a live light, so a room can have many. {x, y, z, color, intensity, distance, decay,
     *  cone: {target: [x, y, z], angle, penumbra} for a spot}. Same units as kit.light. */
    lamp(p) {
      const l = kit.light({ ...p, type: p.cone ? "spot" : "point", important: true, live: false,
        target: p.cone?.target, angle: p.cone?.angle, penumbra: p.cone?.penumbra });
      if (l) R.lamps.push(l);
      return l;
    },
    /** Don't bake this object (it moves or changes colour). Returns it. */
    moving(o) { if (o) o.userData.live = true; return o; },
    /** Bake the room's light again (after adding still meshes yourself once build() is over). */
    rebake() { R.rebake?.(); },
    // Dim (or brighten) every baked lamp in the room at once, 0..1+ (1 = as baked). Cheap: one shader number.
    bakeScale(k) { R.bakeK = k; R.setBakeScale?.(k); },

    // ---- Light -----------------------------------------------------------------------------------------------
    /** {type: "ambient" | "hemi" | "sun" | "point" | "spot", color, ground, intensity, x, y, z, distance, target: [x, y, z], shadow}
     *  Phones get fewer point lights: lights after the 4th are skipped on phones unless important: true. */
    light(p) {
      let l;
      const c = p.color || "#ffffff";
      if (p.type === "ambient") l = new THREE.AmbientLight(c, p.intensity ?? 0.4);
      else if (p.type === "hemi") l = new THREE.HemisphereLight(c, p.ground || "#222", p.intensity ?? 0.6);
      else if (p.type === "sun") l = new THREE.DirectionalLight(c, p.intensity ?? 1.2);
      else if (p.type === "spot") l = new THREE.SpotLight(c, p.intensity ?? 20, p.distance ?? 18, p.angle ?? 0.6, p.penumbra ?? 0.5, p.decay ?? 1.6);
      else {
        if (mobile && p.live && R.lights >= 4 && !p.important) return null;   // baked lights cost phones nothing
        R.lights++;
        l = new THREE.PointLight(c, p.intensity ?? 8, p.distance ?? 12, p.decay ?? 1.6);
      }
      if (p.important) l.userData.important = true;
      // Point and spot lights are baked into the room (bake.js) and switched off, unless they're live (they move,
      // blink or change). A few live lights per room at most.
      if (l.isPointLight || l.isSpotLight) {
        if (p.live) { l.userData.live = true; R.liveLights++; if (R.liveLights > 2) console.warn(`Hangout ${area.id}: more than 2 live lights (STYLE.md)`); }
        else l.userData.bake = true;
      }
      l.position.set(p.x || 0, p.y ?? 3, p.z || 0);
      if (l.target) {
        const [tx, ty, tz] = p.target || [p.x || 0, 0, p.z || 0];
        l.target.position.set(tx, ty, tz);
        root.add(l.target);
      }
      if (p.shadow && l.shadow) {                                     // drawn only when the graphics setting has shadows
        l.castShadow = true;
        l.shadow.mapSize.set(1024, 1024);
        l.shadow.bias = -0.0008;
        if (l.isDirectionalLight) {
          const s = p.shadowSize || 16;
          Object.assign(l.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.5, far: p.shadowFar || 60 });
          if (p.shadowMap) l.shadow.mapSize.set(p.shadowMap, p.shadowMap);
        }
      }
      root.add(l);
      return l;
    },
    /** Background colour and fog for this room. */
    sky(color, fog) {
      R.sky = { color, fog };
    },
    /** The room's music and ambience: "lounge" (lo-fi), "arcade" (chiptune), "trophies" (calm and grand), "casino"
     *  (swing), "chill" (soft pads, the default) or "off". */
    music(mood, now) { R.music = mood; if (now) engine.setMusic?.(mood); },
    /** Where the room's light probe looks round from (default the middle at head height), and how strongly the room's
     *  own light colours everything ({x, y, z, intensity}, intensity default 0.45). */
    probe(p) { R.probeAt = { x: p.x || 0, y: p.y ?? 1.7, z: p.z || 0 }; if (p.intensity != null) R.envIntensity = p.intensity; },

    // ---- Text, signs and screens ----------------------------------------------------------------------------
    /** A flat canvas you draw on: {w, h (metres), px (canvas width, default 512), draw(ctx, W, H, t), fps, glow, x, y, z, ry,
     *  transparent, live (what a live screen shows, e.g. {casino: "jackpot"}: copied into the map export)}. y is the CENTRE.
     *  fps > 0 redraws it that often while you're in the room; call .redraw() any time. */
    canvas(p) {
      const W = p.px || 512, H = Math.round(W * (p.h || 1) / (p.w || 1));
      const c = document.createElement("canvas");
      c.width = W; c.height = H;
      const ctx = c.getContext("2d");
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      // Screens nearly always sit a few mm in front of a board or frame: a small depth offset keeps them drawn on top
      // instead of flickering through it from far away or at an angle.
      const decal = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 };
      const m = new THREE.Mesh(new THREE.PlaneGeometry(p.w || 1, p.h || 1), sharpen(
        p.lit ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, transparent: !!p.transparent, ...decal })
          : new THREE.MeshBasicMaterial({ map: tex, transparent: !!p.transparent, toneMapped: false, ...decal })));
      place(m, p);
      if (p.live) m.userData.aceLive = p.live;     // what this screen shows, for the Roblox/Minecraft map export
      root.add(m);
      const s = { mesh: m, canvas: c, ctx, W, H, t: 0, fps: p.fps || 0, next: 0,
        redraw() { ctx.clearRect(0, 0, W, H); p.draw(ctx, W, H, s.t); tex.needsUpdate = true; } };
      s.redraw();
      if (s.fps) R.screens.push(s);
      return s;
    },
    /** Text on a sign: {text, w, h, x, y, z, ry, color, bg, font, size (px on a 512 wide canvas), align, glow (neon-like), lit}.
     *  Returns { mesh, set(text) }. */
    text(p) {
      let text = p.text || "";
      const s = kit.canvas({ ...p, transparent: !p.bg, draw(ctx, W, H) {
        if (p.bg) { ctx.fillStyle = p.bg; ctx.beginPath(); ctx.roundRect(0, 0, W, H, p.radius ?? 18); ctx.fill(); }
        ctx.font = p.font || `700 ${p.size || 64}px Rajdhani, "Segoe UI", system-ui, sans-serif`;
        ctx.fillStyle = p.color || "#fff";
        ctx.textAlign = p.align || "center";
        ctx.textBaseline = "middle";
        if (p.glow) { ctx.shadowColor = p.glow === true ? p.color || "#fff" : p.glow; ctx.shadowBlur = 18; }
        const lines = String(text).split("\n");
        let size = p.size || 64;
        if (p.fit !== false && !p.font) {                          // shrink the words until the widest line fits the sign
          const widest = Math.max(...lines.map(l => ctx.measureText(l).width));
          const room = W - 48;
          const tall = lines.length * size * 1.1, roomH = H - 16;              // and until all the lines fit top to bottom
          const k = Math.min(1, room / widest, roomH / tall);
          if (k < 1) { size = Math.max(12, Math.floor(size * k)); ctx.font = `700 ${size}px Rajdhani, "Segoe UI", system-ui, sans-serif`; }
        }
        const lh = size * 1.1;
        const x = ctx.textAlign === "left" ? 24 : ctx.textAlign === "right" ? W - 24 : W / 2;
        lines.forEach((l, i) => {
          const y = H / 2 + (i - (lines.length - 1) / 2) * lh;
          ctx.fillText(l, x, y);
          if (p.glow) ctx.fillText(l, x, y);
        });
      } });
      return { mesh: s.mesh, set(t) { text = t; s.redraw(); } };
    },
    /** A neon sign: glowing text with a soft light in front. {text, color, x, y, z, ry, w, h, size, light: false} */
    neon(p) {
      const sign = kit.text({ size: 120, ...p, color: "#fff", glow: p.color || "#ff4fd8", px: p.px || 1024 });
      if (p.light !== false) {
        const f = new THREE.Vector3(Math.sin(p.ry || 0), 0, Math.cos(p.ry || 0));
        kit.light({ type: "point", color: p.color || "#ff4fd8", intensity: p.intensity ?? 6, distance: p.distance ?? 8,
          x: (p.x || 0) + f.x * 0.8, y: p.y || 3, z: (p.z || 0) + f.z * 0.8 });
      }
      return sign;
    },

    // ---- Moving about ------------------------------------------------------------------------------------------
    /** Where people arrive in this room when they don't come through a door. {x, z, facing} */
    spawn(p) { R.spawns.push({ x: p.x || 0, z: p.z || 0, facing: p.facing || 0 }); },
    /** A door to another room. Stand on the glowing mat to go through. {to: room id, x, z (on the wall),
     *  facing (into this room), label, color, id (optional, e.g. "lounge.north": the world map can relink it)}. You arrive in front of the door in the other room that leads back here.
     *  A door to a room that isn't installed yet shows "Coming soon" (or p.sub) and stays shut: with style "doors" it is a
     *  pair of closed wooden doors, otherwise a dark doorway. */
    door(p) {
      const facing = p.facing || 0;
      const fx = Math.sin(facing), fz = Math.cos(facing);
      const link = p.id && engine.linkOf ? engine.linkOf(p.id) : null;   // the world map can point a door elsewhere
      const to = link ? link.to : p.to;
      const open = engine.hasArea(to);
      const color = p.color || "#a78bfa";
      const g = new THREE.Group();
      g.position.set(p.x || 0, 0, p.z || 0);
      g.rotation.y = facing;
      // A classic wooden door case (warm clubhouse look, Dec 9): moulded casing, a cornice, a painted inlay in the
      // room's colour instead of neon tubes, and a name plaque fixed to the wall above. The colour still tells rooms
      // apart: the inlay, the light beyond the door, the doormat and the plaque's bar.
      const frame = kit.mat(p.frame || "#4a3222", { roughness: 0.7 }), frameDark = kit.mat("#2e1f15", { roughness: 0.75 });
      // (Dec 29: the inlay glowed at 0.35 and read as neon strips down a long corridor; now it's paint with a faint
      // sheen of its colour, still easy to tell apart)
      const paint = "#" + new THREE.Color(color).lerp(new THREE.Color("#4a3222"), 0.3).getHexString();   // a little toned into the wood
      const inlay = kit.mat(paint, { emissive: paint, emissiveIntensity: 0.12, roughness: 0.6 });
      const brassM = kit.mat("#c89b3c", { metalness: 0.55, roughness: 0.38 });
      const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
      // the posts stop under the lintel (they used to run into it and the shared faces flickered)
      R.camBlockers.push(add(new THREE.BoxGeometry(0.3, 3.025, 0.5), frame, -1.35, 1.5125, 0.05), add(new THREE.BoxGeometry(0.3, 3.025, 0.5), frame, 1.35, 1.5125, 0.05));
      const fb = kit.merged();
      fb.box(frame, 3, 0.35, 0.5, 0, 3.2, 0.05);
      fb.box(frameDark, 3.3, 0.1, 0.6, 0, 3.42, 0.08);                   // cornice
      fb.box(frameDark, 3.1, 0.06, 0.55, 0, 3.0, 0.07);
      for (const sx of [-1, 1]) {
        fb.box(frameDark, 0.42, 0.24, 0.58, sx * 1.35, 0.12, 0.07);       // plinth blocks
        fb.box(inlay, 0.05, 2.7, 0.04, sx * 1.35, 1.6, 0.31);             // the coloured inlay
      }
      fb.done(g);
      // the room beyond: warm light in the door's colour, brightest at floor level where it spills out (a gradient, still)
      const beyond = new THREE.Color(color).lerp(new THREE.Color("#ffcf8f"), 0.45).multiplyScalar(0.55);
      const portalTex = (() => {
        const c = document.createElement("canvas"); c.width = 8; c.height = 128;
        const x = c.getContext("2d"), gr = x.createLinearGradient(0, 0, 0, 128);
        const css = a => `rgb(${Math.round(beyond.r * 255 * a)},${Math.round(beyond.g * 255 * a)},${Math.round(beyond.b * 255 * a)})`;
        gr.addColorStop(0, css(0.35)); gr.addColorStop(0.55, css(0.85)); gr.addColorStop(1, css(1.25));
        x.fillStyle = gr; x.fillRect(0, 0, 8, 128);
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
      })();
      const portalMat = new THREE.MeshBasicMaterial(open ? { map: portalTex, side: THREE.DoubleSide, toneMapped: false } : { color: "#1d1712", side: THREE.DoubleSide, toneMapped: false });
      const portal = add(new THREE.PlaneGeometry(2.4, 3.0), portalMat, 0, 1.5, 0.03);
      portal.castShadow = false;
      // style: "doors": a pair of real doors in the frame that swing open as you walk up (the light is behind them).
      // A door that leads nowhere yet gets the same pair of doors, shut for good, with dark glass: before Dec 29 it was
      // an empty black doorway, which looked like a hole in the wall rather than a room still to come.
      const leaves = [];
      if (p.style === "doors") {
        const wood = kit.mat(p.wood || "#5a3a26", { roughness: 0.6 }), mould = kit.mat("#3a2619", { roughness: 0.65 });
        const glass = open ? new THREE.MeshBasicMaterial({ color: beyond, toneMapped: false }) : kit.mat("#2a2420", { roughness: 0.4 });
        for (const side of [-1, 1]) {
          const hinge = new THREE.Group();
          hinge.position.set(side * 1.18, 0, 0.16);
          const leaf = new THREE.Group();
          leaf.position.x = -side * 0.59;
          const b = kit.merged();                          // one mesh per material: doors are everywhere
          b.box(wood, 1.16, 2.94, 0.08, 0, 1.49, 0);
          const y = 0.72, hh = 1.0;                         // a raised panel below
          b.box(mould, 0.84, 0.04, 0.03, 0, y - hh / 2, 0.05);
          b.box(mould, 0.84, 0.04, 0.03, 0, y + hh / 2, 0.05);
          b.box(mould, 0.04, hh, 0.03, -0.42, y, 0.05);
          b.box(mould, 0.04, hh, 0.03, 0.42, y, 0.05);
          // a glass light in the top half, lit by the room beyond in its colour
          b.box(glass, 0.74, 0.9, 0.005, 0, 2.02, 0.043);
          b.box(mould, 0.84, 0.05, 0.04, 0, 2.5, 0.05);
          b.box(mould, 0.84, 0.05, 0.04, 0, 1.55, 0.05);
          b.box(mould, 0.05, 1.0, 0.04, -0.4, 2.02, 0.05);
          b.box(mould, 0.05, 1.0, 0.04, 0.4, 2.02, 0.05);
          b.box(mould, 0.03, 0.9, 0.03, 0, 2.02, 0.05);
          b.box(brassM, 0.05, 0.42, 0.05, side * 0.46, 1.25, 0.08);       // handle by the middle
          b.box(brassM, 0.08, 0.16, 0.02, side * 0.46, 1.25, 0.045);
          b.done(leaf);
          hinge.add(leaf);
          g.add(hinge);
          if (open) leaves.push({ hinge, side });          // a shut door never swings
        }
      }
      // a doormat in the room's colour: stand on it to go through
      const matTex = (() => {
        const c = document.createElement("canvas"); c.width = 256; c.height = 128;
        const x = c.getContext("2d");
        x.fillStyle = open ? "#3a2a20" : "#2a221c"; x.fillRect(0, 0, 256, 128);
        x.fillStyle = open ? color : "#4b4238"; x.globalAlpha = open ? 0.5 : 0.4; x.fillRect(14, 14, 228, 100);
        x.globalAlpha = 1; x.fillStyle = "rgba(0,0,0,.25)"; for (let i = 20; i < 236; i += 8) x.fillRect(i, 20, 3, 88);
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
      })();
      const mat2 = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshStandardMaterial({ map: matTex, roughness: 1 }));
      mat2.rotation.x = -Math.PI / 2;
      mat2.position.set(0, 0.012, 0.85);
      mat2.receiveShadow = true;
      g.add(mat2);
      g.userData.keep = true;                       // hides itself and swings: never merged by kit.batchStatic
      root.add(g);
      const label = (link ? "" : p.label) || engine.areaName(to);
      const sign = kit.sign({ text: label, sub: open ? "" : (p.sub || "Coming soon"), accent: open ? color : "#6b6258", w: 2.6, h: open ? 0.5 : 0.62, depth: 0.32,
        x: (p.x || 0), y: open ? 3.85 : 3.9, z: (p.z || 0), ry: facing, px: 900 });
      sign.mesh = sign.group;
      sign.group.userData.keep = true;
      const d = { id: p.id || null, to, toDoor: link ? link.door : null, open, label, x: (p.x || 0) + fx * 0.9, z: (p.z || 0) + fz * 0.9, facing,
        arrive: { x: (p.x || 0) + fx * 2.4, z: (p.z || 0) + fz * 2.4, facing } };
      R.doors.push(d);
      R.doorways.push({ x: p.x || 0, z: p.z || 0, facing });
      let swing = 0;
      R.frames.push((dt, t) => {
        // the camera may back into the doorway (rooms keep it inside their walls, not out of door frames): hide the door
        // while the camera is in it, or the frame's glow bar and the portal fill the screen as a flat band of colour
        const cp = engine.camera ? engine.camera.position : null;
        if (cp) {
          const lx = cp.x - (p.x || 0), lz = cp.z - (p.z || 0);
          const ahead = lx * fx + lz * fz, across = Math.abs(lx * fz - lz * fx);
          g.visible = sign.mesh.visible = !(ahead < 0.7 && across < 1.7);   // the frame's glowing top bar was the band
        }
        if (!leaves.length) return;
        const me = window.hangout && window.hangout.player;
        const near = me ? Math.hypot(me.x - (p.x || 0), me.z - (p.z || 0)) : 99;
        const want = near < 2.6 ? 1 : near < 4 ? (4 - near) / 1.4 : 0;
        swing += (want - swing) * Math.min(1, dt * 6);
        for (const l of leaves) l.hinge.rotation.y = l.side * swing * 1.35;    // into the room you're in
      });
      return d;
    },

    // ---- Things to use -------------------------------------------------------------------------------------------
    /** Something you can walk up to and use: {x, z, r (how close, default 1.6), label ("Play Poker"), onUse(kit), facing
     *  (optional: only from the front)}. The bottom of the screen shows "E  label" (a button on phones). */
    use(p) {
      const u = { x: p.x || 0, z: p.z || 0, r: p.r || 1.6, label: p.label || "Use", onUse: p.onUse, facing: p.facing };
      R.uses.push(u);
      return u;
    },
    /** A seat: {x, z (where you sit), h (seat height, default 0.47), facing, label ("Sit down"), r (how close for E,
     *  default 0.8), mesh (click it to sit, from anywhere in the room), onUse (instead of the plain sit), useX, useZ
     *  (where the E prompt is, default the seat)}. Sitting people are drawn on the seat at height h, not sunk into it.
     *  Returns the use (its label can change). */
    seat(p) {
      const st = { x: p.x || 0, z: p.z || 0, h: p.h ?? 0.47, facing: p.facing };
      R.seats.push(st);
      const sit = () => {
        const who = kit.people().find(o => Math.hypot(o.x - st.x, o.z - st.z) < 0.3);
        if (who) { kit.toast(`${who.name || "Someone"} is sitting there.`); return; }
        kit.teleport({ x: st.x, z: st.z, facing: st.facing, seat: st.h });
        setTimeout(() => kit.emote("sit"), 30);
      };
      const go = () => (p.onUse ? p.onUse(kit) : sit());
      const u = kit.use({ x: p.useX ?? st.x, z: p.useZ ?? st.z, r: p.r || 0.8, label: p.label || "Sit down", onUse: go });
      if (p.mesh) kit.click(p.mesh, () => go());
      return u;
    },
    /** An arcade cabinet that starts an ACE game for everyone here: {game: folder id ("poker"), title, color, x, z, facing,
     *  light (a small coloured light in front), art(ctx, W, H, t) (draw your own attract screen)}. */
    cabinet(p) {
      if (engine.isHidden(p.game)) return null;
      const color = p.color || "#a78bfa";
      const g = new THREE.Group();
      g.position.set(p.x || 0, 0, p.z || 0);
      g.rotation.y = p.facing || 0;
      // Chunky rounded parts (the Senseless look, STYLE.md): a dark body, side panels in the game's colour.
      const body = kit.mat(p.body || "#2a2436", { flat: false, roughness: 0.7 }), side = kit.mat(color, { flat: false, roughness: 0.65 });
      const dark = kit.mat("#16131d", { flat: false, roughness: 0.8 }), red = kit.mat("#d8434d", { flat: false, roughness: 0.6 });
      // parts merged into one mesh per material (4 draw calls a cabinet, the Arcade has 23 of them)
      const T = (geo, x, y, z, rx = 0) => [geo, PK.T(x, y, z, rx)];
      const mesh = (parts, m) => { const o = new THREE.Mesh(PK.merge(parts), m); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
      R.camBlockers.push(mesh([
        T(roundBox(0.98, 1.0, 0.8, 0.05), 0, 0.5, 0),                                  // base
        T(roundBox(0.98, 0.16, 0.6, 0.04), 0, 1.03, 0.13, 0.35),                       // control panel
        T(roundBox(0.98, 1.0, 0.55, 0.05), 0, 1.6, -0.1),                              // screen box
        T(roundBox(1.04, 0.4, 0.7, 0.06), 0, 2.2, -0.02),                              // top
      ], body));
      mesh([
        ...[-0.54, 0.54].map(sx => T(roundBox(0.08, 2.42, 0.9, 0.035), sx, 1.21, -0.02)),   // a little over the top: no shared face to flicker
        ...[0.08, 0.22, 0.36].map(x => T(PK.cyl(0.042, 0.035, 16, 0.01), x, 1.13, 0.17, 0.35)),
      ], side);
      mesh([T(roundBox(1.0, 0.08, 0.82, 0.03), 0, 0.04, 0), T(new THREE.CylinderGeometry(0.025, 0.025, 0.14, 8), -0.22, 1.18, 0.2)], dark);
      mesh([T(new THREE.SphereGeometry(0.055, 14, 10), -0.22, 1.26, 0.2)], red);
      root.add(g);
      // marquee and screen
      const f = new THREE.Vector3(Math.sin(p.facing || 0), 0, Math.cos(p.facing || 0));
      const at = (dz, y) => ({ x: (p.x || 0) + f.x * dz, y, z: (p.z || 0) + f.z * dz, ry: p.facing || 0 });
      kit.text({ text: p.title || p.game, size: 92, w: 0.92, h: 0.28, bg: color, color: "#fff", radius: 10, px: 640, ...at(0.34, 2.2) });
      const title = p.title || p.game;
      const seed = [...title].reduce((a, c) => a + c.charCodeAt(0), 0);
      const scr = kit.canvas({ w: 0.86, h: 0.72, px: 320, fps: 8, ...at(0.18, 1.62), draw(ctx, W, H, t) {
        const grd = ctx.createLinearGradient(0, 0, 0, H);
        grd.addColorStop(0, "#0b0a14"); grd.addColorStop(1, color);
        ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "rgba(255,255,255,.75)";
        for (let i = 0; i < 26; i++) {
          const x = (i * 97 + seed * 13 + t * 30 * (1 + (i % 3))) % W, y = (i * 53 + seed) % (H * 0.6);
          ctx.fillRect(x, y, 2, 2);
        }
        if (p.art) p.art(ctx, W, H, t);
        else {
          const k = (Math.sin(t * 3) + 1) / 2;
          ctx.fillStyle = color;
          for (let i = 0; i < 5; i++) ctx.fillRect(W * (0.18 + i * 0.15), H * 0.62 - ((i + Math.floor(t * 4)) % 3) * 10, 22, 22);
          ctx.globalAlpha = 0.75 + k * 0.25;
        }
        ctx.font = `700 ${Math.round(W / Math.max(6, title.length * 0.62))}px Rajdhani, sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "#fff"; ctx.shadowColor = color; ctx.shadowBlur = 14;
        ctx.fillText(title.toUpperCase(), W / 2, H * 0.34);
        ctx.shadowBlur = 0; ctx.globalAlpha = 1;
        const live = engine.liveTables ? engine.liveTables(p.game) : [];
        if (live.length) {                                 // a game of this is on somewhere (here, Minecraft or Roblox)
          const L = live[0];
          ctx.fillStyle = "rgba(8,6,14,.82)"; ctx.fillRect(0, H * 0.5, W, H * 0.5);
          ctx.fillStyle = "#ff4655"; ctx.beginPath(); ctx.arc(W * 0.12, H * 0.6, 6, 0, Math.PI * 2); ctx.fill();
          ctx.textAlign = "left"; ctx.font = "700 20px Rajdhani, sans-serif"; ctx.fillStyle = "#fff";
          ctx.fillText(live.length > 1 ? `LIVE · ${live.length} GAMES` : "LIVE NOW", W * 0.17, H * 0.6);
          ctx.textAlign = "center"; ctx.font = "600 17px Rajdhani, sans-serif"; ctx.fillStyle = "#e9e3ff";
          const who = L.seats.join(", ");
          ctx.fillText(who.length > 30 ? who.slice(0, 29) + "…" : who, W / 2, H * 0.74);
          ctx.fillStyle = "#ffe066"; ctx.fillText((L.status || "").slice(0, 32), W / 2, H * 0.88);
        } else {
          ctx.globalAlpha = 0.55 + 0.45 * (Math.sin(t * 2.2) + 1) / 2;       // a slow glow, never a hard blink
          ctx.font = "700 22px Rajdhani, sans-serif"; ctx.fillStyle = "#ffe066"; ctx.fillText("PRESS START", W / 2, H * 0.86);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = "rgba(0,0,0,.18)";
        for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
      } });
      scr.t = seed % 7;
      if (p.light) kit.light({ type: "point", color, intensity: 2.2, distance: 3.2, ...at(0.9, 1.7) });
      kit.block({ x: p.x, z: p.z, w: 1.1, d: 0.9, ry: p.facing });
      return kit.use({ ...at(1.0, 0), r: 1.25, label: `Play ${title}`, facing: p.facing,
        onUse: () => {
          const live = engine.liveTables ? engine.liveTables(p.game) : [];
          if (!live.length) { engine.launch(p.game, title); return; }
          // Games of this are on (maybe started in Minecraft or Roblox): watch one, take a seat, or start your own.
          const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
          const panel = engine.panel({ title: `${title} is on`, html: `<div class="cab-live">` + live.map(L =>
            `<div class="row"><div><b>${esc(L.seats.join(", "))}</b><small>${esc(L.status || "")}${L.watchers ? ` · ${L.watchers} watching` : ""} · room ${esc(L.room)}</small></div>` +
            `<div class="btns"><button type="button" class="btn ghost" data-watch="${esc(L.room)}">Watch</button>` +
            `<button type="button" class="btn primary" data-sit="${esc(L.room)}">${L.inGame ? "Join" : "Take a seat"}</button></div></div>`).join("") +
            `<button type="button" class="btn" data-new>Start a new game instead</button></div>` });
          panel.el.addEventListener("click", e => {
            const b = e.target.closest("button");
            if (!b) return;
            panel.close();
            if (b.dataset.watch) engine.watch(p.game, b.dataset.watch);
            else if (b.dataset.sit) engine.sit(p.game, b.dataset.sit);
            else if (b.dataset.new !== undefined) engine.launch(p.game, title);
          });
        } });
    },

    // ---- Every frame, and coming and going ----------------------------------------------------------------------
    /** fn(dt, t) runs every frame while you're in this room (dt seconds since the last frame, t seconds in total). */
    onFrame(fn) { R.frames.push(fn); },
    /** fn() runs each time you walk into this room, and onLeave each time you leave. */
    onEnter(fn) { R.enters.push(fn); },
    onLeave(fn) { R.leaves.push(fn); },
    /** Is this mesh on screen and no further than far metres (default 26)? Skip redrawing a canvas nobody can see. */
    inView: (mesh, far) => (engine.inView ? engine.inView(mesh, far) : true),

    // ---- Talking to other players --------------------------------------------------------------------------------
    net: {
      /** Send {kind, data} to everyone in this room right now (data: anything JSON, under 2 KB). */
      send(kind, data) { engine.sendCustom(area.id, kind, data); },
      /** fn(data, fromPlayerId) for messages other people in this room sent with net.send(kind). */
      on(kind, fn) { if (!R.listeners.has(kind)) R.listeners.set(kind, []); R.listeners.get(kind).push(fn); },
    },
    /** You: { id, name, look }. */
    me: () => engine.me(),
    /** Everyone else in this room now: [{ id, name, look, x, z }]. */
    people: () => engine.peopleIn(area.id),
    /** A short message at the top of the screen. */
    toast: (text, ms) => engine.toast(text, ms),
    /** A 2D window over the 3D view (menus, card tables, slot machines): {title, html, wide, onClose}.
     *  Returns { el (the window's body element), close() }. */
    panel: p => engine.panel(p),
    /** Open a link to another site (works inside Discord too, where plain links don't). Links in kit.panel windows do this already. */
    openExternal: url => engine.openExternal(url),
    /** Start an ACE game for everyone here (like an arcade cabinet does). */
    launch: (game, title) => engine.launch(game, title),
    /** Watch an ACE game that's on (room code from /api/live) without taking a seat: it opens over the Hangout like a
     *  cabinet game, as a spectator who never sees anyone's hidden cards. */
    watch: (game, room) => engine.watch(game, room),
    // ---- Screens you can touch (casino machines etc.) -----------------------------------------------------------
    /** Move the camera to a fixed spot looking at a screen: { x, y, z, look: [x, y, z], fov, onExit }.
     *  Walking and camera turning stop until it's released: Esc, the close button, a joystick push or leaving the
     *  room do that and call onExit. Returns { release() } (release() does not call onExit). */
    focus: opts => engine.focus(area.id, opts),
    /** fn(hit, event) when someone clicks or taps this mesh (or its children). hit is the three.js intersection:
     *  hit.uv (0..1, origin bottom left) maps onto a canvas texture. A click on it never turns the camera. */
    click(mesh, fn) { R.clicks.push({ mesh, fn }); return mesh; },
    /** fn(hit) while the mouse is over this mesh, fn(null) when it leaves. The cursor becomes a pointer over clickable meshes. */
    hover(mesh, fn) { R.hovers.push({ mesh, fn }); return mesh; },
    /** The clan's League records, leaderboard and members (from the clan stats API). A promise. */
    clan: () => engine.clan(),
    /** The games server connection helpers (shared/live.js): AceLive.connect(), AceLive.playerId(), AceLive.SERVER. */
    live: window.AceLive,

    // ---- Shared state kept by the hangout server (the cinema's screen) -------------------------------------------
    /** fn(state) with the hangout's server state each time it changes while you're in this room (and when you walk in).
     *  This room's screen is state.screens?.[kit.area.id]. */
    onState(fn) { R.states.push(fn); },
    /** The latest hangout server state, or null before the first one. */
    state: () => (engine.state ? engine.state() : null),
    /** Ask the hangout server to do something for this room: kit.action("screen", { op: "play" }). Resolves to the error text or null. */
    action: (type, data) => (engine.action ? engine.action(area.id, type, data || {}) : Promise.resolve("Not here.")),
    /** The games server's clock in seconds (everyone agrees on it to within a few hundredths). */
    serverTime: () => (engine.serverTime ? engine.serverTime() : Date.now() / 1000),
    /** Move yourself in this room: {x, z, facing}. */
    teleport: p => engine.teleport && engine.teleport(area.id, p),
    /** Play one of your emotes for everyone ("sit", "wave", ...). */
    emote: e => engine.emote && engine.emote(e),
    /** A see-through hole in the 3D view, the shape of this mesh: whatever web page sits behind the canvas shows
     *  through it (things in front of the mesh still cover it). The cinema lines YouTube's player up behind its screen. */
    hole(mesh) {
      mesh.material = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, blending: THREE.NoBlending, toneMapped: false, fog: false });
      return mesh;
    },
  };
  Object.assign(kit, makeDecor(kit, R, THREE));     // kit.sign, kit.board, kit.frame, kit.sconce, kit.pendant, ... (decor.js)
  /** Call in build() to have the engine merge this room's still meshes into one mesh per material once it's built
   *  (after R.finish and the look pass, before baking). For rooms with many small static things: the Hallway's 14 doors'
   *  sconces, frames, benches and panelling were ~550 draw calls. Left alone: doors and their signs, anything under a
   *  group with userData.keep, live screens (userData.aceLive / live), textured, transparent or instanced meshes, the
   *  room shell, hidden things. Only use it in a room that never moves, hides or recolours its plain meshes after build.
   *  Not in the Roblox/Minecraft export (it reads the separate pieces). */
  kit.batchStatic = () => { R.batchStatic = () => batchStatic(R, THREE); };
  /** After build(): low strips along a wall (skirting, wainscot, rails) that run straight across a doorway are cut
   *  so the door opening is clear, instead of a panel standing in front of the bottom of the door. */
  R.finish = () => {
    for (const dw of R.doorways) {
      const alongX = Math.abs(Math.cos(dw.facing)) > 0.7;          // a door in a north/south wall: the opening runs along x
      const t = alongX ? dw.x : dw.z, n = alongX ? dw.z : dw.x;
      for (const m of [...root.children]) {
        if (!m.isMesh || m.geometry.type !== "BoxGeometry" || Math.abs(Math.sin(m.rotation.y * 2)) > 0.01 || m.rotation.x || m.rotation.z) continue;
        const gp = m.geometry.parameters, turned = Math.abs(Math.sin(m.rotation.y)) > 0.7;
        const sx = (turned ? gp.depth : gp.width) * m.scale.x, sz = (turned ? gp.width : gp.depth) * m.scale.z, sy = gp.height * m.scale.y;
        const len = alongX ? sx : sz, thick = alongX ? sz : sx, mid = alongX ? m.position.x : m.position.z, off = alongX ? m.position.z : m.position.x;
        if (thick > 0.5 || Math.abs(off - n) > 0.5 || m.position.y + sy / 2 > 1.5) continue;
        const a = mid - len / 2, b = mid + len / 2;
        if (a > t - 1.2 || b < t + 1.2) continue;
        const gap = 1.5 - thick * 0.1;                                  // thicker strips stop a few mm sooner: no ends lining up
        for (const [lo, hi] of [[a, t - gap], [t + gap, b]]) {
          if (hi - lo < 0.02) continue;
          const piece = new THREE.Mesh(new THREE.BoxGeometry(alongX ? hi - lo : sx, sy, alongX ? sz : hi - lo), m.material);
          piece.position.copy(m.position);
          if (alongX) piece.position.x = (lo + hi) / 2; else piece.position.z = (lo + hi) / 2;
          piece.castShadow = m.castShadow; piece.receiveShadow = m.receiveShadow;
          root.add(piece);
        }
        root.remove(m);
        m.geometry.dispose();
      }
    }
  };
  return { kit, R };
}

// ---- kit.batchStatic: merge a room's still meshes per material ------------------------------------------------------------
function batchStatic(R, THREE) {
  const root = R.root;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const shell = new Set([R.shell?.floor, ...(R.shell?.walls || []), R.shell?.ceiling].filter(Boolean));
  const bins = new Map();
  let before = 0;
  const walk = (o, hidden) => {
    if (o.userData.keep || o.userData.live || o.userData.aceLive || o.userData.noBatch || o.isLight) return;
    hidden = hidden || !o.visible;
    for (const c of [...o.children]) walk(c, hidden);
    if (!o.isMesh || hidden || o.isInstancedMesh || o.isSkinnedMesh || shell.has(o) || Array.isArray(o.material)) return;
    const mt = o.material, g = o.geometry;
    if (!mt || mt.map || mt.transparent || mt.vertexColors || g.attributes.color || g.morphAttributes?.position || o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
    const m = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    if (m.determinant() <= 0) return;                // mirrored: the merge would turn its faces inside out
    const pick = Object.prototype.hasOwnProperty.call(o, "raycast") ? "n" : "p";   // decor's noPick
    const key = `${mt.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${pick}|${o.renderOrder}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push({ o, m });
    before++;
  };
  for (const c of [...root.children]) walk(c, false);
  let after = 0;
  for (const list of bins.values()) {
    if (list.length < 2) { after += list.length; continue; }
    const geo = PK.merge(list.map(({ o, m }) => {
      const g = o.geometry.clone();
      if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);   // (merge would warn on toNonIndexed)
      return [g, m];
    }));
    const first = list[0].o;
    const mesh = new THREE.Mesh(geo, first.material);
    mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow; mesh.renderOrder = first.renderOrder;
    if (Object.prototype.hasOwnProperty.call(first, "raycast")) mesh.raycast = () => {};
    mesh.userData.batched = list.length;
    // (the originals leave the scene; camera blockers keep their own copy, which still ray-tests where it stood)
    for (const { o } of list) o.parent && o.parent.remove(o);
    root.add(mesh);
    after++;
  }
  root.updateMatrixWorld(true);
  R.batchStats = { before, after };
  return R.batchStats;
}
