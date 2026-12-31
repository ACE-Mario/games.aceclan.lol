// Browser playthrough of ACE Forgery (party/forgery): three real browsers (Ann, Bo, Cy) + one bot play a whole
// 3-round game the way people would, and check the Dec 29 extras on the way:
//   pen, eraser and paint bucket on the easel, Undo/Redo, the plaque box (an artist putting the title on it is
//   refused), hanging the picture, the gallery with plaques, voting, the unmasking (who voted for who, whose drawing
//   was peeked at), the full-size view (Watch it drawn, Save picture), the forger naming the title, and the end
//   awards. Fails on any page error, a missing step or a blank drawing.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/forgery_browsers.js [width 1280] [height 800]
// Screenshots go to /tmp/ace-forgery/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const [W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-forgery"; fs.mkdirSync(OUT, { recursive: true });
const URL = (process.env.ACE_BASE || "http://localhost:5050") + "/party/forgery/";   // the test runner sets ACE_BASE
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo", "Cy"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H }, acceptDownloads: true });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); localStorage.setItem("ace-forgery-voice", "off"); }, n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C] = pages;
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const has = (p, sel, ms = 40000) => p.waitForSelector(sel, { timeout: ms }).then(() => true, () => false);
  const phase = p => p.evaluate(() => {
    const b = document.querySelector("#kitBoard");
    if (!b) return "";
    for (const c of ["fg-album", "fg-draw", "fg-vote", "fg-guess", "fg-reveal"]) if (b.querySelector("." + c)) return c;
    return "";
  });

  // ---- Room: Ann makes it (3 rounds, 60 s), Bo and Cy sit down, one bot fills the 4th seat ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.selectOption("#startView [data-opt=rounds]", "3");
  await A.selectOption("#startView [data-opt=clock]", "60");
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  for (const p of [B, C]) {
    await p.goto(`${URL}?room=${code}`);
    await p.waitForSelector("#roomCode");
    await sleep(600);
    const seat = await p.$("#seatBtns button:text-is('Take a seat')");
    if (seat) await seat.evaluate(b => b.click());
  }
  await sleep(800);
  const fb = await A.$("#fillBots"); if (fb) await fb.evaluate(b => b.click());
  await sleep(600);
  await shot(A, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());

  // Draw on a page's easel with the mouse: a box with the pen, a scribble with the eraser, a bucket fill inside.
  async function draw(p, colourIdx) {
    const cv = await p.$(".fg-canvas");
    await cv.evaluate(c => c.scrollIntoView({ block: "center" }));
    const b = await cv.boundingBox();
    const at = (x, y) => [b.x + b.width * x, b.y + b.height * y];
    await p.click(".fg-tool >> nth=0");                               // pen
    await p.click(`.fg-swatch >> nth=${colourIdx}`);
    await p.mouse.move(...at(.3, .3)); await p.mouse.down();
    for (const [x, y] of [[.7, .3], [.7, .7], [.3, .7], [.3, .3]]) await p.mouse.move(...at(x, y), { steps: 6 });
    await p.mouse.up();
    await p.keyboard.press("e");                                       // eraser by key
    await p.mouse.move(...at(.68, .5)); await p.mouse.down(); await p.mouse.move(...at(.72, .55), { steps: 4 }); await p.mouse.up();
    await p.click(".fg-tool >> nth=2");                               // bucket
    await p.click(`.fg-swatch >> nth=${(colourIdx + 3) % 10}`);
    await p.mouse.click(...at(.5, .5));
  }
  const easelStrokes = p => p.evaluate(() => {                        // count non-white pixels: a blank sheet = 0
    const c = document.querySelector(".fg-canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 400) if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 240) n++;
    return n;
  });

  let sawAwards = false, sawPeek = false, sawVoters = false, refused = false;
  for (let round = 1; round <= 3; round++) {
    for (const p of pages) check(await has(p, "#kitBoard .fg-draw", 45000), `round ${round}: ${p.nm} is at the easel`);
    await sleep(500);
    for (const [i, p] of pages.entries()) {
      await draw(p, i + 2);
      // Round 1: wait past halfway (60 s clock) so the forger's peek happens before the pictures are hung.
      if (round === 1 && i === 0) await sleep(31000);
      const before = await easelStrokes(p);
      check(before > 50, `round ${round}: ${p.nm}'s drawing shows on the easel (pen, eraser, bucket)`);
      await p.click(".fg-easel button:text-is('Undo')");
      await p.click(".fg-easel button:text-is('Redo')");
      check(Math.abs((await easelStrokes(p)) - before) < 5, `round ${round}: ${p.nm} Undo then Redo gives the same picture`);
      // The plaque: an artist trying the title first (refused), then an ordinary one.
      const title = await p.evaluate(() => { const r = document.querySelector(".fg-role:not(.forger) b"); return r ? r.textContent : null; });
      if (title && round === 1 && !refused) {
        await p.fill(".fg-plaque-input", "A lovely " + title);
        await p.press(".fg-plaque-input", "Enter");
        await sleep(900);
        const note = await p.textContent(".fg-plaque-note");
        check(!note.includes(title), `${p.nm}'s plaque with the title on it was refused`);
        refused = true;
      }
      await p.fill(".fg-plaque-input", `${p.nm}'s study no. ${round}`);
      await p.press(".fg-plaque-input", "Enter");
      await sleep(700);
      check((await p.textContent(".fg-plaque-note")).includes(`${p.nm}'s study`), `round ${round}: ${p.nm}'s plaque is hung`);
      if (round === 1) await shot(p, "01-draw");
      await p.click(".fg-actions button:text-is('Hang it')");
    }
    // The vote: everyone suspects the next player along and stars the one after.
    for (const p of pages) check(await has(p, "#kitBoard .fg-vote", 70000), `round ${round}: ${p.nm} sees the gallery`);
    await sleep(400);
    const frames = await A.$$eval(".fg-vote .fg-frame", fs => fs.map(f => ({ seat: +f.dataset.seat, plaque: (f.querySelector(".fg-plaque") || {}).textContent || "" })));
    check(frames.length === 4, `round ${round}: 4 pictures on the wall`);
    check(frames.filter(f => /study no\./.test(f.plaque)).length >= 3, `round ${round}: the plaques hang under the pictures`);
    if (round === 1) await shot(A, "02-vote");
    // (Clicked by script: other players' votes redraw the page, which can detach a handle mid-click.)
    for (const p of pages) {
      await p.evaluate(() => {
        const picks = document.querySelectorAll(".fg-vote .fg-frame .fg-picks");
        picks[0].querySelector(".accuse").click();
        picks[picks.length - 1].querySelector(".star").click();
        [...document.querySelectorAll(".fg-actions button")].find(b => b.textContent === "Lock in").click();
      });
    }
    // The unmasking + the forger's guess (the bot or one of us).
    for (const p of pages) check(await has(p, "#kitBoard .fg-guess", 60000), `round ${round}: ${p.nm} sees the unmasking`);
    await sleep(400);
    if (await A.$(".fg-voters")) sawVoters = true;
    if (await A.$(".fg-peeked")) sawPeek = true;
    if (round === 1) {
      await shot(A, "03-unmask");
      // Full-size view: Watch it drawn + Save picture, then close it.
      await A.click(".fg-unmasked .fg-paper >> nth=0");
      check(await has(A, ".fg-zoom canvas", 3000), "a tapped picture opens full size");
      await A.click(".fg-zoom button:text-is('Watch it drawn')");
      // Look straight away (was 1.5 s): on a slow runner a short replay could already be over, or the unmasking
      // could move on and close the full-size view, and then $eval threw instead of failing one check.
      await sleep(300);
      check(await A.$eval(".fg-zoom button:text-is('Watch it drawn')", b => b.disabled).catch(() => false), "Watch it drawn is replaying");
      await shot(A, "04-replay");
      const [dl] = await Promise.all([A.waitForEvent("download", { timeout: 5000 }).catch(() => null), A.click(".fg-zoom button:text-is('Save picture')")]);
      check(dl && /\.png$/.test(dl.suggestedFilename()), `Save picture downloads a PNG (${dl && dl.suggestedFilename()})`);
      check(await has(A, ".fg-zoom", 500), "the buttons don't close the full-size view");
      await A.mouse.click(5, 5);
      check(!(await A.$(".fg-zoom")), "tapping outside closes it");
    }
    for (const p of pages) {
      const choice = await p.$(".fg-guess .kit-choice");
      if (choice) await choice.click();
    }
    for (const p of pages) check(await has(p, "#kitBoard .fg-reveal, #kitBoard .fg-album", 40000), `round ${round}: ${p.nm} sees the title`);
  }
  for (const p of pages) check(await has(p, "#kitBoard .fg-album", 30000), `${p.nm} sees the whole show at the end`);
  await sleep(500);
  sawAwards = (await A.$$(".fg-award")).length > 0;
  await shot(A, "05-end");
  await A.evaluate(() => window.scrollTo(0, 0));
  check(sawVoters, "the unmasking shows who voted for who");
  check(sawPeek, "the unmasking shows whose drawing was peeked at");
  check(sawAwards, "the end screen shows awards");
  check((await A.$$(".fg-album .fg-room")).length === 3, "the album has all 3 rounds");

  for (const e of errs) check(false, e);
  console.log(fails.length ? `\n${fails.length} check(s) failed.` : "\nAll Forgery browser checks passed.");
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
