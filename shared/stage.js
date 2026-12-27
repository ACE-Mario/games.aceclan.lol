// The game-first "stage" shared by every game: while a game is on, the site header and footer
// go away, the game fills the screen, the side panel (room, players, leader tools, log, rules)
// becomes a drawer behind a Room button, and each new log line pops up for a few seconds.
//
//   AceStage.mount({ root: gameViewEl, panel: panelEl, log: logEl, label: "Room" });
//   AceStage.unmount();      // back to the normal page (start screen)
//
// Needs shared/stage.css. Pages set the backdrop with a class on <body>: stage-felt, stage-desk,
// stage-night, stage-studio (see stage.css), or their own background.
window.AceStage = (() => {
  "use strict";
  let built = null;

  function soundTwin() {
    const sound = document.querySelector(".sitebar .sound-btn");
    if (!sound) return null;
    const twin = document.createElement("button");
    twin.type = "button";
    twin.className = "stage-btn stage-sound";
    const copy = () => {
      const [icon, ...words] = sound.textContent.split(" ");   // "🔊 Sound on": phones show only the icon
      twin.replaceChildren(icon, " ");
      const label = document.createElement("span");
      label.className = "stage-sound-label";
      label.textContent = words.join(" ");
      twin.append(label);
      twin.setAttribute("aria-pressed", sound.getAttribute("aria-pressed") || "false");
      twin.title = sound.textContent;
    };
    twin.addEventListener("click", () => { sound.click(); copy(); });
    copy();
    return twin;
  }

  // The home page from this game: the page's own top-bar logo link when it has one, otherwise one folder up
  // per level (games sit in category folders, /party/sketch/, so a bare "../" would land on /party/, which
  // doesn't exist). Relative, so it also works inside Discord's /.proxy/ paths.
  function homeHref() {
    const logo = document.querySelector("a.ace[href]");
    if (logo) return logo.getAttribute("href");
    const id = window.AcePaths && AcePaths.id(location.pathname);
    return window.AcePaths && AcePaths.cat(id) ? "../../" : "../";
  }

  function mount(opts) {
    const root = opts.root, panel = opts.panel;
    document.body.classList.add("in-stage");
    if (built) return built;

    const tools = document.createElement("div");
    tools.className = "stage-tools";
    tools.innerHTML = '<a class="stage-btn stage-home" href="' + homeHref() + '">ACE<span>.</span>Games</a>';
    const twin = soundTwin();
    if (twin) tools.appendChild(twin);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "stage-btn stage-drawer-btn";
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span></span>';
    btn.querySelector("span").textContent = opts.label || "Room";
    const shade = document.createElement("div");
    shade.className = "stage-shade";
    const setOpen = open => {
      document.body.classList.toggle("stage-open", open);
      btn.setAttribute("aria-expanded", String(open));
      if (open && panel) panel.scrollTop = 0;
    };
    btn.addEventListener("click", () => setOpen(!document.body.classList.contains("stage-open")));
    shade.addEventListener("click", () => setOpen(false));
    document.addEventListener("keydown", e => { if (e.key === "Escape") setOpen(false); });
    if (panel) panel.classList.add("stage-drawer");
    root.append(tools, btn, shade);

    const toasts = document.createElement("div");
    toasts.className = "stage-toasts";
    toasts.setAttribute("aria-hidden", "true");
    document.body.appendChild(toasts);
    if (opts.log) watchLog(opts.log, toasts);

    built = { tools, btn, shade, toasts, setOpen };
    if (document.body.classList.contains("stage-fit")) fitToScreen(root.querySelector(".board-col"));
    return built;
  }

  // The newest log line (the first <li>) pops up on the stage.
  function watchLog(log, toasts) {
    let last = null;
    new MutationObserver(() => {
      const li = log.firstElementChild;
      const text = li ? li.textContent.trim() : "";
      if (last === null) { last = text; return; }       // the first fill is old news
      if (!text || text === last) return;
      last = text;
      toast(text, li.className || "", toasts);
    }).observe(log, { childList: true, subtree: true, characterData: true });
  }

  function toast(text, kind = "", box) {
    box = box || (built && built.toasts);
    if (!box) return;
    const t = document.createElement("div");
    t.className = "stage-toast " + kind;
    t.textContent = text;
    box.prepend(t);
    while (box.children.length > 1) box.lastChild.remove();
    setTimeout(() => t.remove(), 3800);
  }

  // Pages with <body class="stage-fit">: shrink the board column so the whole game fits the
  // window with no scrolling (Discord Activity panels, small laptop screens). It never grows
  // past normal size and never shrinks below 45%. CSS zoom keeps clicks and layout exact.
  function fitToScreen(col) {
    if (!col) return;
    let frame = 0, z = 1;
    const fit = () => {
      frame = 0;
      if (!document.body.classList.contains("in-stage")) { col.style.zoom = ""; col.style.width = ""; z = 1; return; }
      // Keep the column's layout width what it would be at full size, so shrinking it doesn't
      // make width-driven parts (tables, grids) taller; it then shows narrower, centred.
      const parent = col.parentElement, ps = getComputedStyle(parent);
      const base = parent.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight);
      const top = col.getBoundingClientRect().top + window.scrollY;
      const natural = col.scrollHeight;                    // scrollHeight is in unzoomed px
      const room = window.innerHeight - Math.max(0, top) - 8;
      const next = Math.max(0.45, Math.min(1, room / Math.max(1, natural)));
      if (Math.abs(next - z) > 0.01) {
        z = next;
        col.style.zoom = z === 1 ? "" : z.toFixed(3);
        col.style.marginInline = z === 1 ? "" : "auto";
      }
      // Always follow the window's width, even when the zoom stays the same, so a resized
      // Discord panel or a turned phone doesn't keep the old (too wide) column.
      col.style.width = z === 1 ? "" : base + "px";
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(fit); };
    new MutationObserver(soon).observe(col, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
    window.addEventListener("resize", soon);
    soon();
  }

  function open(on = true) { if (built) built.setOpen(on); }

  function unmount() {
    document.body.classList.remove("in-stage", "stage-open");
  }

  return { mount, unmount, toast, open };
})();
