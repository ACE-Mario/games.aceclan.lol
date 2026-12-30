// ACE Crown Quest browser test (Dec 29 deep pass): Ann and Bo play a quick game (3 gems, fast gems, the next player
// picks the Crown question) with two bots, through real pages. Ann answers with the keyboard, Bo with clicks.
// Checks: the locked-in hold before each reveal, the play-along "guessed along" row, the keyboard keys, the rival's
// category picker (when a person is the picker), and the awards + ACE brains board after the game. No page errors.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/crown_browsers.js [--base http://localhost:5050] [--shots /tmp/crown-shots]
const { chromium } = require("playwright");
const fs = require("fs");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", process.env.ACE_BASE || "http://localhost:5050") + "/cards-and-boards/crown/";
const SHOTS = arg("shots", "/tmp/crown-shots");
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });
const problems = [];
const check = (ok, m) => { console.log(ok ? "  ok  " : "  FAIL", m); if (!ok) problems.push(m); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (n, url) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); localStorage.setItem("ace-3d-crown", "0"); }, n);
    const p = await ctx.newPage();
    p.setDefaultTimeout(60000);
    p.on("pageerror", e => errors.push(`${n}: ${e.message}`));
    if (url) await p.goto(url);
    return p;
  };
  const A = await open("Ann", BASE);
  await A.waitForSelector("#createBtn");
  await A.fill("#playerName", "Ann");
  for (const [k, v] of [["gems", "3"], ["gemrule", "any"], ["crown", "table"], ["time", "20"]]) {
    await A.selectOption(`#startView select[data-opt="${k}"]`, v);
  }
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  const code = await A.textContent("#roomCode");
  console.log("room", code);
  const B = await open("Bo", BASE + "?room=" + code);
  await sleep(1500);
  await A.locator("#cqBrains").isVisible().then(v => console.log("  (brains board in lobby before any game: " + v + ")"));
  await A.click("#fillBots");
  await sleep(500);
  await A.click("#startGame");
  await A.waitForSelector("#rollBtn:not([hidden])");
  const st = p => p.evaluate(() => AceRoom.__state());
  const opts = (await st(A)).options;
  check(opts.gemrule === "any" && opts.crown === "table" && opts.gems === "3", "options reached the server: " + JSON.stringify(opts));

  const seen = { lockedHold: 0, reveal: 0, lockins: 0, keyRoll: 0, keyAnswer: 0, rival: 0, rivalPicked: 0, spoiler: 0 };
  const shot = {};
  const snap = async (p, name) => { if (!shot[name]) { shot[name] = 1; await p.screenshot({ path: `${SHOTS}/${name}.png` }); } };

  // One game, Ann and Bo playing their own turns, until it ends or the test's time is up. Returns the final state.
  // A 3-gem fast game is usually 3-4 minutes, but dice and wrong answers can drag one out (and GitHub's runners are
  // slower than a PC), so the whole test gets 12 minutes rather than each game a fixed slice.
  const testEnd = Date.now() + 12 * 60 * 1000;
  async function playGame() {
    const end = testEnd;
    let lastQ = "";
    while (Date.now() < end) {
      const s = await st(A);
      if (s.over) return s;
      const turnName = s.seats[s.turn]?.name;
      const page = turnName === "Ann" ? A : turnName === "Bo" ? B : null;
      const other = page === A ? B : A;
      if (s.phase === "rivalpick") {
        const picker = s.seats[s.picker]?.name;
        seen.rival++;
        const pp = picker === "Ann" ? A : picker === "Bo" ? B : null;
        if (pp) {
          await pp.waitForSelector(".cq-cat:not([disabled])", { timeout: 5000 }).catch(() => {});
          await snap(pp, "04-rival-picks");
          check(await pp.locator(".cq-cat-rec").count() === 6, "the picker sees the crowned player's record under all six categories");
          await pp.keyboard.press("2");                // second category, with the keyboard
          await sleep(800);
          const after = await st(A);
          check(after.phase !== "rivalpick" && after.question && after.question.final && after.question.cat === "ent",
                "the picker's choice became the Crown question (Entertainment)");
          seen.rivalPicked++;
        }
        await sleep(600);
        continue;
      }
      if (!page) { await sleep(400); continue; }      // a bot's go
      if (s.phase === "roll") {
        if (page === A) { await A.waitForSelector("#rollBtn:not([disabled])", { timeout: 5000 }).catch(() => {}); await A.keyboard.press("r"); seen.keyRoll++; }
        else await B.click("#rollBtn").catch(() => {});
        await sleep(1600);
        continue;
      }
      if (s.phase === "move") {
        await page.waitForSelector(".cq-sq.mine", { timeout: 5000 }).catch(() => {});
        await page.locator(".cq-sq.mine").first().dispatchEvent("click").catch(() => {});
        await sleep(1500);
        continue;
      }
      if (s.phase === "pick") {
        await page.waitForSelector(".cq-cat:not([disabled])", { timeout: 5000 }).catch(() => {});
        await page.keyboard.press("1");
        await sleep(800);
        continue;
      }
      if (s.phase === "question" && s.question && s.question.q !== lastQ) {
        lastQ = s.question.q;
        await page.waitForSelector(".cq-ans:not([disabled])", { timeout: 8000 }).catch(() => {});
        // the other person guesses along first, so the row shows someone locked in
        await other.locator(".cq-ans:not([disabled])").first().click({ timeout: 3000 }).catch(() => {});
        await sleep(400);
        if (await page.locator(".cq-lockin.in").count()) seen.lockins++;
        await snap(page, "01-question-with-guessed-along");
        const logBefore = (await st(A)).log.length;
        if (page === A) { await A.keyboard.press(String(1 + Math.floor(Math.random() * 4))); seen.keyAnswer++; }
        else await B.locator(".cq-ans:not([disabled])").nth(Math.floor(Math.random() * 4)).click();
        await sleep(350);
        const lockedNow = await page.locator(".cq-ans.locking").count() && !(await page.locator(".cq-ans.right").count());
        if (lockedNow) {
          seen.lockedHold++;
          // nothing may give the answer away during the hold: no new log line (toast) yet
          if ((await st(A)).log.length !== logBefore) seen.spoiler++;
          await snap(page, "02-locked-in-hold");
        }
        await page.waitForSelector(".cq-ans.right", { timeout: 4000 }).then(() => seen.reveal++).catch(() => {});
        await snap(page, "03-reveal");
        await sleep(3800);
        continue;
      }
      await sleep(400);
    }
    return st(A);
  }

  let s, games = 0;
  do {
    if (games) {                                       // play again, hoping a person gets to pick a Crown category
      await A.click(".fx-banner").catch(() => {});
      await A.click("#startGame");
      await A.waitForFunction(() => { const s = AceRoom.__state(); return s.started && !s.over; });
    }
    s = await playGame();
    games++;
    console.log(`  game ${games}: ${s.result || "(still going)"}`);
  } while (s.over && !seen.rivalPicked && games < 3 && testEnd - Date.now() > 6 * 60 * 1000);   // another game only if there's time
  console.log("  seen", JSON.stringify(seen));
  check(s.over, "the game finished: " + (s.result || "(still going)"));
  check(seen.lockedHold > 0 && seen.lockedHold >= seen.reveal - 1, `the locked-in hold showed before reveals (${seen.lockedHold} of ${seen.reveal})`);
  check(!seen.spoiler, "no log line (toast) gave the answer away during the hold");
  check(seen.reveal > 0, "reveals showed the right answer");
  check(seen.lockins > 0, "the guessed-along row lit up for the other person's guess");
  check(seen.keyRoll > 0 && seen.keyAnswer > 0, "R rolls and number keys answer");
  if (!seen.rivalPicked) console.log("  (no person was the Crown-category picker in " + games + " games; crown_rules.py covers it)");
  if (s.over) {
    await A.click(".fx-banner").catch(() => {});
    await A.waitForSelector("#cqAwards:not([hidden])", { timeout: 8000 }).catch(() => {});
    check(await A.locator("#cqAwards li").count() > 0, "awards after the game");
    await A.waitForSelector("#cqBrains:not([hidden])", { timeout: 8000 }).catch(() => {});
    const brains = await A.locator("#cqBrains").innerText().catch(() => "");
    check(/Ann/.test(brains) && /Bo/.test(brains) && !/Bot/.test(brains), "ACE brains board lists Ann and Bo, no bots");
    await sleep(600);
    await A.screenshot({ path: `${SHOTS}/05-after-game.png` });
    await A.locator(".cq-dock").screenshot({ path: `${SHOTS}/06-dock-awards-brains.png` }).catch(() => {});
  }
  check(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await browser.close();
  console.log(problems.length ? `${problems.length} problem(s)` : "Crown Quest browser test passed.");
  process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
