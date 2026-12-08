// The slot machine symbols (original art), shared by the casino's slots page and the Hangout's 3D slot machines.
window.AceSlotArt = (() => {
  const letter = (t, a, b) => `<defs><linearGradient id="sl${t}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
    <text x="50" y="74" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="74" fill="url(#sl${t})" stroke="#3a1505" stroke-width="3" paint-order="stroke">${t}</text>`;
  const ART = {
    J: letter("J", "#7ff0e0", "#0f8f84"), Q: letter("Q", "#d6b8ff", "#6b2fd6"), K: letter("K", "#a8c6ff", "#2350c8"), A: letter("A", "#ffb0b3", "#c8102e"),
    gem: `<defs><linearGradient id="slg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d6fbff"/><stop offset=".5" stop-color="#36c6e8"/><stop offset="1" stop-color="#0b5a8a"/></linearGradient></defs>
      <path d="M22 36 36 18h28l14 18-28 48z" fill="url(#slg)" stroke="#0b3a5a" stroke-width="3" stroke-linejoin="round"/><path d="M22 36h56M36 18l6 18 8-18 8 18 6-18M42 36l8 48 8-48" fill="none" stroke="#e9fdff" stroke-width="2" opacity=".8"/>`,
    bell: `<defs><linearGradient id="slb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset=".6" stop-color="#f0c560"/><stop offset="1" stop-color="#9a6a14"/></linearGradient></defs>
      <path d="M50 14c-16 0-24 12-24 28 0 14-6 20-12 26h72c-6-6-12-12-12-26 0-16-8-28-24-28z" fill="url(#slb)" stroke="#5a3a08" stroke-width="3"/><circle cx="50" cy="76" r="8" fill="#9a6a14" stroke="#5a3a08" stroke-width="3"/><rect x="45" y="8" width="10" height="9" rx="3" fill="#9a6a14"/>`,
    crown: `<defs><linearGradient id="slc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset="1" stop-color="#c8902a"/></linearGradient></defs>
      <path d="M14 74V32l18 16 18-28 18 28 18-16v42z" fill="url(#slc)" stroke="#5a3a08" stroke-width="3" stroke-linejoin="round"/><rect x="14" y="70" width="72" height="10" rx="2" fill="#b07a1c" stroke="#5a3a08" stroke-width="3"/>
      <circle cx="50" cy="56" r="6" fill="#e5484d"/><circle cx="30" cy="62" r="4" fill="#3e7bfa"/><circle cx="70" cy="62" r="4" fill="#2fc178"/>`,
    seven: `<defs><linearGradient id="sls" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a8f"/><stop offset="1" stop-color="#a3121a"/></linearGradient></defs>
      <path d="M20 16h60v12L50 86H32l30-56H20z" fill="url(#sls)" stroke="#f0c560" stroke-width="5" stroke-linejoin="round"/>`,
    wild: `<path d="M50 4 94 50 50 96 6 50z" fill="#2a0620" stroke="#f0c560" stroke-width="5"/><path d="M50 16 82 50 50 84 18 50z" fill="#ff4fa0"/>
      <text x="50" y="56" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="22" fill="#fff">ACE</text><text x="50" y="72" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="11" fill="#fff6d8" letter-spacing="2">WILD</text>`,
    coin: `<defs><radialGradient id="slo" cx=".35" cy=".3"><stop offset="0" stop-color="#fff6c8"/><stop offset=".6" stop-color="#f0c560"/><stop offset="1" stop-color="#9a6a14"/></radialGradient></defs>
      <circle cx="50" cy="50" r="38" fill="url(#slo)" stroke="#6d4a10" stroke-width="4"/><circle cx="50" cy="50" r="29" fill="none" stroke="#9a6a14" stroke-width="3" stroke-dasharray="5 4"/>
      <text x="50" y="63" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" font-size="36" fill="#6d4a10">$</text>`,
  };
  // A symbol as a standalone SVG file (for <img> or a canvas).
  const file = k => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${ART[k]}</svg>`;
  return { ART, file };
})();
