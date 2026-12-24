// A small drawing pad for Kangaroo Court: jurors' signs and the journalist's front page panels.
// A drawing is a list of strokes { c: "#rrggbb", w: width, p: [x, y, x, y, ...] } on a 1000 x 750 page
// (the same shape ACE Relay uses, and what the server checks in court.py drawing()).
//
//   const pad = makeSketch(canvas)      pad.strokes, pad.clear(), pad.undo(), pad.colour = "#..", pad.size = 10
//   drawStrokes(ctx, strokes, w, h)     paint a drawing onto any canvas, scaled
//   pictureOf(strokes, width)           a PNG data URL of a drawing

export const PAGE_W = 1000, PAGE_H = 750;
export const INKS = ["#16161c", "#c0392b", "#2e86de", "#27ae60", "#f1c40f", "#8e44ad", "#ffffff"];

export function drawStrokes(ctx, strokes, w = ctx.canvas.width, h = ctx.canvas.height, paper = "#ffffff") {
  ctx.save();
  if (paper) { ctx.fillStyle = paper; ctx.fillRect(0, 0, w, h); }
  ctx.scale(w / PAGE_W, h / PAGE_H);
  ctx.lineCap = ctx.lineJoin = "round";
  for (const st of strokes || []) {
    if (!st || !st.p || st.fill) continue;
    const p = st.p;
    ctx.strokeStyle = ctx.fillStyle = st.c;
    ctx.lineWidth = st.w;
    if (p.length === 2) { ctx.beginPath(); ctx.arc(p[0], p[1], st.w / 2, 0, Math.PI * 2); ctx.fill(); continue; }
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
  }
  ctx.restore();
}

const cache = new Map();
export function pictureOf(strokes, width = 320) {
  const key = width + ":" + JSON.stringify(strokes || []);
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement("canvas");
  c.width = width; c.height = Math.round(width * PAGE_H / PAGE_W);
  drawStrokes(c.getContext("2d"), strokes, c.width, c.height);
  const url = c.toDataURL("image/png");
  if (cache.size > 40) cache.clear();
  cache.set(key, url);
  return url;
}

export function makeSketch(canvas) {
  const ctx = canvas.getContext("2d");
  const pad = { strokes: [], colour: INKS[0], size: 12, onchange: null };
  let cur = null;
  const redraw = () => drawStrokes(ctx, pad.strokes, canvas.width, canvas.height);
  const at = e => {
    const r = canvas.getBoundingClientRect();
    return [Math.round((e.clientX - r.left) / r.width * PAGE_W), Math.round((e.clientY - r.top) / r.height * PAGE_H)];
  };
  canvas.style.touchAction = "none";
  canvas.addEventListener("pointerdown", e => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    cur = { c: pad.colour, w: pad.size, p: at(e) };
    pad.strokes.push(cur);
    redraw();
  });
  canvas.addEventListener("pointermove", e => {
    if (!cur) return;
    const [x, y] = at(e), p = cur.p;
    if (Math.abs(x - p[p.length - 2]) + Math.abs(y - p[p.length - 1]) < 4) return;
    if (p.length >= 3000) return;
    p.push(x, y);
    redraw();
  });
  const end = () => { if (cur) { cur = null; pad.onchange && pad.onchange(); } };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  pad.clear = () => { pad.strokes = []; redraw(); pad.onchange && pad.onchange(); };
  pad.undo = () => { pad.strokes.pop(); redraw(); pad.onchange && pad.onchange(); };
  pad.set = s => { pad.strokes = (s || []).map(x => ({ ...x, p: [...x.p] })); redraw(); };
  redraw();
  return pad;
}

/** The ink row and buttons under a pad: returns the HTML; wire it with wireTools(box, pad). */
export function toolsHtml() {
  return `<div class="kc-inks">${INKS.map((c, i) => `<button type="button" class="kc-ink${i ? "" : " on"}" data-ink="${c}" style="--ink:${c}" aria-label="Ink ${c}"></button>`).join("")}
    <button type="button" class="kc-ink-size" data-size="6">Thin</button><button type="button" class="kc-ink-size on" data-size="12">Pen</button><button type="button" class="kc-ink-size" data-size="28">Marker</button>
    <button type="button" class="kc-ink-act" data-undo>Undo</button><button type="button" class="kc-ink-act" data-clear>Clear</button></div>`;
}
export function wireTools(box, pads) {
  const list = Array.isArray(pads) ? pads : [pads];
  box.addEventListener("click", e => {
    const ink = e.target.closest("[data-ink]"), size = e.target.closest("[data-size]");
    if (ink) { list.forEach(p => { p.colour = ink.dataset.ink; }); box.querySelectorAll("[data-ink]").forEach(b => b.classList.toggle("on", b === ink)); }
    if (size) { list.forEach(p => { p.size = +size.dataset.size; }); box.querySelectorAll("[data-size]").forEach(b => b.classList.toggle("on", b === size)); }
    const target = list.find(p => p.active) || list[0];
    if (e.target.closest("[data-undo]")) target.undo();
    if (e.target.closest("[data-clear]")) target.clear();
  });
}
