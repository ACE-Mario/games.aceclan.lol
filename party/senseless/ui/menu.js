// ACE Senseless menu (Esc, the controller's Menu button, or the gear): Resume, How to play, Notes, Settings,
// Controls (rebind keys), Back to checkpoint, Leave. The game keeps going for the others while it's open.
import { settings, set, reset, ACTIONS, bindsOf, bind, onChange } from "./settings.js?v=20261223m";
import { keyName, padGlyph, roleBadge, ROLES } from "./icons.js?v=20261223m";
import { guideHtml } from "./guide.js?v=20261223m";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function makeMenu({ el, input, getRole, getNotes = () => [], hasMix = () => false, sfx = () => {}, onResume, onCheckpoint, onLeave }) {
  let page = null, tab = "controls", lastFocus = null;

  const slider = (k, label, min, max, step, fmtv = v => Math.round(v * 100) + "%") =>
    `<label class="sl-row"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" data-k="${k}" value="${settings[k]}"><output>${fmtv(settings[k])}</output></label>`;
  const tick = (k, label, hint = "") =>
    `<label class="sl-row tick"><span>${label}${hint ? `<small>${hint}</small>` : ""}</span><input type="checkbox" class="sl-switch" data-k="${k}" ${settings[k] ? "checked" : ""}></label>`;
  const choice = (k, label, opts, hint = "") =>
    `<div class="sl-row"><span>${label}${hint ? `<small>${hint}</small>` : ""}</span><div class="sl-seg" data-k="${k}">${opts.map(([v, t]) => `<button type="button" data-v="${v}" class="${String(settings[k]) === String(v) ? "on" : ""}">${t}</button>`).join("")}</div></div>`;
  const FMT = { fov: v => Math.round(v) + "°", camDist: v => (+v).toFixed(1) + " m", sens: v => (+v).toFixed(2) + "×", padSens: v => (+v).toFixed(2) + "×",
    uiScale: v => Math.round(v * 100) + "%", textSize: v => Math.round(v * 100) + "%", narrationRate: v => (+v).toFixed(2) + "×", deadzone: v => Math.round(v * 100) + "%" };

  function settingsHtml() {
    const role = getRole();
    const deaf = role === "deaf";
    const tabs = [["controls", "Controls"], ["camera", "Camera"], ["video", "Video"], ["audio", "Audio"], ["access", "Accessibility"]];
    let body = "";
    if (tab === "controls") body = `
      ${slider("sens", "Mouse look speed", 0.2, 3, 0.05, FMT.sens)}
      ${tick("invert", "Invert mouse up / down")}
      ${tick("toggleSneak", "Crouch is a toggle", "Off: hold to crouch")}
      <h4>Controller</h4>
      ${slider("padSens", "Stick look speed", 0.3, 3, 0.05, FMT.padSens)}
      ${tick("padInvert", "Invert stick up / down")}
      ${slider("deadzone", "Stick dead zone", 0.05, 0.35, 0.01, FMT.deadzone)}
      ${tick("rumble", "Rumble", "Shakes on falls, zaps and taps")}
      <button type="button" class="btn sl-to-keys">Key bindings…</button>`;
    else if (tab === "camera") body = `
      ${slider("fov", "Field of view", 55, 100, 1, FMT.fov)}
      ${slider("camDist", "Camera distance", 1.8, 5, 0.1, FMT.camDist)}
      ${tick("headBob", "Head bob", "The camera sways a little as you walk")}
      ${settings.headBob ? slider("bob", "Head bob amount", 0.1, 1.5, 0.05) : ""}`;
    else if (tab === "video") body = `
      ${choice("graphics", "Graphics", [["auto", "Auto"], ["low", "Low"], ["high", "High"]], "Auto adjusts to keep it smooth. Low if your computer struggles")}
      ${tick("introCards", "Level intro cards", "The title card at the start of each level")}`;
    else if (tab === "audio") body = deaf
      ? `<p class="sl-mnote">You're deaf: the game plays no sound and no voices for you. Ripples and captions show what others hear.</p>
         ${slider("narration", "Spoken notes volume", 0, 1, 0.05)}`
      : `${slider("volume", "Master", 0, 1.5, 0.05)}
         ${slider("voice", "Voices", 0, 2, 0.05)}
         ${hasMix() ? `${slider("sfx", "Sound effects", 0, 1.5, 0.05)}${slider("ambience", "Ambience", 0, 1.5, 0.05)}${slider("music", "Music", 0, 1.5, 0.05)}${slider("ui", "Menu sounds", 0, 1.5, 0.05)}` : ""}
         ${slider("narration", role === "blind" ? "Narrator volume" : "Spoken notes volume", 0, 1, 0.05)}
         ${slider("narrationRate", "Narrator speed", 0.7, 1.6, 0.05, FMT.narrationRate)}`;
    else body = `
      ${slider("uiScale", "Interface size", 0.8, 1.4, 0.05, FMT.uiScale)}
      ${slider("textSize", "Caption and note text size", 0.85, 1.6, 0.05, FMT.textSize)}
      ${tick("contrast", "High contrast interface", "Solid dark panels behind every bit of text")}
      ${tick("reduceMotion", "Reduce motion", "No head bob, no camera sway, calmer cards")}
      ${tick("reduceFlash", "Reduce flashes", "Falls and zaps dim the screen instead of flashing it")}
      ${tick("help", "Show the controls bar")}`;
    return `<h3>Settings</h3>
      <nav class="sl-tabs">${tabs.map(([id, t]) => `<button type="button" data-tab="${id}" class="${tab === id ? "on" : ""}">${t}</button>`).join("")}</nav>
      <div class="sl-mbody">${body}</div>
      <footer><button type="button" class="btn sl-reset">Reset this page</button><button type="button" class="btn primary sl-back">Done</button></footer>`;
  }
  const PAGE_KEYS = { controls: ["sens", "invert", "toggleSneak", "padSens", "padInvert", "deadzone", "rumble"], camera: ["fov", "camDist", "headBob", "bob"],
    video: ["graphics", "introCards"], audio: ["volume", "voice", "sfx", "ambience", "music", "ui", "narration", "narrationRate"],
    access: ["uiScale", "textSize", "contrast", "reduceMotion", "reduceFlash", "help"] };

  function keysHtml() {
    const groups = [...new Set(ACTIONS.map(a => a.group))];
    return `<h3>Key bindings</h3>
      <p class="sl-mnote">Click a key, then press the new one (Esc cancels). A key can only do one thing. Mouse side buttons work too.</p>
      <div class="sl-mbody sl-binds">${groups.map(g => `<h4>${g}</h4>${ACTIONS.filter(a => a.group === g).map(a => {
        const b = bindsOf(a.id);
        return `<div class="sl-bind"><span>${esc(a.label)}</span>
          <button type="button" class="sl-key" data-a="${a.id}" data-s="0">${esc(keyName(b[0]))}</button>
          <button type="button" class="sl-key alt" data-a="${a.id}" data-s="1">${b[1] ? esc(keyName(b[1])) : "+"}</button>
          <span class="sl-bpad">${a.pad != null ? padGlyph(a.pad) : ""}</span></div>`;
      }).join("")}`).join("")}
      <div class="sl-bind fixed"><span>Menu</span><span class="sl-key">Esc</span><span></span><span class="sl-bpad">${padGlyph(9)}</span></div>
      <div class="sl-bind fixed"><span>Keypad pads, finger counts</span><span class="sl-key">1–9</span><span></span><span class="sl-bpad"></span></div>
      </div>
      <footer><button type="button" class="btn sl-reset-keys">Reset all keys</button><button type="button" class="btn primary sl-back-set">Back</button></footer>`;
  }

  function mainHtml() {
    const role = getRole(), R = ROLES[role];
    const notes = getNotes();
    return `<div class="sl-mhead">${roleBadge(role || "watch", 44)}<div><small>Menu</small><b>${R ? "You're " + R.name.toLowerCase() : "Watching"}</b></div></div>
      <p class="sl-mnote">The game keeps going for the others while this is open.</p>
      <div class="sl-mlist">
        <button type="button" class="btn primary sl-resume">Resume</button>
        <button type="button" class="btn" data-go="how">How to play</button>
        ${notes.length ? `<button type="button" class="btn" data-go="notes">Notes found (${notes.length})</button>` : ""}
        <button type="button" class="btn" data-go="settings">Settings</button>
        ${role ? `<button type="button" class="btn sl-cp">Back to last checkpoint</button>` : ""}
        <button type="button" class="btn sl-leave">Leave game</button>
      </div>`;
  }
  function notesHtml() {
    const notes = getNotes();
    return `<h3>Notes found</h3><div class="sl-mbody sl-notes">${notes.length ? notes.map(n => `<div class="sl-nrow"><small>${esc(n.level)}</small><p>${esc(n.text)}</p></div>`).join("") : "<p class='sl-mnote'>Nothing yet.</p>"}</div>
      <footer><span></span><button type="button" class="btn primary sl-back">Back</button></footer>`;
  }
  function howHtml() {
    return `<div class="sl-mbody">${guideHtml(getRole())}</div><footer><span></span><button type="button" class="btn primary sl-back">Back</button></footer>`;
  }
  function leaveHtml() {
    return `<h3>Leave the game?</h3><p class="sl-mnote">Your team can't finish a level without you. You can rejoin with the same link while the room is open.</p>
      <footer><button type="button" class="btn sl-back">Stay</button><button type="button" class="btn danger sl-leave-yes">Leave</button></footer>`;
  }

  function draw(focusSel) {
    const html = page === "main" ? mainHtml() : page === "settings" ? settingsHtml() : page === "keys" ? keysHtml() : page === "how" ? howHtml() : page === "notes" ? notesHtml() : leaveHtml();
    el.innerHTML = `<div class="sl-menu sl-m-${page}" role="dialog" aria-modal="true" aria-label="Menu">${html}</div>`;
    el.hidden = false;
    wire();
    const f = (focusSel && el.querySelector(focusSel)) || el.querySelector(".sl-resume, .sl-tabs .on, .sl-key, .sl-back, .btn.primary");
    f && f.focus({ preventScroll: true });
  }
  function wire() {
    const q = s => el.querySelector(s);
    // menu sounds (sounds.ui from sounds.js; silent for the deaf and before the start click)
    el.querySelectorAll("button").forEach(b => {
      b.addEventListener("mouseenter", () => sfx("hover"));
      b.addEventListener("focus", () => { if (b.matches(":focus-visible")) sfx("hover"); });
      b.addEventListener("click", () => sfx(b.matches(".sl-back, .sl-back-set") ? "back" : b.matches("[data-tab], .sl-seg button") ? "select" : "click"));
    });
    let tickT = 0;
    el.querySelectorAll("input[type=range]").forEach(r => r.addEventListener("input", () => { const n = performance.now(); if (n - tickT > 70) { tickT = n; sfx("tick"); } }));
    el.querySelectorAll("input[type=checkbox]").forEach(c => c.addEventListener("change", () => sfx("toggle")));
    q(".sl-resume")?.addEventListener("click", close);
    el.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => go(b.dataset.go)));
    q(".sl-cp")?.addEventListener("click", () => { onCheckpoint(); close(); });
    q(".sl-leave")?.addEventListener("click", () => go("leave"));
    q(".sl-leave-yes")?.addEventListener("click", () => onLeave());
    el.querySelectorAll(".sl-back").forEach(b => b.addEventListener("click", () => go(page === "keys" ? "settings" : "main")));
    q(".sl-back-set")?.addEventListener("click", () => go("settings"));
    q(".sl-to-keys")?.addEventListener("click", () => go("keys"));
    el.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => { tab = b.dataset.tab; draw(`[data-tab=${tab}]`); }));
    q(".sl-reset")?.addEventListener("click", () => { reset(PAGE_KEYS[tab]); draw(`[data-tab=${tab}]`); });
    q(".sl-reset-keys")?.addEventListener("click", () => { reset(["binds"]); draw(".sl-reset-keys"); });
    el.querySelectorAll("input[data-k]").forEach(inp => inp.addEventListener("input", () => {
      const k = inp.dataset.k;
      const v = inp.type === "checkbox" ? inp.checked : +inp.value;
      set(k, v);
      const o = inp.parentElement.querySelector("output");
      if (o) o.textContent = (FMT[k] || (x => Math.round(x * 100) + "%"))(v);
      if (k === "headBob") draw(`[data-k=headBob]`);
    }));
    el.querySelectorAll(".sl-seg").forEach(seg => seg.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
      set(seg.dataset.k, b.dataset.v);
      seg.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    })));
    el.querySelectorAll(".sl-key[data-a]").forEach(b => b.addEventListener("click", () => {
      b.classList.add("wait"); b.textContent = "Press a key…";
      input.captureNext(code => {
        if (code !== null) { bind(b.dataset.a, +b.dataset.s, code); sfx("confirm"); } else sfx("back");
        draw(`.sl-key[data-a=${b.dataset.a}][data-s="${b.dataset.s}"]`);
      });
    }));
    el.querySelectorAll(".sl-key.alt[data-a]").forEach(b => b.addEventListener("contextmenu", e => { e.preventDefault(); bind(b.dataset.a, 1, null); draw(); }));
  }
  function go(p) { if (input.capturing) input.cancelCapture(); page = p; draw(); }

  function open(p = "main") {
    if (!page) lastFocus = document.activeElement;
    input.releaseAll();
    document.exitPointerLock?.();
    if (!el.innerHTML) sfx("open");
    page = p;
    draw();
  }
  function close() {
    if (!page) return;
    if (input.capturing) input.cancelCapture();
    page = null;
    sfx("close");
    el.hidden = true;
    el.innerHTML = "";
    if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch { /* gone */ }
    onResume();
  }
  // Esc: back one page, or close
  const onKey = e => {
    if (!page || e.code !== "Escape" || input.capturing) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (page === "main") close(); else go(page === "keys" ? "settings" : "main");
  };
  addEventListener("keydown", onKey);
  const off = onChange(() => {});
  return {
    open, close, toggle: () => (page ? close() : open()),
    get isOpen() { return !!page; },
    destroy() { removeEventListener("keydown", onKey); off(); el.innerHTML = ""; },
  };
}
