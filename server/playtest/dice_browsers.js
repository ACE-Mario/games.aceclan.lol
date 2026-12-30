// ACE Dice in a real browser (Dec 29): turn the Coach on, follow it for a whole game against a perfect bot, and check
// the page shows the advice (glowing holds / starred box / coach line) and the end-of-game review.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/dice_browsers.js [shots folder]
const { chromium } = require("playwright");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASE = (process.env.ACE_BASE || "http://localhost:5050") + "/cards-and-boards/dice/";
const SHOTS = process.argv[2] || "";
(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const errors = [];
  A.on("pageerror", e => errors.push(String(e)));
  await A.goto(BASE); await A.waitForSelector("#createBtn"); await A.fill("#playerName", "Mario"); await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  await sleep(600);
  await A.locator("#addBot").evaluate(x => x.click()); await sleep(400);
  await A.locator("#startGame").evaluate(x => x.click());
  await A.waitForSelector("#coachBtn:not([hidden])");
  await A.click("#coachBtn");
  await A.waitForFunction(() => AceRoom.__state().coachOn === true);
  const st = () => A.evaluate(() => AceRoom.__state());
  let shot = 0, sawGlow = false, sawStar = false, sawLine = "";
  for (let step = 0; step < 400; step++) {
    const s = await st();
    if (s.over) break;
    if (s.turn !== s.mySeat) { await sleep(300); continue; }
    if (!s.dice || !s.dice.length) { await A.click("#rollBtn"); await sleep(1300); continue; }
    await sleep(150);
    const c = (await st()).coach;
    if (!c || !c.best) { await sleep(300); continue; }
    sawLine = sawLine || await A.textContent("#coach");
    if (c.best.kind === "hold") {
      sawGlow = sawGlow || await A.locator(".ad-slot.coach-keep").count() > 0;
      if (SHOTS && shot === 0 && c.best.keep.length) { await A.screenshot({ path: SHOTS + "/dice-coach-hold.png" }); shot++; }
      // tap dice until the holds match the coach, then roll
      for (let i = 0; i < 5; i++) {
        const now = await A.locator(".ad-slot").nth(i).evaluate(x => x.classList.contains("held"));
        if (now !== c.held[i]) { await A.locator(".ad-slot").nth(i).click(); await sleep(80); }
      }
      await A.waitForSelector("#rollBtn:not([disabled])", { timeout: 4000 }).catch(() => {});
      if (!(await A.locator("#rollBtn").isEnabled())) {
        const dbg = await A.evaluate(() => ({ s: AceRoom.__state().held, page: [...document.querySelectorAll(".ad-slot")].map(x => x.className), btn: document.getElementById("rollBtn").textContent }));
        console.log("roll button off:", JSON.stringify({ c, dbg }), errors); break;
      }
      await A.click("#rollBtn"); await sleep(1300);
    } else {
      sawStar = sawStar || await A.locator(".ad-pick.coach-best").count() > 0;
      if (SHOTS && shot === 1) { await A.screenshot({ path: SHOTS + "/dice-coach-box.png" }); shot++; }
      await A.locator(".ad-pick.coach-best").click(); await sleep(700);
    }
  }
  await A.waitForSelector("#review:not([hidden])", { timeout: 20000 });
  await sleep(1500);
  await A.getByText("Tap to close").click().catch(() => {});        // the Game over card
  await sleep(600);
  if (SHOTS) { await A.locator("#review").scrollIntoViewIfNeeded(); await A.screenshot({ path: SHOTS + "/dice-review.png" }); }
  const rev = await A.textContent("#review");
  const fin = await st();
  const mine = fin.review.find(r => r.seat === fin.mySeat);           // my seat (the bot may sit first)
  console.log("coach line:", sawLine.trim());
  console.log("glow:", sawGlow, "star:", sawStar, "my review:", JSON.stringify(mine));
  console.log("review text:", rev.slice(0, 200));
  console.log("page errors:", errors.length ? errors : "none");
  const ok = sawGlow && sawStar && mine && mine.loss < 0.05 && mine.acc === 100 && !errors.length;
  console.log(ok ? "PASS" : "FAIL");
  await b.close();
  process.exit(ok ? 0 : 1);
})();
