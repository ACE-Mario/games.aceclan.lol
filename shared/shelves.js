// Category tabs over the shelves of game cards (home page and the Discord picker): "All", then one tab per shelf
// (Party games, Game shows...). Picking one shows just that shelf, so the page isn't one long wall of cards.
// The choice is remembered on this device. Cards keep their full blurb as a tooltip, since the cards show two lines.
window.AceShelves = {
  tabs(box) {
    if (!box || box.previousElementSibling?.classList.contains("shelf-tabs")) return;
    const shelves = [...box.querySelectorAll(":scope > .shelf")];
    box.querySelectorAll("a.game").forEach(a => {
      const p = a.querySelector(".body p");
      if (p && !a.title) a.title = p.textContent.trim();
    });
    if (shelves.length < 2) return;
    const key = "ace-shelf";
    const nav = document.createElement("nav");
    nav.className = "shelf-tabs";
    nav.setAttribute("aria-label", "Game categories");
    const kind = s => [...s.classList].find(c => c.startsWith("shelf-")) || "";
    const make = (id, label, n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.shelf = id;
      b.innerHTML = `<span></span>${n ? `<small>${n}</small>` : ""}`;
      b.firstChild.textContent = label;
      nav.appendChild(b);
    };
    make("all", "All games", 0);
    shelves.forEach(s => make(kind(s), s.querySelector(".shelf-head h2")?.textContent.trim() || "Games", s.querySelectorAll("a.game").length));
    const pick = (id, scroll) => {
      if (id !== "all" && !shelves.some(s => kind(s) === id)) id = "all";
      shelves.forEach(s => { s.hidden = id !== "all" && kind(s) !== id; });
      nav.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.shelf === id)));
      try { localStorage.setItem(key, id); } catch { /* blocked storage */ }
      if (scroll && nav.getBoundingClientRect().top < 0) nav.scrollIntoView({ block: "start" });
    };
    nav.addEventListener("click", e => {
      const b = e.target.closest("button[data-shelf]");
      if (b) pick(b.dataset.shelf, true);
    });
    // A link to a shelf that's on another tab ("Pick a party game" while Daily is picked) switches tab first, so it lands.
    const open = hash => {
      let t = null;
      try { t = hash.length > 1 && document.getElementById(decodeURIComponent(hash.slice(1))); } catch { /* bad hash */ }
      const s = t && t.closest(".shelf");
      if (!s || !s.hidden || !shelves.includes(s)) return null;
      pick(kind(s), false);
      return t;
    };
    document.addEventListener("click", e => {
      const a = e.target.closest?.('a[href^="#"]');
      if (a) open(a.hash);
    });
    box.before(nav);
    let saved = "all";
    try { saved = localStorage.getItem(key) || "all"; } catch { /* blocked storage */ }
    pick(saved, false);
    open(location.hash)?.scrollIntoView();   // opened as games.aceclan.lol/#h-party
  },
};
