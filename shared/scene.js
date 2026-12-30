// Party "sets": a painted room behind a game, plus the motion and sound that make a phase change feel like a show.
//
//   <script src="../../shared/scene.js?v=..." data-set="studio"></script>
//
// What it does, all by itself once the script tag is on the page:
//   1. Builds the set: a fixed layer behind the whole page (wall, floor, props drawn in SVG, a little slow ambient
//      motion like a swaying lamp). It sits at z-index -1, so it never covers or steals clicks from the game.
//      Look rules (person): matte, no gloss, no neon glow, no bright blobs. Depth = surfaces, art and soft shadows.
//   2. Watches the shared status plaque (#statusMain, made by shared/room.js). When its words change it replays a
//      "drop in" on the plaque, slides a phase card across the top of the board (big moments only, at most one
//      every few seconds), and plays the set's own short sting (made in the browser, no sound files).
//   3. Tells shared/hostlines.js (if it is on the page) the new status, so a recorded host line can play.
//
// Options on the script tag:
//   data-set="studio"      which set to build (see SETS below)
//   data-cards="none"      no phase cards (games whose status changes every few seconds, like Kaboom)
//   data-cards="^Night|^Day"   only show a card when the status matches this pattern (case-insensitive)
//
// A game can bring its own set without touching this file: load a script BEFORE this one that sets
//   window.AceSceneSets = { lounge: { build: () => "<div class=set-wall></div>...", sting: a => {...} } }
// and use data-set="lounge". build returns the layers like the SETS below; sting(a, tone, hiss) is optional.
// The set's CSS lives with the game (Read the Room: party/readroom/set.js + style.css).
//
// Pages can also call AceScene.card("Big words", "small words") or AceScene.sting() themselves.
// Everything respects the site's sound toggle (AceFX) and "reduce motion".
window.AceScene = (() => {
  "use strict";
  const tag = document.currentScript;
  const SET = (tag && tag.dataset.set) || "";
  const CARDS = (tag && tag.dataset.cards) || "all";
  const still = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- Small SVG helpers ----------------------------------------------------------------------------------------
  // Props are plain inline SVG strings. Colours are flat with one soft shading step, never shiny.
  // How a drawing fits its box: props keep their shape ("meet"); full-width strips fill the width and crop
  // ("slice", pinned to the top with set-top); far hills and clouds may stretch (set-stretch).
  const svg = (vb, body, cls = "") => {
    const fit = /set-stretch/.test(cls) ? "none" : /set-top/.test(cls) ? "xMidYMin slice" : /set-full/.test(cls) ? "xMidYMax slice" : "xMidYMax meet";
    return `<svg class="${cls}" viewBox="${vb}" preserveAspectRatio="${fit}" aria-hidden="true">${body}</svg>`;
  };
  // A hanging lamp: cord + shade + a dim cone of light. Swing animation comes from CSS (.set-swing).
  const lamp = (shade, inner, cone = "rgba(255,214,150,.07)") => svg("0 0 200 420",
    `<path d="M100 0v150" stroke="#1a1714" stroke-width="3"/>
     <path d="M30 420 L84 196 H116 L170 420 Z" fill="${cone}"/>
     <path d="M58 196 Q100 120 142 196 Z" fill="${shade}"/><path d="M58 196 Q100 176 142 196" fill="${inner}"/>
     <rect x="92" y="146" width="16" height="12" rx="3" fill="#2a2520"/>`, "set-lamp");

  // ---- The sets -------------------------------------------------------------------------------------------------
  // Each set returns its layers. Classes used here are styled in scene.css (".set-<name> ...").
  const SETS = {
    // Sketch & Guess: an art studio. Plaster wall, drawings pegged on a string, paint shelf, wooden floor.
    studio: () => `
      <div class="set-wall"></div>
      <div class="set-line set-swing-slow">
        ${svg("0 0 1600 160", `
          <path d="M0 20 Q800 90 1600 20" stroke="#5a4c3c" stroke-width="2.5" fill="none"/>
          ${[[150, 33, -4, "#efe6d4"], [380, 49, 3, "#e9e0f0"], [1180, 49, -3, "#e4eee6"], [1420, 33, 4, "#f2e5d6"]].map(([x, y, r, c], i) => `
            <g transform="translate(${x} ${y}) rotate(${r})">
              <rect x="-55" y="6" width="110" height="88" fill="${c}"/><rect x="-55" y="88" width="110" height="6" fill="rgba(0,0,0,.08)"/>
              <rect x="-6" y="-6" width="12" height="20" rx="2" fill="#b08a5a"/>
              ${["<circle cx='0' cy='48' r='24' fill='none' stroke='#c0533f' stroke-width='4'/><path d='M-16 52 q16 14 32 0' stroke='#33302c' stroke-width='3' fill='none'/>",
                 "<path d='M-34 74 L0 24 L34 74 Z' fill='none' stroke='#4b6fb5' stroke-width='4'/><circle cx='20' cy='30' r='8' fill='#e0a93b'/>",
                 "<path d='M-36 62 q18 -30 36 0 t36 0' stroke='#3f8a5b' stroke-width='4' fill='none'/><path d='M-30 78h60' stroke='#33302c' stroke-width='3'/>",
                 "<rect x='-22' y='30' width='44' height='38' fill='none' stroke='#8a5cc0' stroke-width='4'/><path d='M-22 30 L0 14 L22 30' stroke='#8a5cc0' stroke-width='4' fill='none'/>"][i]}
            </g>`).join("")}`, "set-full set-top")}
      </div>
      <div class="set-prop set-left">${svg("0 0 260 520", `
        <rect x="20" y="120" width="220" height="14" fill="#4a3a2a"/><rect x="20" y="134" width="220" height="6" fill="#2b2119"/>
        ${[[40, "#c0533f"], [82, "#4b6fb5"], [124, "#e0a93b"], [166, "#3f8a5b"]].map(([x, c]) => `<rect x="${x}" y="78" width="34" height="42" rx="4" fill="#d9d2c4"/><rect x="${x}" y="92" width="34" height="28" fill="${c}"/><rect x="${x - 2}" y="72" width="38" height="9" rx="3" fill="#2f2a25"/>`).join("")}
        <rect x="20" y="260" width="220" height="14" fill="#4a3a2a"/><rect x="20" y="274" width="220" height="6" fill="#2b2119"/>
        <rect x="46" y="196" width="40" height="64" rx="5" fill="#6d6458"/>
        ${[[-14, "#e0a93b"], [-4, "#c0533f"], [8, "#4b6fb5"], [16, "#2f2a25"]].map(([r, c]) => `<g transform="rotate(${r} 66 200)"><rect x="63" y="120" width="6" height="84" fill="#b9a27a"/><rect x="62" y="114" width="8" height="12" fill="${c}"/></g>`).join("")}
        <rect x="120" y="214" width="98" height="46" fill="#cfc4ae"/><rect x="120" y="214" width="98" height="8" fill="#b4a88f"/>`)}</div>
      <div class="set-prop set-right">${svg("0 0 300 620", `
        <path d="M150 40 L60 600 M150 40 L240 600 M150 40 L150 600" stroke="#5b4630" stroke-width="12" stroke-linecap="round"/>
        <rect x="70" y="360" width="160" height="12" fill="#4a3824"/>
        <g transform="rotate(-3 150 250)"><rect x="66" y="120" width="168" height="236" fill="#ece5d6"/><rect x="66" y="350" width="168" height="6" fill="#cfc6b3"/>
          <path d="M96 290 q30 -70 60 -20 t50 -40" stroke="#7a6f61" stroke-width="3" fill="none"/><circle cx="190" cy="170" r="18" fill="none" stroke="#c0533f" stroke-width="3"/></g>`)}</div>
      <div class="set-floor"></div>`,

    // ACE Relay: the post room. Rows of pigeon-hole slots both sides, a paper plane drifting over now and then.
    post: () => `
      <div class="set-wall"></div>
      <div class="set-prop set-left set-tall">${svg("0 0 260 700", slots(), "")}</div>
      <div class="set-prop set-right set-tall">${svg("0 0 260 700", slots(), "")}</div>
      <div class="set-plane">${svg("0 0 80 40", `<path d="M0 22 L80 0 L30 40 Z" fill="#e9e2d2"/><path d="M30 40 L80 0 L36 24 Z" fill="#c9c0ad"/>`)}</div>
      <div class="set-floor"></div>`,

    // Who Am I?: a house party. Wallpaper, bunting across the top that sways, a floor lamp and the back of a sofa.
    parlour: () => `
      <div class="set-wall"></div>
      <div class="set-bunting set-swing-slow">${svg("0 0 1600 120", `
        <path d="M0 10 Q400 70 800 14 T1600 10" stroke="#3a2f2a" stroke-width="2" fill="none"/>
        ${Array.from({ length: 22 }, (_, i) => { const x = 30 + i * 72, y = 10 + Math.sin((x / 1600) * Math.PI * 2) * -2 + (x < 800 ? Math.sin(x / 800 * Math.PI) * 30 : Math.sin((x - 800) / 800 * Math.PI) * 26); const c = ["#b9524a", "#d8a646", "#4f7fae", "#5f9a6a", "#8f67b0"][i % 5]; return `<path d="M${x - 22} ${y} L${x + 22} ${y + 2} L${x} ${y + 44} Z" fill="${c}"/>`; }).join("")}`, "set-full set-top")}</div>
      <div class="set-prop set-left">${svg("0 0 200 640", `
        <path d="M100 160 V600" stroke="#2c2723" stroke-width="8"/><ellipse cx="100" cy="610" rx="56" ry="12" fill="#221e1b"/>
        <path d="M40 160 L62 70 H138 L160 160 Z" fill="#c9a874"/><path d="M40 160 H160" stroke="#a88a5c" stroke-width="5"/>
        <path d="M10 640 L62 160 H138 L190 640 Z" fill="rgba(255,214,150,.05)"/>`)}</div>
      <div class="set-sofa">${svg("0 0 1400 220", `
        <rect x="120" y="40" width="1160" height="190" rx="60" fill="#3d2e3a"/><rect x="120" y="40" width="1160" height="30" rx="15" fill="#4a3847"/>
        <rect x="60" y="80" width="150" height="150" rx="50" fill="#35283a"/><rect x="1190" y="80" width="150" height="150" rx="50" fill="#35283a"/>
        ${[300, 560, 840, 1100].map(x => `<path d="M${x} 52 v170" stroke="#33262f" stroke-width="4"/>`).join("")}`, "set-full")}</div>
      <div class="set-floor"></div>`,

    // ACE Bomb Squad: the bomb workshop. Pegboard with tool shapes, caution stripe, caged work light, steel bench.
    workshop: () => `
      <div class="set-wall"></div>
      <div class="set-hang set-swing">${lamp("#3d4247", "#565c61", "rgba(255,226,170,.06)")}</div>
      <div class="set-prop set-left">${svg("0 0 260 560", `
        <path d="M60 80 l20 -20 l12 12 l-14 14 l70 70 l14 -14 l12 12 l-20 20 z" fill="#6b7177"/>
        <rect x="150" y="60" width="16" height="140" rx="6" fill="#b5432f"/><rect x="154" y="196" width="8" height="70" fill="#8d959c"/>
        <path d="M40 300 q30 -40 60 0 l-10 80 h-40 z" fill="#4d5359"/><rect x="58" y="374" width="24" height="90" rx="5" fill="#d0a33a"/>
        <circle cx="190" cy="330" r="34" fill="none" stroke="#7d848a" stroke-width="10"/><rect x="180" y="362" width="20" height="90" rx="4" fill="#3a3f44"/>`)}</div>
      <div class="set-prop set-right">${svg("0 0 260 560", `
        <rect x="40" y="90" width="180" height="120" rx="8" fill="#2c3136"/><rect x="52" y="102" width="156" height="70" rx="4" fill="#1b1f22"/>
        <path d="M60 150 l20 -18 l16 10 l22 -30 l18 22 l20 -8 l18 20" stroke="#7aa36a" stroke-width="3" fill="none"/>
        ${[70, 110, 150, 190].map((x, i) => `<circle cx="${x}" cy="192" r="7" fill="${["#b5432f", "#d0a33a", "#5d8b52", "#6b7177"][i]}"/>`).join("")}
        <path d="M70 250 c-20 60 40 70 20 130 s30 70 10 120" stroke="#b5432f" stroke-width="7" fill="none"/>
        <path d="M110 250 c-10 70 50 60 30 140 s20 60 0 110" stroke="#4a78a8" stroke-width="7" fill="none"/>
        <path d="M150 250 c10 50 -30 90 0 140 s30 60 10 110" stroke="#d0a33a" stroke-width="7" fill="none"/>`)}</div>
      <div class="set-caution"></div>
      <div class="set-floor"></div>`,

    // ACE Kaboom: a brick cellar under one bare bulb, crates and a powder barrel, a fuse along the wall.
    cellar: () => `
      <div class="set-wall"></div>
      <div class="set-fuse">${svg("0 0 1600 60", `<path d="M0 30 Q200 10 400 32 T800 28 T1200 34 T1600 24" stroke="#5a4630" stroke-width="5" fill="none" stroke-dasharray="14 6"/>`, "set-full set-stretch")}</div>
      <div class="set-hang set-swing">${lamp("#3a3028", "#4a3d33", "rgba(255,200,120,.07)")}</div>
      <div class="set-prop set-left">${svg("0 0 300 420", crate(20, 200, 170) + crate(120, 60, 130))}</div>
      <div class="set-prop set-right">${svg("0 0 260 420", `
        <ellipse cx="130" cy="400" rx="96" ry="16" fill="rgba(0,0,0,.35)"/>
        <path d="M44 150 Q34 270 44 390 H216 Q226 270 216 150 Z" fill="#5a3b28"/>
        <ellipse cx="130" cy="150" rx="86" ry="18" fill="#6b4a33"/><ellipse cx="130" cy="150" rx="70" ry="12" fill="#2a1d15"/>
        ${[200, 280, 360].map(y => `<path d="M40 ${y} Q130 ${y + 16} 220 ${y}" stroke="#3a3f44" stroke-width="9" fill="none"/>`).join("")}
        <text x="130" y="300" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="40" fill="#c9a874" opacity=".55">TNT</text>`)}</div>
      <div class="set-floor"></div>`,

    // ACE Out of Context: the clippings wall. Cork board, newspaper cut-outs, tape and pins, a desk lamp.
    clippings: () => `
      <div class="set-wall"></div>
      <div class="set-prop set-left set-tall">${svg("0 0 280 700", clips(1))}</div>
      <div class="set-prop set-right set-tall">${svg("0 0 280 700", clips(2))}</div>
      <div class="set-floor"></div>`,

    // Ace Agents: the bureau. Wood panels, blind-stripe shadows, framed map, green banker's lamp on the desk.
    bureau: () => `
      <div class="set-wall"></div>
      <div class="set-blinds"></div>
      <div class="set-prop set-left">${svg("0 0 300 560", `
        <rect x="30" y="70" width="240" height="170" fill="#3b2a1d"/><rect x="42" y="82" width="216" height="146" fill="#cbbf9f"/>
        <path d="M60 120 q30 -20 60 0 t50 20 q20 30 -20 40 t-60 10 q-30 -20 -30 -70z M170 110 q40 -10 70 20 q-10 40 -50 30z M150 190 q30 0 40 20 q-20 10 -40 0z" fill="#8f9b74"/>
        <circle cx="120" cy="150" r="5" fill="#b5432f"/><circle cx="208" cy="130" r="5" fill="#6a4fa8"/>
        <rect x="40" y="300" width="150" height="240" fill="#4a4f55"/>${[320, 400, 480].map(y => `<rect x="52" y="${y}" width="126" height="66" fill="#565c62"/><rect x="96" y="${y + 26}" width="38" height="8" rx="3" fill="#8b9096"/>`).join("")}`)}</div>
      <div class="set-prop set-right">${svg("0 0 300 560", `
        <path d="M70 470 Q150 200 230 470 Z" fill="rgba(200,230,170,.05)"/>
        <rect x="140" y="380" width="20" height="120" fill="#9b8150"/><ellipse cx="150" cy="506" rx="60" ry="12" fill="#7d6640"/>
        <path d="M70 380 Q150 320 230 380 Z" fill="#2f5e3e"/><path d="M70 380 H230" stroke="#9b8150" stroke-width="5"/>`)}</div>
      <div class="set-desk"></div>`,

    // Town of ACE: the sky over the village. Moon (day: sun) and slow clouds, hills and a treeline far behind.
    town: () => `
      <div class="set-sky"></div>
      <div class="set-moon"></div>
      <div class="set-clouds">${svg("0 0 1600 300", `
        <g fill="currentColor"><ellipse cx="220" cy="90" rx="140" ry="26"/><ellipse cx="300" cy="74" rx="80" ry="24"/>
        <ellipse cx="1000" cy="150" rx="170" ry="22"/><ellipse cx="1080" cy="134" rx="90" ry="22"/>
        <ellipse cx="1420" cy="60" rx="110" ry="18"/></g>`, "set-full set-stretch")}</div>
      <div class="set-hills">${svg("0 0 1600 300", `
        <path d="M0 160 Q200 60 420 140 T860 120 T1300 110 T1600 130 V300 H0 Z" fill="var(--hill1)"/>
        <path d="M0 220 Q300 150 600 210 T1200 190 T1600 200 V300 H0 Z" fill="var(--hill2)"/>
        ${Array.from({ length: 40 }, (_, i) => { const x = i * 41 + (i % 3) * 7, h = 40 + (i * 37 % 30); return `<path d="M${x} 250 L${x + 16} ${250 - h} L${x + 32} 250 Z" fill="var(--trees)"/>`; }).join("")}
        <rect y="248" width="1600" height="60" fill="var(--trees)"/>`, "set-full set-stretch")}</div>`,

    // ACE Case Files: the detective's office. Blind shadows, ceiling fan turning slowly, case board with red string.
    office: () => `
      <div class="set-wall"></div>
      <div class="set-blinds"></div>
      <div class="set-fan">${svg("0 0 400 120", `<path d="M200 0v40" stroke="#1c1916" stroke-width="5"/><ellipse cx="200" cy="48" rx="22" ry="10" fill="#2a2420"/>
        <g class="set-fan-blades"><ellipse cx="200" cy="52" rx="170" ry="9" fill="#3a2f26"/></g>`)}</div>
      <div class="set-prop set-left">${svg("0 0 300 560", `
        <rect x="20" y="60" width="260" height="190" fill="#8a6a45"/><rect x="20" y="60" width="260" height="190" fill="none" stroke="#4a3624" stroke-width="10"/>
        <rect x="44" y="84" width="60" height="74" fill="#e6dfcf" transform="rotate(-4 74 120)"/><rect x="190" y="90" width="64" height="80" fill="#d8cfbc" transform="rotate(5 222 130)"/>
        <rect x="110" y="170" width="80" height="56" fill="#efe8d8" transform="rotate(2 150 198)"/>
        <path d="M74 100 L222 104 L150 186 Z" stroke="#a63a2e" stroke-width="2.5" fill="none"/>
        ${[[74, 100], [222, 104], [150, 186]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#a63a2e"/>`).join("")}
        <path d="M230 300 v220" stroke="#3a2a1d" stroke-width="10"/><path d="M200 320 h60 M210 300 q20 -16 40 0" stroke="#3a2a1d" stroke-width="8" fill="none"/>
        <path d="M196 330 q34 -40 68 0 l-6 14 h-56z" fill="#2b2622"/><rect x="196" y="340" width="68" height="8" fill="#5a4636"/>`)}</div>
      <div class="set-prop set-right">${svg("0 0 300 560", `
        <rect x="60" y="250" width="200" height="290" fill="#3a2a1d"/>${[270, 360, 450].map(y => `<rect x="72" y="${y}" width="176" height="76" fill="#46342a"/><rect x="138" y="${y + 32}" width="44" height="9" rx="3" fill="#8b7655"/>`).join("")}
        <rect x="90" y="214" width="120" height="36" fill="#c9b48a" transform="rotate(-3 150 232)"/><rect x="96" y="204" width="110" height="30" fill="#d9c79f" transform="rotate(2 150 220)"/>`)}</div>
      <div class="set-desk"></div>`,

    // ACE Dub Off: the recording studio. Acoustic foam wall, ON AIR sign, monitors whose cones breathe, mic stand.
    booth: () => `
      <div class="set-wall"></div>
      <div class="set-onair"><span>ON AIR</span></div>
      <div class="set-prop set-left">${svg("0 0 240 560", speaker())}</div>
      <div class="set-prop set-right">${svg("0 0 240 560", `
        <path d="M120 160 V530" stroke="#2a2a30" stroke-width="8"/><path d="M60 540 L120 520 L180 540" stroke="#2a2a30" stroke-width="8" fill="none"/>
        <path d="M120 170 L200 120" stroke="#2a2a30" stroke-width="7"/>
        <rect x="186" y="70" width="36" height="66" rx="18" fill="#4a4a52"/><rect x="190" y="74" width="28" height="40" rx="14" fill="#5e5e68"/>
        <circle cx="204" cy="96" r="44" fill="none" stroke="#2a2a30" stroke-width="4"/>`)}</div>
      <div class="set-floor"></div>`,

    // ACE Winging It: the conference stage. Heavy curtains, stage boards, a lectern and the audience's heads.
    stage: () => `
      <div class="set-wall"></div>
      <div class="set-curtain set-curtain-l"></div><div class="set-curtain set-curtain-r"></div>
      <div class="set-valance"></div>
      <div class="set-floor"></div>
      <div class="set-crowd">${svg("0 0 1600 140", Array.from({ length: 30 }, (_, i) => { const x = 20 + i * 54 + (i % 2) * 10, y = 60 + (i % 3) * 8; return `<g class="set-head" style="--d:${(i * 0.37) % 3}s"><circle cx="${x}" cy="${y}" r="24" fill="#16141a"/><path d="M${x - 40} 140 q40 -70 80 0z" fill="#16141a"/></g>`; }).join(""), "set-full")}</div>`,

    // Mic Drop: a basement club for open mic night. Painted brick, a string of bulbs, speaker stacks both sides and the crowd's heads at the front. During a battle the page sets --md-beat (one beat of
    // the battle's tempo) and body.md-live, so the speaker cones and the crowd move on the beat (scene.css).
    club: () => `
      <div class="set-wall"></div>
      <div class="set-bulbs set-swing-slow">${svg("0 0 1600 120", `
        <path d="M0 18 Q400 70 800 30 T1600 22" stroke="#1a1714" stroke-width="3" fill="none"/>
        ${Array.from({ length: 15 }, (_, i) => { const x = 50 + i * 107, y = 34 + Math.round(Math.sin(i * 0.9) * 10) + (i % 2) * 6;
          return `<path d="M${x} ${y - 10}v10" stroke="#1a1714" stroke-width="2"/><rect x="${x - 5}" y="${y}" width="10" height="7" fill="#2a2520"/>
            <circle cx="${x}" cy="${y + 15}" r="9" fill="${i % 3 === 1 ? "#b8925a" : "#c9a36a"}"/><circle cx="${x - 3}" cy="${y + 12}" r="3" fill="#dcc08e"/>`; }).join("")}`, "set-full set-top")}</div>
      <div class="set-prop set-left set-tall">${svg("0 0 240 760", stack())}</div>
      <div class="set-prop set-right set-tall">${svg("0 0 240 760", stack())}</div>
      <div class="set-floor"></div>
      <div class="set-crowd">${svg("0 0 1600 140", Array.from({ length: 30 }, (_, i) => { const x = 20 + i * 54 + (i % 2) * 10, y = 62 + (i % 3) * 8;
        return `<g class="set-head" style="--d:${((i * 0.37) % 1).toFixed(2)}"><circle cx="${x}" cy="${y}" r="20" fill="#141216"/><rect x="${x - 26}" y="${y + 16}" width="52" height="70" rx="22" fill="#141216"/>${i % 7 === 3 ? `<path d="M${x + 14} ${y + 20} l14 -46" stroke="#141216" stroke-width="9" stroke-linecap="round"/>` : ""}</g>`; }).join(""), "set-full")}</div>`,
  };

  // Shared prop builders (used by several sets above).
  function slots() {   // pigeon holes with a few letters sticking out
    let s = `<rect x="10" y="40" width="240" height="640" fill="#3b2a1d"/>`;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 3; c++) {
      const x = 22 + c * 76, y = 52 + r * 78;
      s += `<rect x="${x}" y="${y}" width="68" height="70" fill="#21170f"/>`;
      if ((r * 3 + c) % 3 !== 1) s += `<rect x="${x + 8}" y="${y + 30 + ((r + c) % 3) * 6}" width="52" height="40" fill="${["#e6dfcf", "#d9cdb2", "#cfd8d9"][(r + c) % 3]}" transform="rotate(${(r * 7 + c * 5) % 9 - 4} ${x + 34} ${y + 50})"/>`;
    }
    return s;
  }
  function crate(x, y, w) {
    return `<rect x="${x}" y="${y}" width="${w}" height="${w}" fill="#6b4c30"/><rect x="${x}" y="${y}" width="${w}" height="${w}" fill="none" stroke="#4a331f" stroke-width="10"/>
      <path d="M${x} ${y} L${x + w} ${y + w}" stroke="#4a331f" stroke-width="10"/>`;
  }
  function clips(seed) {   // newspaper cut-outs pinned and taped to the cork
    let s = `<rect x="10" y="40" width="260" height="560" fill="#8a6a45"/><rect x="10" y="40" width="260" height="560" fill="none" stroke="#4a3624" stroke-width="10"/>`;
    const words = seed === 1 ? ["LOCAL MAN", "SAYS WHAT", "NO COMMENT", "WAIT, WHAT?"] : ["SHOCKING", "EXPERTS BAFFLED", "OUT OF CONTEXT", "SOURCES SAY"];
    words.forEach((w, i) => {
      const x = 30 + (i % 2) * 110, y = 70 + i * 128, r = ((i * 7 + seed * 3) % 11) - 5;
      s += `<g transform="rotate(${r} ${x + 60} ${y + 50})"><rect x="${x}" y="${y}" width="120" height="96" fill="#e6dfcf"/>
        <text x="${x + 8}" y="${y + 24}" font-family="Rajdhani, sans-serif" font-weight="700" font-size="17" fill="#2a2622">${w}</text>
        ${[38, 50, 62, 74].map(l => `<rect x="${x + 8}" y="${y + l}" width="${100 - (l % 3) * 14}" height="4" fill="#b9b1a1"/>`).join("")}
        <rect x="${x + 40}" y="${y - 8}" width="40" height="16" fill="rgba(236,224,180,.75)"/></g>`;
    });
    return s;
  }
  function stack() {   // two monitors stacked on a road case (Mic Drop's club)
    return `<rect x="30" y="640" width="180" height="110" rx="6" fill="#22201f"/><rect x="30" y="640" width="180" height="12" fill="#3a3632"/>
      <g transform="translate(0 -190)">${speaker()}</g><g transform="translate(0 100)">${speaker()}</g>`;
  }
  function speaker() {   // a studio monitor; the cones "breathe" via CSS (.set-cone)
    return `<rect x="40" y="200" width="160" height="250" rx="12" fill="#1f1f25"/>
      <circle cx="120" cy="260" r="26" fill="#2c2c34"/><circle class="set-cone" cx="120" cy="260" r="14" fill="#3a3a44"/>
      <circle cx="120" cy="370" r="54" fill="#2c2c34"/><circle class="set-cone" cx="120" cy="370" r="34" fill="#3a3a44"/><circle cx="120" cy="370" r="10" fill="#4a4a55"/>
      <rect x="70" y="450" width="100" height="90" fill="#26262c"/>`;
  }

  // ---- Build -------------------------------------------------------------------------------------------------------
  function build() {
    const own = (window.AceSceneSets || {})[SET];               // a game's own set (see the top of this file)
    if (own && !SETS[SET]) SETS[SET] = own.build;
    if (!SETS[SET] || document.querySelector(".ace-set")) return;
    const el = document.createElement("div");
    el.className = `ace-set set-${SET}`;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = SETS[SET]() + `<div class="set-shade"></div><div class="set-grain"></div>`;
    document.body.prepend(el);
    document.body.classList.add("has-set", `set-on-${SET}`);   // scene.css recolours the page per set
    watchStatus();
  }

  // ---- Sound: one short sting per set --------------------------------------------------------------------------------
  // Made with the Web Audio API like shared/fx.js. Only plays once the browser allows sound and the toggle is on.
  let actx = null;
  function audio() {
    if (window.AceFX && AceFX.muted) return null;
    if (!actx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { actx = new C(); } catch { return null; } }
    if (actx.state === "suspended") actx.resume().catch(() => {});
    return actx.state === "running" ? actx : null;
  }
  function tone(a, f, at, dur, vol, type = "triangle", f2 = null) {
    const t = a.currentTime + at, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05);
  }
  function hiss(a, at, dur, vol, f1, f2, q = 0.8) {   // filtered noise sweep: a "swoosh"
    const t = a.currentTime + at, n = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(), flt = a.createBiquadFilter(), g = a.createGain();
    src.buffer = n; flt.type = "bandpass"; flt.Q.value = q; flt.frequency.setValueAtTime(f1, t); flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g).connect(a.destination); src.start(t);
  }
  const STINGS = {
    studio: a => { hiss(a, 0, 0.18, 0.12, 3000, 5000, 3); hiss(a, 0.2, 0.16, 0.1, 3500, 2500, 3); tone(a, 660, 0.36, 0.25, 0.07); },        // pencil scribble + ding
    post: a => { hiss(a, 0, 0.35, 0.1, 600, 3000); tone(a, 880, 0.3, 0.2, 0.05, "sine"); },                                                // paper whoosh
    parlour: a => { [523, 659, 784].forEach((f, i) => tone(a, f, i * 0.08, 0.22, 0.06)); },                                                 // party chime
    workshop: a => { tone(a, 180, 0, 0.12, 0.12, "square", 90); tone(a, 1400, 0.02, 0.4, 0.04, "sine", 1300); hiss(a, 0, 0.1, 0.08, 4000, 6000); }, // metal clank
    cellar: a => { tone(a, 110, 0, 0.35, 0.14, "sine", 55); hiss(a, 0.05, 0.4, 0.06, 2000, 6000, 2); },                                     // low thud + fuse fizz
    clippings: a => { hiss(a, 0, 0.12, 0.12, 2000, 800, 1.5); tone(a, 220, 0.1, 0.1, 0.08, "square"); },                                    // paper rip + stamp
    bureau: a => { tone(a, 330, 0, 0.18, 0.06, "sine"); tone(a, 247, 0.18, 0.3, 0.06, "sine"); },                                           // two-note spy motif
    town: a => document.body.classList.contains("is-night")
      ? (tone(a, 392, 0, 0.4, 0.06, "sine"), tone(a, 330, 0.45, 0.6, 0.05, "sine"))                                                         // night: owl call
      : [523, 587, 659].forEach((f, i) => tone(a, f, i * 0.1, 0.3, 0.05, "sine")),                                                          // day: bright bell
    office: a => { tone(a, 196, 0, 0.5, 0.06, "sine"); tone(a, 233, 0.12, 0.5, 0.05, "sine"); tone(a, 294, 0.24, 0.7, 0.05, "sine"); },     // noir chord
    booth: a => { tone(a, 440, 0, 0.3, 0.06, "sawtooth", 110); },                                                                           // tape stop
    stage: a => { hiss(a, 0, 0.6, 0.05, 800, 1600, 0.5); tone(a, 523, 0.1, 0.3, 0.05); tone(a, 784, 0.25, 0.4, 0.05); },                    // crowd swell + chime
    club: a => { hiss(a, 0, 0.16, 0.12, 900, 2600, 2.5); hiss(a, 0.17, 0.2, 0.1, 2600, 700, 2.5); tone(a, 98, 0.02, 0.3, 0.1, "sine", 49); }, // record scratch + thump
  };
  function sting() {
    const a = audio();
    const own = (window.AceSceneSets || {})[SET];
    const play = STINGS[SET] || (own && own.sting && (x => own.sting(x, tone, hiss)));
    if (a && play) try { play(a); } catch { /* sound is a nice-to-have */ }
  }

  // ---- Phase card --------------------------------------------------------------------------------------------------
  // A strip that slides across the top part of the board with the new status, then slides away. Never takes clicks.
  let lastCard = 0;
  function card(main, sub = "") {
    if (!main || still()) return;
    const now = Date.now();
    if (now - lastCard < 3500) return;   // never stack cards when the status changes quickly
    lastCard = now;
    document.querySelectorAll(".ace-card").forEach(c => c.remove());
    const c = document.createElement("div");
    c.className = "ace-card";
    c.setAttribute("aria-hidden", "true");   // the status plaque already reads it out
    const b = document.createElement("b"); b.textContent = main;
    const s = document.createElement("small"); s.textContent = sub;
    c.append(b, s);
    document.body.append(c);
    setTimeout(() => c.remove(), 1700);
  }

  // ---- Watching the status plaque ------------------------------------------------------------------------------------
  function watchStatus() {
    let target = null, last = "";
    const cardOk = text => CARDS === "all" || (CARDS !== "none" && new RegExp(CARDS, "i").test(text));
    const changed = () => {
      const main = (target.textContent || "").trim();
      if (!main || main === last) return;
      const first = !last; last = main;
      const plaque = document.getElementById("status");
      if (plaque && !still()) { plaque.classList.remove("ace-drop"); void plaque.offsetWidth; plaque.classList.add("ace-drop"); }
      const sub = (document.getElementById("statusSub") || {}).textContent || "";
      if (window.AceHost) AceHost.status(main, sub);   // shared/hostlines.js: recorded host line for this moment
      if (first) return;   // no card or sting for the very first status when the page opens
      if (document.body.classList.contains("in-stage") && cardOk(main)) card(main, sub);
      sting();
    };
    // #statusMain is made by room.js after the page loads, so wait for it to appear.
    const hook = () => {
      // room.js games have #statusMain; Agents has its own #turnText line instead.
      target = document.getElementById("statusMain") || document.getElementById("turnText");
      if (!target) return false;
      new MutationObserver(changed).observe(target, { childList: true, characterData: true, subtree: true });
      changed();
      return true;
    };
    if (!hook()) {
      const mo = new MutationObserver(() => { if (hook()) mo.disconnect(); });
      mo.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => mo.disconnect(), 60000);   // pages with no plaque (the Voice Booth) stop looking after a minute
    }
  }

  if (document.body) build(); else document.addEventListener("DOMContentLoaded", build);
  return { card, sting, get set() { return SET; } };
})();
