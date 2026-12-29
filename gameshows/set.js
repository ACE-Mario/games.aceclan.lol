// Game shows: the TV studio around the game (Dec 27 2026).
//
// Every show page loads this after shared/room.js and before its own script. It does not change any game's rules,
// markup or server: it only adds things around and on top of what the page already draws.
//
//  1. The set: a drawn studio behind the show (mountains for Summit, wheels for Spin, monitor walls for Big Board,
//     the chase ladder for Hunted, bookcases for Trivia, a comedy club for Punchline, targets for Long Shot, a dark
//     theatre for Spotlight), with a lighting truss, a stage floor and the studio audience in silhouette.
//     It moves slowly (clouds drift, wheels turn, monitors flip) and reacts to the game: the audience cheers when
//     someone gets one right, the set dims for a final answer. Colour changes fade; nothing flashes.
//  2. Bumpers: a short title band at the big moments ("Round two", "Toss-up", "Final Board", "Final Hunt"...).
//  3. The host: a drawn host character in the corner with a caption for each line, and a "How to play" button
//     in the lobby that talks you through the rules.
//  4. Voice lines: each show folder has voice/howto.json + voice/lines.json ([{id, text, context}], the voice booth's format). When voice/<id>.ogg exists it is
//     played with the caption; when it doesn't, the caption shows on its own. So recorded lines can be dropped in
//     one at a time and the show just starts using them.
//  5. Motion: a new question slides in, scores count up with a "+N" chip.
//
// How it sees the game: it wraps AceRoom.start (the same trick shared/view3d.js uses) so it gets every state the
// page renders, and a small "director" per show turns state changes into events (bumper, mood, host line).
// Look: gameshows/set.css. Lines: gameshows/<show>/voice/lines.json. Reduced-motion users get the set without motion.
(() => {
  "use strict";
  const SHOW = (document.body.className.match(/\bgs-(\w+)/) || [])[1];
  if (!SHOW) return;
  const REDUCED = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (sel, root = document) => root.querySelector(sel);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // A tiny seeded random, so a set looks the same on every visit and every screen (stars, books, windows...).
  function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  // =================================================================================================================
  // 1. THE SET
  // Drawn in a 1600 x 900 box, centred and cropped to fill the screen ("slice"), so the sides show more on wide
  // screens and less on narrow ones. The show screen covers the middle, so each set puts its best pieces at the
  // sides, along the top and on the floor. Parts with class "acc" pick up the mood colour (see set.css).
  // =================================================================================================================
  const W = 1600, H = 900;

  // Pieces every set shares ----------------------------------------------------------------------------------------
  // The lighting truss along the top: two rails, a zigzag lattice and lamp cans hanging from it.
  function truss(y = 34, lamps = 9) {
    let lattice = "";
    for (let x = 0; x < W; x += 40) lattice += `M${x} ${y}L${x + 20} ${y + 18}L${x + 40} ${y}`;
    let cans = "";
    for (let i = 0; i < lamps; i++) {
      const x = 90 + i * ((W - 180) / (lamps - 1)), tilt = (i - (lamps - 1) / 2) * 4;
      cans += `<g transform="translate(${x} ${y + 18}) rotate(${tilt})"><rect x="-3" y="0" width="6" height="12" fill="#1b1a22"/>`
        + `<path d="M-13 12h26l-5 26h-16z" fill="#23222c"/><ellipse class="lens" cx="0" cy="38" rx="8" ry="2.4" fill="#f3d9a0" opacity=".35"/></g>`;
    }
    return `<g class="truss"><rect x="0" y="${y - 3}" width="${W}" height="5" fill="#1f1e27"/><rect x="0" y="${y + 16}" width="${W}" height="5" fill="#1f1e27"/>`
      + `<path d="${lattice}" stroke="#2a2933" stroke-width="2" fill="none"/>${cans}</g>`;
  }
  // The stage floor: a deck in perspective (lines run to a point behind the screen) with a riser edge.
  function floor(top = 720, a = "#17161d", b = "#0c0b10", lines = "rgba(255,255,255,.035)") {
    let rays = "";
    for (let i = -10; i <= 10; i++) rays += `M${800 + i * 30} ${top}L${800 + i * 190} ${H}`;
    let rungs = "";
    for (let k = 1; k < 6; k++) { const y = top + (H - top) * Math.pow(k / 6, 1.6); rungs += `M0 ${y.toFixed(1)}H${W}`; }
    return `<defs><linearGradient id="gsFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>`
      + `<rect x="0" y="${top}" width="${W}" height="${H - top}" fill="url(#gsFloor)"/>`
      + `<path d="${rays}${rungs}" stroke="${lines}" stroke-width="1.4" fill="none"/>`
      + `<rect x="0" y="${top - 4}" width="${W}" height="4" fill="rgba(255,255,255,.05)"/>`;
  }
  // The studio audience: rows of heads and shoulders in silhouette along the bottom. Each person is its own group
  // so they can bob at different times; "arms" are drawn hidden and shown when the crowd cheers.
  function crowd(seed = 7, color = "#121117", rows = 2) {
    const r = rng(seed); let out = "";
    for (let row = 0; row < rows; row++) {
      const y = 852 + row * 30, step = 46 - row * 4, size = 1 + row * 0.18;
      for (let x = -20 + (row % 2) * 22; x < W + 30; x += step + r() * 14) {
        const h = (r() * 10) | 0, d = (r() * 2.4).toFixed(2);
        out += `<g class="fan" style="--d:${d}s" transform="translate(${x.toFixed(0)} ${y + h}) scale(${size})">`
          + `<path class="arms" d="M-20 -4 L-30 -44 L-24 -46 L-12 -10 M20 -4 L30 -44 L24 -46 L12 -10" stroke="${color}" stroke-width="7" stroke-linecap="round" fill="none"/>`
          + `<circle cx="0" cy="-26" r="13" fill="${color}" stroke="rgba(255,255,255,.07)" stroke-width="1.5"/><path d="M-24 10 Q-24 -10 0 -10 Q24 -10 24 10 Z" fill="${color}" stroke="rgba(255,255,255,.05)" stroke-width="1.5"/></g>`;
      }
    }
    return `<g class="crowd">${out}</g>`;
  }
  // A soft, low pool of light on the floor (kept dim on purpose: the look avoids bright blobs).
  const pool = (cx, cy, rx, ry, op = 0.06, c = "#fff") =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${c}" opacity="${op}"/>`;
  const wall = (top, bottom) => `<defs><linearGradient id="gsWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/>`
    + `<stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#gsWall)"/>`;

  // One drawing per show ---------------------------------------------------------------------------------------------
  const SETS = {
    // Summit: dusk over a mountain range, peaks rising at both sides, drifting cloud and a flag at the top.
    summit() {
      const r = rng(11); let stars = "";
      for (let i = 0; i < 70; i++) stars += `<circle class="star" style="--d:${(r() * 4).toFixed(1)}s" cx="${(r() * W).toFixed(0)}" cy="${(r() * 330).toFixed(0)}" r="${(0.6 + r() * 1.3).toFixed(1)}" fill="#dfe6ff" opacity="${(0.25 + r() * 0.5).toFixed(2)}"/>`;
      const range = (pts, fill, cls = "") => `<path class="${cls}" d="M0 ${H}L${pts.map(p => p.join(" ")).join("L")}L${W} ${H}Z" fill="${fill}"/>`;
      const cap = (x, y, w) => `<path d="M${x - w} ${y + w * 0.9}L${x} ${y}L${x + w} ${y + w * 0.9}L${x + w * 0.45} ${y + w * 0.7}L${x + w * 0.1} ${y + w}L${x - w * 0.4} ${y + w * 0.65}Z" fill="#d7def5" opacity=".75"/>`;
      const cloud = (x, y, s, cls) => `<g class="cloud ${cls}" transform="translate(${x} ${y}) scale(${s})" opacity=".09"><ellipse cx="0" cy="0" rx="120" ry="26" fill="#fff"/><ellipse cx="60" cy="-14" rx="70" ry="24" fill="#fff"/><ellipse cx="-50" cy="-8" rx="60" ry="20" fill="#fff"/></g>`;
      return wall("#0b1027", "#1d2754") + stars
        + `<circle cx="1270" cy="170" r="38" fill="#e9e4d4" opacity=".16"/>`
        + cloud(200, 200, 1.2, "c1") + cloud(1100, 130, 0.9, "c2") + cloud(650, 260, 1.5, "c3")
        + range([[0, 600], [120, 520], [260, 560], [420, 470], [560, 540], [700, 500], [860, 560], [1020, 480], [1180, 545], [1340, 470], [1480, 530], [1600, 500]], "#1b2550")
        + range([[0, 420], [90, 300], [200, 390], [330, 330], [460, 470], [800, 560], [1140, 470], [1250, 320], [1360, 380], [1470, 250], [1600, 360]], "#141c40", "acc-dim")
        + cap(90, 300, 34) + cap(330, 330, 26) + cap(1250, 320, 28) + cap(1470, 250, 38)
        + range([[0, 560], [140, 470], [300, 600], [520, 690], [1080, 690], [1300, 600], [1440, 450], [1600, 520]], "#0e1430")
        // The flag on the top of the highest peak, in the show's colour.
        + `<g transform="translate(1470 250)"><rect x="-1.5" y="-64" width="3" height="64" fill="#c9cfe6"/><path class="flag acc" d="M1.5 -64 L44 -54 L1.5 -42 Z" fill="var(--gs)"/></g>`
        + floor(735, "#121836", "#080a17", "rgba(160,180,255,.045)")
        + pool(800, 760, 520, 60, 0.05, "#9fb4ff") + truss() + crowd(3);
    },

    // Spin & Solve: two giant wheels half-hidden at the sides, turning slowly, and a star burst on the floor.
    spin() {
      const COLS = ["#8c3b4a", "#3f6f8f", "#b48a3c", "#3f7a58", "#7a4f8f", "#a5603a", "#2f5f7a", "#8f7a3a"];
      const wheel = (cx, cy, rad, cls) => {
        let seg = "";
        for (let i = 0; i < 24; i++) {
          const a0 = (i / 24) * Math.PI * 2, a1 = ((i + 1) / 24) * Math.PI * 2;
          const p = a => `${(cx + Math.cos(a) * rad).toFixed(1)} ${(cy + Math.sin(a) * rad).toFixed(1)}`;
          seg += `<path d="M${cx} ${cy}L${p(a0)}A${rad} ${rad} 0 0 1 ${p(a1)}Z" fill="${i % 12 === 0 ? "#1a1a1f" : COLS[i % COLS.length]}" opacity=".55"/>`;
          seg += `<circle cx="${(cx + Math.cos(a0) * (rad - 14)).toFixed(1)}" cy="${(cy + Math.sin(a0) * (rad - 14)).toFixed(1)}" r="4" fill="#d8c28a" opacity=".5"/>`;
        }
        return `<g class="wheel ${cls}" style="transform-origin:${cx}px ${cy}px">${seg}<circle cx="${cx}" cy="${cy}" r="${rad}" fill="none" stroke="#6b5426" stroke-width="16"/>`
          + `<circle cx="${cx}" cy="${cy}" r="${rad * 0.18}" fill="#3a2f18"/><circle cx="${cx}" cy="${cy}" r="${rad * 0.1}" fill="#6b5426"/></g>`;
      };
      let burst = "";
      for (let i = 0; i < 16; i++) { const a = -Math.PI + (i / 15) * Math.PI; burst += `<path d="M800 760L${(800 + Math.cos(a) * 900).toFixed(0)} ${(760 - Math.sin(a) * 180 + 200).toFixed(0)}" stroke="rgba(224,179,84,.05)" stroke-width="40"/>`; }
      // Pointer posts over each wheel (the flapper the real wheel has).
      const pointer = (x, y, flip) => `<path class="acc" d="M${x} ${y}l${flip ? -26 : 26} -12v24z" fill="var(--gs)" opacity=".8"/>`;
      return wall("#1a1220", "#0f0b14")
        // Wall panels: tall frames with a thin accent rule, like a studio set behind the wheels.
        + Array.from({ length: 9 }, (_, i) => `<rect x="${i * 180 + 20}" y="110" width="160" height="560" rx="6" fill="#1d1625" stroke="rgba(255,255,255,.04)"/><rect class="acc" x="${i * 180 + 60}" y="120" width="80" height="3" fill="var(--gs)" opacity=".35"/>`).join("")
        + wheel(-40, 520, 430, "w1") + wheel(1640, 520, 430, "w2") + pointer(390, 520, true) + pointer(1210, 520, false)
        + floor(730, "#1a1420", "#0a080d") + burst + truss() + crowd(5);
    },

    // Big Board: walls of monitors at both sides showing dollar values; a few flip over now and then.
    bigboard() {
      const r = rng(23); const VAL = ["200", "400", "600", "800", "1,000"];
      const bank = (x0, cols) => {
        let out = "";
        for (let c = 0; c < cols; c++) for (let row = 0; row < 6; row++) {
          const x = x0 + c * 86, y = 110 + row * 82, flip = r() < 0.25;
          out += `<g class="tile${flip ? " flip" : ""}" style="--d:${(r() * 14).toFixed(1)}s;transform-origin:${x + 39}px ${y + 34}px">`
            + `<rect x="${x}" y="${y}" width="78" height="68" rx="4" fill="#141c4e" stroke="#0a0f2e" stroke-width="3"/>`
            + `<text x="${x + 39}" y="${y + 44}" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="24" fill="#c9a24a" opacity=".6">${row === 0 ? "" : VAL[(row - 1) % 5]}</text>`
            + (row === 0 ? `<rect x="${x + 12}" y="${y + 30}" width="54" height="8" rx="2" fill="#2a3577"/>` : "") + `</g>`;
        }
        return out;
      };
      return wall("#0b0f2a", "#070a1d")
        + `<rect x="0" y="96" width="${W}" height="600" fill="#080b22"/>`
        + bank(10, 4) + bank(1250, 4)
        // A gold header strip across the top of the set with the show's name in it.
        + `<rect class="acc" x="0" y="74" width="${W}" height="6" fill="var(--gs)" opacity=".5"/>`
        + floor(725, "#0f1433", "#06081a", "rgba(201,162,74,.04)") + pool(800, 760, 560, 50, 0.04, "#c9a24a") + truss(30) + crowd(9);
    },

    // Hunted: a city at night and the chase ladder at each side. A red light walks down the ladder towards home.
    hunted() {
      const r = rng(31); let city = "";
      for (let x = 0; x < W; ) {
        const w = 40 + r() * 70, h = 120 + r() * 260, top = 690 - h;
        city += `<rect x="${x.toFixed(0)}" y="${top.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="#120d12"/>`;
        for (let wy = top + 14; wy < 670; wy += 22) for (let wx = x + 8; wx < x + w - 10; wx += 16) if (r() < 0.18) city += `<rect class="win" style="--d:${(r() * 9).toFixed(1)}s" x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="7" height="10" fill="#e8b46a" opacity=".32"/>`;
        x += w + 4;
      }
      // The ladder: eight slabs in perspective, the hunter's red slab at the top and home in green at the bottom.
      const ladder = (cx, cls) => {
        let out = "";
        for (let i = 0; i < 9; i++) {
          const y = 150 + i * 62, w = 190 + i * 10, last = i === 8;
          out += `<g class="slab${i === 0 ? " hunter" : ""}${last ? " home" : ""}" style="--i:${i}">`
            + `<rect x="${cx - w / 2}" y="${y}" width="${w}" height="50" rx="6" fill="${i === 0 ? "#5a1c24" : last ? "#1d4a33" : "#1d1a22"}" stroke="rgba(255,255,255,.05)"/>`
            + (last ? `<text x="${cx}" y="${y + 33}" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="22" letter-spacing="6" fill="#5fbf8a" opacity=".7">HOME</text>` : "")
            + `<rect class="chase" x="${cx - w / 2}" y="${y}" width="${w}" height="50" rx="6" fill="var(--gs)" opacity="0"/></g>`;
        }
        return `<g class="ladder ${cls}">${out}</g>`;
      };
      return wall("#140a0e", "#1d0d12") + `<rect x="0" y="682" width="${W}" height="3" fill="#6b1f2a" opacity=".6"/>` + city
        + ladder(170, "l1") + ladder(1430, "l2")
        + floor(720, "#140d11", "#08060a", "rgba(229,86,107,.04)") + truss() + crowd(13);
    },

    // Clan Trivia: bookcases full of books at both sides, framed question marks and a quiz-card stack.
    trivia() {
      const r = rng(41); const BOOK = ["#4b3b6e", "#2f4f6e", "#6e3b45", "#3b5e4a", "#6e5a2f", "#3a3550", "#54405f"];
      const shelf = (x0, w) => {
        let out = `<rect x="${x0 - 14}" y="120" width="${w + 28}" height="590" fill="#1a1520" stroke="#0e0b12" stroke-width="6"/><g class="books">`;
        for (let s = 0; s < 6; s++) {
          const y = 210 + s * 92;
          out += `<rect x="${x0 - 10}" y="${y}" width="${w + 20}" height="9" fill="#2a2030"/>`;
          for (let x = x0; x < x0 + w - 10; ) {
            const bw = 12 + r() * 16, bh = 50 + r() * 28, lean = r() < 0.06;
            out += `<rect x="${x.toFixed(0)}" y="${(y - bh).toFixed(0)}" width="${bw.toFixed(0)}" height="${bh.toFixed(0)}" rx="2" fill="${BOOK[(r() * BOOK.length) | 0]}" opacity=".8"${lean ? ` transform="rotate(-8 ${x} ${y})"` : ""}/>`;
            x += bw + 2;
          }
        }
        return out + `</g>`;
      };
      const plaque = (x, y, s, cls) => `<g class="plaque ${cls}" transform="translate(${x} ${y}) scale(${s})"><rect x="-50" y="-60" width="100" height="120" rx="8" fill="#1f1a28" stroke="#3a3048" stroke-width="5"/>`
        + `<text class="acc-text" x="0" y="34" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="96" fill="var(--gs)" opacity=".7">?</text></g>`;
      return wall("#120f1b", "#0c0a12") + shelf(20, 300) + shelf(1280, 300)
        + plaque(470, 160, 0.8, "p1") + plaque(1130, 150, 0.9, "p2")
        + floor(725, "#16121f", "#09070d") + pool(800, 760, 520, 54, 0.05, "#b5a8ff") + truss() + crowd(17);
    },

    // Punchline: a comedy club. Brick wall, red curtains swaying at the sides, a mic stand and stool, and little
    // cabaret tables with lamps among the audience.
    punchline() {
      let bricks = "";
      for (let row = 0; row < 26; row++) for (let c = -1; c < 34; c++) {
        const x = c * 52 + (row % 2) * 26, y = 60 + row * 26;
        bricks += `<rect x="${x}" y="${y}" width="48" height="22" rx="2" fill="${(row * 7 + c * 3) % 5 === 0 ? "#3a1d1a" : "#2f1816"}"/>`;
      }
      const curtain = (x0, w, flip, cls) => {
        let folds = "";
        for (let i = 0; i < 7; i++) { const x = x0 + i * (w / 7); folds += `<path d="M${x} 0 Q${x + w / 14} 450 ${x} 900" stroke="#2a0810" stroke-width="10" fill="none" opacity=".55"/>`; }
        const edge = flip ? `M${x0} 0H${x0 + w}V900H${x0 + 40}Q${x0 - 10} 620 ${x0 + 30} 380Z` : `M${x0} 0H${x0 + w}Q${x0 + w + 20} 380 ${x0 + w - 30} 620Q${x0 + w - 60} 800 ${x0 + w - 40} 900H${x0}Z`;
        return `<g class="curtain ${cls}" style="transform-origin:${flip ? x0 + w : x0}px 0px"><path d="${edge}" fill="#5a1422"/>${folds}</g>`;
      };
      const table = (x, y) => `<g transform="translate(${x} ${y})"><rect x="-4" y="-34" width="8" height="34" fill="#0a0708"/><ellipse cx="0" cy="-34" rx="40" ry="8" fill="#140c0d"/>`
        + `<path d="M-9 -58h18l6 18h-30z" fill="#7a3b2a"/><ellipse cx="0" cy="-40" rx="14" ry="3" fill="#f0c88a" opacity=".3"/></g>`;
      return wall("#1a0e0e", "#120909") + `<g opacity=".8">${bricks}</g>`
        // Valance across the top.
        + `<path d="M0 0H${W}V70Q${W - 100} 96 ${W - 200} 70T${W - 400} 70T${W - 600} 70T${W - 800} 70T${W - 1000} 70T${W - 1200} 70T${W - 1400} 70T0 70Z" fill="#4a101c"/>`
        + `<rect class="acc" x="0" y="0" width="${W}" height="6" fill="var(--gs)" opacity=".5"/>`
        + curtain(0, 300, false, "c1") + curtain(1300, 300, true, "c2")
        // The mic stand and stool, standing off to the left of the screen.
        + `<g transform="translate(380 720)" fill="#0d0a0b"><rect x="-3" y="-230" width="6" height="230"/><ellipse cx="0" cy="0" rx="34" ry="7"/><rect x="-8" y="-250" width="16" height="30" rx="8" fill="#2a2426"/>`
        + `<path d="M60 0l10 -120h56l10 120h-8l-10 -100h-40l-10 100z"/><ellipse cx="98" cy="-122" rx="36" ry="9" fill="#3a1a1a"/></g>`
        + floor(722, "#1d1210", "#0c0707", "rgba(240,180,140,.04)") + pool(800, 760, 480, 50, 0.05, "#f0c88a")
        + crowd(19) + table(140, 900) + table(520, 905) + table(1080, 905) + table(1460, 900);
    },

    // Long Shot: archery targets at the sides (one arrow way out on the edge, the long shot) and score tubes.
    longshot() {
      const RINGS = ["#e7e2d4", "#2a2a33", "#3f8fd6", "#c9524f", "#e0b354"];
      const target = (cx, cy, rad, cls) => {
        let out = `<g class="target ${cls}"><rect x="${cx - 6}" y="${cy}" width="12" height="${720 - cy}" fill="#1a2a27"/>`;
        RINGS.forEach((c, i) => { out += `<circle cx="${cx}" cy="${cy}" r="${(rad * (5 - i) / 5).toFixed(1)}" fill="${c}" opacity=".42"/>`; });
        return out + `</g>`;
      };
      const arrow = (x, y, a) => `<g class="arrow" transform="translate(${x} ${y}) rotate(${a})"><rect x="0" y="-2" width="120" height="4" fill="#d8d2c0"/><path d="M110 -9l18 9l-18 9z" fill="#3cc7b4"/><path d="M0 -2l-8 -8h14l6 8z M0 2l-8 8h14l6 -8z" fill="#3cc7b4"/></g>`;
      const tube = (x, h, d) => `<g><rect x="${x}" y="160" width="34" height="520" rx="17" fill="#0e1b1a" stroke="rgba(255,255,255,.06)"/>`
        + `<rect class="fill" style="--h:${h};--d:${d}s;transform-origin:${x + 17}px 676px" x="${x + 5}" y="164" width="24" height="512" rx="12" fill="var(--gs)" opacity=".38"/>`
        + Array.from({ length: 10 }, (_, i) => `<rect x="${x - 8}" y="${190 + i * 50}" width="8" height="2" fill="rgba(255,255,255,.18)"/>`).join("") + `</g>`;
      return wall("#0b1715", "#081110") + target(200, 380, 160, "t1") + target(1400, 330, 150, "t2")
        + arrow(1300, 230, 35) + arrow(120, 460, 12)
        + tube(40, 0.7, 0) + tube(1526, 0.45, 2)
        + floor(728, "#0f1c1a", "#060c0b", "rgba(60,199,180,.04)") + pool(800, 760, 520, 52, 0.05, "#3cc7b4") + truss() + crowd(29);
    },

    // Spotlight: a dark theatre. Black velvet, tall slatted panels and rings on the floor around the chair.
    spotlight() {
      let velvet = "";
      for (let i = 0; i < 40; i++) velvet += `<path d="M${i * 42} 0 Q${i * 42 + 21} 450 ${i * 42} 900" stroke="#0a090c" stroke-width="16" fill="none" opacity=".7"/>`;
      const slats = x0 => Array.from({ length: 12 }, (_, i) => `<rect x="${x0}" y="${130 + i * 46}" width="200" height="30" rx="3" fill="#18151b"/><rect class="acc" x="${x0}" y="${130 + i * 46}" width="200" height="2" fill="var(--gs)" opacity=".18"/>`).join("");
      let rings = "";
      for (let i = 1; i <= 6; i++) rings += `<ellipse cx="800" cy="790" rx="${i * 130}" ry="${i * 22}" fill="none" stroke="rgba(232,180,106,${(0.12 - i * 0.015).toFixed(3)})" stroke-width="2"/>`;
      return wall("#0c0a0e", "#08070a") + velvet + slats(40) + slats(1360)
        + floor(730, "#110f13", "#060507") + rings + pool(800, 790, 300, 44, 0.07, "#e8b46a") + truss(30, 5);
    },
  };

  function buildSet() {
    if (!SETS[SHOW] || $(".gs-set")) return;
    const box = el("div", "gs-set");
    box.setAttribute("aria-hidden", "true");
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">${SETS[SHOW]()}</svg>`;
    document.body.prepend(box);
  }

  // =================================================================================================================
  // 2. MOOD: what the set is doing right now (idle, right, wrong, tense, big). set.css fades between them.
  // =================================================================================================================
  let moodTimer = 0;
  function mood(name, ms = 2600) {
    clearTimeout(moodTimer);
    document.body.dataset.gsMood = name;
    if (ms) moodTimer = setTimeout(() => { document.body.dataset.gsMood = "idle"; }, ms);
  }

  // =================================================================================================================
  // 3. BUMPERS: a title band that sweeps across at the big moments. One at a time; a newer one replaces an older.
  // =================================================================================================================
  let bumperEl = null, bumperTimer = 0;
  function bump(title, sub = "") {
    if (!document.body.classList.contains("in-stage")) return;
    if (!bumperEl) { bumperEl = el("div", "gs-bumper"); bumperEl.setAttribute("aria-hidden", "true"); document.body.appendChild(bumperEl); }
    bumperEl.innerHTML = `<div class="gs-bumper-band"><span class="gs-bumper-logo">${esc(LOGO[SHOW] || "")}</span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
    bumperEl.classList.remove("go"); void bumperEl.offsetWidth; bumperEl.classList.add("go");
    clearTimeout(bumperTimer);
    bumperTimer = setTimeout(() => bumperEl && bumperEl.classList.remove("go"), 1900);
    if (window.AceShow) AceShow.sound("whoosh");
  }
  const LOGO = { summit: "ACE Summit", spin: "ACE Spin & Solve", bigboard: "ACE Big Board", hunted: "ACE Hunted", trivia: "Clan Trivia", punchline: "ACE Punchline", longshot: "ACE Long Shot", spotlight: "ACE Spotlight" };

  // =================================================================================================================
  // 4. THE HOST + VOICE LINES
  // The host is an original drawn character (blocky, like the Hangout people) in a suit in the show's colour.
  // Captions come from voice/lines.json; the audio file voice/<id>.ogg plays with it when it exists.
  // =================================================================================================================
  const HOST_SVG = `<svg viewBox="0 0 80 96" class="gs-host-art" aria-hidden="true">
    <path d="M12 96 Q12 66 40 64 Q68 66 68 96 Z" fill="var(--gs)"/>
    <path d="M40 64 L30 96 H50 Z" fill="#f1ede4"/><path d="M33 70 L40 75 L47 70 L47 78 L40 74 L33 78 Z" fill="#e0b354"/>
    <path d="M28 66 L40 96 L22 96 Q18 78 28 66 Z M52 66 L40 96 L58 96 Q62 78 52 66 Z" fill="rgba(0,0,0,.25)"/>
    <rect x="35" y="54" width="10" height="12" fill="#d9a47c"/>
    <rect x="20" y="16" width="40" height="42" rx="9" fill="#e8b892"/>
    <path d="M18 26 Q18 8 40 8 Q62 8 62 24 Q52 16 40 18 Q28 14 18 26 Z" fill="#2b2230"/>
    <g class="gs-eyes"><rect x="28" y="32" width="6" height="7" rx="2" fill="#1b1720"/><rect x="46" y="32" width="6" height="7" rx="2" fill="#1b1720"/></g>
    <path d="M27 28 h8 M45 28 h8" stroke="#2b2230" stroke-width="2.4" stroke-linecap="round"/>
    <path class="gs-mouth-shut" d="M32 47 Q40 53 48 47" stroke="#7a3b3b" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    <ellipse class="gs-mouth-open" cx="40" cy="48.5" rx="6.5" ry="4.5" fill="#5a2a2e"/>
    <g transform="translate(62 70) rotate(-18)"><rect x="-3" y="0" width="6" height="22" rx="2" fill="#1d1b22"/><circle cx="0" cy="-2" r="6.5" fill="#3a3842"/></g>
  </svg>`;

  // Voice: loads the show's line list once; say(prefix) picks one of its lines (e.g. "right" -> right_1..right_4).
  const Voice = (() => {
    let lines = null, byId = {}, audio = null, last = {}, missing = new Set(), playing = null;
    // Two files, the voice booth's layout: voice/howto.json ("How to play", ids howto-1, howto-2 ...) and
    // voice/lines.json (everything the host says during the show).
    const load = name => fetch(`voice/${name}.json`, { cache: "no-cache" }).then(r => r.ok ? r.json() : []).catch(() => []).then(l => Array.isArray(l) ? l : []);
    const ready = Promise.all([load("howto"), load("lines")])
      .then(([how, rest]) => { lines = how.concat(rest); lines.forEach(l => { byId[l.id] = l; }); });
    // All lines for an event: the exact id, or id_1, id_2 ...
    const pool = prefix => (lines || []).filter(l => l.id === prefix || (l.id.startsWith(prefix + "_") && /^\d+$/.test(l.id.slice(prefix.length + 1))));
    function pick(prefix) {
      const opts = pool(prefix);
      if (!opts.length) return null;
      let l = opts[(Math.random() * opts.length) | 0];
      if (opts.length > 1 && l.id === last[prefix]) l = opts[(opts.indexOf(l) + 1) % opts.length];
      last[prefix] = l.id;
      return l;
    }
    // Plays the recorded file if there is one. Resolves with how long it lasted (0 when there's no file / muted).
    function play(id) {
      stop();
      if (missing.has(id) || (window.FX && FX.muted)) return Promise.resolve(0);
      return new Promise(res => {
        const a = new Audio(`voice/${encodeURIComponent(id)}.ogg`);
        audio = a; a.volume = 0.95;
        a.addEventListener("error", () => { missing.add(id); res(0); }, { once: true });
        a.addEventListener("loadedmetadata", () => res(a.duration || 0), { once: true });
        a.play().catch(() => res(0));      // autoplay blocked before the first click: the caption still shows
      });
    }
    function stop() { if (audio) { try { audio.pause(); } catch (e) { /* already gone */ } audio = null; } }
    return { ready, pick, play, stop, get: id => byId[id], all: () => lines || [], get playing() { return playing; }, set playing(v) { playing = v; } };
  })();

  // The host dock (bottom left): the character + a caption bubble. Lines queue so they don't talk over each other;
  // an urgent line (a result) jumps the queue, and only the newest two waiting lines are kept.
  let dock = null, queue = [], talking = false, tour = null;
  function buildDock() {
    if (dock) return;
    dock = el("div", "gs-host");
    dock.innerHTML = `${HOST_SVG}<div class="gs-host-bubble" aria-live="polite"><span class="gs-host-name">ACE · Host</span><p class="gs-host-line"></p>`
      + `<div class="gs-host-tools"><button type="button" class="gs-how">How to play</button><button type="button" class="gs-skip" hidden>Skip</button></div></div>`;
    document.body.appendChild(dock);
    dock.querySelector(".gs-how").addEventListener("click", () => (tour ? endTour() : startTour()));
    dock.querySelector(".gs-skip").addEventListener("click", () => { Voice.stop(); clearTimeout(talkTimer); if (tour) tourStep(); else next(); });
    // Blink now and then.
    setInterval(() => { if (!REDUCED && dock) { dock.classList.add("blink"); setTimeout(() => dock && dock.classList.remove("blink"), 140); } }, 4200);
  }
  function say(prefix, opts = {}) {
    const line = Voice.pick(prefix);
    if (!line) return false;
    if (opts.voiceOnly) { Voice.play(line.id); return true; }   // e.g. Summit, whose own host bubble shows the text
    const item = { line, urgent: !!opts.urgent };
    if (opts.urgent) queue = [item].concat(queue.slice(0, 1)); else { queue.push(item); queue = queue.slice(-2); }
    if (!talking) next();
    return true;
  }
  let talkTimer = 0, mouthTimer = 0;
  async function next() {
    clearTimeout(talkTimer);
    const item = queue.shift();
    if (!item) { talking = false; setTalking(false); if (dock && !tour) dock.classList.remove("on"); return; }
    talking = true; buildDock();
    dock.classList.add("on");
    const lineEl = dock.querySelector(".gs-host-line");
    lineEl.textContent = item.line.text;
    lineEl.classList.remove("in"); void lineEl.offsetWidth; lineEl.classList.add("in");
    setTalking(true);
    const secs = await Voice.play(item.line.id);
    // No recording: give people time to read (about 15 characters a second, 2.2 s at least).
    const readMs = Math.max(2200, item.line.text.length * 66);
    const ms = secs ? secs * 1000 + 350 : readMs;
    if (!secs) setTimeout(() => setTalking(false), Math.min(ms, 600 + item.line.text.length * 38));
    talkTimer = setTimeout(() => {
      setTalking(false);
      lineEl.classList.remove("in");          // in the lobby a finished line folds away, leaving the How to play button
      if (tour && !queue.length) tourStep(); else next();
    }, ms);
  }
  // Mouth flaps while talking (randomised so it doesn't look like a metronome).
  function setTalking(on) {
    clearTimeout(mouthTimer);
    if (!dock) return;
    dock.classList.toggle("talk", false);
    if (!on || REDUCED) return;
    const flap = () => { dock.classList.toggle("talk"); mouthTimer = setTimeout(flap, 90 + Math.random() * 120); };
    flap();
  }
  // "How to play": every howto-N line in order, with Skip. Works with or without recordings.
  function startTour() {
    const num = l => +l.id.replace(/\D+/g, "");
    const list = Voice.all().filter(l => /^howto-\d+$/.test(l.id)).sort((a, b) => num(a) - num(b));
    if (!list.length) return;
    tour = { list: list.slice() };
    queue = [];
    dock.classList.add("tour", "on");
    dock.querySelector(".gs-how").textContent = "Stop";
    dock.querySelector(".gs-skip").hidden = false;
    tourStep();
  }
  function tourStep() {
    if (!tour) return next();
    const line = tour.list.shift();
    if (!line) return endTour();
    queue = [{ line }];
    next();
  }
  function endTour() {
    tour = null; Voice.stop(); queue = []; clearTimeout(talkTimer); talking = false; setTalking(false);
    if (!dock) return;
    dock.classList.remove("tour");
    dock.querySelector(".gs-how").textContent = "How to play";
    dock.querySelector(".gs-skip").hidden = true;
    if (!document.body.classList.contains("gs-lobby")) dock.classList.remove("on");
  }

  // =================================================================================================================
  // 5. MOTION: new questions slide in; scores count up with a "+N" chip.
  // Pages redraw on every state, so this watches what the text says rather than which elements exist.
  // =================================================================================================================
  const Q_SEL = ".q-text, .bb-q, .hx-q, .sp-question, .ls-q, .st-prompt, .pl-prompt";
  // Count-ups only where the page doesn't animate scores itself (the shared showtime desks already show "+N").
  const SCORE_BOX = ".ss-desks, .bb-desks, .hx-desks, .hx-pot";
  const NUM = /^[£$]?\d{1,3}(,\d{3})*( pts)?$/;
  const seenQ = new WeakMap(), counters = new WeakMap();
  const toNum = t => +String(t).replace(/[^\d-]/g, "");
  function motion() {
    // New question text -> slide up and settle (Web Animations, so a redraw doesn't restart it).
    document.querySelectorAll(Q_SEL).forEach(q => {
      const t = q.textContent.trim();
      if (!t || seenQ.get(q) === t) return;
      const first = !seenQ.has(q); seenQ.set(q, t);
      if (first && !q.offsetParent) return;
      if (!REDUCED && q.animate) q.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 520, easing: "cubic-bezier(.2,.8,.2,1)" });
    });
    // Scores: every leaf in a desk row that reads like a score, remembered per element. If the page swaps the element
    // for a new one, the new one just starts from its own value (no animation rather than a wrong one).
    document.querySelectorAll(SCORE_BOX).forEach(box => {
      if (box.querySelector(".desk-gain")) return;
      box.querySelectorAll("*").forEach(n => {
        if (n.children.length) return;
        const txt = n.textContent.trim();
        const c = counters.get(n);
        if (c && c.writing === txt) return;                       // our own frame
        if (!NUM.test(txt)) return;
        const v = toNum(txt);
        if (!c) { counters.set(n, { el: n, shown: v, target: v, fmt: txt }); return; }
        if (v === c.target) { if (c.raf) c.writing = n.textContent = c.render(c.shown); return; }   // page redrew mid-count
        const from = c.raf ? c.shown : c.target, before = c.target;
        c.target = v; c.fmt = txt;
        if (Math.abs(v - from) < 10 || REDUCED) { cancelAnimationFrame(c.raf); c.raf = 0; c.shown = v; return; }
        // the chip shows the real change (last score -> new score), not the distance from a half-finished count
        if (v > before) gainChip(n, v - before);
        countUp(c, from, v);
      });
    });
  }
  function countUp(c, from, to) {
    const prefix = c.fmt.match(/^[£$]?/)[0], suffix = / pts$/.test(c.fmt) ? " pts" : "";
    c.render = v => prefix + Math.round(v).toLocaleString("en-US") + suffix;
    const t0 = performance.now(), dur = Math.min(1100, 400 + Math.abs(to - from) / 4);
    cancelAnimationFrame(c.raf);
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      c.shown = from + (to - from) * e;
      c.writing = c.el.textContent = c.render(c.shown);
      if (k < 1) c.raf = requestAnimationFrame(step); else { c.raf = 0; c.shown = to; }
    };
    c.raf = requestAnimationFrame(step);
  }
  function gainChip(n, amount) {
    const r = n.getBoundingClientRect();
    if (!r.width) return;
    const chip = el("div", "gs-gain", `+${Math.round(amount).toLocaleString("en-US")}`);
    chip.style.left = `${r.left + r.width / 2}px`; chip.style.top = `${r.top}px`;
    document.body.appendChild(chip);
    setTimeout(() => chip.remove(), 1500);
  }
  let motionQueued = false;
  new MutationObserver(() => {
    if (motionQueued) return;
    motionQueued = true;
    requestAnimationFrame(() => { motionQueued = false; motion(); });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  // =================================================================================================================
  // 6. DIRECTORS: one per show. Each gets the new state, the previous one and helpers, and fires events:
  //    ctx.line("id")  host line (caption + voice)     ctx.bump("Title", "sub")  title band
  //    ctx.mood("right"|"wrong"|"tense"|"big")         ctx.urgent("id")  host line that jumps the queue
  // Every director starts with the shared beats (show starts, show ends) in direct(), below.
  // =================================================================================================================
  const ord = n => ["zero", "one", "two", "three", "four", "five", "six"][n] || String(n);
  const sum = o => Object.values(o || {}).reduce((a, b) => a + (+b || 0), 0);
  const DIRECTORS = {
    summit(s, p, x) {
      // Summit's server writes its own host lines (shown in its bubble), so here the host only adds the voice.
      if (s.phase === "question" && (p.phase !== "question" || s.rung !== p.rung)) {
        x.voice(s.rung >= 15 ? "q_top" : s.rung >= 10 ? "q_hard" : s.rung >= 5 ? "q_mid" : "q_easy");
        if (s.rung === 15) x.bump("The summit question", "One million points");
        else if (s.rung === 11) x.bump("Above Base Camp two", "Thin air from here");
      }
      if (s.phase === "suspense" && p.phase !== "suspense") { x.mood("tense", 0); x.voice("final"); }
      if (s.phase === "reveal" && p.phase !== "reveal") {
        if (s.outcome === "right") { x.mood(s.rung === 5 || s.rung === 10 ? "big" : "right"); x.voice(s.rung === 5 || s.rung === 10 ? "camp" : "right"); if (s.rung === 5 || s.rung === 10) x.bump("Base Camp reached", `${(s.ladder && s.ladder[s.rung - 1] || "").toLocaleString?.("en-US") || ""} points are safe`); }
        else if (s.outcome === "wrong") { x.mood("wrong"); x.voice("wrong"); }
        else if (s.outcome === "walk") { x.mood("right"); x.voice("walk"); }
      }
      if (s.phase === "poll" && p.phase !== "poll") x.voice("ask_camp");
      if (s.phase === "radio" && p.phase !== "radio") x.voice("radio");
      if (s.phase !== "suspense" && p.phase === "suspense" && s.phase !== "reveal") x.mood("idle", 1);
    },

    spin(s, p, x) {
      if (s.round !== p.round && s.round) x.bump(`Round ${ord(s.round)}`, s.cat ? `The category: ${s.cat}` : "");
      if (s.phase === "toss" && p.phase !== "toss") x.line("toss");
      if (s.phase === "spinning" && p.phase !== "spinning") x.line("spin");
      const f = s.flash, pf = p.flash;
      if (f && (!pf || f.n !== pf.n || f.kind !== pf.kind)) {
        if (f.kind === "bankrupt") { x.mood("wrong"); x.urgent("bankrupt"); }
        else if (f.kind === "lose") { x.mood("wrong"); x.urgent("lose_turn"); }
        else if (f.kind === "wrong") { x.mood("wrong", 1400); x.line("wrong_letter"); }
      }
      if (s.lastCall && (!p.lastCall || s.lastCall.n !== p.lastCall.n) && s.lastCall.count >= 3) { x.mood("right"); x.line("letters_lots"); }
      if (s.roundWin && !p.roundWin) { x.mood("big"); x.urgent("solved"); }
      if (/^speed/.test(s.phase || "") && !/^speed/.test(p.phase || "")) { x.bump("Speed-up", "One last spin. Every letter counts."); x.line("speedup"); }
      if (s.phase === "bonuspick" && p.phase !== "bonuspick") { x.bump("The bonus round", "The golden envelope"); x.line("bonus"); }
      if (s.phase === "bonusend" && p.phase !== "bonusend") { const won = s.bonus && s.bonus.won; x.mood(won ? "big" : "wrong"); x.urgent(won ? "bonus_win" : "bonus_lose"); }
    },

    bigboard(s, p, x) {
      if (s.phase === "intro" && p.phase !== "intro") { x.bump(s.round ? "Double Board" : "Round one", s.round ? "Every value doubled" : "Six categories, thirty clues"); x.line(s.round ? "round2" : "round1"); }
      if (s.phase === "pick" && p.phase !== "pick" && Math.random() < 0.35) x.line("pick");
      if (s.phase === "dd_wager" && p.phase !== "dd_wager") { x.mood("big"); x.bump("Double Down!", "A hidden clue. Name your bet."); x.urgent("double_down"); }
      if (s.phase === "final_wager" && p.phase !== "final_wager") { x.bump("Final Board", s.clue && s.clue.cat ? s.clue.cat : "One last clue"); x.line("final"); }
      if (s.phase === "final_reveal" && p.phase !== "final_reveal") { x.mood("tense", 0); x.line("final_reveal"); }
      if (s.phase === "buzz" && p.phase !== "buzz") x.mood("idle", 1);
      // Right or wrong: the total of all scores went up or down while an answer was being judged.
      const now = sum(s.scores), was = sum(p.scores);
      if (s.phase !== "final_reveal" && p.scores && now !== was && /answer|reveal|buzz|pick|read/.test(p.phase || "")) {
        if (now > was) { x.mood("right"); x.line("right"); } else { x.mood("wrong"); x.line("wrong"); }
      }
      if (s.phase === "reveal" && p.phase === "buzz") x.line("nobody");
    },

    hunted(s, p, x) {
      if (s.phase === "cash" && (p.phase !== "cash" || s.cur !== p.cur)) { x.bump("Cash Builder", "Sixty seconds on the clock"); x.line("cash"); }
      if (s.phase === "cash_end" && p.phase !== "cash_end") x.line("cash_end");
      if ((s.phase === "offer" || s.phase === "hunter_offer") && p.phase !== s.phase) { x.mood("tense", 3000); x.line("offer"); }
      if (s.phase === "h2h" && p.phase === "offer") { x.bump("Head to head", `${s.hunterName || "The Hunter"} is one step behind`); x.line("h2h"); }
      // Moves on the board: the contestant stepped down (right) or the hunter closed in.
      const b = s.board, pb = p.board;
      if (b && pb && b.seat === pb.seat) {
        if (b.c > pb.c) { x.mood("right", 1600); if (Math.random() < 0.5) x.line("step"); }
        if (b.h > pb.h && b.c - b.h <= 1 && b.c > 0) { x.mood("tense", 2200); x.line("close"); }
      }
      // Caught or home.
      Object.entries(s.res || {}).forEach(([seat, r]) => {
        const was = (p.res || {})[seat] || {};
        if (r.out && !was.out) { x.mood(r.out === "home" ? "big" : "wrong"); x.urgent(r.out === "home" ? "home" : "caught"); }
      });
      if (s.phase === "final_intro" && p.phase !== "final_intro") { x.bump("The Final Hunt", "Everyone who got home, against the clock"); x.line("final"); }
      if (s.phase === "final_hunt" && p.phase !== "final_hunt") { x.mood("tense", 0); x.line("final_hunt"); }
      if (s.phase === "pushback" && p.phase !== "pushback") { x.mood("big", 1800); x.urgent("pushback"); }
    },

    trivia(s, p, x) {
      if (s.phase === "question" && (p.phase !== "question" || s.index !== p.index)) {
        if (s.index === s.total - 1) { x.bump("Last question", "Make it count"); x.line("last"); }
        else if (s.index === 0) x.line("first");
        else if (s.index === Math.floor(s.total / 2)) x.line("halfway");
        else if (Math.random() < 0.3) x.line("question");
      }
      if (s.phase === "wager" && p.phase !== "wager") { x.bump("The Final wager", "Bet what you can afford to lose"); x.line("wager"); }
      if (s.phase === "reveal" && p.phase !== "reveal") {
        const right = s.counts && s.right != null ? s.counts[s.right] || 0 : null, all = s.counts ? s.counts.reduce((a, b) => a + b, 0) : 0;
        if (right != null && all) { if (right === all) { x.mood("big"); x.line("all_right"); } else if (right === 0) { x.mood("wrong"); x.line("none_right"); } else x.mood("right"); }
        else x.mood("right", 1500);
      }
    },

    punchline(s, p, x) {
      if (s.phase === "write" && p.phase !== "write") { x.bump(`Round ${ord(s.round)}`, "Write something funny"); x.line("write"); }
      // The Last Laugh comes in three styles (s.kind): one answer each, Three of a kind, or Initials.
      if (s.phase === "final_write" && p.phase !== "final_write") {
        const sub = { three: "Three of a kind: three answers each", letters: "Initials: every word starts with the letters" }[s.kind] || "One prompt for everyone";
        x.bump("The Last Laugh", sub); x.line(s.kind === "three" ? "final_three" : s.kind === "letters" ? "final_letters" : "final_write");
      }
      if (s.phase === "vote" && p.phase !== s.phase) x.line("vote");
      if (s.phase === "final_vote" && p.phase !== s.phase) x.line("final_vote");
      if ((s.phase === "reveal" || s.phase === "final_reveal") && (p.phase !== s.phase || (s.match && p.match && s.match.num !== p.match.num))) {
        const a = (s.match && s.match.answers) || [], votes = a.map(v => (v.voters || []).length), tot = votes.reduce((m, v) => m + v, 0);
        if (s.phase === "reveal" && s.match && s.match.note === "jinx") { x.mood("wrong"); x.line("jinx"); }
        else if (s.phase === "reveal" && s.match && s.match.note === "walkover") { x.mood("right", 1400); x.line("walkover"); }
        else if (a.length === 2 && tot && Math.max(...votes) === tot) { x.mood("big"); x.line("sweep"); }
        else { x.mood("right", 1600); if (Math.random() < 0.4) x.line("reveal"); }
      }
      if (s.phase === "scores" && p.phase !== "scores") x.line("scores");
    },

    longshot(s, p, x) {
      if (s.phase === "question" && (p.phase !== "question" || s.index !== p.index)) {
        if (s.index === 0) x.line("first"); else if (s.index === s.total - 1) { x.bump("Final question", "Go obscure or go home"); x.line("last"); } else if (Math.random() < 0.3) x.line("question");
      }
      if (s.phase === "reveal" && p.phase !== "reveal") { x.mood("tense", 0); x.line("reveal"); }
      if (s.phase === "best" && p.phase !== "best") { x.mood("big"); x.line("best"); }
      if (s.phase === "jp_intro" && p.phase !== "jp_intro") { x.bump("The Jackpot", "One player. Three answers. Find a zero."); x.line("jackpot"); }
      if (s.phase === "jp_reveal" && p.phase !== "jp_reveal") { x.mood("tense", 0); x.line("jp_reveal"); }
      if (s.phase === "jp_end" && p.phase !== "jp_end") x.mood("big");
    },

    spotlight(s, p, x) {
      if (s.round !== p.round && s.round) { x.bump(s.round === "spec" ? "Specialist subjects" : "General knowledge", s.round === "spec" ? "One at a time in the chair" : "Anything goes"); x.line(s.round === "spec" ? "round_spec" : "round_general"); }
      if (s.phase === "walk" && (p.phase !== "walk" || s.turn !== p.turn)) x.line("walk");
      if (s.phase === "ask" && p.phase !== "ask") x.mood("tense", 0);
      if (s.phase === "finish" && p.phase !== "finish") { x.mood("idle", 1); x.line("finish"); }
      // Right/wrong in the chair: s.last is the answer just given.
      const l = s.last, pl = p.last;
      if (l && (!pl || l.n !== pl.n || l.given !== pl.given || l.qn !== pl.qn) && JSON.stringify(l) !== JSON.stringify(pl)) {
        if (l.pass) x.line("pass"); else if (l.ok) x.mood("right", 900); else x.mood("wrong", 900);
      }
    },
  };

  // Shared beats + running the show's director with helpers. Lines only play once the person is in the room.
  let prev = null, startedOnce = false;
  function direct(s) {
    if (!s || typeof s !== "object") return;
    const p = prev || {};
    prev = s;
    const lobby = !s.started && !s.over && !!s.room;
    document.body.classList.toggle("gs-lobby", lobby);
    document.body.dataset.gsPhase = s.phase || "";      // e.g. the Spin set's wheels turn faster while "spinning"
    if (lobby) { buildDock(); if (!tour && !talking) dock.classList.add("on"); }
    if (!p.room) {                           // first state after joining: just remember it (no replay of old beats)
      if (lobby) Voice.ready.then(() => say("lobby"));
      return;
    }
    // Summit's server already writes the host's words into its own bubble, so there the host only adds the voice.
    const own = SHOW === "summit";
    const x = {
      line: id => say(id, { voiceOnly: own }),
      urgent: id => say(id, { urgent: true, voiceOnly: own }),
      voice: id => say(id, { voiceOnly: true }),
      bump, mood,
    };
    if (s.started && !p.started) { if (tour) endTour(); if (dock && !talking) dock.classList.remove("on"); startedOnce = true; x.bump("It's showtime", LOGO[SHOW]); x.line("open"); return; }
    if (s.over && !p.over) {
      const iWon = (s.winners || []).includes(s.you) || (s.winner != null && s.winner === s.mySeat);
      x.mood("big", 4200); x.line(iWon ? "end_win" : "end"); return;
    }
    if (s.started && !s.over && DIRECTORS[SHOW]) { try { DIRECTORS[SHOW](s, p, x); } catch (e) { /* a director must never break the game */ } }
  }

  // =================================================================================================================
  // 7. HOOK INTO THE PAGE: see every state the page renders (no second connection), and give Summit's host bubble
  //    the drawn host as its face.
  // =================================================================================================================
  if (window.AceRoom && AceRoom.start) {
    const start = AceRoom.start;
    AceRoom.start = cfg => {
      if (cfg && typeof cfg.render === "function") {
        const render = cfg.render;
        cfg.render = function (s) {
          const out = render.apply(this, arguments);
          try { direct(s); } catch (e) { /* the set is decoration */ }
          return out;
        };
      }
      return start(cfg);
    };
  }
  function boot() {
    buildSet();
    document.body.dataset.gsMood = "idle";
    document.querySelectorAll(".show-host .host-face").forEach(f => { f.innerHTML = HOST_SVG; f.classList.add("gs-face"); });
    Voice.ready.then(() => { if (!Voice.all().length && dock) dock.querySelector(".gs-how").hidden = true; });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
  // For the voice booth and tests: the lines and a way to hear one.
  window.AceSet = { say, bump, mood, voice: Voice, show: SHOW };
})();
