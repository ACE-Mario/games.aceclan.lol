// ACE Senseless browser playtest: three real browsers (headless Chromium with a fake microphone) play the whole
// run through the real pages, the real games server and the real proximity voice, following each level's
// walkthrough (party/senseless/SPEC.md). Checks the senses rules in each browser as it goes and saves screenshots.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/senseless_browsers.js [--from 2] [--levels 2] [--shots /tmp/senseless] [--base http://localhost:5050]
//
// Needs Playwright (`npm i playwright`, or the copy already installed in the cloud sessions). The browsers move by
// setting their own position along the shortest path (the same "mv" messages the page sends when you walk) and use
// things with the real keys (E, the keypad digits, the dial arrows), so every message goes through the game's code.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", process.env.ACE_BASE || "http://localhost:5050") + "/party/senseless/";
const SHOTS = arg("shots", "/tmp/senseless-shots");
const MAX_LEVELS = +arg("levels", 99);
const FROM = +arg("from", 1) - 1;          // --from 3 starts at the third level (leader jumps there)
const LEVELS = path.join(__dirname, "..", "..", "party", "senseless", "levels");
const ROLES = ["blind", "deaf", "mute"];
const STEP_MS = 70;
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });

const problems = [];
const fail = msg => { problems.push(msg); console.log("  PROBLEM:", msg); };

(async () => {
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-features=WebRtcHideLocalIpsWithMdns"] });
  const pages = {};
  const errors = [];
  const names = { blind: "Ann", deaf: "Bo", mute: "Cy" };
  for (const r of ROLES) {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 620 } });
    await ctx.addInitScript(n => { localStorage.setItem("ace-name", n); localStorage.setItem("ace-senseless-debug", "1"); localStorage.setItem("ace-senseless-fps", "4"); }, names[r]);
    const p = await ctx.newPage();
    p.on("pageerror", e => errors.push(`${r}: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/signals\/signals|404/.test(m.text())) errors.push(`${r} console: ${m.text().slice(0, 200)}`); });
    pages[r] = p;
  }
  const L = pages.blind;
  await L.goto(BASE);
  await L.waitForSelector("#createBtn");
  await L.fill("#playerName", names.blind);
  await L.click("#createBtn");
  await L.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  const code = await L.textContent("#roomCode");
  console.log("room", code);
  for (const r of ["deaf", "mute"]) { await pages[r].goto(BASE + "?room=" + code); await pages[r].waitForSelector("#roomCode"); }
  await sleep(600);
  for (const r of ROLES) { await pages[r].click(`[data-role=${r}]`); await sleep(250); }
  await L.screenshot({ path: `${SHOTS}/00-lobby.png` });
  await L.click("#startGame");
  for (const r of ROLES) await pages[r].waitForSelector(".sl-go", { timeout: 20000 });
  await pages.blind.screenshot({ path: `${SHOTS}/01-gate-blind.png` });
  for (const r of ROLES) await pages[r].click(".sl-go");
  await sleep(2500);

  const S = (r, fn, a) => pages[r].evaluate(fn, a);
  const st = r => S(r, () => { const g = window.__senseless; return g && JSON.parse(JSON.stringify({ st: g.st, me: g.me, P: { x: g.P.x, z: g.P.z, yaw: g.P.yaw, tpN: g.P.tpN } })); });

  // ---- senses checks, per browser ----
  async function checkSenses(tag) {
    const out = {};
    for (const r of ROLES) {
      out[r] = await S(r, () => {
        const g = window.__senseless, v = g.voice;
        const th = g.st.level.things;
        return {
          signs: th.filter(t => t.type === "sign" || t.type === "light").length,
          tunes: th.filter(t => t.type === "speaker" && (t.play || t.sound)).length,
          stream: !!(v && v.stream), outGain: v && v.out ? v.out.gain.value : null,
          peers: v ? [...v.peers.entries()].map(([id, p]) => ({ id, state: p.pc.connectionState, gain: p.gainValue, role: g.st.roleOf[id] })) : [],
          sounds: !!(g.sounds && g.sounds.on), caps: document.querySelectorAll(".sl-cap").length,
        };
      });
    }
    const b = out.blind, d = out.deaf, m = out.mute;
    if (b.signs) fail(`${tag}: the blind browser was sent ${b.signs} signs/lights`);
    if (d.tunes) fail(`${tag}: the deaf browser was sent ${d.tunes} speaker tunes`);
    if (m.stream) fail(`${tag}: the mute browser opened a microphone`);
    if (d.outGain !== 0) fail(`${tag}: the deaf browser's voice output isn't silent (${d.outGain})`);
    if (d.sounds) fail(`${tag}: the deaf browser started game sound`);
    for (const r of ["blind", "deaf"]) for (const p of out[r].peers) if (p.role === "mute" && p.gain > 0) fail(`${tag}: ${r} can hear the mute (gain ${p.gain})`);
    const conn = ROLES.map(r => out[r].peers.filter(p => p.state === "connected").length);
    console.log(`  senses ${tag}: blind signs=${b.signs} deaf tunes=${d.tunes} mute mic=${m.stream} deaf out=${d.outGain} voice links=${conn.join("/")} deaf captions=${d.caps}`);
    return out;
  }

  // ---- moving ----
  const centre = (c, r) => [c * 2 + 1, r * 2 + 1];
  function passableFn(lv, s) {
    const doorAt = {}, beamAt = {};
    for (const t of lv.things) { if (t.type === "door") doorAt[t.at[0] + "," + t.at[1]] = t.id; if (t.type === "beam") beamAt[t.at[0] + "," + t.at[1]] = t.id; }
    const bridgeCells = new Set();
    for (const t of lv.things) if (t.type === "bridge" && s.things[t.id]) for (const [c, r] of (t.cells && t.cells.length ? t.cells : [t.at])) bridgeCells.add(c + "," + r);
    const crates = new Set(Object.values(s.crates || {}).map(([c, r]) => c + "," + r));
    const ch = (c, r) => (r >= 0 && r < lv.h && c >= 0 && c < lv.w ? lv.map[r][c] : "#");
    const walk = (c, r) => !"#w_".includes(ch(c, r)) && !(doorAt[c + "," + r] && !s.things[doorAt[c + "," + r]]);
    return { walk, pass: (c, r) => walk(c, r) && !(" x".includes(ch(c, r)) && !bridgeCells.has(c + "," + r)) && !crates.has(c + "," + r) && !(beamAt[c + "," + r] && s.things[beamAt[c + "," + r]]) };
  }
  function bfs(lv, s, from, goal) {
    const { walk, pass } = passableFn(lv, s);
    const key = p => p[0] + "," + p[1];
    if (key(from) === key(goal)) return [from];
    const prev = new Map([[key(from), null]]), q = [from];
    while (q.length) {
      const cur = q.shift();
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = [cur[0] + dc, cur[1] + dr];
        if (prev.has(key(n)) || !((key(n) === key(goal) && walk(...n)) || pass(...n))) continue;
        prev.set(key(n), cur);
        if (key(n) === key(goal)) { const out = [n]; let p = cur; while (p) { out.push(p); p = prev.get(key(p)); } return out.reverse(); }
        q.push(n);
      }
    }
    return null;
  }
  async function cellOf(r) { const x = await st(r); return [Math.floor(x.P.x / 2), Math.floor(x.P.z / 2)]; }
  async function walkTo(r, goal) {
    for (let tries = 0; tries < 400; tries++) {
      const x = await st(r);
      const here = [Math.floor(x.P.x / 2), Math.floor(x.P.z / 2)];
      if (here[0] === goal[0] && here[1] === goal[1]) return;
      const p = bfs(x.st.level, x.st, here, goal);
      if (!p || p.length < 2) { if (process.env.SL_VERBOSE && tries % 20 === 0) console.log("     no path", r, here, goal); await sleep(150); continue; }
      const [c, rr] = p[1];
      const [px, pz] = centre(c, rr);
      const yaw = Math.atan2(-(px - x.P.x), -(pz - x.P.z));
      await S(r, ([px2, pz2, y]) => { const g = window.__senseless; g.P.x = px2; g.P.z = pz2; g.P.yaw = y; g.P.moving = true; g.sendMove(true); }, [px, pz, yaw]);
      await sleep(STEP_MS);
    }
    fail(`${r} couldn't walk to ${goal}`);
  }
  function nearCell(lv, s, t) {
    const { pass } = passableFn(lv, s);
    const [c, r] = t.at;
    const side = t.at[2];
    const order = side === "n" ? [[0, 0], [0, 1]] : side === "s" ? [[0, 0], [0, -1]] : side === "e" ? [[0, 0], [-1, 0]] : side === "w" ? [[0, 0], [1, 0]] : [[0, 1], [0, -1], [1, 0], [-1, 0], [0, 0]];
    for (const [dc, dr] of order) if (pass(c + dc, r + dr)) return [c + dc, r + dr];
    return [c, r];
  }
  async function face(r, t) {
    await S(r, at => {
      const g = window.__senseless;
      const off = { n: [0, -0.9], s: [0, 0.9], e: [0.9, 0], w: [-0.9, 0] }[at[2]] || [0, 0];
      const x = at[0] * 2 + 1 + off[0], z = at[1] * 2 + 1 + off[1];
      g.P.yaw = Math.atan2(-(x - g.P.x), -(z - g.P.z));
    }, t.at);
    await sleep(80);
  }
  async function thing(id) {
    for (const r of ["mute", "deaf", "blind"]) { const x = await st(r); const t = x.st.level.things.find(t2 => t2.id === id); if (t) return t; }
    return null;
  }
  async function codeFor(id) {               // read the code like the team would: from a sign (eyes) or a speaker (ears)
    const slots = {};
    for (const r of ROLES) {
      const x = await st(r);
      for (const t of x.st.level.things) {
        for (const [ref, val] of [[t.showRef, t.show], [t.playRef, t.play]]) {
          if (!ref || !Array.isArray(val)) continue;
          const parts = ref.split(":");
          if (parts[1] !== id) continue;
          if (parts.length === 3) slots[+parts[2]] = val[0]; else val.forEach((v, i) => { slots[i] = v; });
        }
      }
    }
    return slots;
  }
  async function waitThing(id, ms = 30000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const x = await st("mute"); if (x.st.things[id]) return true; await sleep(150); }
    fail(`waited for ${id}`);
    return false;
  }
  async function useThing(r, id, verb) {
    const t = await thing(id);
    if (!t) { fail(`no thing ${id} on any browser`); return; }
    let x = await st(r);
    await walkTo(r, nearCell(x.st.level, x.st, t));
    await face(r, t);
    const P = pages[r];
    if (verb === "press" || verb === "lever") {
      await P.keyboard.press("KeyE");
      await sleep(350);
      return;
    }
    await P.keyboard.press("KeyE");
    await sleep(300);
    const open = await S(r, () => !!window.__senseless.panel);
    if (!open) { fail(`${r}: E didn't open ${id}`); return; }
    if (verb === "code") {
      const slots = await codeFor(id);
      x = await st(r);
      const n = (x.st.codeLen || {})[id];
      const syms = { shapes: ["circle", "triangle", "square", "star", "moon", "wave"], colors: ["red", "yellow", "green", "blue", "white", "purple"], digits: ["1", "2", "3", "4", "5", "6", "7", "8", "9"] }[t.symbols || "shapes"];
      for (let i = 0; i < n; i++) {
        if (slots[i] == null) { fail(`${id}: no sign or speaker gives symbol ${i + 1}`); break; }
        await P.keyboard.press("Digit" + (syms.indexOf(slots[i]) + 1));
        await sleep(260);
      }
      for (let i = 0; i < 20; i++) { await sleep(150); x = await st(r); if (x.st.things[id]) break; }   // the state can take a moment
      if (!x.st.things[id]) fail(`${id}: code ${Object.values(slots).join(" ")} didn't open it`);
      if (r === "deaf" || r === "mute") await P.screenshot({ path: `${SHOTS}/kp-${id}-${r}.png` });
    } else if (verb === "set") {
      for (let i = 0; i < 30; i++) {
        x = await st(r);
        if (x.st.things[id]) break;
        const was = (x.st.dial || {})[id];
        await P.keyboard.press("ArrowRight");
        for (let k = 0; k < 10; k++) { await sleep(150); x = await st(r); if ((x.st.dial || {})[id] !== was || x.st.things[id]) break; }   // a slow page can take a moment
      }
      await sleep(600);
      x = await st(r);
      if (!x.st.things[id]) fail(`${id}: dial never reached its target`);
    }
    await P.keyboard.press("Escape");
    await sleep(150);
  }
  async function push(r, id, to) {
    for (let i = 0; i < 40; i++) {
      let x = await st(r);
      const [c, rr] = x.st.crates[id];
      if (c === to[0] && rr === to[1]) return;
      const dc = Math.sign(to[0] - c), dr = dc ? 0 : Math.sign(to[1] - rr);
      await walkTo(r, [c - dc, rr - dr]);
      const yaw = Math.atan2(-dc, -dr);
      await S(r, y => { window.__senseless.P.yaw = y; }, yaw);
      await pages[r].keyboard.down("KeyW"); await sleep(1500); await pages[r].keyboard.up("KeyW");
      await sleep(200);
    }
    fail(`couldn't push ${id} to ${to}`);
  }
  async function step(s) {
    if (process.env.SL_VERBOSE) console.log("   ", JSON.stringify(s));
    if (s.together) {
      // walk everyone to their spot first, then press at once (held buttons only last a few seconds; slow pages walk at different speeds)
      const presses = s.together.filter(x => x.press && x.who);
      await Promise.all(presses.map(async x => { const t = await thing(x.press); const y = await st(x.who); await walkTo(x.who, nearCell(y.st.level, y.st, t)); await face(x.who, t); }));
      return Promise.all(s.together.map(step));
    }
    if (s.wait) return waitThing(s.wait);
    if (s.all === "exit") {
      const x = await st("mute");
      const exits = [];
      x.st.level.map.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === "E") exits.push([c, r]); }));
      return Promise.all(ROLES.map((r, i) => walkTo(r, exits[i % exits.length])));
    }
    const r = s.who;
    if (s.go) return walkTo(r, s.go);
    for (const v of ["press", "lever", "code", "set"]) if (s[v]) return useThing(r, s[v], v);
    if (s.push) return push(r, s.push, s.to);
    fail("unknown step " + JSON.stringify(s));
  }

  const order = JSON.parse(fs.readFileSync(path.join(LEVELS, "index.json"), "utf8")).levels;
  if (FROM > 0) { await S("blind", n => window.__senseless.send("goto_level", { level: n }), FROM); await sleep(1500); }
  for (let i = FROM; i < Math.min(order.length, FROM + MAX_LEVELS); i++) {
    const lvFile = JSON.parse(fs.readFileSync(path.join(LEVELS, order[i] + ".json"), "utf8"));
    // every page must have the new level and its spawn teleport before anyone moves
    for (let w = 0; w < 150; w++) {
      const xs = await Promise.all(ROLES.map(r => st(r)));
      if (xs.every(x => x.st.phase === "play" && x.st.level.id === order[i] && x.st.tp && x.st.tp[x.me] && x.P.tpN === x.st.tp[x.me].n)) break;
      await sleep(200);
    }
    await sleep(400);
    console.log(`level ${i + 1}: ${order[i]} (${lvFile.name})`);
    const t0 = Date.now();
    for (const [r] of Object.entries(pages)) await pages[r].screenshot({ path: `${SHOTS}/L${i}-start-${r}.png` });
    await pages.blind.keyboard.press("Space");
    await sleep(500);
    await pages.blind.screenshot({ path: `${SHOTS}/L${i}-blind-clap.png` });
    await checkSenses(order[i]);
    let k = 0;
    for (const s of lvFile.walkthrough) {
      await step(s);
      if (++k === Math.floor(lvFile.walkthrough.length / 2)) for (const r of ROLES) await pages[r].screenshot({ path: `${SHOTS}/L${i}-mid-${r}.png` });
    }
    // wait for the level to clear
    let cleared = false;
    for (let w = 0; w < 60; w++) {
      const y = await st("mute");
      if (y.st.phase !== "play" || y.st.levelI !== i || y.st.over) { cleared = true; break; }
      await sleep(200);
    }
    if (!cleared) fail(`${order[i]}: walkthrough done but the level didn't clear`);
    await pages.deaf.screenshot({ path: `${SHOTS}/L${i}-done-deaf.png` });
    console.log(`  cleared in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await sleep(6800);                       // the level-clear pause
  }
  await sleep(1000);
  await pages.mute.screenshot({ path: `${SHOTS}/99-end.png` });
  console.log(errors.length ? "page errors:\n  " + errors.slice(0, 20).join("\n  ") : "no page errors");
  console.log(problems.length ? `${problems.length} problems` : "ALL GOOD");
  await browser.close();
  process.exit(problems.length || errors.length ? 1 : 0);
})();
