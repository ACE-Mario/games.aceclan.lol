// The daily games' "scene": the illustrated backdrop, the badge beside each title and a few shared
// reveal effects (ACEdle, Squads, Map Pin, ACE Mini, Sound Check).
//
// Every game page loads this after kit.js. On its own it:
//   - paints a quiet, hand-drawn style backdrop behind the page in the game's own colour (hex runes for
//     ACEdle, a drifting crossword for the Mini, contour lines + a compass for Map Pin, stacked tiles for
//     Squads, sound rings for Sound Check). Line art at low contrast, no glows, no bright blobs, so it
//     sits behind the board instead of fighting it;
//   - puts a small illustrated badge in front of the game's title;
//   - lets the board rise in and its first pieces deal in one after another on the first load.
//
// Helpers the games call at their big moments:
//   AceScene.stamp(el, "Perfect", "good")   // a rubber-stamp word thumps onto el (good | bad | gold)
//   AceScene.ripple(el, x, y)               // an ink ring spreads from x,y (page px) or el's middle
//   AceScene.count(el, to, fmt)             // the number in el counts up to `to`
//   AceScene.deal(container, selector)      // children drop in one after another
//
// Everything respects "reduce motion": the art stays, nothing moves.
window.AceScene = (() => {
  "use strict";
  const still = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const main = document.querySelector("main.acedle, main.mini, main.mappin, main.squads, main.voices");
  const game = main ? ["acedle", "mini", "mappin", "squads", "voices"].find(g => main.classList.contains(g)) : null;

  // A tiny seeded random so the backdrop is the same on every visit (it shouldn't reshuffle on reload).
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const r1 = n => Math.round(n * 10) / 10;

  // ---- Backdrops: one SVG per game, drawn on a 1600 x 1000 canvas ---------------------------------------
  // The board sits in the middle ~700 px, so the art leans to the sides and corners. Colours come from CSS:
  // "a" strokes use the game colour (--dg), "w" strokes are faint white. Groups with a class animate in
  // scene.css (slow spins and drifts only).
  const ART = {
    // ACEdle: a big hextech rune ring on each side, slowly turning, with honeycomb cells and drifting motes.
    acedle() {
      const ring = (cx, cy, r, cls) => {
        let s = `<g class="${cls}" style="transform-origin:${cx}px ${cy}px">`;
        s += `<circle class="a" cx="${cx}" cy="${cy}" r="${r}"/><circle class="w" cx="${cx}" cy="${cy}" r="${r * .82}"/>`;
        s += `<circle class="a thin" cx="${cx}" cy="${cy}" r="${r * .62}" stroke-dasharray="4 10"/>`;
        // Twelve rune ticks round the rim, every third one a little diamond.
        for (let i = 0; i < 12; i++) {
          const a = i * Math.PI / 6, x1 = cx + Math.cos(a) * r * .84, y1 = cy + Math.sin(a) * r * .84;
          const x2 = cx + Math.cos(a) * r * .97, y2 = cy + Math.sin(a) * r * .97;
          s += i % 3 ? `<line class="w" x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}"/>`
            : `<path class="a fill" d="M${r1(x2)} ${r1(y2)} l6 -9 l6 9 l-6 9z" transform="translate(-6 0)"/>`;
        }
        // A hexagon inside, and a smaller one turned half a step.
        const hex = (k, rot) => "M" + Array.from({ length: 6 }, (_, i) => {
          const a = rot + i * Math.PI / 3; return `${r1(cx + Math.cos(a) * r * k)} ${r1(cy + Math.sin(a) * r * k)}`;
        }).join(" L") + "Z";
        s += `<path class="a" d="${hex(.5, 0)}"/><path class="w" d="${hex(.36, Math.PI / 6)}"/>`;
        return s + "</g>";
      };
      // Honeycomb cells scattered along the bottom corners.
      let comb = "";
      const cell = (x, y, k) => "M" + Array.from({ length: 6 }, (_, i) => {
        const a = Math.PI / 6 + i * Math.PI / 3; return `${r1(x + Math.cos(a) * k)} ${r1(y + Math.sin(a) * k)}`;
      }).join(" L") + "Z";
      for (let row = 0; row < 5; row++) for (let col = 0; col < 7; col++) {
        if (rnd() < .45) continue;
        const k = 26, x = col * k * 1.73 + (row % 2) * k * .87, y = 1000 - row * k * 1.5;
        comb += `<path class="${rnd() < .2 ? "a" : "w"}" d="${cell(x, y, k)}"/><path class="w" d="${cell(1600 - x, y, k)}"/>`;
      }
      return ring(150, 300, 230, "spin") + ring(1460, 640, 190, "spin back") + `<g>${comb}</g>` + motes(26);
    },

    // ACE Mini: a tilted crossword page on each side, with a few letters pencilled in, drifting slowly.
    mini() {
      const page = (ox, oy, rot, letters) => {
        let s = `<g transform="translate(${ox} ${oy}) rotate(${rot})"><g class="drift">`;
        const n = 7, k = 54;
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
          const black = rnd() < .22;
          s += `<rect class="${black ? "a fill dim" : "w"}" x="${c * k}" y="${r * k}" width="${k}" height="${k}"/>`;
          if (!black && rnd() < .3) s += `<text class="a txt" x="${c * k + k / 2}" y="${r * k + k * .7}">${letters[(r * n + c) % letters.length]}</text>`;
          if (!black && rnd() < .12) s += `<text class="w num" x="${c * k + 5}" y="${r * k + 13}">${1 + ((r * 3 + c) % 9)}</text>`;
        }
        return s + "</g></g>";
      };
      // A pencil resting by the lower page: just a long hexagon prism in outline.
      const pencil = `<g transform="translate(1270 820) rotate(-28)"><rect class="w" x="0" y="0" width="230" height="20" rx="3"/>
        <path class="a" d="M230 0 L262 10 L230 20"/><line class="w" x1="30" y1="0" x2="30" y2="20"/><line class="w" x1="0" y1="10" x2="230" y2="10"/></g>`;
      return page(-60, 120, -12, "ACEMINIGGWPLANETOP") + page(1250, 380, 9, "RIFTBARONDRAGONSOVA") + pencil;
    },

    // Map Pin: topographic contour lines, a grid of coordinates and a compass rose, panning very slowly.
    mappin() {
      let s = '<g class="pan">';
      // Contours: wobbly closed loops round two "hills".
      const hill = (cx, cy, rings) => {
        let out = "";
        for (let i = 1; i <= rings; i++) {
          const R = i * 34, pts = [];
          for (let a = 0; a < 24; a++) {
            const t = a / 24 * Math.PI * 2, w = R * (1 + .12 * Math.sin(t * 3 + i) + .06 * Math.cos(t * 5 - i));
            pts.push(`${r1(cx + Math.cos(t) * w * 1.25)} ${r1(cy + Math.sin(t) * w)}`);
          }
          out += `<path class="${i % 4 === 0 ? "a" : "w"}" d="M${pts.join(" L")}Z"/>`;
        }
        return out;
      };
      s += hill(140, 260, 8) + hill(1480, 760, 9) + hill(1500, 120, 3) + hill(160, 900, 4);
      // A coordinate grid with letters / numbers in the margins, like an old survey map.
      for (let x = 0; x <= 1600; x += 160) s += `<line class="w faint" x1="${x}" y1="0" x2="${x}" y2="1000"/><text class="w num" x="${x + 6}" y="18">${String.fromCharCode(65 + x / 160)}</text>`;
      for (let y = 0; y <= 1000; y += 160) s += `<line class="w faint" x1="0" y1="${y}" x2="1600" y2="${y}"/><text class="w num" x="6" y="${y - 6}">${y / 160}</text>`;
      s += "</g>";
      // Compass rose, gently swinging like a real needle settling.
      const cx = 1440, cy = 330;
      s += `<g class="swing" style="transform-origin:${cx}px ${cy}px"><circle class="w" cx="${cx}" cy="${cy}" r="86"/><circle class="a thin" cx="${cx}" cy="${cy}" r="70" stroke-dasharray="2 8"/>
        <path class="a fill" d="M${cx} ${cy - 78} L${cx + 12} ${cy} L${cx} ${cy + 78} L${cx - 12} ${cy}Z" fill-opacity=".5"/>
        <path class="w" d="M${cx - 78} ${cy} L${cx} ${cy - 12} L${cx + 78} ${cy} L${cx} ${cy + 12}Z"/>
        <text class="a txt" x="${cx}" y="${cy - 94}">N</text></g>`;
      // A dotted route between two old pins, the first one slowly pulsing.
      s += `<path class="a route" d="M190 520 C 300 600, 260 720, 380 780"/>`;
      s += `<g class="pinbob"><path class="a fill" d="M190 520 c-12 -16 -16 -24 -16 -32 a16 16 0 0 1 32 0 c0 8 -4 16 -16 32z"/></g>`;
      s += `<circle class="a" cx="380" cy="780" r="7"/><circle class="a pulse" cx="380" cy="780" r="7" style="transform-origin:380px 780px"/>`;
      return s;
    },

    // Squads: loose stacks of tile cards in the four squad colours, floating at the edges.
    squads() {
      const cols = ["gold", "teal", "purple", "red"];
      let s = "";
      const spots = [[90, 160, -14], [220, 470, 8], [70, 760, -4], [1380, 140, 10], [1470, 450, -9], [1350, 770, 6], [1180, 930, -3], [380, 930, 12]];
      spots.forEach(([x, y, rot], i) => {
        const c = cols[i % 4];
        s += `<g class="float f${i % 3}"><g transform="translate(${x} ${y}) rotate(${rot})">`;
        // Three cards fanned in a little stack; the top one has a face circle and a name bar.
        for (let k = 2; k >= 0; k--) s += `<rect class="sq ${c}${k ? " back" : ""}" x="${k * 7}" y="${-k * 7}" width="120" height="96" rx="12"/>`;
        s += `<circle class="w" cx="60" cy="38" r="18"/><rect class="w" x="26" y="68" width="68" height="8" rx="4"/></g></g>`;
      });
      return s;
    },

    // Sound Check: rings spreading out from a speaker on each side, and a long waveform along the bottom.
    voices() {
      let s = "";
      const speaker = (cx, cy, flip) => {
        let g = `<g transform="translate(${cx} ${cy}) scale(${flip} 1)"><path class="a fill dim" d="M-40 -26 h22 l34 -30 v112 l-34 -30 h-22z"/>`;
        for (let i = 0; i < 5; i++) g += `<path class="${i % 2 ? "w" : "a"} wave w${i}" d="M${36 + i * 34} -${50 + i * 26} a${70 + i * 36} ${70 + i * 36} 0 0 1 0 ${100 + i * 52}"/>`;
        return g + "</g>";
      };
      s += speaker(120, 300, 1) + speaker(1480, 620, -1);
      // Waveform: bars of different heights, each slowly breathing (CSS staggers them by --i).
      let bars = "";
      for (let i = 0; i < 80; i++) {
        const x = 20 + i * 20, h = 12 + Math.abs(Math.sin(i * .37) * 60 + Math.sin(i * 1.3) * 24) * (.4 + rnd() * .6);
        bars += `<rect class="${i % 9 === 0 ? "a fill dim" : "w fillw"} bar" style="--i:${i}" x="${x}" y="${r1(940 - h / 2)}" width="8" height="${r1(h)}" rx="4"/>`;
      }
      return s + `<g>${bars}</g>`;
    },
  };

  // Little floating specks (dust in lamp light), used by ACEdle. Kept faint and few.
  function motes(n) {
    let s = "";
    for (let i = 0; i < n; i++) {
      const left = rnd() < .5, x = left ? rnd() * 420 : 1180 + rnd() * 420, y = rnd() * 1000;
      s += `<circle class="mote" style="--d:${r1(8 + rnd() * 10)}s;--t:${r1(-rnd() * 18)}s" cx="${r1(x)}" cy="${r1(y)}" r="${r1(1.2 + rnd() * 2)}"/>`;
    }
    return s;
  }

  // ---- Badges beside the titles (40 x 40 artboard, drawn in the game colour) ------------------------------
  const BADGE = {
    acedle: `<path class="a fill dim" d="M20 2 L36 11 V29 L20 38 L4 29 V11Z"/><path class="a" d="M20 2 L36 11 V29 L20 38 L4 29 V11Z"/>
      <path class="ink" d="M12 25 L14 15 L18 20 L20 13 L22 20 L26 15 L28 25Z"/><rect class="ink" x="12" y="26" width="16" height="3" rx="1"/>`,
    mini: `<rect class="a fill dim" x="4" y="4" width="32" height="32" rx="5"/><path class="a" d="M4 15h32M4 25h32M15 4v32M25 4v32"/><rect class="ink" x="15" y="15" width="10" height="10"/>
      <rect class="a" x="4" y="4" width="32" height="32" rx="5"/><text x="9.5" y="13" class="btxt">A</text><text x="29.5" y="33" class="btxt">E</text>`,
    mappin: `<circle class="a" cx="20" cy="30" r="8" stroke-dasharray="2 3"/><path class="a fill dim" d="M20 30 C12 20 10 16 10 12 a10 10 0 0 1 20 0 c0 4 -2 8 -10 18z"/>
      <path class="a" d="M20 30 C12 20 10 16 10 12 a10 10 0 0 1 20 0 c0 4 -2 8 -10 18z"/><circle class="ink" cx="20" cy="12" r="4"/>`,
    squads: `<rect class="sqb gold" x="3" y="3" width="15" height="15" rx="4"/><rect class="sqb teal" x="22" y="3" width="15" height="15" rx="4"/>
      <rect class="sqb purple" x="3" y="22" width="15" height="15" rx="4"/><rect class="sqb red" x="22" y="22" width="15" height="15" rx="4"/>`,
    voices: `<rect class="a fill dim" x="14" y="4" width="12" height="20" rx="6"/><rect class="a" x="14" y="4" width="12" height="20" rx="6"/>
      <path class="a" d="M9 18 a11 11 0 0 0 22 0 M20 29 v6 M14 35 h12"/><path class="ink" d="M17 10h6M17 14h6M17 18h6" stroke-width="1.6"/>`,
  };

  // ---- Put it on the page ------------------------------------------------------------------------------------
  function paint() {
    if (!game || document.querySelector(".dk-scene")) return;
    document.body.classList.add("dk-has-scene", `dk-${game}`);
    const bg = document.createElement("div");
    bg.className = "dk-scene";
    bg.setAttribute("aria-hidden", "true");
    // The game colour lives on <main>; the backdrop sits outside it, so copy it across.
    const dg = getComputedStyle(main).getPropertyValue("--dg").trim();
    if (dg) bg.style.setProperty("--dg", dg);
    bg.innerHTML = `<svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">${ART[game]()}</svg>`;
    document.body.prepend(bg);

    const h1 = main.querySelector(".top h1");
    if (h1 && !h1.querySelector(".dk-badge")) {
      const b = document.createElement("span");
      b.className = "dk-badge";
      b.setAttribute("aria-hidden", "true");
      b.innerHTML = `<svg viewBox="0 0 40 40">${BADGE[game]}</svg>`;
      h1.prepend(b);
    }
    // The first load: the board rises and its pieces deal in. The class comes off once that's done so later
    // redraws (every guess redraws some boards) don't replay it.
    if (!still()) {
      main.classList.add("dk-enter");
      setTimeout(() => main.classList.remove("dk-enter"), 1800);
    }
  }

  // ---- Shared reveal effects --------------------------------------------------------------------------------
  // A rubber stamp: the word lands big and settles at a slight angle, like it was pressed onto the paper.
  function stamp(el, text, tone = "good") {
    if (!el) return null;
    el.querySelectorAll(":scope > .dk-stamp").forEach(s => s.remove());
    const s = document.createElement("span");
    s.className = `dk-stamp ${tone}`;
    s.textContent = text;
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    el.append(s);
    return s;
  }

  // An ink ring spreading out from a point (a pin landing, a right answer). x/y are page coordinates; leave
  // them out to start from the middle of el.
  function ripple(el, x, y) {
    if (!el || still()) return;
    const r = el.getBoundingClientRect();
    const px = x == null ? r.width / 2 : x - r.left, py = y == null ? r.height / 2 : y - r.top;
    const ring = document.createElement("i");
    ring.className = "dk-ripple";
    ring.style.left = px + "px";
    ring.style.top = py + "px";
    if (getComputedStyle(el).position === "static") el.style.position = "relative";
    el.append(ring);
    ring.addEventListener("animationend", () => ring.remove());
  }

  // Count the number in el up to `to` (uses AceFX's counter when it's there).
  function count(el, to, fmt = n => String(n), ms = 900) {
    if (!el) return;
    const from = parseInt(String(el.textContent).replace(/[^\d-]/g, ""), 10);
    if (window.AceFX?.countUp) window.AceFX.countUp(el, Number.isFinite(from) && from < to ? from : 0, to, fmt, ms);
    else el.textContent = fmt(to);
  }

  // Children of container drop in one after another (only the ones matching selector).
  function deal(container, selector = ":scope > *", gap = 0.035) {
    if (!container || still()) return;
    container.querySelectorAll(selector).forEach((c, i) => {
      c.style.setProperty("--dk-i", i);
      c.style.animationDelay = `${i * gap}s`;
      c.classList.remove("dk-deal");
      void c.offsetWidth;
      c.classList.add("dk-deal");
      // Take the class off afterwards so the game's own animations (hops, shakes) aren't fighting it.
      c.addEventListener("animationend", function done(e) {
        if (e.animationName !== "dk-deal") return;
        c.classList.remove("dk-deal"); c.style.animationDelay = ""; c.removeEventListener("animationend", done);
      });
    });
  }

  if (document.body) paint(); else document.addEventListener("DOMContentLoaded", paint);
  return { game, stamp, ripple, count, deal, still };
})();
