// ACE Senseless input: key rebinding and controllers.
//
// Rebinding works as a translator in front of everything else: a capture listener on window sees each real key
// first, looks up which action it's bound to, and sends that action's usual key instead (ACTIONS[].code). So the
// game (game.js) and the hand signals (signals/) only ever see the usual keys, whatever the player picked.
//
// Controllers (standard mapping): left stick moves, right stick looks (or aims the signals wheel), buttons press the
// action's usual key the same way, so holds (signals wheel, ping/mark, tap/lead) work like the keyboard. While a menu
// or panel is open the d-pad / left stick move the focus, A presses, B goes back.
import { ACTIONS, settings, bindsOf } from "./settings.js?v=20261223m";

const fake = new WeakSet();
function send(type, code, extra = {}) {
  const key = code === "Space" ? " " : code.startsWith("Key") ? code.slice(3).toLowerCase() : code.startsWith("Digit") ? code.slice(5) : code;
  const e = new KeyboardEvent(type, Object.assign({ code, key, bubbles: true, cancelable: true }, extra));
  fake.add(e);
  return dispatchEvent(e);
}
const typing = e => { const t = e.target; return t && t.tagName && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable); };

export function makeInput({ ui = () => null, onPause = () => {}, onAny = () => {} } = {}) {
  let alive = true;
  let capture = null;                    // rebinding: fn(code) gets the next key or mouse button
  const downAs = new Map();              // real code -> the usual code we sent for it (so keyup matches)

  function mapOf() {
    const m = new Map(), usual = new Set();
    for (const a of ACTIONS) { usual.add(a.code); for (const c of bindsOf(a.id)) if (c && !m.has(c)) m.set(c, a.code); }
    return { m, usual };
  }
  let map = mapOf();
  const remap = () => { map = mapOf(); };
  addEventListener("senseless-settings", remap);

  function onKey(e) {
    if (fake.has(e) || !alive) return;
    onAny("key");
    if (capture && e.type === "keydown") {
      e.preventDefault(); e.stopImmediatePropagation();
      const fn = capture; capture = null;
      fn(e.code === "Escape" ? null : e.code);
      return;
    }
    if (capture) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (typing(e)) return;
    if (e.type === "keyup" && downAs.has(e.code)) {
      const was = downAs.get(e.code); downAs.delete(e.code);
      if (was === e.code) return;
      e.stopImmediatePropagation();
      if (!send("keyup", was)) e.preventDefault();
      return;
    }
    const to = map.m.get(e.code);
    if (to) {
      if (e.type === "keydown") downAs.set(e.code, to);
      if (to === e.code) return;
      e.stopImmediatePropagation();
      if (!send(e.type, to, { repeat: e.repeat })) e.preventDefault();
      return;
    }
    if (map.usual.has(e.code)) { e.stopImmediatePropagation(); if (e.code === "Space") e.preventDefault(); }   // a usual key the player moved elsewhere
  }
  addEventListener("keydown", onKey, true);
  addEventListener("keyup", onKey, true);
  const onMouse = e => {
    if (!capture) return;
    if (e.button === 0 && e.target.closest && e.target.closest("button")) return;   // clicking "Cancel"
    e.preventDefault(); e.stopImmediatePropagation();
    const fn = capture; capture = null;
    fn("Mouse" + e.button);
  };
  addEventListener("mousedown", onMouse, true);
  // Mouse buttons bound to actions (Mouse3/Mouse4 side buttons, middle click)
  const onMouseAct = e => {
    if (capture || !alive) return;
    const to = map.m.get("Mouse" + e.button);
    if (!to || !document.pointerLockElement) return;
    e.preventDefault();
    send(e.type === "mousedown" ? "keydown" : "keyup", to);
  };
  addEventListener("mousedown", onMouseAct);
  addEventListener("mouseup", onMouseAct);

  // ---- Controllers ------------------------------------------------------------------------------------------------
  const pad = { connected: false, id: "", move: [0, 0], look: [0, 0], used: false };
  const prev = [];
  const PADMAP = Object.fromEntries(ACTIONS.filter(a => a.pad != null).map(a => [a.pad, a.code]));
  PADMAP[7] = "KeyE";       // RT uses too
  let navT = 0, lastNav = "";
  const dz = v => { const d = settings.deadzone; const a = Math.abs(v); return a < d ? 0 : Math.sign(v) * ((a - d) / (1 - d)); };

  function poll(dt) {
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    const g = pads.find(p => p.mapping === "standard") || pads[0];
    pad.connected = !!g;
    if (!g) { pad.move = [0, 0]; pad.look = [0, 0]; return; }
    pad.id = g.id;
    const ax = i => dz(g.axes[i] || 0);
    const bt = i => !!(g.buttons[i] && (g.buttons[i].pressed || g.buttons[i].value > 0.5));
    const lx = ax(0), ly = ax(1), rx = ax(2), ry = ax(3);
    const any = Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) > 0 || g.buttons.some(b => b.pressed);
    if (any) { pad.used = true; onAny("pad"); }
    const open = ui();                       // an open menu/panel element, or null
    const press = i => bt(i) && !prev[i];
    if (open) {
      pad.move = [0, 0]; pad.look = [0, 0];
      // d-pad / stick move the focus; A presses; B backs out; Menu closes
      let dir = bt(12) || ly < -0.6 ? "up" : bt(13) || ly > 0.6 ? "down" : bt(14) || lx < -0.6 ? "left" : bt(15) || lx > 0.6 ? "right" : "";
      navT -= dt;
      if (dir && (dir !== lastNav || navT <= 0)) { navT = dir === lastNav ? 0.12 : 0.38; nav(open, dir); }
      lastNav = dir;
      if (press(0)) { const f = document.activeElement; if (f && open.contains(f) && f !== document.body) f.click(); else nav(open, "down"); }
      if (press(1)) { send("keydown", "Escape"); send("keyup", "Escape"); }
      if (press(9)) onPause(true);
      // the keypad's digits: X/Y/LB/RB don't type, but the dial turns with LB/RB
      if (press(4)) { send("keydown", "ArrowLeft"); send("keyup", "ArrowLeft"); }
      if (press(5)) { send("keydown", "ArrowRight"); send("keyup", "ArrowRight"); }
    } else {
      pad.move = [lx, ly];
      pad.look = [rx, ry];
      if (press(9)) onPause(false);
      for (const [i, code] of Object.entries(PADMAP)) {
        const b = bt(+i);
        if (b && !prev[i]) send("keydown", code);
        else if (!b && prev[i]) send("keyup", code);
      }
      // aim the signals wheel with the right stick while Y is held
      if (bt(3)) { try { const S = window.__slSignals; if (S && S.wheel && S.wheel.open) S.wheel.steer(rx, ry, true); } catch { /* no wheel */ } }
    }
    g.buttons.forEach((b, i) => { prev[i] = bt(i); });
  }
  // release anything a pad still "holds" when a menu opens
  function releaseAll() {
    for (const [i, code] of Object.entries(PADMAP)) if (prev[i]) { send("keyup", code); prev[i] = false; }
  }

  function nav(box, dir) {
    const items = [...box.querySelectorAll("button:not([disabled]), input:not([disabled]), select, [tabindex='0'], a[href]")]
      .filter(el => el.offsetParent !== null && !el.closest("[hidden]"));
    if (!items.length) return;
    const cur = document.activeElement;
    if (!box.contains(cur) || cur === box) { items[0].focus(); return; }
    if ((dir === "left" || dir === "right") && cur.type === "range") {
      const st = +cur.step || 0.05;
      cur.value = Math.min(+cur.max, Math.max(+cur.min, +cur.value + (dir === "left" ? -st : st) * 2));
      cur.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const r0 = cur.getBoundingClientRect(), c0 = [r0.left + r0.width / 2, r0.top + r0.height / 2];
    let best = null, bs = 1e9;
    for (const el of items) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect(), c = [r.left + r.width / 2, r.top + r.height / 2];
      const dx = c[0] - c0[0], dy = c[1] - c0[1];
      const ok = dir === "up" ? dy < -4 : dir === "down" ? dy > 4 : dir === "left" ? dx < -4 : dx > 4;
      if (!ok) continue;
      const main = dir === "up" || dir === "down" ? Math.abs(dy) : Math.abs(dx);
      const side = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy);
      const score = main + side * 2.2;
      if (score < bs) { bs = score; best = el; }
    }
    if (best) { best.focus(); best.scrollIntoView?.({ block: "nearest" }); }
  }

  function rumble(strong = 0.6, ms = 260) {
    if (!settings.rumble) return;
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    try { g && g.vibrationActuator && g.vibrationActuator.playEffect("dual-rumble", { duration: ms, strongMagnitude: strong, weakMagnitude: strong * 0.7 }); } catch { /* no rumble */ }
  }

  let raf = 0, last = performance.now();
  const loop = () => {
    if (!alive) return;
    raf = requestAnimationFrame(loop);
    const now = performance.now();
    poll(Math.min(0.1, (now - last) / 1000));
    last = now;
  };
  raf = requestAnimationFrame(loop);

  return {
    pad, rumble, releaseAll, nav,
    /** Wait for the next key / mouse button (Esc cancels with null). */
    captureNext(fn) { capture = fn; },
    cancelCapture() { capture = null; },
    get capturing() { return !!capture; },
    destroy() {
      alive = false; cancelAnimationFrame(raf);
      removeEventListener("keydown", onKey, true); removeEventListener("keyup", onKey, true);
      removeEventListener("mousedown", onMouse, true);
      removeEventListener("mousedown", onMouseAct); removeEventListener("mouseup", onMouseAct);
      removeEventListener("senseless-settings", remap);
    },
  };
}
