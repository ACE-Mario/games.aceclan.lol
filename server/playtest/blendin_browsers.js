// Browser playthrough of Blend In (party/blendin): two real browsers (Ann on a laptop, Bo on a phone) + 4 bots and a
// Watch-link spectator play a whole 5-round game in "The imposter knows" mode with twist rounds on. Each phase is
// played the way people would: type an answer (or tap a player on a point question), vote (or "Nobody"), and take
// the last-chance guess when caught. Checks:
//   - every screen draws (answer, vote, guess, result, end with awards) with no page errors
//   - told mode: the crew's question is NOT on the imposter's vote screen, IS on a crew member's, and the watcher
//     sees it too
//   - the "Nobody" button is on every vote screen while twists are on
// Fails on any page error or a missing screen.
//
//   python server/server.py --local            # in another terminal (or: python tools/test/run.py --only blendin-browsers)
//   node server/playtest/blendin_browsers.js
// Screenshots go to /tmp/ace-blendin/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.env.SHOTDIR || "/tmp/ace-blendin"; fs.mkdirSync(OUT, { recursive: true });
const URL = (process.env.ACE_BASE || "http://localhost:5050") + "/party/blendin/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set();
  const open = async (nm, viewport) => {
    const ctx = await browser.newContext({ viewport });
    await ctx.addInitScript(n => localStorage.setItem("ace-name", n), nm);
    const p = await ctx.newPage(); p.nm = nm;
    p.on("pageerror", e => errs.add(`${nm} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${nm} console: ${m.text().slice(0, 300)}`); });
    return p;
  };
  const A = await open("Ann", { width: 1280, height: 860 });
  const B = await open("Bo", { width: 390, height: 844 });
  const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png`, fullPage: true });
  const st = p => p.evaluate(() => { const s = window.AceRoom && AceRoom.__state(); return s ? { phase: s.phase, round: s.round, over: s.over, turn: s.turn, me: s.me, mySeat: s.mySeat, pub: s.pub } : {}; });

  // ---- Room: Ann picks the options and makes it, Bo joins, 2 bots: with 4 seats and 5 rounds (one a no-imposter twist) the role rotation makes Ann and Bo the imposter once each ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.selectOption("#startView select[data-opt=mode]", "told");
  await A.selectOption("#startView select[data-opt=twists]", "on");
  await A.selectOption("#startView select[data-opt=rounds]", "5");
  await A.selectOption("#startView select[data-opt=clock]", "30");
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  await B.goto(`${URL}?room=${code}`);
  await B.waitForSelector("#roomCode");
  await sleep(600);
  const seat = await B.$("#seatBtns button:text-is('Take a seat')");
  if (seat) await seat.evaluate(b => b.click());
  await sleep(600);
  for (let i = 0; i < 2; i++) { await A.locator("#addBot").evaluate(x => x.click()); await sleep(300); }
  await shot(A, "00-lobby");
  check(await A.locator("#kitBoard button", { hasText: "Hear how to play" }).count() > 0 ||
        await A.locator("button", { hasText: "Hear how to play" }).count() > 0, "the lobby has the How to play button");
  await A.evaluate(() => document.getElementById("startGame").click());
  const W = await open("Watcher", { width: 1100, height: 800 });
  await W.goto(`${URL}?room=${code}&watch=1`);

  // ---- Play until the game is over ----
  const seen = { answer: 0, vote: 0, guess: 0, result: 0, point: 0, impVote: 0, crewVote: 0, watchQ: 0, nobody: 0 };
  const done = new Set();                       // "<name>:<round>:<phase>" moments already played
  const t0 = Date.now();
  while (Date.now() - t0 < 240000) {
    const s = await st(A);
    if (s.over) break;
    for (const p of [A, B]) {
      const me = await st(p);
      const key = `${p.nm}:${me.round}:${me.phase}`;
      if (!me.phase || done.has(key)) continue;
      if (me.phase === "answer") {
        await p.waitForSelector("#kitBoard .bi-card", { timeout: 8000 }).catch(() => {});
        if (me.pub.kind === "point") {
          seen.point++;
          await p.locator("#kitBoard .bi-pick").first().click();
        } else {
          await p.fill("#kitBoard .kit-field input", "something");
          await p.click("#kitBoard .kit-field button[type=submit]");
        }
        seen.answer++;
        await shot(p, `r${me.round}-1-answer`);
        done.add(key);
      } else if (me.phase === "vote") {
        await p.waitForSelector("#kitBoard .bi-answers", { timeout: 8000 }).catch(() => {});
        const text = await p.locator("#kitBoard").innerText();
        const crewQ = me.me && me.me.question;
        if (me.me && me.me.imposter) {
          seen.impVote++;
          check(/You still don't know the question/i.test(text), `${p.nm} (imposter) is told to keep bluffing`);
        } else if (crewQ) {
          seen.crewVote++;
          check(text.includes(crewQ), `${p.nm} (crew) sees their question on the vote screen`);
        }
        if (await p.locator("#kitBoard .bi-nobody").count()) seen.nobody++;
        // Ann votes for the first other player; Bo tries "Nobody" once.
        if (p === B && me.round === 1) await p.locator("#kitBoard .bi-nobody").click();
        else await p.locator("#kitBoard .bi-answer:not(.bi-nobody):not([disabled])").first().click();
        await p.fill("#kitBoard .bi-talk input", `${p.nm} says hi`).catch(() => {});
        await p.click("#kitBoard .bi-talk button[type=submit]").catch(() => {});
        seen.vote++;
        await shot(p, `r${me.round}-2-vote`);
        done.add(key);
      } else if (me.phase === "guess") {
        if (me.turn === me.mySeat) {
          await p.locator("#kitBoard .bi-choice").first().click();
          seen.guess++;
        }
        await shot(p, `r${me.round}-3-guess`);
        done.add(key);
      } else if (me.phase === "result") {
        await p.waitForSelector("#kitBoard .bi-verdict", { timeout: 8000 }).catch(() => {});
        seen.result++;
        await sleep(1800);                                   // let the vote rows land
        await shot(p, `r${me.round}-4-result`);
        done.add(key);
      }
    }
    // The watcher: in told mode the crew's question shows on their vote screen.
    const ws = await W.evaluate(() => { const s = window.AceRoom && AceRoom.__state(); return s ? { phase: s.phase, round: s.round, q: s.watchQuestion } : {}; });
    if (ws.phase === "vote" && !done.has(`W:${ws.round}`)) {
      await sleep(400);
      const t = await W.locator("#kitBoard").innerText().catch(() => "");
      if (ws.q && t.includes(ws.q)) seen.watchQ++;
      await shot(W, `r${ws.round}-2-vote`);
      done.add(`W:${ws.round}`);
    }
    // Speed things up: the leader skips the result wait.
    if (s.phase === "result") await A.locator("#adminSkip").evaluate(x => x.click()).catch(() => {});
    await sleep(500);
  }
  const end = await st(A);
  check(!!end.over, "the game finished");
  await sleep(800);
  for (const p of [A, B]) await shot(p, "9-end");
  const endText = await A.locator("#kitBoard").innerText();
  check(/round 5/i.test(endText), "the end screen lists every round");
  check(await A.locator("#kitBoard .bi-awards li").count() > 0, "the end screen has awards");
  check(seen.answer >= 10 && seen.vote >= 10 && seen.result >= 10, `every player saw every phase (${JSON.stringify(seen)})`);
  check(seen.nobody === seen.vote, "the Nobody button is on every vote screen (twists on)");
  check(seen.impVote === 2, `Ann and Bo each saw the imposter's vote screen once (${seen.impVote})`);
  check(seen.watchQ >= 1, "the watcher sees the crew's question in told mode");
  console.log(`(point rounds answered: ${seen.point}, last-chance guesses: ${seen.guess}, imposter vote screens: ${seen.impVote})`);
  for (const e of errs) check(false, e);
  await browser.close();
  console.log(fails.length ? `\nFAIL (${fails.length})` : "\nPASS");
  process.exit(fails.length ? 1 : 0);
})();
