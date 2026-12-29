// Read the Room's set for shared/scene.js: "the lounge", a living room on game night. Loaded before scene.js,
// which picks it up from window.AceSceneSets (see the top of shared/scene.js). The CSS is in style.css
// (".set-lounge ..." and body.set-on-lounge, which recolours the page's panels to the room's materials).
//
// Look rules (person, for every set): matte, no gloss, no neon glow, no bright blobs. Flat colours with one soft
// shading step; depth from shapes and dark shadows. Props sit at the edges so the game in the middle stays clear.
window.AceSceneSets = Object.assign(window.AceSceneSets || {}, {
  lounge: {
    build() {
      // An inline SVG in the same shape scene.js uses for its own props (it fits its box by the class).
      const svg = (vb, body, fit = "xMidYMax meet", cls = "") =>
        `<svg class="${cls}" viewBox="${vb}" preserveAspectRatio="${fit}" aria-hidden="true">${body}</svg>`;

      // A row of framed photos of "the group": head-and-shoulder silhouettes, each frame a little crooked.
      // Read the Room is a game about the people in the room, so the room's wall is covered in them.
      const frame = (x, w, hgt, tilt, mat, people) => {
        const heads = people.map(([px, size, tone]) => `
          <circle cx="${px}" cy="${hgt * 0.42}" r="${size}" fill="${tone}"/>
          <path d="M${px - size * 1.9} ${hgt - 8} Q${px} ${hgt * 0.42 + size * 0.9} ${px + size * 1.9} ${hgt - 8} Z" fill="${tone}"/>`).join("");
        return `<g transform="translate(${x} 18) rotate(${tilt} ${w / 2} 0)">
          <path d="M${w / 2} -12 L8 0 M${w / 2} -12 L${w - 8} 0" stroke="#3a342b" stroke-width="1.5" fill="none"/>
          <rect x="-6" y="-6" width="${w + 12}" height="${hgt + 12}" fill="#4a3a2a"/>
          <rect x="0" y="0" width="${w}" height="${hgt}" fill="${mat}"/>
          <svg x="6" y="6" width="${w - 12}" height="${hgt - 12}" viewBox="0 0 ${w - 12} ${hgt - 12}">${heads}</svg>
          <rect x="-6" y="${hgt + 2}" width="${w + 12}" height="4" fill="rgba(0,0,0,.25)"/></g>`;
      };
      const frames = [
        frame(40, 120, 90, -3, "#a9b39a", [[30, 13, "#4d5646"], [60, 15, "#3f4739"], [90, 12, "#59624f"]]),
        frame(230, 80, 104, 2, "#c7b99c", [[34, 15, "#5e5240"]]),
        frame(380, 150, 96, -1, "#9fb0b4", [[28, 12, "#44545a"], [58, 14, "#3a484d"], [88, 13, "#4e5f66"], [118, 11, "#56676d"]]),
        frame(1000, 140, 92, 2, "#c4a79c", [[40, 14, "#5c4239"], [76, 15, "#4d3730"], [108, 12, "#674b41"]]),
        frame(1210, 86, 110, -2, "#b2b48f", [[37, 16, "#53553c"]]),
        frame(1360, 120, 88, 3, "#a6a1bb", [[36, 13, "#4a4660"], [74, 14, "#3e3a54"]]),
      ].join("");

      // A low bookcase on the left: three shelves of books in muted spines, a plant on top.
      const books = (y, seed) => Array.from({ length: 11 }, (_, i) => {
        const w = 12 + ((i * 7 + seed) % 9), h = 54 + ((i * 13 + seed) % 22);
        const c = ["#6f4a3a", "#3f5a52", "#8a7a52", "#4d4a66", "#7a3f3f", "#5a6a40"][(i + seed) % 6];
        return { w, h, c };
      }).reduce((acc, b) => {
        acc.svg += `<rect x="${acc.x}" y="${y - b.h}" width="${b.w}" height="${b.h}" fill="${b.c}"/>
          <rect x="${acc.x}" y="${y - b.h + 8}" width="${b.w}" height="3" fill="rgba(0,0,0,.18)"/>`;
        acc.x += b.w + 2;
        return acc;
      }, { x: 30, svg: "" }).svg;
      const bookcase = svg("0 0 260 560", `
        <rect x="16" y="150" width="228" height="410" fill="#3b2d22"/><rect x="24" y="158" width="212" height="394" fill="#2a2019"/>
        ${books(278, 1)}${books(400, 4)}${books(522, 2)}
        <rect x="24" y="278" width="212" height="8" fill="#3b2d22"/><rect x="24" y="400" width="212" height="8" fill="#3b2d22"/>
        <path d="M150 150 h56 l-6 -40 h-44 z" fill="#5a4a3c"/>
        <path d="M178 112 q-30 -50 -8 -90 q8 40 8 90 M178 112 q24 -46 2 -86 q-4 40 -2 86 M178 112 q-46 -24 -54 -60 q34 18 54 60"
          fill="#4f6a46"/>`);

      // A standing lamp on the right, its shade warm but flat, a faint cone of light (never a glow blob).
      const lamp = svg("0 0 200 640", `
        <path d="M100 150 V610" stroke="#2b2621" stroke-width="7"/><ellipse cx="100" cy="616" rx="50" ry="10" fill="#211c18"/>
        <path d="M46 150 L66 60 H134 L154 150 Z" fill="#cfae7a"/><path d="M46 150 H154" stroke="#a88a5c" stroke-width="5"/>
        <path d="M14 640 L60 150 H140 L186 640 Z" fill="rgba(255,214,150,.045)"/>`);

      // The back row: the long sofa and a side table with two mugs.
      const sofa = svg("0 0 1500 210", `
        <rect x="380" y="34" width="820" height="186" rx="64" fill="#5a3f35"/><rect x="380" y="34" width="820" height="28" rx="14" fill="#664a3e"/>
        ${[580, 790, 1000].map(x => `<path d="M${x} 48 v160" stroke="#4d352c" stroke-width="4"/>`).join("")}
        <rect x="1270" y="120" width="150" height="14" fill="#4a3a2a"/><rect x="1290" y="134" width="10" height="80" fill="#3a2d21"/>
        <rect x="1390" y="134" width="10" height="80" fill="#3a2d21"/>
        <rect x="1300" y="92" width="26" height="28" rx="4" fill="#b8a98e"/><rect x="1350" y="96" width="24" height="24" rx="4" fill="#7f9a92"/>`,
        "xMidYMax slice", "set-full");

      return `
        <div class="set-wall"></div>
        <div class="set-frames set-swing-slow">${svg("0 0 1500 170", frames, "xMidYMin slice", "set-full set-top")}</div>
        <div class="set-prop set-left">${bookcase}</div>
        <div class="set-prop set-right">${lamp}</div>
        <div class="set-sofa">${sofa}</div>
        <div class="set-floor"></div>`;
    },
    // The phase sting: two soft "knock knock" taps and a warm note, like someone arriving at the door.
    sting(a, tone) {
      tone(a, 150, 0, 0.09, 0.12, "sine", 110);
      tone(a, 150, 0.16, 0.09, 0.12, "sine", 110);
      tone(a, 523, 0.34, 0.45, 0.05, "triangle");
    },
  },
});
