// Browser playthrough of ACE Out of Context (party/context): three real browsers (Ann, Bo, Cy) + one bot play a
// short game (1 round + the picture round + the Pile On) the way people would: add a room prompt in the lobby,
// answer, pick a photo, twist, laugh during the show, vote, and reach the end screen with its awards. Checks the
// two-beat reveal (context lands after the quote), live laughs on other screens, and no page errors.
// Screenshots of every phase (desktop, plus Bo on a phone-sized window) go to SHOTDIR (default /tmp/ace-context/).
//
//   python server/server.py --local            # in another terminal (or ACE_BASE=... from tools/test/run.py)
//   node server/playtest/context_browsers.js
const { chromium } = require("playwright");
const fs = require("fs");
const BASE = process.env.ACE_BASE || "http://localhost:5050";
const URL = `${BASE}/party/context/`;
const OUT = process.env.SHOTDIR || "/tmp/ace-context"; fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  const sizes = { Ann: { width: 1280, height: 860 }, Bo: { width: 390, height: 844 }, Cy: { width: 1280, height: 860 } };
  for (const n of ["Ann", "Bo", "Cy"]) {
    const ctx = await browser.newContext({ viewport: sizes[n], deviceScaleFactor: 1 });
    await ctx.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C] = pages;
  const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const until = (p, sel, ms = 60000) => p.waitForSelector(sel, { timeout: ms }).then(() => true, () => false);

  // ---- Room: Ann makes it (short game), Bo and Cy sit down, one bot fills the 4th seat ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  for (const [k, v] of [["rounds", "1"], ["time", "50"], ["picture", "on"]]) {
    const sel = await A.$(`#startView select[data-opt="${k}"]`);
    if (sel) await sel.selectOption(v);
  }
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

  // ---- Lobby: Cy adds a room prompt; everyone sees it ----
  check(await until(C, "#ocAdd", 10000), "the lobby has the room prompts box");
  await C.click("#ocAdd .oc-frames button[data-f=question]");
  await C.fill("#ocAddText", "What did {player} pack for the camping trip?");
  await C.click("#ocAdd button[type=submit]");
  check(await A.waitForFunction(() => /camping trip/.test(document.getElementById("ocMineList").innerText), null, { timeout: 8000 }).then(() => true, () => false),
    "Ann sees Cy's room prompt");
  await shot(A, "00-lobby"); await shot(B, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());

  // ---- Round 1: answer ----
  for (const p of pages) check(await until(p, "#ocText", 30000), `${p.nm} is asked to answer`);
  const prompts = await Promise.all(pages.map(p => p.textContent(".oc-prompt")));
  check(!/camping trip/.test(prompts[2]), "Cy isn't dealt their own room prompt");
  // (It's dealt first, but it may go to the bot; the results check below proves it was played.)
  await shot(A, "01-answer"); await shot(B, "01-answer");
  for (const p of pages) { await p.fill("#ocText", `${p.nm}'s very innocent answer`); await p.press("#ocText", "Enter"); }

  // ---- Twist ----
  for (const p of pages) check(await until(p, ".oc-handed q", 30000), `${p.nm} is handed a quote`);
  await shot(A, "02-twist"); await shot(B, "02-twist");
  for (const p of pages) { await p.fill("#ocText", `the context ${p.nm} made up`); await p.press("#ocText", "Enter"); }

  // ---- Show: the quote first, then the context lands; laughs show on other screens ----
  check(await until(A, ".oc-cell.beat", 30000), "the show starts");
  const early = await A.evaluate(() => getComputedStyle(document.querySelector(".oc-cell.beat .oc-ctx")).opacity);
  await shot(A, "03-show-quote");
  await sleep(2000);
  const late = await A.evaluate(() => getComputedStyle(document.querySelector(".oc-cell.beat .oc-ctx")).opacity);
  check(+early < 0.5 && +late > 0.9, `the context lands after the quote (opacity ${early} -> ${late})`);
  // Everyone who can laughs at what's on screen; Ann should see the count rise.
  for (const p of pages) { const b = await p.$(".oc-show [data-laugh]:not(:disabled)"); if (b) await b.click(); }
  await sleep(1200);
  const n = await A.evaluate(() => +(document.querySelector(".oc-show [data-laugh] b") || {}).textContent || 0);
  check(n >= 1, `laughs are counted live (${n})`);
  await shot(A, "04-show-landed"); await shot(B, "04-show-landed");

  // ---- Vote ----
  for (const p of pages) check(await until(p, ".oc-voting button.oc-pair", 60000), `${p.nm} reaches the vote`);
  await shot(A, "05-vote"); await shot(B, "05-vote");
  for (const p of pages) { const b = await p.$(".oc-voting button.oc-pair:not(:disabled)"); if (b) await b.click(); }

  // ---- Results ----
  check(await until(A, ".oc-credit", 40000), "results show who twisted what");
  const truth = await A.evaluate(() => document.querySelector(".oc-voting").innerText);
  check(/Cy's prompt/i.test(truth), "the results say it was Cy's prompt");
  await shot(A, "06-results"); await shot(B, "06-results");

  // ---- Picture round: pick a photo, caption one ----
  for (const p of pages) check(await until(p, ".oc-pickbtn", 40000), `${p.nm} picks a photo`);
  await shot(A, "07-picture"); await shot(B, "07-picture");
  for (const p of pages) await p.click(".oc-pickbtn >> nth=1");
  for (const p of pages) check(await until(p, ".oc-handed.pic", 70000), `${p.nm} is handed a photo`);
  for (const p of pages) { await p.fill("#ocText", `${p.nm}'s caption`); await p.press("#ocText", "Enter"); }
  check(await until(A, ".oc-cell.beat", 30000), "the photos are shown");
  await sleep(2200);
  await shot(A, "08-picture-show"); await shot(B, "08-picture-show");
  for (const p of pages) check(await until(p, ".oc-voting button.oc-pair", 60000), `${p.nm} votes on the photos`);
  for (const p of pages) { const b = await p.$(".oc-voting button.oc-pair:not(:disabled)"); if (b) await b.click(); }

  // ---- The Pile On ----
  for (const p of pages) check(await until(p, ".oc-write, .oc-wait", 60000), `${p.nm} reaches the Pile On`);
  await sleep(500);
  await shot(A, "09-pile"); await shot(B, "09-pile");
  for (const p of pages) {
    if (await p.$("#ocText")) {
      const f = await p.$(".oc-frames button[data-f=note]"); if (f) await f.click();
      await p.fill("#ocText", `${p.nm} piles on`); await p.press("#ocText", "Enter");
    }
  }
  for (const p of pages) check(await until(p, ".oc-voting button.oc-pair", 120000), `${p.nm} votes in the Pile On`);
  for (const p of pages) { const b = await p.$(".oc-voting button.oc-pair:not(:disabled)"); if (b) await b.click(); }

  if (await until(A, ".oc-credit", 40000)) { await sleep(900); await shot(A, "09b-pile-results"); }

  // ---- End screen ----
  check(await until(A, ".oc-final", 60000), "the final scores show");
  await sleep(800);
  const awards = await A.$$eval(".oc-awards li small", els => els.map(e => e.textContent));
  check(awards.length >= 1, `awards on the end screen (${awards.join(", ")})`);
  await shot(A, "10-final"); await shot(B, "10-final");
  await A.screenshot({ path: `${OUT}/10-final-full-Ann.png`, fullPage: true });

  check(!errs.size, "no page errors" + (errs.size ? `: ${[...errs].join(" | ")}` : ""));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : "\nAll Out of Context browser checks passed.");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
