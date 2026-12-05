// ACE Hangout graphics: the Low / Medium / High setting. It decides the resolution, shadows (soft on High), bloom on
// neon and screens, a light probe of each room (so shiny things reflect the room and the room's colours bounce onto
// people and furniture) and, on High, mirror-like reflections in the floor. Phones start on Low.
import * as THREE from "../shared/vendor/three-ace.min.js";
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass, Reflector } from "../shared/vendor/three-extras.min.js";

export const TIERS = {
  low: { name: "Low", pr: 1, shadows: false, bloom: false, probe: false, reflect: false, msaa: 0 },
  medium: { name: "Medium", pr: 1.5, shadows: "pcf", shadowSize: 1024, bloom: true, probe: true, reflect: false, msaa: 0 },
  high: { name: "High", pr: 2, shadows: "soft", shadowSize: 2048, bloom: true, probe: true, reflect: true, msaa: 4 },
};

export function makeGfx({ renderer, scene, camera, mobile }) {
  let tier = "high", T = TIERS.high, composer = null, bloom = null, room = null, probe = null, pmrem = null;
  let pr = 1, scale = 1, W = 1, H = 1;
  const hidden = [];                    // things to hide while the probe looks round the room (people)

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
    if (room) dressRoom(room);
  }

  function recompile() {
    scene.traverse(o => {
      if (!o.material) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; });
    });
  }

  function makeComposer() {
    const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: T.msaa });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(W / 2, H / 2), 0.55, 0.45, 0.82);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    applySize();
  }

  function applySize() {
    pr = Math.min(devicePixelRatio || 1, T.pr) * scale;
    if (mobile) pr = Math.min(pr, 1.5);
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    if (composer) {
      composer.setPixelRatio(pr);
      composer.setSize(W, H);
      composer.renderTarget1.samples = composer.renderTarget2.samples = T.msaa;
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
      const { w, d, shine } = R.floor;
      if (shine > 0) {
        const m = new Reflector(new THREE.PlaneGeometry(w, d), { textureWidth: 1024, textureHeight: Math.round(1024 * d / w), clipBias: 0.003, multisample: 0 });
        m.material.transparent = true;
        m.material.depthWrite = false;
        m.material.uniforms.uShine = { value: shine };
        m.material.fragmentShader = m.material.fragmentShader
          .replace("uniform vec3 color;", "uniform vec3 color;\nuniform float uShine;")
          .replace("gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );", "gl_FragColor = vec4( base.rgb, uShine * clamp( max( base.r, max( base.g, base.b ) ) * 2.2, 0.0, 1.0 ) );");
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
    if (T.probe) capture(R);
    else { scene.environment = null; }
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
    const tex = pmrem.fromCubemap(probe.renderTarget.texture).texture;
    if (R.envTex && R.envTex !== tex) R.envTex.dispose();
    R.envTex = tex;
    if (env && env !== tex && env !== R.envTex) { /* the last room's: it keeps its own */ }
    scene.environment = tex;
    scene.environmentIntensity = R.envIntensity ?? 0.45;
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
      this._again = setTimeout(() => { if (room !== R) return; holes(R); if (T.probe) capture(R); }, 1800);
    },
    /** People and other moving things the probe shouldn't bake in. */
    hide(o) { hidden.push(o); },
    unhide(o) { const i = hidden.indexOf(o); if (i >= 0) hidden.splice(i, 1); },
    render() {
      if (room?.noPost && room.mirror?.parent) room.root.remove(room.mirror);
      if (composer && !room?.noPost && !holeNow()) composer.render();
      else renderer.render(scene, camera);
    },
    /** Struggling devices: fewer pixels (down to 60%). */
    lower() { if (scale > 0.6) { scale = Math.max(0.6, scale - 0.15); applySize(); return true; } return false; },
    get scale() { return scale; },
  };
}
