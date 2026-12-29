// The Game Show Studio's screens: how each show on the Game shows shelf is drawn on the studio's LED wall, who
// stands at the podiums, the clock, the lighting mood, and what you can do from the studio floor without opening
// the full game (buzz, type an answer, pick a clue, vote, spin).
//
// Every show is described by one object in SHOWS:
//   title, blurb, color             the show's name, a line about it and its accent colour (the shelf card's glow)
//   draw(g, v, ui)                  paint the LED wall. g: the 2D context (W x H in g.W, g.H). v: the show room's state
//                                   as the games server sends it to this player. ui: helpers (names, zones, time, me)
//   podiums(v, ui)                  [{id, name, score, sub, lamp}] in seat order. lamp: turn | buzz | out | locked | win
//   clock(v)                        {left, total} seconds (null: no clock)
//   buzz(v, ui)                     the action a buzz sends now, or null if nobody can buzz
//   answer(v, ui)                   what you can answer from the studio floor right now (null: nothing). Either typed:
//                                   {title, hint, send(text) -> [action, data], typing, pass, keep}, or picked from
//                                   buttons: {title, hint, choices: [label | {label, off}], pick(i) -> [action, data]}.
//                                   The studio shows it in a small window docked under the LED wall, so the wall stays
//                                   in view (and clickable) while you answer.
//   events(prev, v, ui)             sounds and lights when something happens: [{sound, light}]
//   line(v)                         the host's line (or the latest thing that happened) for the side screen
// ui.zone(x, y, w, h, action, data) makes a part of the LED wall clickable (a clue, an answer).

const FONT = 'Rajdhani, "Segoe UI", system-ui, sans-serif';
const GOLD = "#f6c453";

// ---- Drawing helpers -------------------------------------------------------------------------------------------------
export function font(g, px, weight = 700) { g.font = `${weight} ${Math.round(px)}px ${FONT}`; }
export function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
export function wrap(g, text, maxW) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}
/** Text that fits a box: the biggest size from max down that fits, wrapped, centred (or left). */
export function fit(g, text, x, y, w, h, { max = 72, min = 14, weight = 700, color = "#fff", align = "center", lh = 1.12, glow = null } = {}) {
  let size = max, lines;
  for (; size > min; size -= 2) {
    font(g, size, weight);
    lines = wrap(g, text, w);
    if (lines.length * size * lh <= h && lines.every(l => g.measureText(l).width <= w)) break;
  }
  font(g, size, weight);
  lines = lines || wrap(g, text, w);
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = "middle";
  // (glow is accepted for older callers but no longer drawn: the studio's look has no neon halos, STYLE.md)
  const top = y + h / 2 - (lines.length - 1) * size * lh / 2;
  const tx = align === "left" ? x : align === "right" ? x + w : x + w / 2;
  lines.forEach((l, i) => g.fillText(l, tx, top + i * size * lh));
  return size;
}
function text(g, s, x, y, px, color = "#fff", align = "center", weight = 700) {
  font(g, px, weight);
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillText(String(s), x, y);
}
export function money(n, sign = "") { n = Number(n) || 0; return (n < 0 ? "-" : "") + sign + Math.abs(Math.round(n)).toLocaleString("en-GB"); }
const LETTERS = "ABCD";

/** The studio look every show shares: a deep, matte wash that takes a little of the show's colour at the top. It
 *  holds still (no drifting glow blob behind the text: the person's no-glow rule, hangout/STYLE.md). t is unused but
 *  kept so every show can call backdrop(g, color, t) the same way. */
export function backdrop(g, color, t) {
  const { W, H } = g;
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0a0d1e");
  bg.addColorStop(1, "#04050c");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  const band = g.createLinearGradient(0, 0, 0, H * 0.55);
  band.addColorStop(0, hexA(color, 0.2));
  band.addColorStop(1, hexA(color, 0));
  g.fillStyle = band;
  g.fillRect(0, 0, W, H * 0.55);
}
export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
/** The show's title bar along the top of the wall, with the clock on the right. */
function header(g, show, label, ui, v) {
  const { W } = g;
  const h = g.H * 0.11;
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, hexA(show.color, 0.55));
  grd.addColorStop(0.5, "rgba(10,12,30,.6)");
  grd.addColorStop(1, hexA(show.color, 0.25));
  g.fillStyle = grd;
  g.fillRect(0, 0, W, h);
  g.fillStyle = show.color;
  g.fillRect(0, h - 4, W, 4);
  text(g, show.title.toUpperCase(), h * 0.4, h / 2, h * 0.56, "#fff", "left");
  if (label) {
    // centred on the wall when there's room, else in the gap between the title and the clock, shrunk to fit
    const left = h * 0.4 + g.measureText(show.title.toUpperCase()).width + h * 0.4, right = W - h * 1.5;
    font(g, h * 0.46);
    const lw = g.measureText(label).width;
    if (W / 2 - lw / 2 >= left && W / 2 + lw / 2 <= right) text(g, label, W / 2, h / 2, h * 0.46, "#e6e9ff");
    else fit(g, label, left, 0, right - left, h, { max: Math.round(h * 0.46), min: 12, color: "#e6e9ff", lh: 1 });
  }
  const c = ui.clockLeft(v);
  if (c) dial(g, W - h * 0.85, h / 2, h * 0.36, c.left, c.total, show.color);
  return h;
}
function dial(g, x, y, r, left, total, color) {
  g.lineWidth = r * 0.26;
  g.strokeStyle = "rgba(255,255,255,.15)";
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  const frac = total ? Math.max(0, Math.min(1, left / total)) : 1;
  g.strokeStyle = left <= 5 ? "#ff4d5e" : color;
  g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); g.stroke();
  text(g, Math.ceil(left), x, y + 1, r * 0.95, "#fff");
}
/** A big lozenge answer box (the quiz-show kind). state: "" | "pick" | "right" | "wrong" | "dim" */
function lozenge(g, x, y, w, h, letter, label, state, color, votes) {
  const fill = { pick: "#f59f00", right: "#2fb344", wrong: "#7a1f2b", dim: "rgba(20,24,48,.35)" }[state] || "rgba(18,24,64,.92)";
  g.save();
  g.beginPath();
  g.moveTo(x, y + h / 2); g.lineTo(x + h * 0.4, y); g.lineTo(x + w - h * 0.4, y); g.lineTo(x + w, y + h / 2);
  g.lineTo(x + w - h * 0.4, y + h); g.lineTo(x + h * 0.4, y + h); g.closePath();
  g.fillStyle = fill; g.fill();
  g.lineWidth = 4; g.strokeStyle = state === "dim" ? "rgba(255,255,255,.12)" : state ? "#fff" : color; g.stroke();
  g.restore();
  if (state === "dim") return;
  text(g, letter + ":", x + h * 0.55, y + h / 2, h * 0.42, state ? "#fff" : GOLD, "left");
  fit(g, label, x + h * 1.25, y + 4, w - h * 1.8 - (votes ? h * 0.8 : 0), h - 8, { max: h * 0.42, min: 12, align: "left" });
  if (votes) {
    rr(g, x + w - h * 1.15, y + h * 0.22, h * 0.62, h * 0.56, h * 0.2); g.fillStyle = "rgba(0,0,0,.45)"; g.fill();
    text(g, votes, x + w - h * 0.84, y + h / 2 + 1, h * 0.36, "#fff");
  }
}
function banner(g, s, y, color, size) {
  const { W } = g;
  font(g, size);
  const w = g.measureText(s).width + size * 1.6;
  rr(g, W / 2 - w / 2, y - size * 0.75, w, size * 1.5, size * 0.35);
  g.fillStyle = hexA(color, 0.9); g.fill();
  text(g, s, W / 2, y + 2, size, "#fff");
}
/** Final standings: names and scores, the winner(s) in gold. */
function standings(g, rows, top, color, fmt = n => money(n)) {
  const { W, H } = g;
  const n = Math.min(rows.length, 8);
  const rowH = Math.min(H * 0.085, (H - top - 30) / Math.max(1, n));
  rows.slice(0, n).forEach((r, i) => {
    const y = top + i * rowH;
    rr(g, W * 0.22, y + 4, W * 0.56, rowH - 8, 12);
    g.fillStyle = r.win ? hexA(GOLD, 0.85) : "rgba(18,24,64,.85)"; g.fill();
    text(g, (i + 1) + ".", W * 0.25, y + rowH / 2, rowH * 0.45, r.win ? "#1d1406" : color, "left");
    text(g, r.name, W * 0.30, y + rowH / 2, rowH * 0.48, r.win ? "#1d1406" : "#fff", "left");
    text(g, fmt(r.score), W * 0.75, y + rowH / 2, rowH * 0.48, r.win ? "#1d1406" : "#fff", "right");
  });
}
const lastLog = v => { const l = (v.log || []).filter(x => x.kind !== "admin"); return l.length ? l[l.length - 1].text : ""; };
const seatPid = (v, i) => (v.seats && v.seats[i] ? v.seats[i].id : null);

// ---- The lobby: a show that hasn't started yet -------------------------------------------------------------------------
export function drawLobby(g, show, v, ui, t) {
  const { W, H } = g;
  backdrop(g, show.color, t);
  header(g, show, "", ui, v);
  const pulse = 0.85 + Math.sin(t * 2) * 0.15;
  fit(g, show.title.toUpperCase(), W * 0.1, H * 0.16, W * 0.8, H * 0.2, { max: H * 0.16, glow: show.color, color: `rgba(255,255,255,${pulse})` });
  fit(g, show.blurb, W * 0.15, H * 0.36, W * 0.7, H * 0.1, { max: H * 0.045, weight: 600, color: "#c9cff5" });
  const seated = (v.players || []).filter(p => p.role === "player");
  text(g, seated.length ? `${seated.length} at the podiums` : "Step up to a podium to play", W / 2, H * 0.53, H * 0.05, GOLD);
  const names = seated.map(p => p.name);
  const per = Math.min(4, Math.max(1, names.length));
  const cw = Math.min(W * 0.2, (W * 0.8) / per);
  names.slice(0, 8).forEach((nm, i) => {
    const row = Math.floor(i / 4), col = i % 4, inRow = Math.min(4, names.length - row * 4);
    const x = W / 2 - (inRow * cw) / 2 + col * cw;
    const y = H * 0.6 + row * H * 0.1;
    rr(g, x + 8, y, cw - 16, H * 0.08, 14); g.fillStyle = hexA(show.color, 0.35); g.fill();
    fit(g, nm, x + 16, y, cw - 32, H * 0.08, { max: H * 0.045 });
  });
  const host = ui.hostName ? ui.hostName() : ui.name(v.host);
  text(g, v.isHost ? "You're hosting: start the show from the host desk" : host ? `${host} is hosting. Waiting for them to start…` : "Waiting for the host…",
    W / 2, H * 0.9, H * 0.04, "#aab3e8", "center", 600);
}

// ---- ACE Big Board (Jeopardy-style) --------------------------------------------------------------------------------------
const bigboard = {
  title: "ACE Big Board", color: "#f6c453", blurb: "Pick a category, buzz in first, answer in the form of a question.",
  draw(g, v, ui, t) {
    const { W, H } = g;
    backdrop(g, "#3b5bdb", t);
    const ph = v.phase;
    const label = { pick: `${ui.name(v.control)} picks`, intro: "Here's the board", read: "Listen…", buzz: "BUZZERS OPEN",
      answer: `${ui.name(v.buzzer)} is answering`, reveal: "The answer", dd_wager: "DAILY DOUBLE", final_wager: "Final round: wagers",
      final_answer: "Final round", final_reveal: "Final round", done: "Final scores" }[ph] || "";
    const top = header(g, this, (v.rounds > 1 && ph !== "done" ? `Round ${v.round + 1}  ·  ` : "") + label, ui, v);
    if (ph === "pick" || ph === "intro") {
      const cols = v.board.length, rows = cols ? v.board[0].clues.length : 0;
      const gx = W * 0.03, gw = W * 0.94, gy = top + H * 0.025, gh = H - gy - H * 0.03;
      const cw = gw / cols, hh = gh * 0.2, ch = (gh - hh) / rows;
      const mine = ph === "pick" && v.control === ui.me;
      v.board.forEach((col, c) => {
        const x = gx + c * cw;
        rr(g, x + 4, gy, cw - 8, hh - 8, 8); g.fillStyle = "#1b2a8a"; g.fill();
        fit(g, col.name.toUpperCase(), x + 12, gy + 4, cw - 24, hh - 16, { max: hh * 0.3, min: 10 });
        col.clues.forEach((cl, r) => {
          const y = gy + hh + r * ch;
          const lit = ui.hover && ui.hover.c === c && ui.hover.r === r && mine && !cl.used;
          rr(g, x + 4, y + 4, cw - 8, ch - 8, 8);
          g.fillStyle = cl.used ? "#0b1240" : lit ? "#3b5bdb" : "#1730a8"; g.fill();
          if (!cl.used) {
            text(g, money(cl.value, "$"), x + cw / 2, y + ch / 2 + 2, ch * 0.42, GOLD);
            if (mine) ui.zone(x, y, cw, ch, "pick", { c, r }, { c, r });
          }
        });
      });
      if (mine) banner(g, "Your pick: click a clue", H - H * 0.06, "#2f9e44", H * 0.035);
      return;
    }
    if (ph.startsWith("final") || (ph === "done" && v.final)) {
      const f = v.final || {};
      text(g, (f.cat || "Final round").toUpperCase(), W / 2, top + H * 0.08, H * 0.055, GOLD);
      if (f.q && ph !== "done") fit(g, f.q, W * 0.08, top + H * 0.14, W * 0.84, H * 0.36, { max: H * 0.07 });
      else if (ph === "final_wager") fit(g, "Everyone in the final is placing a wager…", W * 0.1, top + H * 0.15, W * 0.8, H * 0.3, { max: H * 0.06, color: "#c9cff5" });
      if (f.answer) text(g, f.answer, W / 2, top + H * 0.56, H * 0.055, "#8ce99a");
      const shown = f.shown || [];
      shown.forEach((a, i) => {
        const y = top + H * 0.64 + i * H * 0.07;
        text(g, `${ui.name(a.pid)}: ${a.text || "(nothing)"}  ·  ${a.right ? "+" : "-"}${money(a.wager, "$")}`, W / 2, y, H * 0.04, a.right ? "#8ce99a" : "#ff8787", "center", 600);
      });
      if (ph !== "done") return;
    }
    if (ph === "done") {
      const rows = (v.contestants || []).map(p => ({ name: ui.name(p), score: (v.scores || {})[p] || 0, win: (v.winners || []).includes(p) }))
        .sort((a, b) => b.score - a.score);
      standings(g, rows, v.final ? H * 0.2 : top + H * 0.06, this.color, n => money(n, "$"));
      return;
    }
    const cl = v.clue || {};
    text(g, `${(cl.cat || "").toUpperCase()}  ·  ${money(cl.value, "$")}`, W / 2, top + H * 0.075, H * 0.048, GOLD);
    if (ph === "dd_wager") {
      fit(g, "DAILY DOUBLE", W * 0.1, top + H * 0.2, W * 0.8, H * 0.3, { max: H * 0.17, color: GOLD, glow: "#ff922b" });
      text(g, `${ui.name(v.control)} is making a wager`, W / 2, H * 0.72, H * 0.05, "#fff", "center", 600);
      return;
    }
    const lit = ph === "buzz";
    if (lit) { g.lineWidth = 14; g.strokeStyle = hexA("#ffd43b", 0.75 + Math.sin(t * 1.5) * 0.1); g.strokeRect(10, top + 10, W - 20, H - top - 20); }
    fit(g, (cl.q || "").toUpperCase(), W * 0.08, top + H * 0.13, W * 0.84, H * 0.5, { max: H * 0.085, color: "#fff" });
    if (ph === "answer") {
      const typed = v.typing ? `“${v.typing}”` : "typing…";
      banner(g, `${ui.name(v.buzzer)}: ${typed}`, H * 0.83, "#e8590c", H * 0.045);
    } else if (ph === "reveal" && cl.answer) {
      banner(g, cl.answer, H * 0.83, "#2f9e44", H * 0.05);
    } else if (lit && this.buzz(v, ui)) {
      banner(g, "Buzz now!  (B, or your podium's button)", H * 0.85, "#e03131", H * 0.04);
    }
    const resp = (v.responses || []).slice(-2);
    resp.forEach((r, i) => text(g, `${ui.name(r.pid)}: ${r.text || "(no answer)"} ${r.right ? "✓" : "✗"}`, W / 2, H * 0.7 - (resp.length - 1 - i) * H * 0.05,
      H * 0.035, r.right ? "#8ce99a" : "#ff8787", "center", 600));
  },
  podiums(v, ui) {
    if (!v.started) return null;
    return (v.contestants || []).map(p => ({
      id: p, name: ui.name(p), score: money((v.scores || {})[p] || 0, "$"),
      lamp: v.phase === "done" ? ((v.winners || []).includes(p) ? "win" : null)
        : v.buzzer === p ? "buzz" : (v.locked || []).includes(p) ? "out" : v.control === p && v.phase === "pick" ? "turn" : null,
    }));
  },
  clock: v => (v.remaining != null ? { left: v.remaining, total: v.limit || v.remaining } : null),
  buzz: (v, ui) => (v.phase === "buzz" && (v.contestants || []).includes(ui.me) && !(v.locked || []).includes(ui.me) ? ["buzz", {}] : null),
  answer(v, ui) {
    if (v.phase === "answer" && v.buzzer === ui.me) {
      const cl = v.clue || {};
      return { title: "You buzzed in!", hint: `${cl.q ? `${cl.q}  ` : ""}What is…? Type your answer.`, send: text => ["respond", { text }], typing: text => ["typing", { text }] };
    }
    return null;
  },
  events(p, v) {
    const out = [];
    if (v.buzzer && v.buzzer !== p.buzzer) out.push({ sound: "buzzer", light: "tension" });
    if ((v.responses || []).length > (p.responses || []).length) {
      const r = v.responses[v.responses.length - 1];
      out.push(r.right ? { sound: "correct", light: "right", cheer: 1 } : { sound: "wrong", light: "wrong" });
    }
    if (v.phase === "buzz" && p.phase === "read") out.push({ light: "reveal" });
    if (v.phase === "dd_wager" && p.phase !== "dd_wager") out.push({ sound: "fanfare", light: "reveal" });
    if (v.phase === "done" && p.phase !== "done") out.push({ sound: "fanfare", light: "win", cheer: 2 });
    if (v.phase === "pick" && p.phase !== "pick") out.push({ light: "idle" });
    return out;
  },
  line: v => lastLog(v),
};

// ---- ACE Summit (the money ladder) ---------------------------------------------------------------------------------------
const summit = {
  title: "ACE Summit", color: "#ff9f2e", blurb: "Fifteen questions to the top of the mountain. The whole team climbs together.",
  draw(g, v, ui, t) {
    const { W, H } = g;
    backdrop(g, "#1c3fa8", t);
    const ph = v.phase;
    const label = { opening: "Here we go", intro: "Next climber", question: `For ${`${money(v.ladder[v.rung] || 0)} pts`}`, suspense: "Locked in…",
      reveal: "The answer", result: "", poll: "Ask the Camp", radio: "Radio a Climber", done: "The climb is over" }[ph] || "";
    const top = header(g, this, label, ui, v);
    // The ladder on the right
    const lx = W * 0.74, lw = W * 0.24, ly = top + H * 0.02, lh = H - ly - H * 0.03;
    const n = v.ladder.length, rh = lh / n;
    v.ladder.forEach((amt, i) => {
      const y = ly + (n - 1 - i) * rh;
      const cur = i === v.rung && ph !== "done", passed = i < v.rung, safe = (v.safe || []).includes(i + 1);
      if (cur) { rr(g, lx, y + 2, lw, rh - 4, 8); g.fillStyle = "#f59f00"; g.fill(); }
      text(g, i + 1, lx + lw * 0.1, y + rh / 2, rh * 0.5, cur ? "#1d1406" : passed ? "#8ce99a" : "#8a92c9", "center", 600);
      text(g, money(amt), lx + lw * 0.92, y + rh / 2, rh * 0.56, cur ? "#1d1406" : safe ? "#fff" : passed ? "#8ce99a" : GOLD, "right");
    });
    // The question and answers
    const qx = W * 0.03, qw = W * 0.68;
    if (ph === "done" || !v.question) {
      const big = ph === "done" ? `The team banked ${money(v.banked || 0)} points` : (v.host || "");
      fit(g, big || "Get ready to climb", qx, top + H * 0.2, qw, H * 0.4, { max: H * 0.09, glow: this.color });
      if (ph === "result" && v.how) fit(g, v.how, qx, top + H * 0.62, qw, H * 0.15, { max: H * 0.045, color: "#c9cff5" });
      return;
    }
    rr(g, qx, top + H * 0.05, qw, H * 0.34, 24); g.fillStyle = "rgba(18,24,64,.92)"; g.fill();
    g.lineWidth = 4; g.strokeStyle = this.color; g.stroke();
    fit(g, v.question.q, qx + 30, top + H * 0.06, qw - 60, H * 0.32, { max: H * 0.07 });
    const votes = [0, 0, 0, 0];
    (v.climbers || []).forEach(c => { if (c.vote != null && c.vote < 4) votes[c.vote]++; });
    const bw = (qw - 20) / 2, bh = H * 0.12;
    const canVote = ph === "question" && (v.climbers || []).some(c => c.id === ui.me && c.playing);
    v.question.answers.forEach((a, i) => {
      const x = qx + (i % 2) * (bw + 20), y = top + H * 0.43 + Math.floor(i / 2) * (bh + H * 0.03);
      const hidden = (v.hidden || []).includes(i);
      let st = hidden ? "dim" : "";
      if (v.right != null && i === v.right) st = "right";
      else if (v.right != null && i === v.pick) st = "wrong";
      else if (v.pick === i) st = "pick";
      else if (canVote && v.myVote === i) st = "pick";
      lozenge(g, x, y, bw, bh, LETTERS[i], hidden ? "" : a, st, this.color, ph === "question" && votes[i] ? String(votes[i]) : "");
      if (canVote && !hidden) ui.zone(x, y, bw, bh, "vote", { choice: i });
    });
    if (canVote) text(g, v.myVote == null ? "Click an answer to vote" : "Voted. Change your mind any time before it locks.", qx + qw / 2, H * 0.965, H * 0.032, "#aab3e8", "center", 600);
  },
  podiums(v, ui) {
    if (!v.started) return null;
    return (v.climbers || []).filter(c => c.playing).map(c => ({
      id: c.id, name: c.name, score: c.vote != null && c.vote < 4 ? `Voted ${LETTERS[c.vote]}` : c.vote === 4 ? "Walk away" : "Climbing",
      lamp: v.phase === "done" ? "win" : c.vote != null ? "locked" : null,
    }));
  },
  clock: v => (v.remaining != null ? { left: v.remaining, total: v.limit || v.remaining } : null),
  buzz: () => null,
  answer(v, ui) {
    const me = (v.climbers || []).find(c => c.id === ui.me && c.playing);
    if (v.phase !== "question" || !v.question || !me || v.myVote != null) return null;
    const hidden = v.hidden || [];
    return { title: `For ${money(v.ladder[v.rung] || 0)} pts`, hint: v.question.q,
      choices: v.question.answers.map((a, i) => ({ label: `${LETTERS[i]}: ${a}`, off: hidden.includes(i) })),
      pick: i => ["vote", { choice: i }] };
  },
  events: () => [],          // ACE Summit sends its own cues (sound, light, host line): see studio.js
  line: v => v.host || lastLog(v),
};

// ---- ACE Spin & Solve -------------------------------------------------------------------------------------------------
function puzzleRows(board, cols, rows) {
  const words = String(board || "").split(" ");
  const out = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (t.length > cols && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  while (out.length < rows) out.length % 2 ? out.push("") : out.unshift("");
  return out.slice(0, rows);
}
const spin = {
  title: "ACE Spin & Solve", color: "#4fa3ff", blurb: "Spin the wheel, call letters, buy vowels and solve the puzzle.",
  draw(g, v, ui, t) {
    const { W, H } = g;
    backdrop(g, "#1864ab", t);
    const ph = v.phase;
    const who = v.turn != null && v.seats && v.seats[v.turn] ? v.seats[v.turn].name : "";
    const label = { toss: "Toss-up! Buzz in to solve", turn: `${who}'s turn`, spinning: `${who} spins…`, call: `${who}: call a consonant`,
      solving: `${who} is solving`, roundend: "Round over", bonuspick: "Bonus round", bonussolve: "Bonus round", bonusend: "Bonus round", done: "Final totals" }[ph] || "";
    const top = header(g, this, (ph !== "done" ? `Round ${(v.round || 0) + 1} of ${v.rounds}  ·  ` : "") + label, ui, v);
    if (ph === "done") {
      const rows = (v.seats || []).map((p, i) => ({ name: p.name, score: v.total[i] || 0, win: (v.winners || []).includes(i) || (v.winners || []).includes(p.id) }))
        .sort((a, b) => b.score - a.score);
      standings(g, rows, top + H * 0.08, this.color, n => money(n));
      return;
    }
    // The puzzle board
    const cols = v.cols || 14, rows = v.rows || 4;
    const lines = puzzleRows(v.board, cols, rows);
    const bw = W * 0.9, cell = Math.min(bw / cols, (H * 0.56) / rows);
    const bx = W / 2 - (cell * cols) / 2, by = top + H * 0.04;
    lines.forEach((ln, r) => {
      const pad = Math.floor((cols - ln.length) / 2);
      for (let c = 0; c < cols; c++) {
        const ch = ln[c - pad];
        const x = bx + c * cell, y = by + r * cell;
        const tile = ch && ch !== " ";
        rr(g, x + 3, y + 3, cell - 6, cell - 6, 6);
        g.fillStyle = !tile ? "#0f5132" : ch === "_" ? "#c9d2de" : "#e9edf2";
        g.fill();
        if (tile && ch !== "_") text(g, ch, x + cell / 2, y + cell / 2 + 2, cell * 0.66, "#111");
      }
    });
    text(g, (v.cat || "").toUpperCase(), W / 2, by + rows * cell + H * 0.045, H * 0.045, GOLD);
    // Called letters
    const called = new Set(v.called || []);
    const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const lw = Math.min(W * 0.034, (W * 0.9) / 26);
    [...abc].forEach((L, i) => {
      const x = W / 2 - (lw * 26) / 2 + i * lw + lw / 2, y = H * 0.93;
      text(g, L, x, y, lw * 0.9, called.has(L) ? "rgba(255,255,255,.18)" : "AEIOU".includes(L) ? "#ffd8a8" : "#fff");
    });
    if (v.spin && ph === "spinning") banner(g, "Spinning…", H * 0.84, this.color, H * 0.035);
    else if (v.wedge && ph === "call") banner(g, `${money(v.wedge)} a letter`, H * 0.84, "#2f9e44", H * 0.035);
    else if (ph === "toss" && v.toss && v.toss.buzz != null) banner(g, `${v.seats[v.toss.buzz] ? v.seats[v.toss.buzz].name : "Someone"} buzzed in!`, H * 0.84, "#e8590c", H * 0.035);
    else if (ph === "turn" && v.turn === v.mySeat && v.canSpin) banner(g, "Your turn: click the wheel to spin it", H * 0.84, "#2f9e44", H * 0.035);
  },
  podiums(v) {
    if (!v.started || !v.seats) return null;
    return v.seats.map((p, i) => ({
      id: p.id, name: p.name, score: money((v.bank || [])[i] || 0), sub: `Total ${money((v.total || [])[i] || 0)}`,
      lamp: v.phase === "done" ? ((v.winners || []).includes(i) ? "win" : null)
        : v.phase === "toss" ? (v.toss && v.toss.buzz === i ? "buzz" : v.toss && (v.toss.out || []).includes(i) ? "out" : null)
          : v.turn === i ? "turn" : null,
    }));
  },
  clock: v => (v.phase === "toss" && v.toss && v.toss.remaining != null ? { left: v.toss.remaining, total: 8 }
    : v.remaining != null ? { left: v.remaining, total: v.limit || v.remaining } : null),
  buzz: v => (v.phase === "toss" && v.toss && v.toss.buzz == null && !v.toss.done && v.mySeat != null && !(v.toss.out || []).includes(v.mySeat) ? ["buzz", {}] : null),
  answer(v) {
    if (v.phase === "toss" && v.toss && v.toss.buzz === v.mySeat && v.mySeat != null)
      return { title: "You buzzed in!", hint: "Type the whole puzzle to solve it.", send: guess => ["solve", { guess }] };
    return null;
  },
  canSpin: v => v.phase === "turn" && v.mySeat != null && v.turn === v.mySeat && v.canSpin,
  events(p, v) {
    const out = [];
    if (v.spin && (!p.spin || p.spin.n !== v.spin.n)) out.push({ sound: "whoosh" });
    if (v.toss && v.toss.buzz != null && !(p.toss && p.toss.buzz === v.toss.buzz)) out.push({ sound: "buzzer", light: "tension" });
    if (v.flash && (!p.flash || p.flash.n !== v.flash.n)) out.push(v.flash.kind === "wrong" ? { sound: "wrong", light: "wrong" } : { sound: "correct", light: "right", cheer: 1 });
    if (v.phase === "roundend" && p.phase !== "roundend") out.push({ sound: "fanfare", light: "win", cheer: 2 });
    if (v.phase === "done" && p.phase !== "done") out.push({ sound: "fanfare", light: "win", cheer: 2 });
    return out;
  },
  line: v => lastLog(v),
};

// ---- ACE Long Shot (Pointless-style: the fewest points wins) --------------------------------------------------------------
const longshot = {
  title: "ACE Long Shot", color: "#2ee6c8", blurb: "Find the answer nobody else thought of. Fewest points wins.",
  draw(g, v, ui, t) {
    const { W, H } = g;
    backdrop(g, "#0b7285", t);
    const ph = v.phase;
    const label = { ready: "Get ready", question: "Type your answers", reveal: "The column", best: "Round over", done: "Final scores" }[ph] || "";
    const top = header(g, this, (v.total ? `Question ${v.index + 1} of ${v.total}  ·  ` : "") + label, ui, v);
    if (ph === "done") {
      const rows = (v.board || []).map(r => ({ name: r.name, score: r.total, win: (v.winners || []).includes(r.id) }));
      standings(g, rows, top + H * 0.08, this.color, n => `${n} pts`);
      return;
    }
    const q = v.question;
    if (q) {
      fit(g, q.title, W * 0.06, top + H * 0.02, W * 0.88, H * 0.1, { max: H * 0.06, color: this.color });
      fit(g, q.prompt, W * 0.06, top + H * 0.12, W * 0.88, H * 0.12, { max: H * 0.045, weight: 600, color: "#e6fcf5" });
    }
    if (ph === "question" || ph === "ready") {
      const locked = (v.board || []).filter(r => r.playing && r.locked).length, all = (v.board || []).filter(r => r.playing).length;
      fit(g, ph === "ready" ? "Next question coming up…" : `${locked} of ${all} answers in`, W * 0.1, H * 0.45, W * 0.8, H * 0.2, { max: H * 0.09, glow: this.color });
      if (this.answer(v, ui)) banner(g, "Type your answer: press Enter (or the Answer button)", H * 0.8, "#0ca678", H * 0.035);
      return;
    }
    // The column: each answer's score counts down from 100
    const groups = v.groups || [];
    const cx = W * 0.08, cw = W * 0.44, gy = top + H * 0.26, rowH = Math.min(H * 0.075, (H - gy - 20) / Math.max(1, groups.length));
    groups.forEach((gr, i) => {
      const y = gy + i * rowH;
      const cur = i === v.step && ph === "reveal";
      let shown = gr.score;
      if (cur && v.stepSeconds) {
        const k = Math.min(1, ((v.stepElapsed || 0) + ui.since) / v.stepSeconds);
        shown = Math.round(100 - (100 - gr.score) * k);
      }
      rr(g, cx, y + 3, cw, rowH - 6, 10);
      g.fillStyle = gr.kind === "right" ? (gr.score === 0 ? "#f59f00" : "rgba(12,166,120,.85)") : "rgba(120,30,40,.85)"; g.fill();
      fit(g, gr.show, cx + 14, y + 3, cw * 0.72, rowH - 6, { max: rowH * 0.5, min: 10, align: "left" });
      text(g, gr.kind === "right" ? shown : "✗", cx + cw - 20, y + rowH / 2, rowH * 0.55, "#fff", "right");
    });
    // The column as a tall tube for the answer being counted
    const cur = groups[v.step] || null;
    const tx = W * 0.66, tw = W * 0.12, ty = top + H * 0.26, th = H - ty - H * 0.06;
    rr(g, tx, ty, tw, th, 16); g.fillStyle = "rgba(255,255,255,.08)"; g.fill();
    if (cur) {
      let k = 1;
      if (v.stepSeconds) k = Math.min(1, ((v.stepElapsed || 0) + ui.since) / v.stepSeconds);
      const score = cur.kind === "right" ? Math.round(100 - (100 - cur.score) * k) : 100;
      const fh = th * score / 100;
      rr(g, tx, ty + th - fh, tw, fh, 16);
      g.fillStyle = cur.score === 0 && k >= 1 ? "#f59f00" : this.color; g.fill();
      text(g, score, tx + tw / 2, ty - H * 0.03, H * 0.06, "#fff");
      if (cur.score === 0 && k >= 1 && cur.kind === "right") text(g, "LONG SHOT!", tx + tw / 2, ty + th / 2, H * 0.05, "#fff");
    }
    if (ph === "best" && (v.best || []).length) text(g, `Long shots nobody found: ${(v.best || []).slice(0, 3).map(a => (a && a.show) || a).join(", ")}`, W / 2, H * 0.97, H * 0.03, "#c3fae8", "center", 600);
  },
  podiums(v) {
    if (!v.started || !v.board) return null;
    return v.board.filter(r => r.playing).map(r => ({
      id: r.id, name: r.name, score: `${r.total} pts`, sub: r.longshots ? `${r.longshots} long shot${r.longshots > 1 ? "s" : ""}` : "",
      lamp: v.phase === "done" ? ((v.winners || []).includes(r.id) ? "win" : null) : v.phase === "question" && r.locked ? "locked" : null,
    }));
  },
  clock: v => (v.remaining ? { left: v.remaining, total: v.phase === "question" ? v.limit : v.remaining } : null),
  buzz: () => null,
  answer(v, ui) {
    if (v.phase !== "question" || v.myAnswer) return null;
    const me = (v.board || []).find(r => r.id === ui.me);
    if (!me || !me.playing) return null;
    return { title: v.question ? v.question.title : "Your answer", hint: v.question ? v.question.prompt : "", send: text => ["answer", { text }] };
  },
  events(p, v) {
    const out = [];
    if (v.phase === "reveal" && p.phase !== "reveal") out.push({ sound: "suspense", light: "tension" });
    if (v.phase === "reveal" && v.step !== p.step && v.step > 0) {
      const gr = (p.groups || [])[p.step];
      if (gr && gr.kind === "right" && gr.score === 0) out.push({ sound: "fanfare", light: "win", cheer: 2 });
    }
    if (v.phase === "best" && p.phase !== "best") out.push({ sound: "reveal", light: "reveal" });
    if (v.phase === "done" && p.phase !== "done") out.push({ sound: "fanfare", light: "win", cheer: 2 });
    if (v.phase === "question" && p.phase !== "question") out.push({ sound: "sting", light: "idle" });
    return out;
  },
  line: v => lastLog(v),
};

// ---- ACE Spotlight (one chair, one subject, against the clock) -----------------------------------------------------------
const spotlight = {
  title: "ACE Spotlight", color: "#ffc56b", blurb: "Your specialist subject, then general knowledge. One chair, one clock.",
  draw(g, v, ui, t) {
    const { W, H } = g;
    backdrop(g, "#5f3dc4", t);
    // The chair's pool of light
    const sp = g.createRadialGradient(W / 2, H * 0.35, 10, W / 2, H * 0.35, H * 0.6);
    sp.addColorStop(0, "rgba(255,230,180,.18)"); sp.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = sp; g.fillRect(0, 0, W, H);
    const ph = v.phase;
    const row = v.turn != null ? (v.board || [])[v.turn] : null;
    const label = v.round === "general" ? "General knowledge" : "Specialist subjects";
    const top = header(g, this, ph === "done" ? "Final scores" : label, ui, v);
    if (ph === "done") {
      const rows = (v.board || []).map(r => ({ name: r.name, score: r.total, win: (v.winners || []).includes(r.id) || (v.winners || []).includes(r.seat) }))
        .sort((a, b) => b.score - a.score);
      standings(g, rows, top + H * 0.08, this.color, n => `${n} pts`);
      return;
    }
    if (row) {
      text(g, `In the chair: ${row.name}`, W / 2, top + H * 0.06, H * 0.05, this.color);
      if (v.round !== "general" && row.subject) text(g, row.subject, W / 2, top + H * 0.12, H * 0.04, "#e5dbff", "center", 600);
    }
    if (v.question) fit(g, v.question, W * 0.08, top + H * 0.18, W * 0.84, H * 0.34, { max: H * 0.075 });
    else fit(g, ph === "tally" ? "Time's up!" : "Next to the chair…", W * 0.1, top + H * 0.2, W * 0.8, H * 0.3, { max: H * 0.08, glow: this.color });
    const last = v.last;
    if (last && last.age + ui.since < 4) {
      const ok = last.ok && !last.pass;
      banner(g, last.pass ? "Pass" : `${last.given || "…"}  ${ok ? "✓" : `✗  (${last.a})`}`, H * 0.68, ok ? "#2f9e44" : last.pass ? "#868e96" : "#c92a2a", H * 0.04);
    }
    if (row) {
      text(g, `${row.total} pts`, W * 0.3, H * 0.86, H * 0.07, "#fff");
      text(g, `${row.passes || 0} passes`, W * 0.7, H * 0.86, H * 0.045, "#d0bfff", "center", 600);
    }
    const ck = v.clockLeft;
    if (ck != null && row) {
      text(g, `${Math.floor(ck / 60)}:${String(Math.floor(ck % 60)).padStart(2, "0")}`, W / 2, H * 0.86, H * 0.09, ck < 10 ? "#ff6b6b" : GOLD);
    }
  },
  podiums(v) {
    if (!v.started || !v.board) return null;
    return v.board.map(r => ({
      id: r.id, name: r.name, score: `${r.total} pts`, sub: r.subject || "",
      lamp: v.phase === "done" ? ((v.winners || []).includes(r.id) || (v.winners || []).includes(r.seat) ? "win" : null) : v.turn === r.seat ? "turn" : null,
    }));
  },
  clock: v => (v.clockLeft != null ? { left: v.clockLeft, total: Math.max(v.clockLeft, v.clock || 0) || 90 } : null),
  buzz: () => null,
  answer(v) {
    if ((v.phase === "ask" || v.phase === "finish") && v.mySeat != null && v.turn === v.mySeat && v.question)
      return { title: "You're in the chair", hint: v.question, send: text => ["answer", { text, qn: v.qn }], pass: () => ["pass", { qn: v.qn }], keep: true };
    return null;
  },
  events(p, v) {
    const out = [];
    if (v.last && (!p.last || p.last.n !== v.last.n)) out.push(v.last.ok && !v.last.pass ? { sound: "correct" } : { sound: v.last.pass ? "tick" : "wrong" });
    if (v.turn !== p.turn && v.turn != null) out.push({ sound: "sting", light: "tension" });
    if (v.phase === "done" && p.phase !== "done") out.push({ sound: "fanfare", light: "win", cheer: 2 });
    return out;
  },
  line: v => lastLog(v),
};

// ---- ACE Hunted (outrun the Hunter) --------------------------------------------------------------------------------------
/** The question this player can answer in Hunted right now (null: none): their Cash Builder, their head to head (or
 *  the Hunter's side of it), the team's Final, the Hunter's turn in the Final, or a push back. Mirrors hunted.py. */
function huntedTurn(v) {
  const me = v.mySeat;
  if (me == null) return null;
  const ph = v.phase;
  if (ph === "cash") return v.cb && v.cb.seat === me && v.cb.q ? v.cb.q : null;    // (the server ignores a click before "go")
  if (!v.q) return null;
  if (ph === "h2h") {
    const b = v.board || {}, p = v.picks || {};
    if (me === b.seat && !p.c) return v.q;
    if (me === v.hunter && !p.h) return v.q;
    return null;
  }
  const team = (v.final && v.final.team) || [];
  if (ph === "final" || ph === "pushback") return team.includes(me) ? v.q : null;
  if (ph === "final_hunt") return me === v.hunter ? v.q : null;
  return null;
}
const hunted = {
  title: "ACE Hunted", color: "#ff3b4f", blurb: "Build your cash, then outrun the Hunter down the board.",
  draw(g, v, ui, t) {
    const { W, H } = g;
    backdrop(g, "#1b2a6b", t);
    const ph = v.phase;
    const seatName = i => (v.seats && v.seats[i] ? v.seats[i].name : "?");
    const cont = v.contestant != null ? v.contestant : (v.board ? v.board.seat : null);
    const label = { cash: `Cash Builder: ${seatName(v.cb ? v.cb.seat : cont)}`, cash_end: "Cash Builder", offer: "The offer", hunter_offer: "The Hunter's offer",
      h2h: "Head to head", h2h_reveal: "Head to head", h2h_move: "Head to head", h2h_end: "Head to head", final_intro: "The Final Hunt",
      final: "The Final Hunt", final_break: "The Final Hunt", final_hunt: "The Hunter's turn", pushback: "Push back!", done: "It's over" }[ph] || "";
    const top = header(g, this, label, ui, v);
    const myAnswer = (q, who) => q && v.mySeat != null && who === v.mySeat;
    const options = (q, x, y, w, h, can, pick, right) => {
      q.answers.forEach((a, i) => {
        const yy = y + i * (h + 14);
        let st = "";
        if (right != null) st = i === right ? "right" : "dim";
        else if (pick === i) st = "pick";
        lozenge(g, x, yy, w, h, "ABC"[i], a, st === "dim" ? "" : st, this.color);
        if (can) ui.zone(x, yy, w, h, "answer", { qid: q.id, choice: i });
      });
    };
    if (ph === "cash" && v.cb) {
      const cb = v.cb;
      text(g, money(cb.right * 1000, "£"), W * 0.82, top + H * 0.1, H * 0.09, GOLD);
      text(g, `${cb.right} right`, W * 0.82, top + H * 0.2, H * 0.04, "#fff", "center", 600);
      if (cb.q) {
        fit(g, cb.q.q, W * 0.05, top + H * 0.04, W * 0.62, H * 0.24, { max: H * 0.06 });
        const can = myAnswer(cb.q, cb.seat);
        options(cb.q, W * 0.08, top + H * 0.32, W * 0.56, H * 0.12, can);
        if (can) text(g, "Click your answer, quick!", W * 0.36, H * 0.95, H * 0.03, "#aab3e8", "center", 600);
      }
      return;
    }
    if (ph === "offer" || ph === "hunter_offer") {
      const o = v.offers || {};
      const mine = ph === "offer" && v.mySeat != null && cont === v.mySeat;
      [["high", "Step closer", "#c92a2a"], ["mid", "Your cash", "#1971c2"], ["low", "Step back", "#2f9e44"]].forEach(([k, nm, c], i) => {
        const x = W * 0.1 + i * W * 0.28;
        const lit = mine && ui.hover && ui.hover.offer === k;
        rr(g, x, top + H * 0.15, W * 0.24, H * 0.4, 20); g.fillStyle = hexA(c, lit ? 0.95 : 0.8); g.fill();
        if (lit) { g.lineWidth = 6; g.strokeStyle = "#fff"; g.stroke(); }
        if (mine && o[k] != null) ui.zone(x, top + H * 0.15, W * 0.24, H * 0.4, "offer", { which: k }, { offer: k });
        text(g, nm, x + W * 0.12, top + H * 0.23, H * 0.045, "#fff");
        text(g, o[k] != null ? money(o[k], "£") : "…", x + W * 0.12, top + H * 0.38, H * 0.08, "#fff");
      });
      text(g, ph === "hunter_offer" ? "The Hunter is naming a price…" : mine ? "Your call: click an offer" : `${seatName(cont)} decides`, W / 2, H * 0.8, H * 0.045, "#fff", "center", 600);
      return;
    }
    if (ph.startsWith("final") || ph === "pushback" || (ph === "done" && v.final)) {
      const f = v.final || {};
      text(g, `Team pot ${money(f.pot || 0, "£")}`, W / 2, top + H * 0.07, H * 0.055, GOLD);
      text(g, `${f.steps || 0}`, W * 0.3, top + H * 0.3, H * 0.2, "#4dabf7");
      text(g, "Team steps", W * 0.3, top + H * 0.45, H * 0.04, "#fff", "center", 600);
      text(g, `${f.hsteps || 0}`, W * 0.7, top + H * 0.3, H * 0.2, this.color);
      text(g, v.hunterName || "Hunter", W * 0.7, top + H * 0.45, H * 0.04, "#fff", "center", 600);
      if (f.clock != null) text(g, `${Math.floor(f.clock / 60)}:${String(Math.floor(f.clock % 60)).padStart(2, "0")}`, W / 2, top + H * 0.3, H * 0.09, f.running ? "#fff" : "#868e96");
      if (v.q && (ph === "final" || ph === "final_hunt" || ph === "pushback")) {
        fit(g, v.q.q, W * 0.08, H * 0.56, W * 0.84, H * 0.12, { max: H * 0.05 });
        // the options in a row under it (the Final used to show only the question, so nobody could answer from here)
        const can = huntedTurn(v) != null;
        const ow = W * 0.27, oh = H * 0.09;
        (v.q.answers || []).forEach((a, i) => {
          const x = W / 2 - (ow * 3 + 40) / 2 + i * (ow + 20), y = H * 0.7;
          const off = ph === "pushback" && v.pushWrong === i;
          lozenge(g, x, y, ow, oh, "ABC"[i], off ? "" : a, off ? "dim" : "", this.color);
          if (can && !off) ui.zone(x, y, ow, oh, "answer", { qid: v.q.id, choice: i });
        });
      }
      if (f.result) banner(g, f.result, H * 0.88, f.result.toLowerCase().includes("caught") ? "#c92a2a" : "#2f9e44", H * 0.04);
      return;
    }
    if (ph === "done") { fit(g, lastLog(v) || "Thanks for playing", W * 0.1, H * 0.3, W * 0.8, H * 0.4, { max: H * 0.08, glow: this.color }); return; }
    // Head to head: the board on the right, the question on the left
    const b = v.board || {};
    const bx = W * 0.72, bw = W * 0.25, by = top + H * 0.03, bh = H - by - H * 0.03, n = 8, sh = bh / (n + 1);
    for (let i = 0; i < n; i++) {
      const y = by + i * sh;
      const isC = b.c === i, isH = b.h === i;
      rr(g, bx, y + 3, bw, sh - 6, 10);
      g.fillStyle = isH && isC ? "#c92a2a" : isC ? "#1971c2" : isH ? this.color : i < (b.h ?? -1) ? "rgba(255,59,79,.35)" : "rgba(18,24,64,.85)"; g.fill();
      text(g, isC ? (i === b.c && b.prize != null ? money(b.prize, "£") : seatName(b.seat)) : isH ? (v.hunterName || "Hunter") : "", bx + bw / 2, y + sh / 2, sh * 0.42, "#fff");
    }
    rr(g, bx, by + n * sh + 3, bw, sh - 6, 10); g.fillStyle = "#2f9e44"; g.fill();
    text(g, "HOME", bx + bw / 2, by + n * sh + sh / 2, sh * 0.42, "#fff");
    if (v.q) {
      fit(g, v.q.q, W * 0.04, top + H * 0.04, W * 0.64, H * 0.26, { max: H * 0.06 });
      const p = v.picks || {};
      const reveal = ph === "h2h_reveal" || ph === "h2h_move";
      const can = ph === "h2h" && v.mySeat != null && (v.mySeat === b.seat || v.mySeat === v.hunter);
      options(v.q, W * 0.07, top + H * 0.34, W * 0.58, H * 0.12, can, p.mine, reveal ? v.q.right : null);
      if (reveal) {
        text(g, `${seatName(b.seat)}: ${p.c != null ? "ABC"[p.c] : "–"}     ${v.hunterName || "Hunter"}: ${p.h != null ? "ABC"[p.h] : "–"}`, W * 0.36, H * 0.95, H * 0.035, "#fff", "center", 600);
      } else if (ph === "h2h") {
        text(g, `${p.c ? "✓" : "…"} ${seatName(b.seat)}     ${p.h ? "✓" : "…"} ${v.hunterName || "Hunter"}`, W * 0.36, H * 0.95, H * 0.035, "#aab3e8", "center", 600);
      }
    }
  },
  podiums(v) {
    if (!v.started || !v.seats) return null;
    return v.seats.map((p, i) => {
      const res = (v.res || {})[String(i)];
      const cash = (v.cash || {})[String(i)];
      const isHunter = v.hunter === i;
      return {
        id: p.id, name: p.name,
        score: isHunter ? "The Hunter" : res && res.out === "home" ? `Home ${money(res.prize || 0, "£")}` : res && res.out === "caught" ? "Caught" : cash != null ? money(cash, "£") : "",
        lamp: v.phase === "done" ? null : (v.contestant === i || (v.cb && v.cb.seat === i)) ? "turn" : res && res.out === "caught" ? "out" : res && res.out === "home" ? "win" : null,
      };
    });
  },
  clock: v => (v.final && (v.phase === "final" || v.phase === "final_hunt") ? { left: v.final.clock, total: v.finalLimit || 120 }
    : v.phase === "cash" && v.cb ? null : v.remaining != null ? { left: v.remaining, total: v.phase === "h2h" ? v.h2hLimit : v.remaining } : null),
  buzz: () => null,
  answer(v) {
    // every question in Hunted is three buttons: the answer window offers them to whoever answers now
    const q = huntedTurn(v);
    if (!q) return null;
    return { title: v.phase === "cash" ? "Cash Builder" : v.phase.startsWith("h2h") ? "Head to head" : "The Final Hunt", hint: q.q,
      choices: q.answers.map((a, i) => ({ label: `${"ABC"[i]}: ${a}`, off: v.phase === "pushback" && v.pushWrong === i })),
      pick: i => ["answer", { qid: q.id, choice: i }] };
  },
  events(p, v) {
    const out = [];
    if (v.phase === "h2h_reveal" && p.phase !== "h2h_reveal") out.push({ sound: "reveal", light: "reveal" });
    if (v.phase === "h2h" && p.phase !== "h2h") out.push({ sound: "heartbeat", light: "tension" });
    if (v.phase === "final_intro" && p.phase !== "final_intro") out.push({ sound: "sting", light: "tension" });
    const res = Object.values(v.res || {}), pres = Object.values(p.res || {});
    const homes = res.filter(r => r.out === "home").length, caught = res.filter(r => r.out === "caught").length;
    if (homes > pres.filter(r => r.out === "home").length) out.push({ sound: "fanfare", light: "win", cheer: 2 });
    if (caught > pres.filter(r => r.out === "caught").length) out.push({ sound: "wrong", light: "wrong" });
    if (v.phase === "done" && p.phase !== "done") out.push({ sound: "applause", light: "win", cheer: 1 });
    return out;
  },
  line: v => (v.line && v.line.text ? `${v.hunterName || "The Hunter"}: “${v.line.text}”` : lastLog(v)),
};

// ---- Clan Trivia (multiple choice against the clock; the Show format adds streaks, closest-number questions and a Final) ----
const trivia = {
  title: "Clan Trivia", color: "#3e7bfa", blurb: "Quick-fire multiple choice against the clock. Points for being right, more for being fast.",
  draw(g, v, ui, t) {
    const { W, H } = g;
    backdrop(g, "#1c3a7a", t);
    const ph = v.phase;
    const kind = v.kind;
    const qn = v.total ? `Question ${v.index + 1} of ${v.total}` : "";
    const label = { ready: "Get ready", question: kind === "number" ? `${qn}  ·  Closest number wins` : kind === "final" ? "The Final" : qn,
      reveal: kind === "final" ? "The Final" : qn, wager: "The Final: place your bets", done: "Final scores" }[ph] || "";
    const top = header(g, this, label, ui, v);
    const board = v.board || [];
    if (ph === "done") {
      standings(g, board.map(r => ({ name: r.name, score: r.score, win: (v.winners || []).includes(r.id) })), top + H * 0.06, this.color, n => `${money(n)} pts`);
      return;
    }
    if (ph === "ready" || !v.question && ph !== "wager") {
      fit(g, "Get ready…", W * 0.1, top + H * 0.2, W * 0.8, H * 0.3, { max: H * 0.12 });
      text(g, `${board.filter(r => r.playing).length} playing`, W / 2, H * 0.72, H * 0.05, GOLD);
      return;
    }
    if (ph === "wager") {
      const w = v.wager || {};
      fit(g, "THE FINAL", W * 0.1, top + H * 0.06, W * 0.8, H * 0.2, { max: H * 0.15, color: GOLD });
      fit(g, `Category: ${w.pack || "General knowledge"}`, W * 0.1, top + H * 0.3, W * 0.8, H * 0.1, { max: H * 0.06 });
      fit(g, "Bet some or all of your points. Win it if you're right, lose it if you're wrong.", W * 0.12, top + H * 0.43, W * 0.76, H * 0.12, { max: H * 0.04, weight: 600, color: "#c9cff5" });
      text(g, `${w.in || 0} of ${w.of || 0} bets in`, W / 2, H * 0.84, H * 0.05, "#fff");
      return;
    }
    const q = v.question;
    const revealed = ph === "reveal";
    // the question in a box across the top
    rr(g, W * 0.05, top + H * 0.04, W * 0.9, H * 0.3, 24); g.fillStyle = "rgba(18,24,64,.92)"; g.fill();
    g.lineWidth = 4; g.strokeStyle = this.color; g.stroke();
    fit(g, q.q, W * 0.08, top + H * 0.05, W * 0.84, H * 0.28, { max: H * 0.07 });
    if (kind === "number") {
      if (!revealed) {
        fit(g, q.unit ? `Answer in ${q.unit}` : "Type a number", W * 0.1, top + H * 0.38, W * 0.8, H * 0.08, { max: H * 0.05, color: "#c9cff5", weight: 600 });
        text(g, `${board.filter(r => r.answered).length} of ${board.filter(r => r.playing).length} guesses in`, W / 2, H * 0.72, H * 0.06, "#fff");
        if (this.answer(v, ui)) banner(g, "Type your guess in the answer box", H * 0.88, "#0ca678", H * 0.035);
        return;
      }
      text(g, `${typeof v.answer === "number" ? v.answer.toLocaleString("en-GB") : v.answer}${q.unit ? ` ${q.unit}` : ""}`, W / 2, top + H * 0.42, H * 0.09, "#8ce99a");
      // the closest guesses
      board.filter(r => r.guess != null).sort((a, b) => Math.abs(a.guess - v.answer) - Math.abs(b.guess - v.answer)).slice(0, 5).forEach((r, i) => {
        const y = top + H * 0.53 + i * H * 0.065;
        text(g, `${r.name}: ${Number(r.guess).toLocaleString("en-GB")}  ·  +${r.gained || 0}`, W / 2, y, H * 0.04, i === 0 ? GOLD : "#fff", "center", 600);
      });
      return;
    }
    // four answers, Summit-style; clickable by anyone playing who hasn't answered yet
    const can = !!this.answer(v, ui);
    const bw = W * 0.43, bh = H * 0.12;
    (q.answers || []).forEach((a, i) => {
      const x = W * 0.05 + (i % 2) * (bw + W * 0.04), y = top + H * 0.39 + Math.floor(i / 2) * (bh + H * 0.03);
      let st = "";
      if (revealed) st = i === v.right ? "right" : i === v.myChoice ? "wrong" : "";
      else if (v.myChoice === i) st = "pick";
      lozenge(g, x, y, bw, bh, LETTERS[i], a, st, this.color, revealed && v.counts ? String(v.counts[i] || 0) : "");
      if (can) ui.zone(x, y, bw, bh, "answer", { choice: i });
    });
    if (revealed) {
      const right = board.filter(r => (r.gained || 0) > 0).length;
      text(g, `${right} of ${board.filter(r => r.answered).length} got it${v.myGained > 0 ? `  ·  you +${v.myGained}` : ""}`, W / 2, H * 0.94, H * 0.035, "#c9cff5", "center", 600);
    } else {
      text(g, can ? "Click an answer, quick: faster answers score more" : `${board.filter(r => r.answered).length} of ${board.filter(r => r.playing).length} answered`, W / 2, H * 0.94, H * 0.034, "#aab3e8", "center", 600);
    }
  },
  podiums(v) {
    if (!v.started || !v.board) return null;
    return v.board.filter(r => r.playing).map(r => ({
      id: r.id, name: r.name, score: `${money(r.score)} pts`, sub: r.streak >= 2 ? `${r.streak} in a row` : "",
      lamp: v.phase === "done" ? ((v.winners || []).includes(r.id) ? "win" : null)
        : v.phase === "reveal" ? ((r.gained || 0) > 0 ? "locked" : "out") : r.answered ? "locked" : null,
    }));
  },
  clock: v => (v.remaining != null && v.phase !== "done" && v.phase !== "ready" ? { left: v.remaining, total: v.limit || v.remaining } : null),
  buzz: () => null,
  answer(v, ui) {
    const me = (v.board || []).find(r => r.id === ui.me);
    if (!me || !me.playing) return null;
    if (v.phase === "wager") {
      const w = v.wager || {};
      if (!(w.have > 0) || w.mine != null) return null;
      return { title: "The Final: your bet", hint: `Category: ${w.pack || "General knowledge"}. You have ${money(w.have)} points: bet 0 to ${money(w.have)}.`,
        send: text => ["wager", { bet: Math.max(0, Math.min(w.have, parseInt(String(text).replace(/[^0-9]/g, ""), 10) || 0)) }] };
    }
    if (v.phase !== "question" || !v.question || me.answered) return null;
    if (v.kind === "number") {
      return { title: "Closest number", hint: `${v.question.q}${v.question.unit ? ` (in ${v.question.unit})` : ""}`, send: text => ["answer", { value: text }] };
    }
    return { title: v.kind === "final" ? "The Final" : `Question ${v.index + 1}`, hint: v.question.q,
      choices: (v.question.answers || []).map((a, i) => `${LETTERS[i]}: ${a}`), pick: i => ["answer", { choice: i }] };
  },
  events(p, v) {
    const out = [];
    if (v.phase === "question" && (p.phase !== "question" || p.index !== v.index)) out.push({ sound: "sting", light: "idle" });
    if (v.phase === "reveal" && p.phase !== "reveal") {
      const right = (v.board || []).filter(r => (r.gained || 0) > 0).length;
      out.push(right ? { sound: "correct", light: "right", cheer: 1 } : { sound: "wrong", light: "wrong" });
    }
    if (v.phase === "wager" && p.phase !== "wager") out.push({ sound: "fanfare", light: "reveal" });
    if (v.phase === "done" && p.phase !== "done") out.push({ sound: "fanfare", light: "win", cheer: 2 });
    return out;
  },
  line: v => lastLog(v),
};

// ---- ACE Punchline (write the funniest answer, head to head, everyone votes: the studio audience too) -----------------------
/** Two (or, in the Last Laugh, several) answer cards on the wall: who wrote them and the votes once shown. */
function punchCards(g, answers, top, color, ui, can, myVote) {
  const { W, H } = g;
  const n = answers.length, cols = n <= 2 ? n : n <= 4 ? 2 : 3, rows = Math.ceil(n / cols);
  const gap = W * 0.025, cw = (W * 0.9 - gap * (cols - 1)) / cols, ch = Math.min(H * 0.38, (H - top - H * 0.06 - gap * (rows - 1)) / rows);
  answers.forEach((a, i) => {
    const x = W * 0.05 + (i % cols) * (cw + gap), y = top + Math.floor(i / cols) * (ch + gap);
    const lit = can && ui.hover && ui.hover.punch === i && !a.own;
    rr(g, x, y, cw, ch, 22);
    g.fillStyle = myVote === i ? hexA(color, 0.55) : lit ? "rgba(40,48,96,.95)" : "rgba(18,24,64,.92)"; g.fill();
    g.lineWidth = myVote === i || lit ? 6 : 3; g.strokeStyle = myVote === i ? "#fff" : color; g.stroke();
    fit(g, a.text || "(no answer)", x + 24, y + 14, cw - 48, ch * (a.name ? 0.62 : 0.86), { max: ch * 0.2, min: 12, color: a.text ? "#fff" : "#8a92c9" });
    if (a.name) {
      fit(g, `${a.name}${a.safe ? " (picked for them)" : ""}`, x + 16, y + ch * 0.68, cw - 32, ch * 0.16, { max: ch * 0.13, min: 12, color: GOLD, weight: 600 });
      text(g, `${(a.voters || []).length} vote${(a.voters || []).length === 1 ? "" : "s"}${a.pts ? `  ·  +${a.pts}` : ""}`, x + cw / 2, y + ch * 0.9, ch * 0.1, "#c9cff5", "center", 600);
    }
    if (can && !a.own) ui.zone(x, y, cw, ch, "vote", { choice: i }, { punch: i });
  });
}
const punchline = {
  title: "ACE Punchline", color: "#d9a21b", blurb: "Write the funniest answer you can. Answers go head to head and the whole studio votes.",
  draw(g, v, ui, t) {
    const { W, H } = g;
    backdrop(g, "#4a2a7a", t);
    const ph = v.phase;
    const label = { write: `Round ${v.round} of ${v.rounds}: writing`, final_write: "The Last Laugh: writing", vote: "Vote for the funniest",
      reveal: "The votes are in", scores: "Scores", final_vote: "The Last Laugh: vote", final_reveal: "The Last Laugh", done: "Final scores" }[ph] || "";
    const top = header(g, this, label, ui, v);
    const board = v.board || [];
    if (ph === "done" || ph === "scores") {
      const rows = board.map(r => ({ name: r.name, score: r.score, win: ph === "done" && (v.winners || []).includes(r.id) }));
      standings(g, rows, top + H * (ph === "done" && v.night ? 0.16 : 0.06), this.color, n => `${money(n)}`);
      if (ph === "done" && v.night) fit(g, `Line of the night: “${v.night.text || v.night}”${v.night.name ? ` (${v.night.name})` : ""}`, W * 0.06, top + H * 0.02, W * 0.88, H * 0.12, { max: H * 0.04, color: GOLD, weight: 600 });
      return;
    }
    if (ph === "write" || ph === "final_write") {
      fit(g, ph === "final_write" ? "THE LAST LAUGH" : "WRITING TIME", W * 0.1, top + H * 0.1, W * 0.8, H * 0.2, { max: H * 0.14, color: GOLD });
      fit(g, "Everyone's writing their funniest answers in secret. Then they go head to head and the whole studio votes.", W * 0.12, top + H * 0.34, W * 0.76, H * 0.14, { max: H * 0.045, weight: 600, color: "#c9cff5" });
      text(g, v.writing ? `${v.writing} still writing…` : "All answers are in!", W / 2, H * 0.74, H * 0.06, "#fff");
      if (this.answer(v, ui)) banner(g, "Write yours in the answer box", H * 0.88, "#0ca678", H * 0.035);
      return;
    }
    const m = ph === "vote" || ph === "reveal" ? v.match : v.final;
    if (!m) return;
    // the prompt as a speech card, then the answers under it
    rr(g, W * 0.08, top + H * 0.03, W * 0.84, H * 0.17, 22); g.fillStyle = "#f4ead8"; g.fill();
    fit(g, m.prompt, W * 0.11, top + H * 0.04, W * 0.78, H * 0.15, { max: H * 0.055, color: "#2a1a10" });
    const voting = ph === "vote" || ph === "final_vote";
    const can = voting && !(ph === "vote" && m.iWrote);
    const answers = (m.answers || []).map(a => ({ ...a }));
    punchCards(g, answers, top + H * 0.25, this.color, ui, can, m.myVote);
    if (voting) {
      const note = ph === "vote" && m.iWrote ? "You wrote one of these: sit back and enjoy it" : can ? (m.myVote == null ? "Click the funniest one to vote" : "Voted. You can change your mind until it closes.") : "";
      text(g, `${note}${note ? "  ·  " : ""}${m.voted || 0} of ${m.voters || 0} voted`, W / 2, H * 0.965, H * 0.032, "#aab3e8", "center", 600);
    }
  },
  podiums(v) {
    if (!v.started || !v.board) return null;
    return v.board.filter(r => r.playing).map(r => ({
      id: r.id, name: r.name, score: money(r.score), sub: r.todo ? "Writing…" : r.gained ? `+${r.gained}` : "",
      lamp: v.phase === "done" ? ((v.winners || []).includes(r.id) ? "win" : null)
        : (v.phase === "write" || v.phase === "final_write") ? (r.todo ? null : "locked") : null,
    }));
  },
  clock: v => (v.remaining != null && v.phase !== "done" ? { left: v.remaining, total: v.limit || v.remaining } : null),
  buzz: () => null,
  answer(v) {
    if (v.phase === "write" || v.phase === "final_write") {
      const k = (v.mine || []).findIndex(m => !m.answer);
      if (k < 0) return null;
      const n = (v.mine || []).length;
      return { title: n > 1 ? `Prompt ${k + 1} of ${n}` : v.phase === "final_write" ? "The Last Laugh" : "Your prompt", hint: v.mine[k].prompt,
        send: text => ["answer", { prompt: k, text }], pass: () => ["pick_for_me", { prompt: k }], passLabel: "Pick for me" };
    }
    // voting from the answer window too: anyone in the studio may vote, not just the players
    const m = v.phase === "vote" ? v.match : v.phase === "final_vote" ? v.final : null;
    if (!m || m.myVote != null || (v.phase === "vote" && m.iWrote)) return null;
    return { title: "Vote for the funniest", hint: m.prompt,
      choices: (m.answers || []).map(a => ({ label: a.text || "(no answer)", off: !!a.own })), pick: i => ["vote", { choice: i }] };
  },
  events(p, v) {
    const out = [];
    if ((v.phase === "vote" || v.phase === "final_vote") && (p.phase !== v.phase || (v.match && p.match && v.match.num !== p.match.num))) out.push({ sound: "sting", light: "idle" });
    if ((v.phase === "reveal" || v.phase === "final_reveal") && p.phase !== v.phase) out.push({ sound: "reveal", light: "reveal", cheer: 1.2 });
    if (v.phase === "done" && p.phase !== "done") out.push({ sound: "fanfare", light: "win", cheer: 2 });
    return out;
  },
  line: v => lastLog(v),
};

export const SHOWS = { bigboard, summit, spin, longshot, spotlight, hunted, trivia, punchline };
// the order shows appear in: the host desk's picker, the Hall of Fame, the posters and the wall's attract loop
export const ORDER = ["bigboard", "summit", "spin", "hunted", "longshot", "spotlight", "trivia", "punchline"];

/** The wall when no show is on: the studio's own attract loop. */
export function drawIdle(g, t) {
  const { W, H } = g;
  const k = Math.floor(t / 4) % ORDER.length;
  const show = SHOWS[ORDER[k]];
  backdrop(g, show.color, t);
  fit(g, "ACE GAME SHOW STUDIO", W * 0.06, H * 0.12, W * 0.88, H * 0.2, { max: H * 0.13, glow: "#a78bfa" });
  const local = (t % 4) / 4;
  const a = Math.min(1, local * 5, (1 - local) * 5);
  g.globalAlpha = a;
  fit(g, show.title, W * 0.1, H * 0.4, W * 0.8, H * 0.16, { max: H * 0.1, color: show.color, glow: show.color });
  fit(g, show.blurb, W * 0.15, H * 0.56, W * 0.7, H * 0.1, { max: H * 0.045, weight: 600, color: "#dfe3ff" });
  g.globalAlpha = 1;
  text(g, "Walk up to the host desk and press E to put a show on", W / 2, H * 0.84, H * 0.042, GOLD, "center", 600);
}
