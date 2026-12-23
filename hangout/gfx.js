// ACE Hangout graphics: the Low / Medium / High setting. It decides the resolution, shadows (soft on High), bloom on
// neon and screens, a light probe of each room (so shiny things reflect the room and the room's colours bounce onto
// people and furniture) and, on High, mirror-like reflections in the floor. Phones start on Low.
import * as THREE from "../shared/vendor/three-ace.min.js";
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass, Reflector } from "../shared/vendor/three-extras.min.js";

// lights: how many point and spot lights a room keeps on (the important ones first). Every extra light costs on every
// pixel. shadowHz: how often the shadows are redrawn (0 = only when the room changes; people then use their soft blob
// shadow instead of a real one).
// pr: the most pixels per screen pixel. Below the screen's own (Windows display scaling at 125-150% is common, and
// Discord adds its own zoom) the picture gets stretched and looks blurry, so desktop tiers go up to the screen's.
// msaa: smooths the jagged edges when glow is on (the glow pass draws off-screen, where the canvas's own smoothing
// doesn't apply).
export const TIERS = {
  low: { name: "Low", pr: 1.25, shadows: false, bloom: false, probe: false, reflect: false, msaa: 0, lights: 4, shadowHz: 0 },
  medium: { name: "Medium", pr: 1.5, shadows: "pcf", shadowSize: 1024, bloom: true, probe: true, reflect: false, msaa: 4, lights: 6, shadowHz: 0 },
  high: { name: "High", pr: 2, shadows: "soft", shadowSize: 2048, bloom: true, probe: true, reflect: true, msaa: 4, lights: 10, shadowHz: 20 },
};
export const ORDER = ["low", "medium", "high"];

// The look on Medium and High should match Low, only nicer (softer shadows, a little glow, light that picks up the
// room's colours), not brighter or shinier. The person found them too glossy and bright (Dec 8), so:
// - the glow pass keeps Low's colours (see makeComposer);
// - glow only on things brighter than plain white (neon tubes, lamps: kit.glow strength > 1), never on signs, screens
//   or white floors, and only a little of it;
// - the room's light probe adds a soft fill, scaled well down (rooms' own kit.probe intensity is multiplied by ENV);
// - the High floor mirror is a faint sheen, not a mirror.
const BLOOM = { strength: 0.3, radius: 0.35, threshold: 1.0 };
export const ENV = { scale: 0.4, fallback: 0.45 };
const MIRROR = { scale: 0.45, gain: 1.4 };

export function makeGfx({ renderer, scene, camera, mobile }) {
  let tier = "high", T = TIERS.high, composer = null, bloom = null, room = null, probe = null, pmrem = null;
  let pr = 1, scale = 1, W = 1, H = 1, msaa = 0;
  const hidden = [];                    // things to hide while the probe looks round the room (people)
  let shadowT = 0, shadowDirty = 0;
  renderer.shadowMap.autoUpdate = false;  // shadows are redrawn when needed (see render), not every frame

  function setTier(name) {
    tier = TIERS[name] ? name : "medium";
    T = TIERS[tier];
    const shadowOn = !!T.shadows;
    const typeWas = renderer.shadowMap.type, wasOn = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = shadowOn;
    renderer.shadowMap.type = THREE.PCFShadowMap;          // r187: PCF is soft, shadow.radius sets how soft
    if (wasOn !== shadowOn || typeWas !== renderer.shadowMap.type) recompile();
    scale = 1;
    applySize();
    if (T.bloom && !composer) makeComposer();
    if (!T.bloom && composer) { composer.dispose(); composer = null; bloom = null; }
    hidden.forEach(avatarShadows);
    if (room) dressRoom(room);
    shadowDirty = 3;
  }
  // Real shadows from people only where the shadows are redrawn often enough to follow them.
  function avatarShadows(o) { const on = !!T.shadowHz; o.traverse(m => { if (m.isMesh && m.userData.noShadow !== true) m.castShadow = on; }); }

  function recompile() {
    scene.traverse(o => {
      if (!o.material) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; });
    });
  }

  function makeComposer() {
    // The picture is tone mapped and turned into screen colours while it's drawn, exactly as on Low (three does that
    // for the screen and for "XR" targets, so the glow pass's target says it is one). Before Dec 8 the glow pass's last
    // step tone mapped the whole picture instead, which also hit screens, signs and the Town Square sky that skip tone
    // mapping on Low, so Medium/High came out paler and brighter than Low. The last step is now a plain copy.
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: mobile ? 0 : T.msaa, colorSpace: THREE.SRGBColorSpace });
    composer = new EffectComposer(renderer, rt);
    for (const t of [composer.renderTarget1, composer.renderTarget2]) { t.isXRRenderTarget = true; t.texture.colorSpace = THREE.SRGBColorSpace; }
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    composer.addPass(bloom);
    const out = new OutputPass(), outRender = out.render.bind(out);
    out.render = (r, w, rd, dt, mask) => {
      const tm = r.toneMapping, cs = r.outputColorSpace;
      r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace;
      try { outRender(r, w, rd, dt, mask); } finally { r.toneMapping = tm; r.outputColorSpace = cs; }
    };
    composer.addPass(out);
    applySize();
  }

  function applySize() {
    pr = Math.min(devicePixelRatio || 1, T.pr) * scale;
    if (mobile) pr = Math.min(pr, 1.5);
    msaa = mobile ? 0 : T.msaa;
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    if (composer) {
      composer.setPixelRatio(pr);
      composer.setSize(W, H);
      composer.renderTarget1.samples = composer.renderTarget2.samples = msaa;
    }
  }

  // ---- Rooms: shadows sized for the tier, the light probe, floor reflections -----------------------------------------
  // A room with a see-through hole in the canvas (the cinema shows a video player behind it) draws without bloom,
  // because the bloom pass would paint over the hole.
  function holes(R) {
    let found = false;
    R.root.traverse(o => { const m = o.material; if (!found && m && !Array.isArray(m) && m.blending === THREE.NoBlending && m.opacity === 0) found = true; });
    R.noPost = found || !!R.noPost;
  }
  function dressRoom(R) {
    room = R;
    holes(R);
    R.root.traverse(o => {
      if (o.isLight && o.castShadow && o.shadow) {
        const s = T.shadowSize || 1024;
        if (o.shadow.mapSize.x !== s) { o.shadow.mapSize.set(s, s); o.shadow.map?.dispose(); o.shadow.map = null; }
        o.shadow.radius = T.shadows === "soft" ? 4 : 1.5;
        o.shadow.blurSamples = 12;
      }
    });
    // floor reflections (High only)
    if (T.reflect && R.floor && !R.mirror) {
      const { w, d } = R.floor, shine = R.floor.shine * MIRROR.scale;
      if (shine > 0) {
        const m = new Reflector(new THREE.PlaneGeometry(w, d), { textureWidth: 512, textureHeight: Math.round(512 * d / w), clipBias: 0.003, multisample: 0 });
        m.material.transparent = true;
        m.material.depthWrite = false;
        m.material.uniforms.uShine = { value: shine };
        m.material.fragmentShader = m.material.fragmentShader
          .replace("uniform vec3 color;", "uniform vec3 color;\nuniform float uShine;")
          .replace("gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );", "gl_FragColor = vec4( base.rgb, uShine * clamp( max( base.r, max( base.g, base.b ) ) * " + MIRROR.gain.toFixed(2) + ", 0.0, 1.0 ) );");
        m.rotation.x = -Math.PI / 2;
        m.position.y = 0.003;
        m.renderOrder = -1;
        m.name = "floor-mirror";
        R.mirror = m;
      }
    }
    if (R.mirror) {
      if (T.reflect && !R.mirror.parent) R.root.add(R.mirror);
      if (!T.reflect && R.mirror.parent) R.root.remove(R.mirror);
    }
    // keep the brightest few lights on: important ones (kit.light important: true) first, then the strongest
    const lights = [];
    R.root.traverse(o => { if ((o.isPointLight || o.isSpotLight) && !o.userData.gfxSkip && !o.userData.baked) lights.push(o); });
    lights.sort((a, b) => (b.userData.important ? 1 : 0) - (a.userData.important ? 1 : 0) || b.intensity * (b.distance || 20) - a.intensity * (a.distance || 20));
    lights.forEach((l, i) => { l.visible = i < Math.min(T.lights, 2); l.userData.gfxOff = !l.visible; });   // gfxOff: the map export keeps them
    if (T.probe) capture(R);
    else { scene.environment = null; }
    shadowDirty = 3;
  }

  /** Look round the room from the middle and use that as the light everything reflects and picks up. */
  function capture(R) {
    if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
    if (!probe) probe = new THREE.CubeCamera(0.2, 80, new THREE.WebGLCubeRenderTarget(128, { type: THREE.UnsignedByteType, generateMipmaps: false }));
    const at = R.probeAt || { x: 0, y: 1.7, z: 0 };
    probe.position.set(at.x, at.y, at.z);
    const vis = hidden.map(o => o.visible);
    hidden.forEach(o => { o.visible = false; });
    const mirrorVis = R.mirror ? R.mirror.visible : false;
    if (R.mirror) R.mirror.visible = false;
    const env = scene.environment;
    scene.environment = null;
    scene.add(probe);
    probe.update(renderer, scene);
    scene.remove(probe);
    hidden.forEach((o, i) => { o.visible = vis[i]; });
    if (R.mirror) R.mirror.visible = mirrorVis;
    void env;
    // Each room keeps one probe target and draws into it again on later visits (a new one every time leaked GPU memory).
    R.envRT = pmrem.fromCubemap(probe.renderTarget.texture, R.envRT || null);
    R.envTex = R.envRT.texture;
    scene.environment = R.envTex;
    scene.environmentIntensity = (R.envIntensity ?? ENV.fallback) * ENV.scale;
  }

  let holeCheck = 0, holeSeen = false;
  function holeNow() {                     // holes can appear after the room is built: look again now and then
    if (!room || ++holeCheck % 30) return holeSeen;
    holes(room); holeSeen = room.noPost;
    return holeSeen;
  }
  return {
    get tier() { return tier; },
    get T() { return T; },
    setTier,
    resize(w, h) { W = w; H = h; applySize(); },
    /** A room came on screen: size its shadows, set up the probe and the floor mirror. Probe again a moment later
     *  for anything that loaded in (models, textures). */
    enterRoom(R) {
      holeSeen = false; holeCheck = 0;
      dressRoom(R);
      clearTimeout(this._again);
      this._again = setTimeout(() => { if (room !== R) return; holes(R); if (T.probe) capture(R); shadowDirty = 2; }, 1800);
    },
    /** People and other moving things the probe shouldn't bake in. */
    hide(o) { hidden.push(o); avatarShadows(o); },
    unhide(o) { const i = hidden.indexOf(o); if (i >= 0) hidden.splice(i, 1); },
    /** Seconds since the last frame: redraws the shadows when they're due. */
    tick(dt) {
      if (!renderer.shadowMap.enabled) return;
      shadowT += dt;
      if (shadowDirty > 0) { shadowDirty--; renderer.shadowMap.needsUpdate = true; }
      else if (T.shadowHz && shadowT >= 1 / T.shadowHz) { shadowT = 0; renderer.shadowMap.needsUpdate = true; }
    },
    /** Something in the room moved or loaded in: redraw the shadows once. */
    shadowsChanged() { shadowDirty = Math.max(shadowDirty, 1); },
    render() {
      if (room?.noPost && room.mirror?.parent) room.root.remove(room.mirror);
      if (composer && !room?.noPost && !holeNow()) composer.render();
      else renderer.render(scene, camera);
    },
    /** Struggling devices: fewer pixels. Phones go down to 60%; computers only to 85%, because below that it looks
     *  blurry (and on a computer slow 3D is nearly always hardware acceleration being off, which this can't fix). */
    lower() { const min = mobile ? 0.6 : 0.85; if (scale > min + 0.01) { scale = Math.max(min, scale - 0.15); applySize(); return true; } return false; },
    /** Frames are easy again: back up a step towards full resolution. */
    raise() { if (scale < 0.999) { scale = Math.min(1, scale + 0.1); applySize(); return true; } return false; },
    get scale() { return scale; },
    /** Rooms that set scene.environmentIntensity themselves (Town Square's day and night) multiply by this. */
    envScale: ENV.scale,
  };
}
