// ACE Senseless machine rounds: three real browsers (blind, deaf, mute) on a local games server play a shift.
// The blind page clicks the real controls on its screen; the answers come from what the deaf page shows and the
// manual the mute page has (the same chain people use). Also checks: a mute hand signal shows on the deaf screen
// only, the deaf page never makes sound, the blind page never has colours, and nothing throws.
//
//   node server/playtest/senseless_machine_browsers.js [--base http://localhost:5050] [--rounds 3] [--shots /tmp/sl]
const { chromium } = require("playwright");
const fs = require("fs");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", process.env.ACE_BASE || "http://localhost:5050") + "/party/senseless/";
const SHOTS = arg("shots", "/tmp/senseless-machine");
const ROUNDS = +arg("rounds", 3);
const ROLES = ["blind", "deaf", "mute"];
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });
const problems = [];
const fail = m => { problems.push(m); console.log("  PROBLEM:", m); };

// the manual's rules, as the mute would apply them (kept in step with server/games/senseless.py by the bot test)
function solveFuses(c) {
  const n = c.length, k = x => c.filter(y => y === x).length;
  if (n === 3) { if (!k("red")) return 1; if (c[2] === "white") return 2; if (k("blue") > 1) return c.lastIndexOf("blue"); return 0; }
  if (n === 4) { if (k("pink") === 1) return c.indexOf("pink"); if (c[0] === "black") return 1; if (!k("green")) return 3; return 2; }
  if (n === 5) { if (k("red") > 1) return c.indexOf("red"); if (c[4] === "blue") return 3; if (!k("white") && !k("black")) return 0; return 1; }
  if (!k("pink")) return 2; if (k("white") === 1) return 3; if (c[0] === c[5]) return 4; return 5;
}
function solveValve(col, n) {
  const v = col === "red" ? n - 1 : col === "blue" ? Math.ceil(n / 2) : col === "pink" ? 9 - n : n >= 5 ? n - 4 : n;
  return Math.max(1, Math.min(8, v));
}

(async () => {
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required"] });
  const pages = {}, errors = [];
  const names = { blind: "Ann", deaf: "Bo", mute: "Cy" };
  for (const r of ROLES) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(n => {
      localStorage.setItem("ace-name", n);
    }, names[r]);
    const p = await ctx.newPage();
    p.on("pageerror", e => errors.push(`${r}: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon/.test(m.text())) errors.push(`${r} console: ${m.text().slice(0, 200)}`); });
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
  await sleep(800);
  for (const r of ROLES) { await pages[r].click(`.sl-pick[data-role=${r}]`); await sleep(300); }
  await L.screenshot({ path: `${SHOTS}/00-lobby.png` });
  await L.click("#startGame");
  for (const r of ROLES) await pages[r].waitForSelector(".mx-go", { timeout: 20000 });
  await pages.deaf.screenshot({ path: `${SHOTS}/01-gate-deaf.png` });
  for (const r of ROLES) await pages[r].click(".mx-go");
  await sleep(1500);
  const st = r => pages[r].evaluate(() => JSON.parse(JSON.stringify(window.__senseless.st)));

  // senses
  const deafAudio = await pages.deaf.evaluate(() => window.__senseless.hasAudio);
  const blindAudio = await pages.blind.evaluate(() => window.__senseless.hasAudio);
  if (deafAudio) fail("the deaf page made machine sounds");
  if (!blindAudio) fail("the blind page has no machine sounds");

  for (let round = 1; round <= ROUNDS; round++) {
    await pages.blind.waitForFunction(() => window.__senseless.st.phase === "play", null, { timeout: 30000 });
    await sleep(1200);
    const [b, d, m] = [await st("blind"), await st("deaf"), await st("mute")];
    console.log(`round ${round}: ${b.modules.map(x => x.type).join(", ")}`);
    for (const x of b.modules) for (const k of ["cols", "colour", "number", "keys", "seq", "zones", "nums", "sockets", "cables", "serial"]) if (k in x) fail(`blind got ${x.type}.${k}`);
    if (b.manual) fail("blind got the manual");
    if (d.manual) fail("deaf got the manual");
    if (m.modules) fail("mute got the machine");
    for (const x of d.modules) if (x.notes || x.pattern || x.hum || x.morse) fail(`deaf got ${x.type} sound`);
    const fills = await pages.blind.evaluate(() => [...document.querySelectorAll(".mx-glass")].map(e => e.style.fill));
    if (fills.some(f => f && !/109, 112, 119|6d7077/.test(f))) fail("blind page shows fuse colours: " + fills.join(","));
    // colourblind letters: one per fuse on the deaf screen, none on the blind screen
    const fuses = d.modules.filter(x => x.type === "fuses").reduce((a, x) => a + x.cols.length, 0);
    const deafTags = await pages.deaf.evaluate(() => [...document.querySelectorAll(".mx-fuse .mx-cb")].filter(t => t.textContent).length);
    const blindTags = await pages.blind.evaluate(() => [...document.querySelectorAll(".mx-cb")].filter(t => t.textContent).length);
    if (deafTags !== fuses) fail(`deaf screen has ${deafTags} fuse letters for ${fuses} fuses`);
    if (blindTags) fail(`blind screen shows ${blindTags} colour letters`);
    await Promise.all(ROLES.map(r => pages[r].screenshot({ path: `${SHOTS}/r${round}-${r}.png` })));

    if (round === 1) {        // a hand signal from the mute reaches the deaf screen
      await pages.mute.click('.mx-sig[data-g="num:3"]');
      await sleep(600);
      const onDeaf = await pages.deaf.evaluate(() => document.querySelector(".mx-gcard.new .mx-gnum")?.textContent);
      if (onDeaf !== "3") fail("the mute's '3' didn't show on the deaf screen: " + onDeaf);
      const onBlind = await pages.blind.evaluate(() => !!document.querySelector(".mx-gcard"));
      if (onBlind) fail("a hand signal showed on the blind screen");
      await pages.deaf.screenshot({ path: `${SHOTS}/r1-deaf-signal.png` });
    }

    const click = async (mid, sel) => {
      const loc = pages.blind.locator(`.mx-bay[data-m="${mid}"] ${sel}`).first();
      await loc.click({ force: true });
      await sleep(260);
    };
    for (const bm of b.modules) {
      const seen = d.modules.find(x => x.id === bm.id), heard = (m.sounds || []).find(x => x.id === bm.id);
      if (bm.type === "fuses") {
        const i = solveFuses(seen.cols);
        await click(bm.id, `.mx-fuse[data-i="${i}"]`);          // hand on it
        await click(bm.id, `.mx-fuse[data-i="${i}"]`);          // pull
      } else if (bm.type === "valve") {
        const n = solveValve(seen.colour, seen.number);
        for (let k = 0; k < n; k++) await click(bm.id, `[data-a="turn"][data-i="1"]`);
        await click(bm.id, `[data-a="lock"]`);
      } else if (bm.type === "chimes") {
        const page = m.manual.chimes.pages.find(p => p.notes.join() === heard.notes.join());
        for (const sym of page.symbols) await click(bm.id, `.mx-key[data-i="${seen.keys.indexOf(sym)}"]`);
      } else if (bm.type === "lamp") {
        const want = [seen.seq.includes("red"), seen.seq[0] === seen.seq[2], seen.seq.filter(c => c === "blue").length === 1];
        for (let k = 0; k < 3; k++) if (want[k]) await click(bm.id, `.mx-switch[data-i="${k}"]`);
        await click(bm.id, `[data-a="send"]`);
      } else if (bm.type === "gauges") {
        const z = seen.zones, n = seen.nums, reds = [0, 1, 2].filter(i => z[i] === "red"), greens = [0, 1, 2].filter(i => z[i] === "green");
        const i = reds.length === 1 ? reds[0] : greens.length >= 2 ? greens.reduce((a, b) => n[b] > n[a] ? b : a)
          : [0, 1, 2].reduce((a, b) => n[b] < n[a] ? b : a);
        await click(bm.id, `[data-a="vent"][data-i="${i}"]`);
      } else if (bm.type === "levers") {
        const n = seen.nums, odd = n.reduce((a, b) => a + b, 0) % 2 === 1;
        let order = [0, 1, 2, 3].sort((a, b) => odd ? n[b] - n[a] : n[a] - n[b]);
        if (n.includes(7)) { const s7 = n.indexOf(7); order = [s7, ...order.filter(x => x !== s7)]; }
        for (const i of order) await click(bm.id, `.mx-lever[data-i="${i}"]`);
      } else if (bm.type === "plugs") {
        const table = Object.fromEntries(m.manual.plugs.pages[0].table);
        for (let j = 0; j < 3; j++) {
          const i = seen.cables.indexOf(table[seen.sockets[j]]);
          await click(bm.id, `.mx-plug[data-i="${i}"]`);
          await click(bm.id, `.mx-socket[data-j="${j}"]`);
        }
      } else if (bm.type === "whistle") {
        for (let k = 0; k < bm.hum; k++) await click(bm.id, `[data-a="turn"][data-i="1"]`);
        await click(bm.id, `[data-a="set"]`);
      } else if (bm.type === "keypad") {
        const ser = seen.serial, code = [Math.min(...ser), Math.max(...ser), ser.filter(x => x % 2).length || 9];
        for (const dgt of code) await click(bm.id, `.mx-pad9[data-i="${seen.keys.indexOf(dgt)}"]`);
      } else if (bm.type === "telegraph") {
        const row = m.manual.telegraph.pages[0].table.find(t => t[1] === heard.morse);
        await click(bm.id, `[data-a="press"][data-i="${row[2] - 1}"]`);
      } else if (bm.type === "rattle") {
        const row = m.manual.rattle.pages[0].table.find(t => t[2] === heard.pattern);
        for (let k = 0; k < row[1]; k++) await click(bm.id, `[data-a="buzz"]`);
        await sleep(3200);
      }
    }
    await sleep(800);
    const after = await st("blind");
    if (!["clear", "brief", "won"].includes(after.phase)) fail(`round ${round} not defused: phase ${after.phase}, strikes ${after.strikes}, solved ${after.solvedCount}/${after.moduleCount}`);
    if (after.strikes) fail(`round ${round}: ${after.strikes} mistakes`);
    await pages.deaf.screenshot({ path: `${SHOTS}/r${round}-clear.png` });
  }
  for (const e of errors) fail(e);
  await browser.close();
  console.log(problems.length ? `${problems.length} problems` : "PASS");
  process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
