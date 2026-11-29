// Draws playing cards for poker and canasta. A card code is rank + suit, like "As" (ace of
// spades) or "Td" (ten of diamonds); "JK" is a joker and "??" a face-down card. Canasta adds
// ":n" to tell the two decks apart ("As:1"); that part is ignored here.
// Suits are drawn as SVG shapes (one shared sprite), so cards look the same on every device.
// Cards 48px wide or more get proper pip layouts and illustrated court cards; 40-47px get a
// single big suit; smaller ones just rank and suit.
window.AceCards = (() => {
  "use strict";
  const SUIT = { s: "♠︎", h: "♥︎", d: "♦︎", c: "♣︎" };   // text style, for pretty()
  const SUIT_NAME = { s: "spades", h: "hearts", d: "diamonds", c: "clubs" };
  const RANK_NAME = { A: "Ace", K: "King", Q: "Queen", J: "Jack", T: "10" };

  // ---- The sprite: suit shapes, the ACE back emblem and the court-card gradients ---------
  const SPRITE = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">
  <defs>
    <linearGradient id="acecard-gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff2c4"/><stop offset=".55" stop-color="#f0cf78"/><stop offset="1" stop-color="#d9a83f"/>
    </linearGradient>
    <linearGradient id="acecard-crown" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffe9a3"/><stop offset="1" stop-color="#c8902a"/>
    </linearGradient>
    <symbol id="acecard-h" viewBox="0 0 100 100"><path d="M50 92C22 70 3 52 3 31 3 15 15 4 29 4c10 0 17 6 21 14 4-8 11-14 21-14 14 0 26 11 26 27 0 21-19 39-47 61z"/></symbol>
    <symbol id="acecard-d" viewBox="0 0 100 100"><path d="M50 2Q67 30 90 50 67 70 50 98 33 70 10 50 33 30 50 2z"/></symbol>
    <symbol id="acecard-s" viewBox="0 0 100 100"><path d="M50 3c13 20 45 37 45 60 0 14-11 22-22 22-9 0-16-5-19-10 1 10 5 17 13 22H33c8-5 12-12 13-22-3 5-10 10-19 10-11 0-22-8-22-22 0-23 32-40 45-60z"/></symbol>
    <symbol id="acecard-c" viewBox="0 0 100 100"><circle cx="50" cy="27" r="21"/><circle cx="26" cy="59" r="21"/><circle cx="74" cy="59" r="21"/><path d="M45 50h10c0 22 5 34 14 47H31c9-13 14-25 14-47z"/></symbol>
    <symbol id="acecard-emblem" viewBox="0 0 100 100">
      <path d="M50 4 96 50 50 96 4 50z" fill="none" stroke="#e9c46a" stroke-width="3"/>
      <path d="M50 14 86 50 50 86 14 50z" fill="#2a1d58" stroke="#8b74e8" stroke-width="1.5"/>
      <text x="50" y="59" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="26" letter-spacing="1" fill="#f2e3b3">ACE</text>
    </symbol>
  </defs></svg>`;
  function ensureSprite() {
    if (document.getElementById("acecard-sprite")) return;
    const box = document.createElement("div");
    box.id = "acecard-sprite";
    box.innerHTML = SPRITE;
    (document.body || document.documentElement).prepend(box);
  }
  const suit = (s, cls = "") => `<svg class="sv ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#acecard-${s}"/></svg>`;

  // ---- Pip layouts: [x%, y%, upside-down] inside the card's middle panel -----------------
  const L = 25, R = 75, C = 50;
  const PIPS = {
    2: [[C, 8], [C, 92, 1]],
    3: [[C, 8], [C, 50], [C, 92, 1]],
    4: [[L, 8], [R, 8], [L, 92, 1], [R, 92, 1]],
    5: [[L, 8], [R, 8], [C, 50], [L, 92, 1], [R, 92, 1]],
    6: [[L, 8], [R, 8], [L, 50], [R, 50], [L, 92, 1], [R, 92, 1]],
    7: [[L, 8], [R, 8], [C, 29], [L, 50], [R, 50], [L, 92, 1], [R, 92, 1]],
    8: [[L, 8], [R, 8], [C, 29], [L, 50], [R, 50], [C, 71, 1], [L, 92, 1], [R, 92, 1]],
    9: [[L, 8], [R, 8], [L, 36], [R, 36], [C, 50], [L, 64, 1], [R, 64, 1], [L, 92, 1], [R, 92, 1]],
    10: [[L, 8], [R, 8], [C, 22], [L, 36], [R, 36], [L, 64, 1], [R, 64, 1], [C, 78, 1], [L, 92, 1], [R, 92, 1]],
  };

  // ---- Court cards: a double-headed figure, like a real deck --------------------------------
  const HATS = {
    K: '<path d="M19 15V5l5.5 5L30 2l5.5 8L41 5v10z" fill="url(#acecard-crown)" stroke="#5a3d10" stroke-width=".8"/><circle cx="30" cy="5.5" r="1.4" fill="#e5484d"/><rect x="19" y="13" width="22" height="3" fill="#b07a1c"/>',
    Q: '<path d="M20 15Q22 6 30 5q8 1 10 10z" fill="url(#acecard-crown)" stroke="#5a3d10" stroke-width=".8"/><circle cx="30" cy="4" r="1.8" fill="#a78bfa" stroke="#5a3d10" stroke-width=".5"/><circle cx="24" cy="9" r="1" fill="#e5484d"/><circle cx="36" cy="9" r="1" fill="#e5484d"/>',
    J: '<path d="M19 15q1-9 12-10 9 0 10 10z" fill="#7c3aed" stroke="#2a1d58" stroke-width=".8"/><path d="M38 8q8-6 12-3-5 1-9 6z" fill="#e9c46a" stroke="#5a3d10" stroke-width=".6"/><rect x="19" y="13" width="22" height="2.6" fill="#e9c46a"/>',
  };
  function court(rank, s, red) {
    const robe = red ? "#c8102e" : "#23263a";
    const trim = red ? "#2a1d58" : "#7c3aed";
    const beard = rank === "K" ? '<path d="M24 24q6 8 12 0v3q-6 7-12 0z" fill="#8a5a2b"/>' : "";
    const hair = rank === "Q" ? '<path d="M21 16q-2 9 2 13M39 16q2 9-2 13" stroke="#8a5a2b" stroke-width="3" fill="none" stroke-linecap="round"/>' : "";
    const half = `
      <path d="M6 45q2-14 24-16 22 2 24 16z" fill="${robe}"/>
      <path d="M6 45q2-14 24-16 22 2 24 16" fill="none" stroke="#e9c46a" stroke-width="1.6"/>
      <path d="M22 30l8 11 8-11" fill="none" stroke="${trim}" stroke-width="2.4"/>
      <path d="M14 40h7M39 40h7" stroke="#e9c46a" stroke-width="1.2"/>
      ${hair}<circle cx="30" cy="20" r="8" fill="#f3d2ad" stroke="#7a5532" stroke-width=".6"/>
      <circle cx="27.2" cy="19.5" r=".9" fill="#2a1d14"/><circle cx="32.8" cy="19.5" r=".9" fill="#2a1d14"/>
      <path d="M28 23.5q2 1.2 4 0" stroke="#7a3a2a" stroke-width=".7" fill="none"/>
      ${beard}${HATS[rank]}
      <g transform="translate(3.5 -4) scale(.1)" fill="${red ? "#c8102e" : "#1a1c24"}"><use href="#acecard-${s}"/></g>`;
    return `<svg class="court" viewBox="0 -8 60 106" aria-hidden="true">
      <rect x=".8" y="-7.2" width="58.4" height="104.4" rx="3" fill="url(#acecard-gold)" stroke="${red ? "#8d0b20" : "#1a1c24"}" stroke-width="1.2"/>
      <g>${half}</g><g transform="rotate(180 30 45)">${half}</g>
      <path d="M2 45h56" stroke="${red ? "#8d0b20" : "#1a1c24"}" stroke-width=".8" opacity=".5"/>
    </svg>`;
  }

  function joker(w) {
    return `<svg class="court joker-art" viewBox="0 -8 60 106" aria-hidden="true">
      <rect x=".8" y="-7.2" width="58.4" height="104.4" rx="3" fill="#f6f0ff" stroke="#7c3aed" stroke-width="1.2"/>
      <path d="M12 44q4-22 18-22 14 0 18 22z" fill="#7c3aed"/>
      <path d="M30 24Q20 8 8 14q8 2 9 12zM30 24q10-16 22-10-8 2-9 12z" fill="#c8102e" stroke="#2a1d58" stroke-width=".8"/>
      <path d="M30 22V8" stroke="#2a1d58" stroke-width=".8"/>
      <circle cx="8" cy="14" r="2.4" fill="#e9c46a"/><circle cx="52" cy="14" r="2.4" fill="#e9c46a"/><circle cx="30" cy="7" r="2.4" fill="#e9c46a"/>
      <circle cx="30" cy="36" r="9" fill="#f3d2ad" stroke="#7a5532" stroke-width=".6"/>
      <circle cx="27" cy="35" r="1" fill="#2a1d14"/><circle cx="33" cy="35" r="1" fill="#2a1d14"/>
      <path d="M25.5 39q4.5 4 9 0" stroke="#c8102e" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      <path d="M18 50l4 4 4-4 4 4 4-4 4 4 4-4" fill="none" stroke="#e9c46a" stroke-width="2"/>
      <text x="30" y="76" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="${w < 60 ? 13 : 11}" letter-spacing="2" fill="#7c3aed">JOKER</text>
    </svg>`;
  }

  function label(code) {
    const c = String(code).split(":")[0];
    if (c === "JK") return "Joker";
    if (c === "??") return "Face-down card";
    return `${RANK_NAME[c[0]] || c[0]} of ${SUIT_NAME[c[1]]}`;
  }

  // make("As") -> a <div> card; make("As", { button: true, w: 60 }) -> a <button>.
  function make(code, opts = {}) {
    ensureSprite();
    const c = String(code).split(":")[0];
    const e = document.createElement(opts.button ? "button" : "div");
    if (opts.button) e.type = "button";
    const w = opts.w || 54;
    e.className = "pcard" + (w < 40 ? " mini" : w < 48 ? " small" : "");
    if (opts.w) e.style.setProperty("--w", opts.w + "px");
    e.setAttribute("aria-label", label(code));
    e.title = label(code);
    e.dataset.card = String(code);
    if (c === "??") {
      e.classList.add("back");
      if (w >= 30) e.innerHTML = '<svg class="emblem" viewBox="0 0 100 100" aria-hidden="true"><use href="#acecard-emblem"/></svg>';
      return e;
    }
    if (c === "JK") {
      e.classList.add("joker");
      e.innerHTML = w < 48 ? '<span>JKR</span><span class="s">★</span>'
        : `<span class="ci tl"><b>★</b></span><span class="mid art">${joker(w)}</span><span class="ci br"><b>★</b></span>`;
      return e;
    }
    const rk = c[0], st = c[1];
    const r = rk === "T" ? "10" : rk;
    const red = st === "h" || st === "d";
    if (red) e.classList.add("red");
    if (w < 40) {
      e.innerHTML = `<span>${r}</span>${suit(st, "s")}`;
      return e;
    }
    const idx = `<b${r === "10" ? ' class="ten"' : ""}>${r}</b>${suit(st)}`;
    let mid;
    if (w < 48) mid = `<span class="mid one">${suit(st, "pip")}</span>`;
    else if (rk === "A") mid = `<span class="mid one">${suit(st, "pip big")}</span>`;
    else if (HATS[rk]) mid = `<span class="mid art">${court(rk, st, red)}</span>`;
    else {
      const n = rk === "T" ? 10 : Number(rk);
      mid = `<span class="mid pips">${(PIPS[n] || []).map(([x, y, u]) =>
        `<span class="p${u ? " u" : ""}" style="left:${x}%;top:${y}%">${suit(st)}</span>`).join("")}</span>`;
    }
    e.innerHTML = `<span class="ci tl">${idx}</span>${mid}<span class="ci br">${idx}</span>`;
    return e;
  }

  // Turns a face-down card over to show `code` (a 3D flip). Returns the new card.
  function flip(el, code, opts = {}) {
    const w = parseFloat(el.style.getPropertyValue("--w")) || opts.w || 54;
    const face = make(code, { ...opts, w });
    face.className += " " + [...el.classList].filter(k => !["pcard", "back", "mini", "small"].includes(k)).join(" ");
    face.classList.add("flip-in");
    el.replaceWith(face);
    return face;
  }

  const pretty = code => {
    const c = String(code).split(":")[0];
    return c === "JK" ? "Joker" : (c[0] === "T" ? "10" : c[0]) + SUIT[c[1]];
  };

  return { make, flip, label, pretty };
})();
