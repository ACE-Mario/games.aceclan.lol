// ACE Senseless hand signals: one picture per signal, drawn on a canvas (wheel slices, badges over heads, edge pings).
// Hand signs use emoji (every system font has them); code symbols, numbers and colours are drawn so they match the
// keypads exactly.

const EMOJI = {
  point: "👉", come: "🫴", stop: "✋", wait: "☝️", yes: "👍", no: "👎", danger: "⚠️", follow: "🚶",
  left: "⬅️", right: "➡️", up: "⬆️", down: "⬇️", ahead: "⏫", back: "⏬", here: "📍", together: "🤝",
  knock: "✊", knock3: "✊", stomp: "🦶", snap: "🫰", clap: "👏",
  help: "🆘", hey: "👋", thanks: "🙏", unsure: "🤷", ready: "👌", wrong: "🤦",
  look: "👁️", ping: "👁️", pdanger: "⚠️", mark: "📌", tap: "👆", nudge: "🫸", lead: "🤝",
};
export const COLORS = { red: "#ff4d4d", yellow: "#ffd43b", green: "#51cf66", blue: "#4dabf7", white: "#f8f9fa", purple: "#b197fc" };

/** Draw icon `id` centred in a size x size box at (x, y) on context g. */
export function drawIcon(g, id, x, y, size, ink = "#fff") {
  g.save();
  g.translate(x + size / 2, y + size / 2);
  const r = size * 0.36;
  if (id.startsWith("n") && /^n\d$/.test(id)) {
    g.fillStyle = ink; g.font = `800 ${size * 0.72}px Rajdhani, "Segoe UI", system-ui, sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(id.slice(1), 0, size * 0.04);
  } else if (id.startsWith("c_")) {
    g.fillStyle = COLORS[id.slice(2)] || "#888";
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.lineWidth = size * 0.05; g.strokeStyle = "rgba(0,0,0,.45)"; g.stroke();
  } else if (id.startsWith("s_")) {
    shape(g, id.slice(2), r, ink);
  } else {
    g.font = `${size * 0.64}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(EMOJI[id] || "•", 0, size * 0.05);
  }
  g.restore();
}

/** The keypad symbols (same names as the levels' "shapes" set). */
export function shape(g, s, r, ink) {
  g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = r * 0.22; g.lineJoin = "round"; g.lineCap = "round";
  g.beginPath();
  switch (s) {
    case "circle": g.arc(0, 0, r * 0.9, 0, Math.PI * 2); g.stroke(); return;
    case "triangle": g.moveTo(0, -r); g.lineTo(r * 0.95, r * 0.75); g.lineTo(-r * 0.95, r * 0.75); g.closePath(); g.stroke(); return;
    case "square": g.rect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6); g.stroke(); return;
    case "star":
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? 0.45 : 1; g.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k); }
      g.closePath(); g.fill(); return;
    case "moon":
      g.arc(0, 0, r * 0.9, Math.PI * 0.35, Math.PI * 1.65); g.arc(r * 0.35, 0, r * 0.7, Math.PI * 1.45, Math.PI * 0.55, true); g.closePath(); g.fill(); return;
    case "wave":
      g.moveTo(-r, 0);
      for (let i = 0; i <= 24; i++) { const u = i / 24; g.lineTo(-r + u * 2 * r, Math.sin(u * Math.PI * 2) * r * 0.45); }
      g.stroke(); return;
    default: g.arc(0, 0, r * 0.3, 0, Math.PI * 2); g.fill();
  }
}

/** A small canvas element with the icon on it (for the wheel and the HUD). */
export function iconCanvas(id, size = 48, ink = "#fff") {
  const c = document.createElement("canvas");
  const k = Math.min(2, window.devicePixelRatio || 1);
  c.width = c.height = Math.round(size * k);
  c.style.width = c.style.height = size + "px";
  const g = c.getContext("2d"); g.scale(k, k);
  drawIcon(g, id, 0, 0, size, ink);
  return c;
}
