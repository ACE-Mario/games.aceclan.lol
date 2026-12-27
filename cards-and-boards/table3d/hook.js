// ACE board games: the optional 3D view's switch. Load it before the game's own script:
//   <script src="../table3d/hook.js?v=..." data-game="snakes" data-host=".board-wrap"></script>
// It puts a "3D" button on the board, remembers the choice (localStorage "ace-3d-<game>"), and passes every room state
// the page renders (AceRoom.start's render) on to the 3D table. three.js and the 3D code only load once 3D is on; the
// 2D page keeps doing everything else (moves, buttons, panels), so switching back is instant.
(() => {
  "use strict";
  const me = document.currentScript;
  const game = me.dataset.game, hostSel = me.dataset.host;
  const base = new URL(".", me.src).href;
  const KEY = "ace-3d-" + game;
  let want = false;
  try { want = localStorage.getItem(KEY) === "1"; } catch (e) { /* private mode */ }
  let view = null, loading = null, lastS = null, lastApi = null, box = null, btn = null, failed = false;

  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = base + "table3d.css?v=20261224p";
  document.head.appendChild(css);

  function glOk() {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch (e) { return false; }
  }

  function message(title, text) {
    let m = box.querySelector(".t3d-msg");
    if (!m) { m = document.createElement("div"); m.className = "t3d-msg"; box.appendChild(m); }
    m.replaceChildren();
    const b = document.createElement("b"); b.textContent = title;
    const s = document.createElement("span"); s.textContent = text;
    m.append(b, s);
    if (failed) {
      const back = document.createElement("button");
      back.type = "button"; back.className = "btn"; back.textContent = "Back to 2D";
      back.addEventListener("click", () => set(false));
      m.appendChild(back);
    }
    return m;
  }

  function paint() {
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(want));
    btn.querySelector("span").textContent = want ? "2D" : "3D";
    btn.title = want ? "Back to the flat board" : "Show the game as a 3D table (orbit with a drag, zoom with the wheel or a pinch)";
  }

  function set(on) {
    want = !!on;
    try { localStorage.setItem(KEY, want ? "1" : "0"); } catch (e) { /* ignore */ }
    document.body.classList.toggle("t3d-on", want);
    document.body.classList.toggle("t3d-" + game, want);
    paint();
    if (!want) {
      if (view) view.show(false);
      if (box) box.hidden = true;
      failed = false;
      window.dispatchEvent(new Event("resize"));          // the 2D page re-lays its counters on the board
      return;
    }
    const host = document.querySelector(hostSel);
    if (!host) return;
    if (!box) {
      box = document.createElement("div");
      box.className = "t3d-view";
      host.appendChild(box);
    }
    box.hidden = false;
    if (view) { view.show(true); if (lastS) view.update(lastS, lastApi); return; }
    if (!glOk()) {
      failed = true;
      message("3D isn't available here", "This browser can't draw 3D graphics (WebGL is off or missing). The flat board still has everything.");
      return;
    }
    if (loading) return;
    const m = message("Setting up the table…", "");
    loading = import(base + "table3d.js?v=20261223b")
      .then(mod => mod.mount({ root: box, game, base }))
      .then(v => {
        view = v;
        m.remove();
        if (!want) view.show(false);
        if (lastS) view.update(lastS, lastApi);
      })
      .catch(e => {
        console.error("3D view failed", e);
        failed = true;
        loading = null;
        message("3D couldn't start", e && e.message === "nogl"
          ? "This browser couldn't start 3D graphics. Try turning on hardware acceleration, or use the flat board."
          : "Something went wrong loading the 3D table. The flat board still has everything.");
      });
  }

  // The button lives with the other corner buttons (Sound on, Room) once the game is on the full-screen stage, like the
  // card games' 3D button, so it never sits on the board's corner squares; before that, on the board itself.
  function placeButton() {
    if (!btn) return;
    const tools = document.querySelector(".stage-tools");
    const home = tools && document.body.classList.contains("in-stage") ? tools : document.querySelector(hostSel);
    if (!home || btn.parentNode === home) return;
    btn.className = home === tools ? "stage-btn v3d-btn t3d-tool" : "t3d-btn";
    home.appendChild(btn);
  }
  function addButton() {
    const host = document.querySelector(hostSel);
    if (!host || btn) return;
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "t3d-btn";
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg><span>3D</span>';
    btn.addEventListener("click", () => set(!want));
    host.appendChild(btn);
    paint();
    placeButton();
  }

  function hook() {
    if (!window.AceRoom || AceRoom.__t3d) return;
    AceRoom.__t3d = true;
    const start = AceRoom.start;
    AceRoom.start = cfg => {
      const render = cfg.render;
      cfg.render = (s, api) => {
        const out = render(s, api);
        lastS = s; lastApi = api;
        placeButton();
        if (view && want) view.update(s, api);
        return out;
      };
      return start(cfg);
    };
  }

  hook();
  const ready = () => { addButton(); if (want) set(true); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();
