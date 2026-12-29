// The optional 3D view for the studio game shows and the card tables: a "3D" button next to Sound on while a game is
// on. 3D shows the same live room as the Hangout does (the Game Show Studio stage for a show, a Card Room felt for
// poker and canasta) and the page's own board shrinks into a panel in the corner, so every move is still made with
// the page's own controls. The 2D page stays the default; the choice is remembered (localStorage "ace-view3d").
//
// Load it after shared/room.js and before the game's own script: it wraps AceRoom.start to see each state the page
// renders (no second connection). three.js and the room are only loaded once 3D is turned on (hangout/solo.js).
window.AceView3D = (() => {
  "use strict";
  const ROOM = { bigboard: "studio", summit: "studio", spin: "studio", hunted: "studio", longshot: "studio", spotlight: "studio", poker: "cardroom", canasta: "cardroom" };
  const KEY = "ace-view3d", PANEL_KEY = "ace-view3d-panel";
  const SOLO = new URL("../hangout/solo.js?v=20261229a", document.currentScript ? document.currentScript.src : location.href).href;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* fine */ } },
  };
  const S = { game: null, room: null, state: null, api: null, on: store.get(KEY) === "1", view: null, loading: null, failed: "", panel: store.get(PANEL_KEY) !== "0", btn: null, layer: null };

  if (window.AceRoom && AceRoom.start) {
    const start = AceRoom.start;
    AceRoom.start = cfg => {
      if (cfg && ROOM[cfg.game] && typeof cfg.render === "function") {
        S.game = cfg.game; S.room = ROOM[cfg.game];
        const render = cfg.render;
        cfg.render = function (s, api) {
          const out = render.apply(this, arguments);
          try { seen(s, api); } catch (e) { console.warn("3D view:", e); }
          return out;
        };
        css();
        new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] });
      }
      return start(cfg);
    };
  }

  const code = () => (new URLSearchParams(location.search).get("room") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  function seen(s, api) {
    S.state = s; S.api = api;
    button();
    if (S.view) S.view.feed(code(), s);
    sync();
  }
  const inStage = () => document.body.classList.contains("in-stage");

  // ---- The 3D button (in the stage's corner tools, next to Sound on) ----------------------------------------------------
  function button() {
    const tools = document.querySelector(".stage-tools");
    if (!tools || (S.btn && S.btn.isConnected)) return;
    const b = S.btn = document.createElement("button");
    b.type = "button";
    b.className = "stage-btn v3d-btn";
    b.title = "Show the game in 3D (the studio or the card room)";
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M12 12 20 7.5M12 12 4 7.5M12 12v9"/></svg><span>3D</span>';
    b.addEventListener("click", () => set(!S.on));
    tools.appendChild(b);
    paintBtn();
  }
  function paintBtn() {
    if (!S.btn) return;
    S.btn.setAttribute("aria-pressed", String(S.on));
    S.btn.classList.toggle("on", S.on);
    S.btn.querySelector("span").textContent = S.on ? "2D" : "3D";
    S.btn.title = S.on ? "Back to the normal 2D page" : "Show the game in 3D (the studio or the card room)";
  }
  function set(on) {
    S.on = on;
    S.failed = "";
    store.set(KEY, on ? "1" : "0");
    paintBtn();
    sync();
  }

  // ---- The layer: the 3D canvas, the docked board and its bar ----------------------------------------------------------
  function layer() {
    if (S.layer) return S.layer;
    const el = document.createElement("div");
    el.className = "v3d-layer";
    el.innerHTML = `<canvas class="v3d-canvas" aria-label="The game in 3D"></canvas>
      <div class="v3d-msg" hidden></div>
      <div class="v3d-bar" role="toolbar" aria-label="3D view">
        <button type="button" class="v3d-cam" title="Let the camera pick the shots again (drag the view to look round yourself)">Auto camera</button>
        <button type="button" class="v3d-start" hidden title="Start the show for everyone at the podiums">Start the show</button>
        <button type="button" class="v3d-panel" aria-expanded="true">Hide board</button>
        <button type="button" class="v3d-2d" title="Back to the normal 2D page">2D view</button>
      </div>`;
    document.body.appendChild(el);
    el.querySelector(".v3d-cam").addEventListener("click", () => S.view && S.view.auto());
    el.querySelector(".v3d-panel").addEventListener("click", () => { S.panel = !S.panel; store.set(PANEL_KEY, S.panel ? "1" : "0"); sync(); });
    // The 3D layer covers the stage's corner tools (where the 3D/2D toggle lives), so the bar carries its own way back
    // to 2D, plus a Start button for the host: with the board hidden there was otherwise no way to start from 3D.
    el.querySelector(".v3d-2d").addEventListener("click", () => set(false));
    el.querySelector(".v3d-start").addEventListener("click", () => { if (S.api) S.api.send("start"); });
    S.layer = el;
    return el;
  }
  function message(text) {
    const m = layer().querySelector(".v3d-msg");
    m.hidden = !text;
    m.textContent = text || "";
  }

  function sync() {
    const want = S.on && inStage() && S.room;
    const html = document.documentElement;
    html.classList.toggle("v3d-on", !!want && !S.failed);
    html.classList.toggle("v3d-nopanel", !!want && !S.panel);
    if (S.layer) {
      const b = S.layer.querySelector(".v3d-panel");
      b.textContent = S.panel ? "Hide board" : "Show board";
      b.setAttribute("aria-expanded", String(S.panel));
      // Start shows only for the host while the lobby is still open (the room's own state says both)
      const st = S.state;
      const go = S.layer.querySelector(".v3d-start");
      go.hidden = !(st && st.isHost && !st.started);
      go.textContent = S.room === "studio" ? "Start the show" : "Start the game";   // the card room deals games, not shows
    }
    if (!want || S.failed) { if (S.view) S.view.active(false); return; }
    layer();
    dock();
    if (S.view) { S.view.active(true); return; }
    if (S.loading) return;
    message("Setting up the 3D room…");
    S.loading = import(SOLO).then(m => m.mount({
      canvas: S.layer.querySelector(".v3d-canvas"), room: S.room, game: S.game,
      me: { id: window.AceLive ? AceLive.playerId() : "me", name: window.AceLive ? AceLive.name() : "" },
      send: (type, extra) => (S.api ? S.api.send(type, extra) : Promise.resolve(false)),
      toast: t => window.AceStage && AceStage.toast(t),
    })).then(view => {
      S.view = view;
      view.onCam = mode => S.layer.querySelector(".v3d-cam").classList.toggle("hot", mode === "free");
      message("");
      if (S.state) view.feed(code(), S.state);
      sync();
      dock();
    }).catch(e => {
      console.warn("3D view:", e);
      S.loading = null;
      S.failed = e && e.message === "no-webgl"
        ? "This browser can't show 3D (WebGL is off or not supported), so the game stays in 2D. Turning on hardware acceleration usually fixes it."
        : "The 3D room couldn't load, so the game stays in 2D. Try again later.";
      if (window.AceStage) AceStage.toast(S.failed);
      S.on = false; store.set(KEY, "0"); paintBtn();
      S.failed = "";
      sync();
    });
  }

  // The board column goes into a panel: same element, same buttons, only smaller (CSS zoom keeps clicks exact).
  function dock() {
    const col = document.querySelector("#gameView .board-col");
    if (!col) return;
    const phone = innerWidth < 700 && innerHeight > innerWidth;
    const w = phone ? innerWidth : Math.max(330, Math.min(520, innerWidth * 0.36));
    const design = phone ? Math.max(innerWidth, 500) : 820;  // lay the board out as if it had this much room
    const z = Math.min(1, w / design);
    const h = phone ? innerHeight * 0.6 : innerHeight - 80 - 64;
    const st = document.documentElement.style;
    st.setProperty("--v3d-w", design + "px");
    st.setProperty("--v3d-z", z.toFixed(3));
    st.setProperty("--v3d-h", Math.round(h / z) + "px");
    if (S.view) S.view.frame({ right: !phone && S.panel ? w + 24 : 0 });
  }
  addEventListener("resize", () => { if (document.documentElement.classList.contains("v3d-on")) dock(); });
  document.addEventListener("visibilitychange", () => { if (S.view) S.view.active(!document.hidden && document.documentElement.classList.contains("v3d-on")); });

  function css() {
    if (document.getElementById("v3d-css")) return;
    const s = document.createElement("style");
    s.id = "v3d-css";
    s.textContent = `
.v3d-btn svg { width: 16px; height: 16px; flex: none; }
.v3d-btn { display: inline-flex; align-items: center; gap: 6px; }
.v3d-btn.on { border-color: color-mix(in srgb, var(--ace-accent, #8b7bff) 70%, transparent); color: #fff; }
.v3d-layer { display: none; }
html.v3d-on .v3d-layer { display: block; position: fixed; inset: 0; z-index: 30; pointer-events: none; }
html.v3d-on .v3d-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: auto; background: #120d0a; }
.v3d-msg { position: absolute; left: 50%; top: 45%; translate: -50% -50%; padding: 12px 18px; border-radius: 14px; background: rgba(14,12,20,.86);
  color: #eee; font: 600 15px/1.35 var(--ace-font, system-ui), sans-serif; max-width: min(420px, 86vw); text-align: center; }
.v3d-bar { position: absolute; right: 12px; bottom: 12px; display: flex; gap: 8px; pointer-events: auto; }
.v3d-bar button { font: 700 12px/1 var(--ace-font-display, Rajdhani, system-ui), sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #eee;
  background: rgba(18,16,24,.86); border: 1px solid rgba(255,255,255,.16); border-radius: 999px; padding: 10px 14px; cursor: pointer; }
.v3d-bar button:hover { border-color: rgba(255,255,255,.32); }
.v3d-bar button[hidden] { display: none; }
.v3d-start { border-color: var(--ace-accent, #8b7bff) !important; background: color-mix(in srgb, var(--ace-accent, #8b7bff) 55%, #121018) !important; color: #fff !important; }
.v3d-cam { display: none; }
.v3d-cam.hot { display: block; border-color: var(--ace-accent, #8b7bff) !important; }
html.v3d-on body.in-stage #gameView .board-col {
  position: fixed !important; right: 12px; bottom: 58px; z-index: 31; margin: 0 !important;
  width: var(--v3d-w) !important; zoom: var(--v3d-z) !important; min-height: 0 !important; max-height: var(--v3d-h);
  overflow: auto; overscroll-behavior: contain; justify-content: flex-start !important;
  background: rgba(16,13,20,.9); border: 1px solid rgba(255,255,255,.12); border-radius: 18px; padding: 14px; box-sizing: border-box;
  box-shadow: 0 18px 50px rgba(0,0,0,.45);
}
html.v3d-on.v3d-nopanel body.in-stage #gameView .board-col { visibility: hidden; pointer-events: none; }
@media (max-width: 699px) and (orientation: portrait) {
  html.v3d-on .v3d-canvas { bottom: auto; height: 40%; }
  html.v3d-on body.in-stage #gameView .board-col { right: 0; bottom: 0; border-radius: 16px 16px 0 0; padding: 10px; }
  html.v3d-on.v3d-nopanel .v3d-canvas { height: 100%; }
  .v3d-bar { bottom: auto; top: calc(40% - 50px); right: 10px; }
  html.v3d-on.v3d-nopanel .v3d-bar { top: auto; bottom: 12px; }
}`;
    document.head.appendChild(s);
  }

  return { get on() { return S.on; }, set, get view() { return S.view; } };
})();
