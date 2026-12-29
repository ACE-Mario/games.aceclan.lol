// Browser playthrough of ACE Relay (party/relay): three real browsers (Ann, Bo, Cy) play a whole game the way people
// would: write prompts, draw with the mouse, reload mid-drawing (the drawing must come back), guess, then step
// through the playback (click pace), heart and react, and check the end screen, the album and the saved GIF.
// Fails on any page error, a missing step, a blank drawing or a leak (someone seeing a drawing before the playback).
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/relay_browsers.js [mode]     # mode = classic (default) | secret | animation | copycat
// Screenshots go to /tmp/ace-relay/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const MODE = process.argv[2] || "classic";
const OUT = (process.env.SHOTDIR || "/tmp/ace-relay") + "/" + MODE; fs.mkdirSync(OUT, { recursive: true });
// ACE_BASE (set by tools/test/run.py) points at a throwaway test server; otherwise the usual local one.
const URL = (process.env.ACE_BASE || "http://localhost:5050") + "/party/relay/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  // Copycat and Flipbook need a 4th player: with 3 the chain is write, draw, guess (no copy / no 2nd frame).
  const NAMES = ["Ann", "Bo", "Cy", ...(["copycat", "animation"].includes(MODE) ? ["Di"] : [])];
  for (const n of NAMES) {
    // VW / VH: window size (e.g. VW=390 VH=844 for a phone)
    const ctx = await browser.newContext({ viewport: { width: +(process.env.VW || 1280), height: +(process.env.VH || 800) }, acceptDownloads: true });
    await ctx.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C] = pages, others = pages.slice(1);
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const view = p => p.evaluate(() => document.body.dataset.view || "");
  const waitView = (p, id, ms = 30000) => p.waitForFunction(v => document.body.dataset.view === v, id, { timeout: ms }).then(() => true, () => false);
  // How many non-white pixels the drawing paper has (a blank paper = 0).
  const inked = p => p.evaluate(() => {
    const c = document.getElementById("pad"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) n++;
    return n;
  });
  // Scribble on the paper with the mouse: a zig-zag in a different place per player.
  const scribble = async (p, off = 0) => {
    const box = await (await p.$("#pad")).boundingBox();
    await p.mouse.move(box.x + 80 + off, box.y + 80);
    await p.mouse.down();
    for (let i = 1; i < 14; i++) await p.mouse.move(box.x + 80 + off + i * 25, box.y + 80 + (i % 2 ? 120 : 0), { steps: 4 });
    await p.mouse.up();
  };

  // ---- Room: Ann makes it (click pace + the mode), Bo and Cy join by link ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.selectOption("#startView select[data-opt=pace]", "click");
  if (await A.$("#startView select[data-opt=mode]")) await A.selectOption("#startView select[data-opt=mode]", MODE);
  else check(MODE === "classic", "the start screen has a Mode choice");
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  for (const p of others) {
    await p.goto(`${URL}?room=${code}`);
    await p.waitForSelector("#roomCode");
    await sleep(600);
    const seat = await p.$("#seatBtns button:text-is('Take a seat')");
    if (seat) await seat.evaluate(b => b.click());
  }
  await sleep(800);
  await shot(A, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());

  // ---- Step 1: write a prompt ----
  for (const p of pages) check(await waitView(p, "writeView", 15000), `${p.nm} is asked to write a prompt`);
  for (const p of pages) await p.fill("#writeInput", `${p.nm}'s cat eating spaghetti`);
  await sleep(400);
  await C.reload();
  check(await waitView(C, "writeView", 15000), "Cy is back at writing after a reload");
  await sleep(800);
  check(await C.inputValue("#writeInput") === "Cy's cat eating spaghetti", "Cy's typed prompt came back after the reload");
  for (const p of pages) await p.click("#writeForm button[type=submit]");

  // ---- Every step after: draw (or guess), until the playback ----
  let step = 1, drewAfterReload = false;
  for (;;) {
    await sleep(900);
    const v = await Promise.all(pages.map(view));
    if (v.every(x => x === "showView")) break;
    if (step > 7) { check(false, `game reached the playback (views ${v})`); break; }
    const kind = await A.evaluate(() => (document.querySelector("#taskCard") || {}).className || "");
    await shot(A, `0${step}-step`);
    if (/draw|copy|frame/.test(kind)) {
      if (/frame/.test(kind)) {   // Flipbook: the frame before is there, faint
        const onion = await A.evaluate(() => { const o = document.getElementById("onion"); return !o.hidden && getComputedStyle(o).opacity; });
        check(onion && +onion < 0.5, `Flipbook: Ann sees the frame before as a faint onion skin (${onion})`);
      }
      if (/copy/.test(kind)) {   // Copycat: the drawing is shown for a moment, then wiped
        check(await inked(A) > 0, "Copycat: Ann sees the drawing to copy at first");
        await A.waitForFunction(() => !document.querySelector("#taskCard.peeking"), null, { timeout: 15000 }).catch(() => {});
        await sleep(400);
        check(await inked(A) === 0, "Copycat: the drawing is wiped after the peek");
      }
      for (const [i, p] of pages.entries()) await scribble(p, i * 60);
      if (MODE === "secret") {
        const hidden = await A.evaluate(() => getComputedStyle(document.getElementById("pad")).opacity);
        check(+hidden < 0.1, `Secret ink: Ann can't see her own lines (opacity ${hidden})`);
      }
      if (!drewAfterReload) {                                    // Bo reloads mid-drawing: it must come back
        drewAfterReload = true;
        await sleep(500);
        await B.reload();
        await waitView(B, "workView", 15000);
        await sleep(1500);
        check(await inked(B) > 0, "Bo's half-done drawing came back after a reload");
      }
      for (const p of pages) await p.evaluate(() => document.getElementById("drawDone").click());
    } else if (/guess/.test(kind)) {
      await sleep(1800);                                         // the drawing to guess is redrawn first
      check(await inked(A) > 0, `step ${step + 1}: Ann has a drawing to guess`);
      for (const p of pages) await p.fill("#guessInput", `${p.nm} thinks it's a cat`);
      for (const p of pages) await p.click("#guessForm button[type=submit]");
    } else {
      check(false, `step ${step + 1}: unexpected task card "${kind}" (views ${v})`);
      break;
    }
    step++;
  }

  // ---- Playback: hearts, a reaction, Next until the end ----
  await sleep(800);
  await shot(B, "10-playback");
  const reactBtn = await B.$("#reactBar button");
  check(!!reactBtn, "the playback has reaction buttons");
  if (reactBtn) {
    await reactBtn.click();
    check(await A.waitForSelector(".react-float", { timeout: 4000 }).then(() => true, () => false), "Bo's reaction floats up on Ann's screen");
  }
  let presses = 0;
  while ((await view(A)) === "showView" && presses < 40) {
    const hb = await B.$("#heartBtn:not([hidden])");
    if (hb && presses % 2 === 0) await hb.click();
    await A.evaluate(() => { const b = document.getElementById("nextBtn"); if (b && !b.hidden) b.click(); });
    presses++;
    await sleep(MODE === "animation" ? 900 : 500);
    if (presses === 4) await shot(A, "11-playback");
    if (await A.$("#showView.ending") && !(await A.$("#showView.ending[data-shot]"))) {   // first chain's ending
      await A.evaluate(() => document.getElementById("showView").dataset.shot = "1");
      await sleep(1200);
      await shot(A, "12-ending");
    }
  }
  check(await waitView(A, "doneView", 10000), "the game ends with the results");
  await sleep(1200);
  await A.mouse.click(+(process.env.VW || 1280) / 2, +(process.env.VH || 800) / 2);   // close the "You win" card
  await sleep(1500);
  await shot(A, "20-done");
  const albumSteps = await A.$$eval("#albumRow li.al-step", li => li.length);
  check(albumSteps >= 3, `the album shows the first chain (${albumSteps} steps)`);
  const dl = A.waitForEvent("download", { timeout: 20000 }).catch(() => null);
  await A.click("#gifBtn").catch(() => check(false, "there's a Save GIF button"));
  const file = await dl;
  if (file) {
    const path = `${OUT}/chain.gif`;
    await file.saveAs(path);
    const head = fs.readFileSync(path).subarray(0, 6).toString();
    check(head === "GIF89a" && fs.statSync(path).size > 2000, `Save GIF makes a GIF (${fs.statSync(path).size} bytes)`);
  } else check(false, "Save GIF downloads a file");

  for (const e of errs) check(false, e);
  await browser.close();
  console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
  process.exit(fails.length ? 1 : 0);
})();
