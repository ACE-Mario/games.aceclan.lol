// ACE Senseless hand signals: the signal wheel. Hold Q (or LB on a gamepad, or the hand button on a phone), push
// the mouse/stick toward a group in the inner ring, keep going out to a signal in the outer ring, let go to sign it.
// Each signal shows who on your team can get it (an eye or an ear crossed out for a teammate who can't).
import { GESTURES, CATS, senses } from "./gestures.js?v=20261223s";
import { iconCanvas } from "./icons.js?v=20261223s";

const R_DEAD = 34, R_CAT = 120, R_ITEM = 205;
const ROLE_NAME = { blind: "Blind", deaf: "Deaf", mute: "Mute" };

export class Wheel {
  constructor({ hud, onPick, onHover, onOpen, onClose, teammates }) {
    this.hud = hud; this.onPick = onPick; this.onHover = onHover || (() => {}); this.onOpen = onOpen || (() => {}); this.onClose = onClose || (() => {});
    this.teammates = teammates || (() => []);
    this.open = false; this.vx = 0; this.vy = 0; this.cat = null; this.item = null;
    this.el = document.createElement("div");
    this.el.className = "sig-wheel";
    this.el.setAttribute("role", "menu");
    this.el.setAttribute("aria-label", "Hand signals");
    this.el.innerHTML = `<div class="sig-wheel-disc"></div><svg class="sig-wheel-aim" viewBox="-260 -260 520 520"><line x1="0" y1="0" x2="0" y2="0"/></svg>
      <div class="sig-wheel-hub"><b class="sig-hub-label">Hand signals</b><small class="sig-hub-who"></small></div>`;
    this.hub = this.el.querySelector(".sig-hub-label");
    this.who = this.el.querySelector(".sig-hub-who");
    this.aim = this.el.querySelector("line");
    this.cats = CATS.map((c, i) => {
      const a = -Math.PI / 2 + (i / CATS.length) * Math.PI * 2;
      const b = document.createElement("button");
      b.type = "button"; b.className = "sig-cat"; b.textContent = c.label; b.dataset.cat = c.id;
      b.style.transform = `translate(${Math.cos(a) * R_CAT}px, ${Math.sin(a) * R_CAT}px) translate(-50%, -50%)`;
      b.addEventListener("pointerenter", () => this.hoverCat(c.id));
      b.addEventListener("click", (e) => { e.preventDefault(); this.hoverCat(c.id); });
      this.el.appendChild(b);
      return { ...c, a, el: b, items: GESTURES.filter(g => g.cat === c.id) };
    });
    this.itemsEl = document.createElement("div");
    this.itemsEl.className = "sig-items";
    this.el.appendChild(this.itemsEl);
    hud.appendChild(this.el);
  }

  show(atMouse) {
    if (this.open) return;
    this.open = true; this.vx = 0; this.vy = 0; this.item = null;
    this.el.classList.add("on");
    if (atMouse) { this.el.style.left = atMouse.x + "px"; this.el.style.top = atMouse.y + "px"; }
    else { this.el.style.left = "50%"; this.el.style.top = "50%"; }
    this.hoverCat("main", true);            // always open on the everyday signals: Q then a number is the fast way
    this.onOpen();
  }

  hide(pick) {
    if (!this.open) return;
    this.open = false;
    this.el.classList.remove("on");
    const g = pick ? this.item : null;
    this.onClose(!!g);
    if (g) this.onPick(g);
  }

  hoverCat(id, quiet) {
    if (this.cat === id && this.itemsEl.childElementCount) return;
    this.cat = id;
    const c = this.cats.find(x => x.id === id);
    for (const x of this.cats) x.el.classList.toggle("on", x.id === id);
    this.itemsEl.innerHTML = "";
    const n = c.items.length, span = Math.min(Math.PI * 1.25, n * 0.42);
    c.items.forEach((g, i) => {
      const a = c.a + (n === 1 ? 0 : (i / (n - 1) - 0.5) * span);
      const b = document.createElement("button");
      b.type = "button"; b.className = "sig-item"; b.dataset.g = g.id;
      b.style.transform = `translate(${Math.cos(a) * R_ITEM}px, ${Math.sin(a) * R_ITEM}px) translate(-50%, -50%)`;
      b.style.setProperty("--d", (i * 18) + "ms");
      b.appendChild(iconCanvas(g.icon, 34, g.color || "#fff"));
      const l = document.createElement("span"); l.textContent = g.label; b.appendChild(l);
      if (i < 9) { const k = document.createElement("i"); k.className = "sig-num"; k.textContent = i + 1; b.appendChild(k); }
      const miss = this.missing(g);
      if (miss.length) { b.classList.add("partial"); b.title = miss.map(m => m.text).join(", "); }
      b.addEventListener("pointerenter", () => this.hoverItem(g));
      b.addEventListener("click", (e) => { e.preventDefault(); this.item = g; this.hide(true); });
      g._a = a;
      this.itemsEl.appendChild(b);
    });
    c._span = span;
    if (!quiet) this.onHover({ cat: c });
  }

  hoverItem(g) {
    if (this.item === g) return;
    this.item = g;
    for (const b of this.itemsEl.children) b.classList.toggle("on", b.dataset.g === g.id);
    this.hub.textContent = g.label;
    const miss = this.missing(g);
    this.who.textContent = miss.length ? miss.map(m => m.text).join(" · ") : "Your whole team gets this";
    this.who.classList.toggle("warn", !!miss.length);
    this.onHover({ item: g });
  }

  /** Number keys while the wheel is open: the Nth signal of the open group. */
  pickIndex(n) {
    const c = this.cats.find(x => x.id === this.cat); const g = c && c.items[n - 1];
    if (!g) return false;
    this.hoverItem(g); this.hide(true); return true;
  }
  /** Mouse wheel / bumpers while open: the next or previous group. */
  cycle(step) {
    const i = this.cats.findIndex(x => x.id === this.cat);
    const c = this.cats[(i + step + this.cats.length) % this.cats.length];
    this.hoverCat(c.id); this.vx = this.vy = 0; this.item = null;
    this.hub.textContent = c.label; this.who.textContent = "1-" + Math.min(9, c.items.length) + " to pick"; this.who.classList.remove("warn");
  }

  /** Which teammates won't get this signal at all (and why). */
  missing(g) {
    const s = senses(g), out = [];
    for (const p of this.teammates()) {
      const sees = p.role !== "blind", hears = p.role !== "deaf";
      if (!((s.see && sees) || (s.hear && hears))) out.push({ p, text: `${p.name || ROLE_NAME[p.role]} can't ${s.see ? "see" : "hear"} it` });
    }
    return out;
  }

  /** Steer with a mouse delta (pointer locked) or a stick (x, y in -1..1, absolute). */
  steer(dx, dy, absolute) {
    if (!this.open) return;
    if (absolute) { this.vx = dx * (R_ITEM + 20); this.vy = dy * (R_ITEM + 20); }
    else {
      this.vx += dx; this.vy += dy;
      const L = Math.hypot(this.vx, this.vy), max = R_ITEM + 40;
      if (L > max) { this.vx *= max / L; this.vy *= max / L; }
    }
    const L = Math.hypot(this.vx, this.vy), a = Math.atan2(this.vy, this.vx);
    this.aim.setAttribute("x2", this.vx.toFixed(1)); this.aim.setAttribute("y2", this.vy.toFixed(1));
    if (L < R_DEAD) { this.item = null; for (const b of this.itemsEl.children) b.classList.remove("on"); this.hub.textContent = "Hand signals"; this.who.textContent = ""; return; }
    if (L < (R_CAT + R_ITEM) / 2 - 10) {
      // inner ring: nearest group by angle
      let best = null, bd = 9;
      for (const c of this.cats) { const d = angDiff(a, c.a); if (d < bd) { bd = d; best = c; } }
      if (best && best.id !== this.cat) this.hoverCat(best.id);
      this.item = null; for (const b of this.itemsEl.children) b.classList.remove("on");
      this.hub.textContent = best.label; this.who.textContent = "Push further to pick";
      this.who.classList.remove("warn");
      return;
    }
    // outer ring: nearest signal of the open group
    const c = this.cats.find(x => x.id === this.cat);
    let best = null, bd = 9;
    for (const g of c.items) { const d = angDiff(a, g._a); if (d < bd) { bd = d; best = g; } }
    if (best) this.hoverItem(best);
  }

  pointerAt(x, y) {
    const r = this.el.getBoundingClientRect();
    this.steer((x - (r.left + r.width / 2)) / (R_ITEM + 20), (y - (r.top + r.height / 2)) / (R_ITEM + 20), true);
  }
}

function angDiff(a, b) { let d = a - b; d = Math.atan2(Math.sin(d), Math.cos(d)); return Math.abs(d); }
