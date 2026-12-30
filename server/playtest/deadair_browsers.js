// Dead Air browser playthrough (Dec 29): one person + 3 bots play a whole show while a Watch-link listener answers
// along. Checks: no page errors on either page, every phase draws, the listener's answer is counted on the reveal,
// the Sign-Off track and the end-of-show log appear. Screenshots of each new screen go to $SHOTDIR/deadair/.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/deadair_browsers.js
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASE = (process.env.ACE_BASE || "http://localhost:5050") + "/party/deadair/";
const SHOTS = path.join(process.env.SHOTDIR || "/tmp/ace-shots", "deadair");
fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const page = async (opts, who) => {
    const p = await (await b.newContext(opts)).newPage();
    p.on("pageerror", e => errors.push(who + ": " + e.message));
    return p;
  };
  const A = await page({ viewport: { width: 1280, height: 900 } }, "player");
  await A.goto(BASE); await A.waitForSelector("#createBtn"); await A.fill("#playerName", "Ann"); await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  const code = await A.textContent("#roomCode");
  await sleep(800);
  // The room maker sits down on their own; take a seat only if this page shows one free.
  await A.locator("button.seat", { hasText: "Take a seat" }).first().evaluate(x => x.click(), null, { timeout: 2000 }).catch(() => {});
  for (let i = 0; i < 3; i++) { await A.locator("#addBot").evaluate(x => x.click()); await sleep(300); }
  await A.screenshot({ path: path.join(SHOTS, "0-lobby.png") });
  await A.locator("#startGame").evaluate(x => x.click());

  // The listener: a phone-sized Watch-link page.
  const W = await page({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, "listener");
  await W.goto(BASE + "?room=" + code + "&watch=1");

  const seen = new Set();
  let listened = 0, listenCounted = false, sawLog = false, sawTrack = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 6 * 60 * 1000) {
    const st = await A.evaluate(() => { const s = AceRoom.__state(); return s && { phase: s.phase, over: s.over, kind: s.pub && s.pub.static && s.pub.static.kind, qno: s.pub && s.pub.qno, rev: s.pub && s.pub.reveal }; });
    if (!st) { await sleep(300); continue; }
    const key = st.over ? "over" : st.phase + (st.phase === "static" ? "-" + st.kind : "");
    if (!seen.has(key)) {
      seen.add(key);
      await sleep(400);
      await A.screenshot({ path: path.join(SHOTS, `${seen.size}-${key}.png`), fullPage: true });
      await W.screenshot({ path: path.join(SHOTS, `${seen.size}-${key}-listener.png`), fullPage: true });
    }
    if (st.over) {
      sawLog = await A.locator(".da-log table").count() > 0;
      break;
    }
    if (st.phase === "reveal" && st.rev && st.rev.listeners && st.rev.listeners.n) listenCounted = true;
    if (st.phase === "final" || st.phase === "finalshow") sawTrack = sawTrack || await A.locator(".da-track").count() > 0;

    // The listener answers along whenever a question is up.
    const wb = W.locator(".da-answers button.da-answer:not([disabled])");
    if (await wb.count()) { await wb.first().evaluate(x => x.click()); listened++; }

    // Ann plays whatever this screen asks for, then the leader skips ahead so the test doesn't wait on clocks.
    if (st.phase === "question" || st.phase === "final") {
      const ab = A.locator(".da-answers button.da-answer:not([disabled])");
      if (await ab.count()) await ab.nth(Math.floor(Math.random() * await ab.count())).evaluate(x => x.click());
    } else if (st.phase === "static") {
      if (st.kind === "call") {
        await sleep(4500);                                     // let the run vanish, then tap five symbols
        for (let i = 0; i < 5; i++) {
          const k = A.locator(".da-keypad .da-key:not(.back)");
          if (!(await k.count())) break;
          await k.nth(i % 5).evaluate(x => x.click()); await sleep(120);
        }
      } else if (st.kind === "count") {
        const f = A.locator(".kit-board input[type=number]");
        if (await f.count()) { await f.fill("22"); await f.press("Enter"); }
      } else {
        const btn = A.locator(".da-dial:not([disabled]), .da-cell:not([disabled]), .da-chip:not([disabled])");
        if (await btn.count()) await btn.first().evaluate(x => x.click());
      }
    }
    await sleep(900);
    await A.locator("#adminSkip").evaluate(x => x.click()).catch(() => {});
    await sleep(500);
  }
  console.log("screens:", [...seen].join(", "));
  console.log("listener answered", listened, "times; counted on a reveal:", listenCounted);
  const ok = errors.length === 0 && seen.has("over") && sawLog && sawTrack && listenCounted && seen.has("question") && [...seen].some(k => k.startsWith("static"));
  if (errors.length) console.log("PAGE ERRORS:\n" + errors.join("\n"));
  console.log(ok ? "PASS" : `FAIL (over ${seen.has("over")}, log ${sawLog}, track ${sawTrack}, listeners ${listenCounted})`);
  await b.close();
  process.exit(ok ? 0 : 1);
})();
