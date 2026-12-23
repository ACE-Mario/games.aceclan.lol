// ACE Kangaroo Court evidence cards: the same card drawn as HTML (hands, the big exhibit view) and on a canvas (the
// court's display boards). A card is a buff evidence tag: an exhibit letter, a Lucide picture, the title in ink and a
// handwritten-style note, with a red STRUCK stamp when an objection knocks it out.
const ICONS = () => window.COURT_ICONS || {};
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function iconSvg(name, size = 40, stroke = "currentColor") {
  const body = ICONS()[name] || ICONS().search || "";
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${stroke}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** HTML for a card. opts: { letter, side, struck, size: "sm"|"md"|"lg", button, custom } */
export function cardHtml(c, opts = {}) {
  const cls = ["kc-card", opts.size || "md", opts.side ? "s-" + opts.side : "", opts.struck ? "struck" : "", c.from === "case" ? "case" : "", c.from === "custom" || opts.custom ? "custom" : "", opts.cls || ""].filter(Boolean).join(" ");
  const tag = opts.button ? "button" : "div";
  return `<${tag} class="${cls}"${opts.button ? ` type="button" data-card="${esc(c.id)}"` : ""}${opts.disabled ? " disabled" : ""}>
    <span class="kc-card-hole" aria-hidden="true"></span>
    ${opts.letter ? `<span class="kc-card-ex">Exhibit ${esc(opts.letter)}</span>` : c.from === "case" ? `<span class="kc-card-ex">From the case file</span>` : c.from === "custom" ? `<span class="kc-card-ex">Your own evidence</span>` : `<span class="kc-card-ex">Evidence</span>`}
    <span class="kc-card-pic">${iconSvg(c.icon, opts.size === "lg" ? 96 : opts.size === "sm" ? 36 : 54)}</span>
    <b class="kc-card-title">${esc(c.title)}</b>
    ${c.note ? `<span class="kc-card-note">${esc(c.note)}</span>` : ""}
    ${opts.struck ? `<span class="kc-stamp-struck">Struck</span>` : ""}
  </${tag}>`;
}

// ---- canvas version (the display boards in the room) ---------------------------------------------------------------------
const imgs = new Map();
function iconImage(name, color, onload) {
  const key = name + color;
  if (imgs.has(key)) { const i = imgs.get(key); return i.complete ? i : null; }
  const body = ICONS()[name] || ICONS().search || "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="256" height="256" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const img = new Image();
  img.onload = () => onload && onload();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  imgs.set(key, img);
  return null;
}

function wrap(g, text, maxW) {
  const words = String(text || "").split(/\s+/), lines = [];
  let line = "";
  for (const w of words) { const t = line ? line + " " + w : w; if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; }
  if (line) lines.push(line);
  return lines;
}

/** Draw the display board: kind "case" (the charge) or "exhibit". redraw() is called again once pictures load. */
export function drawBoard(g, W, H, what, redraw) {
  g.fillStyle = "#1d2a22"; g.fillRect(0, 0, W, H);
  // felt board look
  const grd = g.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, W * 0.7);
  grd.addColorStop(0, "#28392f"); grd.addColorStop(1, "#141e18");
  g.fillStyle = grd; g.fillRect(0, 0, W, H);
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  if (!what) {
    g.fillStyle = "#d9b45a"; g.font = "700 64px Rajdhani, 'Segoe UI', sans-serif";
    g.fillText("ACE KANGAROO COURT", W / 2, H / 2 + 20);
    return;
  }
  if (what.kind === "case") {
    g.fillStyle = "#d9b45a"; g.font = "700 34px Rajdhani, 'Segoe UI', sans-serif";
    g.fillText(what.top || "THE PEOPLE vs", W / 2, 90);
    g.fillStyle = "#f4ecd8"; g.font = "700 76px Rajdhani, 'Segoe UI', sans-serif";
    wrap(g, what.title, W - 120).slice(0, 2).forEach((l, i) => g.fillText(l, W / 2, 180 + i * 80));
    g.fillStyle = "#cfc6b0"; g.font = "500 34px Manrope, system-ui, sans-serif";
    wrap(g, what.sub, W - 160).slice(0, 4).forEach((l, i) => g.fillText(l, W / 2, 360 + i * 46));
    return;
  }
  // an exhibit: a tag card pinned to the board
  const c = what.card;
  const cw = 560, ch = 540, cx = (W - cw) / 2, cy = (H - ch) / 2;
  g.save();
  g.translate(W / 2, H / 2); g.rotate(-0.025); g.translate(-W / 2, -H / 2);
  g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(cx + 10, cy + 14, cw, ch);
  g.fillStyle = "#efe2c2"; g.fillRect(cx, cy, cw, ch);
  g.fillStyle = "#d8c79f"; g.fillRect(cx, cy, cw, 70);
  g.fillStyle = "#b32735"; g.font = "700 40px Rajdhani, 'Segoe UI', sans-serif";
  g.fillText(`EXHIBIT ${what.letter || ""}`, W / 2, cy + 50);
  const img = iconImage(c.icon, "#3a2a1a", redraw);
  if (img) g.drawImage(img, W / 2 - 90, cy + 92, 180, 180);
  g.fillStyle = "#231a10"; g.font = "800 40px Manrope, system-ui, sans-serif";
  const tl = wrap(g, c.title, cw - 60).slice(0, 3);
  tl.forEach((l, i) => g.fillText(l, W / 2, cy + 320 + i * 46));
  g.fillStyle = "#5b4a33"; g.font = "italic 500 30px Manrope, system-ui, sans-serif";
  wrap(g, c.note, cw - 70).slice(0, 2).forEach((l, i) => g.fillText(l, W / 2, cy + 330 + tl.length * 46 + i * 38));
  g.fillStyle = "#8b8b8b"; g.beginPath(); g.arc(W / 2, cy + 14, 9, 0, 7); g.fill();
  if (what.struck) {
    g.save(); g.translate(W / 2, H / 2); g.rotate(-0.3);
    g.strokeStyle = "rgba(200,30,40,0.92)"; g.lineWidth = 12; g.strokeRect(-230, -70, 460, 140);
    g.fillStyle = "rgba(200,30,40,0.92)"; g.font = "800 110px Rajdhani, 'Segoe UI', sans-serif"; g.fillText("STRUCK", 0, 38);
    g.restore();
  }
  g.restore();
}
