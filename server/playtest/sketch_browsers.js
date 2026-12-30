// Browser playthrough of Sketch & Guess (party/sketch): three real browsers (Ann, Bo on a computer, Cy on a phone)
// play a whole one-round game the way people would and check the Dec 29 additions as they go:
//   - the word picks show letters + difficulty, and the drawer picks one
//   - drawing with the mouse reaches the others; Undo then Redo puts the same line back for everyone
//   - the drawer's hint button turns a letter face up for the guessers
//   - a guesser types without clicking the box first (type-anywhere), a near miss tells the drawer
//   - the reveal card lists who got it with a time and points
//   - at the end: awards, the gallery, and "Save all as one picture" downloads a PNG
// Fails on any page error or a missing step.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/sketch_browsers.js
// Screenshots go to /tmp/ace-sketch/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.env.SHOTDIR || "/tmp/ace-sketch"; fs.mkdirSync(OUT, { recursive: true });
const URL = (process.env.ACE_BASE || "http://localhost:5050") + "/party/sketch/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const [n, vw] of [["Ann", { width: 1280, height: 800 }], ["Bo", { width: 1280, height: 800 }], ["Cy", { width: 390, height: 844 }]]) {
    const ctx = await browser.newContext({ viewport: vw, acceptDownloads: true, hasTouch: n === "Cy" });
    await ctx.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A] = pages;
  const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  // How much ink is on a page's paper: dark-ish pixels on a coarse grid (the paper is white).
  const ink = p => p.evaluate(() => {
    const c = document.getElementById("pad"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4 * 37) if (d[i] < 200) n++;
    return n;
  });

  // ---- Room: Ann makes it, Bo and Cy sit down, 1 round ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.evaluate(() => {                                   // 1 round, so the game ends after three drawings
    const sel = document.querySelector('#startView [data-opt="rounds"]');
    if (sel) { sel.value = "1"; sel.dispatchEvent(new Event("change", { bubbles: true })); }
  });
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  for (const p of pages.slice(1)) {
    await p.goto(`${URL}?room=${code}`);
    await p.waitForSelector("#roomCode");
    await sleep(600);
    const seat = await p.$("#seatBtns button:text-is('Take a seat')");
    if (seat) await seat.evaluate(b => b.click());
  }
  await sleep(800);
  await A.evaluate(() => document.getElementById("startGame").click());

  let turns = 0;
  for (let turn = 0; turn < 3; turn++) {
    // ---- Whoever has the word cards picks the hardest one ----
    let D = null;
    for (let t = 0; t < 40 && !D; t++) {
      for (const p of pages) if (await p.$(".pick")) { D = p; break; }
      if (!D) await sleep(300);
    }
    if (!D) { check(false, `turn ${turn + 1}: someone gets word cards`); break; }
    const metas = await D.$$eval(".pick .meta", els => els.map(e => e.textContent));
    check(metas.length === 3 && metas.every(m => /letters/.test(m)), `${D.nm}'s picks show letters + difficulty (${metas.join(" | ")})`);
    if (turn === 0) await shot(D, "01-picks");
    await (await D.$$(".pick")).slice(-1)[0].click();
    await D.waitForSelector("#tools:not([hidden])", { timeout: 5000 });
    const others = pages.filter(p => p !== D);
    const word = await D.evaluate(() => document.getElementById("skWord").getAttribute("aria-label"));

    // ---- Draw a wavy line, undo it, redo it: everyone ends with the same picture ----
    const box = await (await D.$("#pad")).boundingBox();
    await D.mouse.move(box.x + 40, box.y + 60); await D.mouse.down();
    for (let i = 0; i < 40; i++) await D.mouse.move(box.x + 40 + i * 9, box.y + 120 + Math.sin(i / 3) * 50);
    await D.mouse.up();
    await sleep(700);
    const drawn = await ink(others[0]);
    check(drawn > 0, `${D.nm}'s line reaches ${others[0].nm}`);
    await D.keyboard.press("Control+z"); await sleep(500);
    check(await ink(others[0]) === 0, "Undo clears it for the others");
    await D.keyboard.press("Control+y"); await sleep(700);
    const back = await ink(others[0]);
    check(Math.abs(back - drawn) <= Math.max(3, drawn * .12),   // drawn live it's laid down in pieces, so edges differ a hair
          `Redo puts the same line back (${drawn} -> ${back})`);

    // ---- The hint button turns a letter face up for the guessers ----
    const before = await others[0].evaluate(() => document.querySelectorAll("#skWord .tile:not(.blank):not(.gap):not(.punct)").length);
    const hintOn = await D.evaluate(() => !document.getElementById("hintBtn").disabled);
    if (hintOn) {
      await D.click("#hintBtn"); await sleep(700);
      const after = await others[0].evaluate(() => document.querySelectorAll("#skWord .tile:not(.blank):not(.gap):not(.punct)").length);
      check(after === before + 1, `the hint shows one more letter (${before} -> ${after})`);
    } else console.log("     (word too short for a hint)");
    if (turn === 0) { await shot(D, "02-drawing"); await shot(others[0], "02-guessing"); await shot(others[1], "02-guessing"); }

    // ---- Guessers: a near miss (the drawer hears), then the word, typed without clicking the box ----
    const secret = await D.evaluate(() => [...document.querySelectorAll("#skWord .tile")].map(t => t.classList.contains("gap") ? " " : t.textContent).join(""));
    const G = others.find(p => p.nm !== "Cy") || others[0];
    if (secret.replace(/[^a-z]/gi, "").length > 4) {
      const miss = secret.slice(0, -1);                     // one letter short
      await G.click("body", { position: { x: 5, y: 300 } }).catch(() => {});
      await G.keyboard.type(miss); await G.keyboard.press("Enter"); await sleep(600);
      const told = await D.evaluate(() => [...document.querySelectorAll("#chat li")].some(li => /is really close/.test(li.textContent)));
      check(told, `the drawer hears ${G.nm} is close ("${miss}")`);
    }
    await G.evaluate(() => document.activeElement && document.activeElement.blur());
    await G.keyboard.type(secret.toLowerCase()); await G.keyboard.press("Enter");
    const P = others.find(p => p !== G);
    await P.fill("#guess", secret); await P.press("#guess", "Enter");
    await sleep(1500);

    // ---- Reveal card: names with times and points ----
    const rows = await A.$$eval(".got-list li", els => els.map(e => e.innerText.replace(/\s+/g, " ")));
    check(rows.length === 2 && rows.every(r => /\d+\.\ds .*\+\d+/.test(r)), `reveal card lists both with time + points (${rows.join(" / ")}) [${word}]`);
    if (turn === 0) for (const p of pages) await shot(p, "03-reveal");
    turns++;
    await sleep(6500);                                        // REVEAL_SECONDS, then the next drawer's pick
  }

  // ---- End: awards, gallery, poster ----
  await A.waitForSelector("#skAwards:not([hidden])", { timeout: 15000 }).catch(() => {});
  const aw = await A.$$eval("#skAwards .aw small", els => els.map(e => e.textContent));
  check(aw.length >= 3, `awards shown (${aw.join(", ")})`);
  await A.waitForSelector(".gal-item", { timeout: 10000 }).catch(() => {});
  check((await A.$$(".gal-item")).length === turns, `gallery has ${turns} drawings`);
  const [dl] = await Promise.all([A.waitForEvent("download", { timeout: 10000 }).catch(() => null), A.click(".gal-all").catch(() => {})]);
  check(dl && /\.png$/.test(dl.suggestedFilename()), "Save all as one picture downloads a PNG");
  if (dl) await dl.saveAs(`${OUT}/poster.png`);
  for (const p of pages) await shot(p, "04-end");
  await A.evaluate(() => document.getElementById("skAwards").scrollIntoView());
  await shot(A, "05-awards");

  check(!errs.size, `no page errors${errs.size ? ": " + [...errs].join(" | ") : ""}`);
  await browser.close();
  console.log(fails.length ? `\n${fails.length} failed` : "\nall ok");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
