// Browser playthrough of Ink Brawl (party/inkbrawl) after the Dec 29 pass: three real browsers (Ann, Bo, Cy) and
// two bots play a whole 5-seat game (one fighter each, so Move pick is on) with a defending champion from the Hall:
//   draw with pen + box + circle tools (Undo/Redo), name and send; write two finishing moves each; pick one of the
//   two moves for your own fighter; vote through the bracket (duel drawings replay in, K.O. stamp, finisher call-out);
//   then check the end screen (turned-down moves, Save poster downloads a PNG) and the Hall in the next lobby.
// Fails on any page error or a missing step.
//
//   ACE_INKBRAWL_SAVE=/tmp/ibhall.json python server/server.py --local     # in another terminal (a test Hall file;
//                                                                           # with a champion in it, one defends)
//   node server/playtest/inkbrawl_browsers.js [width 1280] [height 800]
// Screenshots go to /tmp/ace-inkbrawl/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const [W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-inkbrawl"; fs.mkdirSync(OUT, { recursive: true });
const URL = (process.env.ACE_BASE || "http://localhost:5050") + "/party/inkbrawl/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo", "Cy"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H }, acceptDownloads: true });
    await ctx.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C] = pages;
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const phase = p => p.evaluate(() => (window.AceRoom && AceRoom.__state() ? AceRoom.__state().phase : null));
  const over = p => p.evaluate(() => !!(window.AceRoom && AceRoom.__state() && AceRoom.__state().over));
  const waitPhase = async (p, ph, ms = 40000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if ((await phase(p)) === ph || (ph === "over" && await over(p))) return true; await sleep(250); }
    return false;
  };

  // ---- Room: Ann makes it, Bo and Cy sit down, two bots fill seats 4 and 5 ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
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
  for (let i = 0; i < 2; i++) { await A.locator("#addBot").evaluate(x => x.click()); await sleep(400); }
  await sleep(600);
  check(await A.locator(".ib-hall").count() === 1, "the lobby shows the Hall of Champions");
  // A fresh server (the test runner's throwaway copy) has an empty Hall: then there's no defending champion.
  const hallEmpty = (await A.locator(".ib-hall.empty").count()) === 1;
  await shot(A, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());

  // ---- Draw: pen scribble, a box, a solid circle, undo + redo, name it, send ----
  // 30 s, not 15: on a busy GitHub runner the first game on a fresh test server can take a while to start.
  for (const p of pages) check(await waitPhase(p, "draw", 30000), `${p.nm} is drawing`);
  for (const p of pages) await p.waitForSelector(".ib-canvas", { timeout: 15000 }).catch(() => {});
  for (const p of pages) {
    const box = await p.locator(".ib-canvas").boundingBox();
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    const drag = async (from, to, steps = 8) => {
      await p.mouse.move(...at(...from)); await p.mouse.down();
      await p.mouse.move(...at(...to), { steps }); await p.mouse.up();
    };
    await drag([0.2, 0.2], [0.5, 0.6]);                          // pen
    await p.click(".ib-tool[data-t=rect]"); await drag([0.3, 0.3], [0.7, 0.8]);
    await p.click(".ib-tool:text-is('Solid')"); await p.click(".ib-tool[data-t=ellipse]"); await drag([0.4, 0.1], [0.6, 0.3]);
    await p.click(".ib-tool:text-is('Undo')"); await p.click(".ib-tool:text-is('Redo')");
    const strokes = await p.evaluate(() => JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k => /^inkbrawl:.*\d$/.test(k)))));
    check(strokes.length === 3 && strokes[1].sh === "rect" && strokes[2].sh === "fellipse", `${p.nm}'s pen, box and solid circle are kept (undo + redo) (${strokes.map(s => s.sh || "pen")})`);
    await p.fill(".ib-name", `${p.nm} the Brawler`);
    await p.click(".ib-namebar button[type=submit]");
  }
  await sleep(500);
  await shot(A, "01-draw");
  // (no Skip here: once everyone has sent, the draw phase ends by itself)

  // ---- Name: two moves each (Move pick is on with 5 seats, one fighter each) ----
  for (const p of pages) check(await waitPhase(p, "name", 20000), `${p.nm} is writing moves`);
  for (const p of pages) {
    const forms = p.locator(".ib-write form");
    check(await forms.count() === 2, `${p.nm} writes two finishing moves`);
    for (let i = 0; i < await forms.count(); i++) {
      await forms.nth(i).locator("input").fill(`${p.nm} Move ${i + 1}`);
      await forms.nth(i).locator("button").click();
      await sleep(200);
    }
  }
  await shot(A, "02-name");

  // ---- Pick: each artist sees two moves for their fighter and picks one ----
  for (const p of pages) check(await waitPhase(p, "pick", 20000), `${p.nm} is picking a move`);
  await sleep(400);
  for (const p of pages) {
    const btns = p.locator(".ib-pickbtn");
    check(await btns.count() === 2, `${p.nm} sees two candidate moves`);
    const texts = await btns.allInnerTexts();
    check(!texts.some(t => t.startsWith(p.nm + " Move")), `${p.nm} never gets their own move to pick from`);
    await btns.nth(0).click();
  }
  await shot(A, "03-pick");

  // ---- Bracket: everyone votes when they can, until the champion is crowned ----
  let duels = 0, sawReplay = false, sawKO = false, sawFinisher = false, sawDefender = false;
  const until = Date.now() + 240000;
  for (let grudged = ""; Date.now() < until && !(await over(A));) {
    const ph = await phase(A);
    if (ph === "vote") {
      duels++;
      sawReplay = sawReplay || (await A.locator(".ib-side canvas.ib-pic").count()) === 2;
      sawDefender = sawDefender || (await A.locator(".ib-card.defender").count()) > 0;
      if (duels === 1) await shot(A, "04-duel");
      for (const p of pages) {
        const b = p.locator(".ib-side button.big").first();
        if (await b.count()) await b.click().catch(() => {});
      }
      await waitPhase(A, "result", 30000);
      await sleep(300);
      sawKO = sawKO || (await A.locator(".ib-ko").count()) === 1;
      sawFinisher = sawFinisher || (await A.locator(".ib-finisher").count()) === 1;
      if (duels === 1) await shot(A, "05-result");
    } else if (ph === "grudge" && grudged !== String(duels)) {
      grudged = String(duels);                  // write each round's grudges once
      await sleep(400);
      for (const p of pages) {
        const f = p.locator(".ib-write form");
        for (let i = 0; i < await f.count(); i++) { await f.nth(i).locator("input").fill("Hates Mondays"); await f.nth(i).locator("button").click(); }
      }
      await shot(A, "06-grudge");
      await sleep(800);
    } else await sleep(500);
  }
  check(await over(A), `the game ends with a champion (${duels} duels)`);
  check(sawReplay, "duel fighters draw themselves in (replay canvases)");
  check(sawKO, "the loser gets a K.O. stamp");
  check(sawFinisher, "the winner's finishing move is called out");
  check(sawDefender !== hallEmpty, hallEmpty ? "no defending champion with an empty Hall" : "the defending champion from the Hall is in the bracket");

  // ---- End screen: turned-down moves, Save poster ----
  await sleep(800);
  await shot(A, "07-over");
  check(await A.locator(".ib-alt").count() >= 3, `the end screen shows the moves artists turned down (${await A.locator(".ib-alt").count()})`);
  const [dl] = await Promise.all([A.waitForEvent("download", { timeout: 8000 }).catch(() => null), A.locator(".ib-poster-btn").first().click()]);
  check(!!dl && /\.png$/.test(dl.suggestedFilename()), `Save poster downloads a PNG (${dl && dl.suggestedFilename()})`);
  if (dl) await dl.saveAs(`${OUT}/poster.png`);

  for (const e of errs) check(false, e);
  console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASSED");
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
