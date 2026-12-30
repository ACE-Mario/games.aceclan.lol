// ACE Tabletop keyboard shortcuts: ONE list for the 2D table (together/dnd) and the Hangout Walk-in Dungeon (3D).
// Both read window.ACE_KEYS, so a key means the same thing wherever you press it, and "?" shows the same card.
// Change a key here AND in the handler (dnd.js onKey / hangout/rooms/dungeon.js onKey); the card is built from this list.
(function () {
  "use strict";
  // where: "both", "2d" or "3d". dm: only the DM sees it on their card.
  const GROUPS = [
    { title: "Everyone", keys: [
      ["R", "Roll dice", "both"],
      ["C", "Your character sheet", "both"],
      ["V", "Switch between the 3D dungeon and the 2D map", "3d+"],
      ["N", "End your turn", "both"],
      ["G", "Ping a spot (or Alt+click)", "2d"],
      ["U", "Ruler: measure a distance", "2d"],
      ["D", "Draw a spell area or a note on the map", "2d"],
      ["X", "Rub out drawings", "2d"],
      ["H", "Find your token (again: the next one)", "2d"],
      ["Arrows", "Move the token you picked one square", "2d"],
      ["Space + drag", "Move the map", "2d"],
      ["Esc", "Close what's open, or go back", "both"],
      ["?", "This card", "both"],
    ] },
    { title: "In the 3D dungeon", keys: [
      ["Click", "Move your mini to a square (or open a door)", "3d"],
      ["W A S D", "Slide the table (walking view: walk)", "3d"],
      ["Q / E", "Turn the table", "3d"],
      ["Space", "Back to your mini", "3d"],
      ["H", "Low walls: see into every room (2.5D view)", "3d"],
      ["E", "Walking view: open a door or use something", "3d"],
      ["Wheel", "Zoom", "3d"],
      ["T or Enter", "Chat", "3d"],
      ["M", "Mute your mic", "3d"],
    ] },
    { title: "DM", dm: true, keys: [
      ["N", "Next turn, whoever's it is (Shift+N: back one)", "both"],
      ["B", "Build the map", "both"],
      ["F", "Fog of war brush", "2d"],
      ["W", "Walls and doors", "2d"],
      ["L", "Ready tokens", "2d"],
      ["K", "Triggers", "2d"],
      ["Delete", "Delete the tokens you picked", "2d"],
      ["Ctrl+A", "Pick every token", "2d"],
    ] },
    { title: "While building", dm: true, keys: [
      ["1 to 8", "Pick a build tool", "3d"],
      ["R", "Turn the prop you're placing", "both"],
      ["[ and ]", "Smaller or bigger brush", "both"],
      ["V", "Look down from above", "3d"],
      ["Ctrl+Z / Ctrl+Y", "Undo / redo", "both"],
      ["Esc", "Stop building", "3d"],
    ] },
  ];
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fits = (where, view) => where === "both" || where === view || (where === "3d+" && (view === "3d" || view === "2d-in-3d"))
    || (where === "2d" && view === "2d-in-3d");
  /** The shortcut card's HTML. view: "2d" (the table page), "2d-in-3d" (the 2D map opened from the dungeon) or "3d". */
  function card(view, dm) {
    const groups = GROUPS.filter(g => !g.dm || dm).map(g => ({ ...g, keys: g.keys.filter(k => fits(k[2], view)) })).filter(g => g.keys.length);
    const kbd = k => k.split(/( \/ | or | and | \+ | to )/).map(p => /^( \/ | or | and | \+ | to )$/.test(p) ? `<span>${esc(p)}</span>` : `<kbd>${esc(p)}</kbd>`).join("");
    return `<div class="ace-keys-card" role="document">
      <header><h2>Keyboard shortcuts</h2><p>The same keys work on the 2D map and in the 3D dungeon.</p></header>
      <div class="ace-keys-cols">${groups.map(g => `<section><h3>${esc(g.title)}</h3><dl>${g.keys.map(([k, what, where]) =>
        `<div><dt>${kbd(k)}</dt><dd>${esc(what)}</dd></div>`).join("")}</dl></section>`).join("")}</div>
      <footer><button type="button" data-keys-close>Got it</button><span>Press <kbd>?</kbd> any time to see this again.</span></footer>
    </div>`;
  }
  const CSS = `.ace-keys{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;background:#0009;padding:16px;font:14px/1.35 system-ui,sans-serif}
.ace-keys-card{background:#17171f;color:#eee;border:1px solid #ffffff26;border-radius:14px;box-shadow:0 20px 60px #000a;width:min(860px,100%);box-sizing:border-box;max-height:calc(100vh - 32px);overflow:auto;padding:18px 20px}
.ace-keys-card header h2{margin:0;font-size:20px}.ace-keys-card header p{margin:2px 0 12px;color:#aab}
.ace-keys-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:6px 22px}
.ace-keys-card h3{margin:8px 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#f5c451}
.ace-keys-card dl{margin:0}.ace-keys-card dl>div{display:grid;grid-template-columns:auto 1fr;gap:12px;padding:3px 0;border-bottom:1px solid #ffffff10}
.ace-keys-card dt{white-space:nowrap;min-width:64px}.ace-keys-card dt span{color:#889;font-size:12px}.ace-keys-card dd{margin:0;color:#ddd}
.ace-keys-card kbd{display:inline-block;min-width:1.4em;text-align:center;padding:1px 6px;border-radius:5px;background:#2a2a36;border:1px solid #ffffff2e;border-bottom-width:2px;font:600 12px/1.5 ui-monospace,monospace;color:#fff}
.ace-keys-card footer{display:flex;align-items:center;gap:12px;margin-top:14px;color:#aab;font-size:13px}
.ace-keys-card footer button{background:#f5c451;color:#111;border:0;border-radius:8px;padding:7px 16px;font-weight:700;cursor:pointer}`;
  let box = null;
  /** Show (or hide, if it's up) the card. Returns true when it's showing. */
  function toggle(view, dm) {
    if (box) { close(); return false; }
    if (!document.getElementById("ace-keys-css")) {
      const s = document.createElement("style");
      s.id = "ace-keys-css";
      s.textContent = CSS;
      document.head.appendChild(s);
    }
    box = document.createElement("div");
    box.className = "ace-keys";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Keyboard shortcuts");
    box.innerHTML = card(view, dm);
    box.addEventListener("click", e => { if (e.target === box || e.target.closest("[data-keys-close]")) close(); });
    document.body.appendChild(box);
    box.querySelector("[data-keys-close]").focus();
    return true;
  }
  function close() { if (box) { box.remove(); box = null; } }
  // Esc or ? closes it, and while it's up no other shortcut fires.
  addEventListener("keydown", e => {
    if (!box) return;
    if (e.key === "Escape" || e.key === "?") { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (e.key !== "Tab" && e.key !== "Enter" && e.key !== " ") e.stopImmediatePropagation();
  }, true);
  /** Is the key the "show me the shortcuts" key? */
  const isHelp = e => e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey;
  window.ACE_KEYS = { GROUPS, card, toggle, close, isHelp, get open() { return !!box; } };
})();
