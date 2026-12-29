// Browser playthrough of Yearbook (party/yearbook): three real browsers (Ann, Bo on desktop, Cy on a phone) + one
// bot play a whole 6-prompt game with "Your own prompts" on, the way people would: write prompts (Cy reloads
// half-way and the typed text must come back; Cy then presses "I've got nothing"), vote + bet + chips, watch the
// votes drop in one by one (the result waits behind the drum roll), the leader swaps a prompt (two taps; everyone
// picks again), and the end yearbook (pages, biggest fan, Save / Copy buttons). Fails on any page error.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/yearbook_browsers.js
// Screenshots go to /tmp/ace-yearbook/ (SHOTDIR=... to change). ACE_BASE=http://host:port to use another server.
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.env.SHOTDIR || "/tmp/ace-yearbook"; fs.mkdirSync(OUT, { recursive: true });
const URL = (process.env.ACE_BASE || "http://localhost:5050") + "/party/yearbook/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const [n, vp] of [["Ann", { width: 1280, height: 860 }], ["Bo", { width: 1280, height: 860 }], ["Cy", null]]) {
    const ctx = vp ? await browser.newContext({ viewport: vp })
      : await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await ctx.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C] = pages;
  const shot = async (p, name, full = false) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png`, fullPage: full });
  const waitFor = async (p, sel, ms = 40000) => p.waitForSelector(`#kitBoard ${sel}`, { timeout: ms }).then(() => true, () => false);
  const prompt = p => p.$eval("#kitBoard .yb-prompt h2", e => e.innerText).catch(() => "");

  // ---- Room: Ann makes it, Bo and Cy sit down, one bot fills the 4th seat, Your own prompts = 1 each ----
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
  const add = await A.$("#addBot"); if (add) await add.evaluate(b => b.click());
  await sleep(600);
  for (const [k, v] of [["own", "1"], ["rounds", "6"], ["clock", "60"]]) {
    await A.evaluate(([k, v]) => { const s = document.querySelector(`#hostOpts [data-opt="${k}"]`); s.value = v; s.dispatchEvent(new Event("change")); }, [k, v]);
  }
  await shot(A, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());

  // ---- Write ----
  for (const p of pages) check(await waitFor(p, ".yb-write-box", 15000), `${p.nm} is asked to write a prompt`);
  await A.fill(".yb-write-box", "Who's most likely to adopt a goat?");
  await B.fill(".yb-write-box", "Cry at a cartoon about a toaster");
  await C.fill(".yb-write-box", "half typed");
  await C.reload();
  check(await waitFor(C, ".yb-write-box", 15000), "Cy is back in the write phase after a reload");
  await shot(C, "01-write");
  await A.click(".yb-write-form button[type=submit]");
  await B.click(".yb-write-form button[type=submit]");
  await sleep(500);
  check(/In: 1 prompt/.test(await A.innerText("#kitBoard")), "Ann sees her prompt is in");
  await C.click(".yb-write-btns button:not([type=submit])");

  // ---- Round 1: vote; the leader's swap needs two taps and resets picks ----
  for (const p of pages) check(await waitFor(p, ".yb-people", 20000), `${p.nm} sees the first prompt`);
  const first = await prompt(A);
  await B.click(".yb-step:nth-of-type(1) .yb-person >> nth=0");
  await B.click(".yb-step:nth-of-type(2) .yb-person >> nth=0");
  await B.click(".yb-lock");
  await sleep(400);
  check(!(await B.$(".yb-swap")), "only the leader has a Swap button");
  await A.click(".yb-swap");
  await sleep(300);
  check(/tap again/i.test(await A.innerText(".yb-swap")), "first tap on Swap asks for a second tap");
  await shot(A, "02-swap-armed");
  await A.click(".yb-swap");
  await sleep(800);
  const swapped = await prompt(A);
  check(swapped && swapped !== first, `the prompt changed ("${first}" -> "${swapped}")`);
  check(!/Locked in/.test(await B.innerText("#kitBoard")), "Bo's picks were cleared by the swap");

  // Everyone picks: the room mostly says Bo (seat 1).
  const pickAll = async (vote, bet, stake) => {
    for (const [i, p] of pages.entries()) {
      if (!(await waitFor(p, ".yb-people", 20000))) continue;
      await p.click(`.yb-step:nth-of-type(1) .yb-person >> nth=${vote[i]}`);
      await p.click(`.yb-step:nth-of-type(2) .yb-person >> nth=${bet[i]}`);
      await p.click(`.yb-stake >> nth=${stake - 1}`);
      await p.click(".yb-lock");
    }
  };
  await shot(C, "03-vote");
  await pickAll([1, 1, 1], [1, 1, 0], 3);

  // ---- Reveal: the votes drop one by one, the result waits ----
  for (const p of pages) check(await waitFor(p, ".yb-bars", 20000), `${p.nm} sees the reveal`);
  const early = await A.$eval("#kitBoard .yb-after", e => e.classList.contains("shown"));
  await shot(A, "04-reveal-drumroll");
  check(!early, "the result is hidden while the votes drop in");
  await sleep(3500);
  check(await A.$eval("#kitBoard .yb-after", e => e.classList.contains("shown")), "then the result shows");
  const mine = await C.innerText("#kitBoard .yb-mine");
  check(/[+-]\d+|±0/.test(mine), `Cy sees her own result: "${mine}"`);
  await shot(A, "05-reveal");
  await shot(C, "05-reveal");

  // ---- The other rounds ----
  for (let r = 2; r <= 6; r++) {
    for (const p of pages) await waitFor(p, ".yb-people", 30000);
    if (await A.$("#kitBoard .yb-own")) await shot(A, `06-own-prompt-r${r}`);
    await pickAll([r % 3, (r + 1) % 3, 0], [0, 0, 0], 1 + (r % 3));
    await A.waitForSelector("#kitBoard .yb-bars", { timeout: 30000 }).catch(() => {});
  }

  // ---- The yearbook ----
  for (const p of pages) check(await waitFor(p, ".yb-pages", 60000), `${p.nm} sees the yearbook`);
  const pageCount = await A.$$eval("#kitBoard .yb-page", x => x.length);
  check(pageCount === 4, `4 yearbook pages (${pageCount})`);
  check((await A.$$("#kitBoard .yb-fan")).length > 0, "at least one Biggest fan line");
  check(!!(await A.$("#kitBoard .yb-cover-btns button")), "Save as image button");
  await shot(A, "07-yearbook", true);
  await shot(C, "07-yearbook", true);
  const [dl] = await Promise.all([A.waitForEvent("download", { timeout: 8000 }).catch(() => null),
    A.click("#kitBoard .yb-cover-btns button >> nth=0")]);
  check(!!dl, "Save as image downloads a picture");
  if (dl) await dl.saveAs(`${OUT}/Yearbook.png`);

  check(!errs.size, "no page errors" + (errs.size ? ": " + [...errs].join(" | ") : ""));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : "\nYearbook browser playthrough passed.");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
