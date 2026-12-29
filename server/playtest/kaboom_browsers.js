// Browser test for ACE Kaboom: two real browsers (Ann, Bo) and two bots play whole games for real. When the bomb
// is theirs, the browser reads the letters off the bomb and types a word from kaboom/words.txt.gz with the real
// keyboard (sometimes a wrong one first, sometimes nothing, so they blow up too). Checks that games finish, the
// end screen has the standings and "How it went", the Hall of Fame card opens with feats, and nothing errors.
//
//   python server/server.py --local            # in another terminal (or let tools/test/run.py start one)
//   node server/playtest/kaboom_browsers.js [games 2] [width 1280] [height 760]
// Screenshots go to /tmp/ace-kaboom/ (SHOTDIR=... to change). Uses stuck letters + clan words on the second game.
const { chromium } = require("playwright");
const fs = require("fs");
const zlib = require("zlib");
const path = require("path");
const [GAMES = "2", W = "1280", H = "760"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-kaboom"; fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.ACE_BASE || "http://localhost:5050";
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Everyday words (the ones ending in * in the list), the same pool the bots use.
const WORDS = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "../../party/kaboom/words.txt.gz"))).toString("utf8")
  .split("\n").filter(w => w.endsWith("*")).map(w => w.slice(0, -1));
const used = new Set();
const wordFor = p => WORDS.find(w => w.includes(p) && w !== p && w.length >= 3 && !used.has(w));

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); window.confirm = () => true; window.alert = () => {}; }, n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B] = pages;
  await A.goto(`${BASE}/party/kaboom/`);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.fill("#playerName", "Ann").catch(() => {});
  for (const [k, v] of [["lives", "2"], ["fuse", "short"]]) await A.selectOption(`#startView [data-opt="${k}"]`, v).catch(() => {});
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  await B.goto(`${BASE}/party/kaboom/?room=${code}`);
  await B.waitForSelector("#roomCode"); await sleep(600);
  await B.evaluate(() => { const b = document.querySelector("#seatBtns button:not([disabled])"); if (b) b.click(); });
  await sleep(600);
  await A.evaluate(() => { const b = document.getElementById("fillBots"); if (b && !b.hidden) b.click(); }); await sleep(500);
  await A.screenshot({ path: `${OUT}/00-lobby.png` });

  let finished = 0;
  for (let g = 0; g < +GAMES; g++) {
    if (g === 1) {     // second game: stuck letters + clan words, set from the leader's options
      // the leader's options live in a drawer: set them the way the page reads them (startGame sends hostOptions())
      for (const [k, v] of [["stick", "stick"], ["dict", "clan"]]) {
        const ok = await A.evaluate(([k, v]) => { const el = document.querySelector(`#hostOpts [data-opt="${k}"]`); if (!el) return false; el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); return true; }, [k, v]);
        if (!ok) errs.add("no leader option " + k);
      }
      await sleep(400);
    }
    await A.evaluate(() => document.getElementById("startGame").click());
    await A.waitForFunction(() => document.getElementById("results").hidden, null, { timeout: 10000 }).catch(() => errs.add(`game ${g + 1}: didn't start`));
    const t0 = Date.now(); let shots = 0, sawStuck = false, sawBoom = false;
    while (Date.now() - t0 < 240000) {
      const over = await A.evaluate(() => !document.getElementById("results").hidden);
      if (over) break;
      for (const p of pages) {
        const mine = await p.evaluate(() => document.getElementById("entryWho").classList.contains("mine"));
        if (!mine) continue;
        const prompt = (await p.textContent("#prompt")).trim().toLowerCase();
        const roll = Math.random();
        if (roll < 0.15) continue;                          // freeze: let it blow
        if (roll < 0.3) { await p.keyboard.type(prompt + "qzx"); await p.keyboard.press("Enter"); await sleep(300); }
        const w = wordFor(prompt);
        if (!w) continue;
        used.add(w);
        for (let i = 0; i < 8 && (await p.evaluate(() => document.getElementById("entry").textContent.length)) > 0; i++) await p.keyboard.press("Backspace");
        await p.keyboard.type(w, { delay: 25 });
        await p.keyboard.press("Enter");
      }
      if (await A.evaluate(() => document.querySelector("#centerNote.stuck:not([hidden])") !== null)) sawStuck = true;
      if (await A.evaluate(() => document.querySelector("#blast.go") !== null)) {
        if (!sawBoom || Math.random() < .2) await A.screenshot({ path: `${OUT}/g${g}-boom-${shots++}.png` });
        sawBoom = true;
      }
      await sleep(250);
    }
    const ok = await A.evaluate(() => !document.getElementById("results").hidden);
    finished += ok;
    console.log(`game ${g + 1}: ${ok ? "finished" : "DID NOT FINISH"} in ${Math.round((Date.now() - t0) / 1000)} s` + (g === 1 ? `, stuck letters seen: ${sawStuck}` : ""));
    if (!ok) continue;
    const res = await A.evaluate(() => ({ rows: document.querySelectorAll("#results tbody tr").length, story: !!document.querySelector("#results .kb-story") }));
    if (res.rows !== 4) errs.add(`game ${g + 1}: ${res.rows} rows in the standings (want 4)`);
    if (!res.story) errs.add(`game ${g + 1}: no "How it went"`);
    await A.evaluate(() => { const d = document.querySelector("#results .kb-story"); if (d) d.open = true; });
    await sleep(3000);         // let the blast and any record ribbon settle
    await A.mouse.click(640, 380); await sleep(400);     // close the "You win" card (Tap to close)
    await A.screenshot({ path: `${OUT}/g${g}-end.png` });
    await B.screenshot({ path: `${OUT}/g${g}-end-Bo.png` });
    // the Hall of Fame card
    const hof = await A.$(".sb-btn:not([hidden])");
    if (!hof) errs.add(`game ${g + 1}: no Hall of Fame button at the end`);
    else {
      await hof.click(); await sleep(400);
      const feats = await A.evaluate(() => document.querySelectorAll(".sb-feats li").length);
      if (!feats) errs.add(`game ${g + 1}: Hall of Fame has no feats`);
      await A.screenshot({ path: `${OUT}/g${g}-hall.png` });
      await A.keyboard.press("Escape");
    }
    await sleep(500);          // the next loop presses "Play again" (the same Start button)
  }
  await browser.close();
  if (finished < +GAMES) errs.add(`${finished}/${GAMES} games finished`);
  if (errs.size) { console.log("PROBLEMS:\n  " + [...errs].join("\n  ")); process.exit(1); }
  console.log(`OK: ${finished} games, no page errors. Screenshots in ${OUT}`);
})().catch(e => { console.error(e); process.exit(1); });
