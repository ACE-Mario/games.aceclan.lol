// ACE Casino browser test (pr set): the Dec 29 deep pass, in real pages against a local games server.
//   Roulette: chips down, Undo one, save the layout to a slot, Clear, put the saved layout back in one tap,
//             Undo takes the whole layout back, the slot survives a reload.
//   Baccarat: the Undo button and saved slots are there too (shared round.js).
//   Blackjack: sit, bet, Deal; Coach on lights one "book" button on your turn; keys work (S stands).
//   Hold'em:  sit with a bot, Odds on shows your hand and a win chance on your turn.
//   No page errors anywhere.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/casino_browsers.js [--base http://localhost:5050] [--shots /tmp/casino-shots]
const { chromium } = require("playwright");
const fs = require("fs");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = arg("base", process.env.ACE_BASE || "http://localhost:5050");
const BASE = ROOT + "/cards-and-boards/casino/";
const SHOTS = arg("shots", "/tmp/casino-shots");
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });
const problems = [];
const check = (ok, m) => { console.log(ok ? "  ok  " : "  FAIL", m); if (!ok) problems.push(m); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  // Each player its own browser profile with a fixed id, so the throwaway server gives them a wallet.
  const RUN = Date.now().toString(36);              // fresh ids each run, so a reused server has no old seats
  const open = async (name, pid) => {
    pid = (pid + RUN).slice(0, 40);
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(([n, id]) => { localStorage.setItem("ace-name", n); localStorage.setItem("ace-player", id); }, [name, pid]);
    const p = await ctx.newPage();
    p.setDefaultTimeout(30000);
    p.on("pageerror", e => errors.push(`${name}: ${e.message}`));
    return p;
  };
  const myBets = p => p.$eval(".mybets b", e => e.textContent);
  const enabled = (p, sel) => p.$eval(sel, e => !e.disabled);

  // ---- Roulette: undo + saved layouts ----
  console.log("roulette");
  const R = await open("Rita", "casinotestrita01");
  await R.goto(BASE + "?t=casino-roulette-1");
  await R.waitForSelector('.rack .chip[data-v="5"]');
  await R.waitForFunction(() => /place your bets/i.test(document.querySelector(".status").textContent), null, { timeout: 40000 });
  await R.click('.rack .chip[data-v="5"]');
  const spot = async n => R.click(`[data-n="${n}"]`);
  await spot(17); await spot(17); await spot(5);
  await R.waitForFunction(() => document.querySelector(".mybets b").textContent === "$15");
  check(true, "three $5 chips down ($15)");
  await R.click('[data-a="undo"]');
  await R.waitForFunction(() => document.querySelector(".mybets b").textContent === "$10");
  check(true, "Undo took one chip back ($10)");
  await R.click('.slot[data-slot="0"]');
  await R.waitForFunction(() => document.querySelector('.slot[data-slot="0"]').classList.contains("saved"));
  check((await R.textContent('.slot[data-slot="0"]')) === "$10", "slot 1 saved, shows $10");
  await R.click('[data-a="clear"]');
  await R.waitForFunction(() => document.querySelector(".mybets b").textContent === "$0");
  await R.click('.slot[data-slot="0"]');
  await R.waitForFunction(() => document.querySelector(".mybets b").textContent === "$10");
  check(true, "saved layout put back down in one tap");
  await R.click('[data-a="undo"]');
  await R.waitForFunction(() => document.querySelector(".mybets b").textContent === "$0");
  check(true, "one Undo took the whole layout back");
  await R.screenshot({ path: SHOTS + "/roulette.png" });
  await R.reload();
  await R.waitForSelector(".slot.saved");
  check((await R.textContent('.slot[data-slot="0"]')) === "$10", "saved slot kept after a reload");
  await R.keyboard.press("Control+z");          // nothing down: harmless
  await R.close();

  // ---- Baccarat: same dock ----
  console.log("baccarat");
  const B = await open("Bea", "casinotestbea0001");
  await B.goto(BASE + "?t=casino-baccarat-1");
  await B.waitForSelector('.bc-spot[data-k="banker"]');
  check(!!(await B.$('[data-a="undo"]')) && (await B.$$(".slot")).length === 3, "Undo + three saved slots on baccarat");
  await B.waitForFunction(() => /place your bets/i.test(document.querySelector(".status").textContent), null, { timeout: 40000 });
  await B.click('.bc-spot[data-k="banker"]');
  await B.waitForFunction(() => document.querySelector(".mybets b").textContent !== "$0");
  check(await enabled(B, '[data-a="undo"]'), "Undo lit once a chip is down");
  await B.screenshot({ path: SHOTS + "/baccarat.png" });
  await B.close();

  // ---- Blackjack: coach + keys ----
  console.log("blackjack");
  const J = await open("Jo", "casinotestjo00001");
  await J.addInitScript(() => localStorage.setItem("casino-bj-coach", "1"));
  await J.goto(BASE + "?t=casino-blackjack-1");
  await J.waitForSelector('.bj-seat[data-i="2"] .sit');
  await J.click('.bj-seat[data-i="2"] .sit');
  await J.waitForSelector('.bj-seat.mine');
  await J.click('.rack .chip[data-v="25"]');
  await J.waitForFunction(() => !document.querySelector('[data-a="deal"]').disabled);
  check(await J.$eval(".coach-btn", e => e.classList.contains("on")), "Coach switch remembered as on");
  let sawBook = false, played = 0;
  for (let round = 0; round < 6 && played < 3; round++) {
    await J.keyboard.press(" ");                     // Space = Deal
    // wait for my turn, insurance, or the hand being over (a blackjack either side)
    await J.waitForFunction(() => !document.querySelector(".play-ui").hidden || !document.querySelector(".ins-ui").hidden
      || /coming up/.test(document.querySelector(".status").textContent), null, { timeout: 40000 });
    if (!(await J.$eval(".ins-ui", e => e.hidden))) {
      check((await J.$$('.ins-ui .book')).length === 1 && await J.$eval('[data-a="noinsure"]', e => e.classList.contains("book")), "Coach says no insurance");
      await J.keyboard.press("n");
      await J.waitForFunction(() => document.querySelector(".ins-ui").hidden);
      await sleep(400);
    }
    if (!(await J.$eval(".play-ui", e => e.hidden))) {
      const books = await J.$$eval(".play-ui .book", es => es.map(e => e.dataset.a));
      check(books.length === 1, `one book move lit on my turn (${books.join(",")})`);
      sawBook = sawBook || books.length === 1;
      if (round === 0) await J.screenshot({ path: SHOTS + "/blackjack-coach.png" });
      await J.keyboard.press("s");                   // S = stand, whatever the book says
      played++;
    }
    await J.waitForFunction(() => /coming up|bets/i.test(document.querySelector(".status").textContent), null, { timeout: 40000 });
    await J.waitForFunction(() => /bets/i.test(document.querySelector(".status").textContent), null, { timeout: 40000 });
    if (await J.$eval('[data-a="rebet"]', e => !e.disabled && !e.closest("[hidden]"))) await J.keyboard.press("b");
    await J.waitForFunction(() => !document.querySelector('[data-a="deal"]').disabled, null, { timeout: 20000 }).catch(() => {});
  }
  check(sawBook, "the coach lit a move at least once");
  check(played > 0 && /By the book \d+ of \d+/.test(await J.textContent(".coach-score")), "coach keeps score: " + await J.textContent(".coach-score"));
  await J.close();

  // ---- Hold'em: odds ----
  console.log("hold'em");
  const H = await open("Hal", "casinotesthal0001");
  await H.addInitScript(() => localStorage.setItem("casino-holdem-odds", "1"));
  await H.goto(BASE + "?t=casino-holdem-1");
  await H.waitForSelector(".pk-seat .sit", { timeout: 20000 }).catch(() => {});
  const sitBtn = await H.$(".pk-seat .sit:not([hidden])");
  if (sitBtn) {
    await sitBtn.click();
    const buy = await H.waitForSelector(".modal button[type=submit], .modal .btn.green", { timeout: 8000 }).catch(() => null);
    if (buy) await buy.click();
    await H.waitForSelector('[data-a="add_bot"]:not([hidden])', { timeout: 15000 });
    await H.click('[data-a="add_bot"]');
    await H.waitForFunction(() => !document.querySelector(".odds-line").hidden, null, { timeout: 45000 });
    const line = await H.textContent(".odds-line");
    check(/% to win against \d/.test(line), "odds line: " + line);
    await H.screenshot({ path: SHOTS + "/holdem-odds.png" });
  } else check(false, "found a hold'em seat to sit in");
  await H.close();

  check(!errors.length, "no page errors" + (errors.length ? ": " + errors.slice(0, 4).join(" | ") : ""));
  await browser.close();
  if (problems.length) { console.log(`${problems.length} problem(s)`); process.exit(1); }
  console.log("casino browsers: all good");
})().catch(e => { console.error(e); process.exit(1); });
