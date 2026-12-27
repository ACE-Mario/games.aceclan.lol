// Watch-link spectators can make the moves a game opens to watchers (Game Kit @move(watchers=True)).
// Ink Brawl: the leader just watches, 4 bots play, a ?watch=1 spectator presses Cheer in the first duel and the
// server must count it (before Dec 27 both room.js and server.py turned every spectator move away).
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/watch_cheer_browsers.js
const { chromium } = require("playwright");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASE = (process.env.ACE_BASE || "http://localhost:5050") + "/party/inkbrawl/";
(async () => {
  const b = await chromium.launch();
  const A = await (await b.newContext()).newPage();
  await A.goto(BASE); await A.waitForSelector("#createBtn"); await A.fill("#playerName", "Lead"); await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  const code = await A.textContent("#roomCode");
  await sleep(800);
  await A.locator("button.seat", { hasText: "Just watch" }).first().evaluate(x => x.click());
  for (let i = 0; i < 4; i++) { await A.locator("#addBot").evaluate(x => x.click()); await sleep(300); }
  await A.locator("#startGame").evaluate(x => x.click());
  const W = await (await b.newContext()).newPage();
  await W.goto(BASE + "?room=" + code + "&watch=1");
  // skip draw / name phases with the leader's Skip until a duel is on
  for (let i = 0; i < 40; i++) {
    const ph = await W.evaluate(() => AceRoom.__state() && AceRoom.__state().phase);
    if (ph === "vote") break;
    await A.locator("#adminSkip").evaluate(x => x.click()).catch(() => {}); await sleep(700);
  }
  await W.waitForSelector(".ib-side button");
  await W.locator(".ib-side").nth(1).locator("button").evaluate(x => x.click());
  await sleep(800);
  const st = await W.evaluate(() => ({ spectating: AceRoom.__state().spectating, myCheer: AceRoom.__state().myCheer, cheers: AceRoom.__state().cheers }));
  const toast = await W.locator("body").innerText();
  console.log(JSON.stringify(st), /only watching/.test(toast) ? "TOAST: only watching" : "no toast");
  console.log(st.myCheer === "b" ? "PASS" : "FAIL");
  await b.close();
  process.exit(st.myCheer === "b" ? 0 : 1);
})();
