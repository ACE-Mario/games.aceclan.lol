// ACE Bingo in three browsers (Dec 29 deep pass): paste predictions, rate their odds, deal own cards, watch the
// race box and its chances, stamp until someone is one away (their winning squares glow and a note says so),
// someone else's stamp shows up as news, the big screen, and the recap's upsets + "read the show" lists.
// Fails on any page error.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/bingo_browsers.js [screenshot folder]
const { chromium } = require("playwright");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASE = (process.env.ACE_BASE || "http://localhost:5050") + "/together/bingo/";
const SHOTS = process.argv[2] || "";
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const b = await chromium.launch();
  const errors = [];
  async function page(name, url) {
    const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
    const p = await ctx.newPage();
    p.on("pageerror", e => errors.push(name + ": " + e.message));
    await ctx.addInitScript(n => { try { localStorage.setItem("ace-name", n); } catch {} }, name);
    await p.goto(url);
    return p;
  }
  const card = "Bingo check " + Date.now().toString(36);
  const A = await page("Ann", BASE);
  await A.waitForSelector("#createBtn:not([disabled])");
  await A.fill("#playerName", "Ann");
  await A.fill("#cardName", card);
  await A.click("#createBtn");
  await A.waitForFunction(() => /\?c=/.test(location.search));
  const slug = new URL(A.url()).searchParams.get("c");
  // 40 predictions through Paste a list
  await A.click("#pasteBtn");
  await A.fill("#pasteText", [...Array(40)].map((_, i) => `Thing number ${i + 1} happens`).join("\n"));
  await A.click("#pasteGo");
  await A.waitForFunction(() => document.querySelectorAll("#ideas .idea").length === 16);
  check(true, "40 pasted: 24 on the card, 16 ideas");

  // Rate the odds in Play's full prediction list: 1 press = likely, 2 = maybe, 3 = long shot
  await A.click('#modeSeg [data-mode="play"]');
  await A.waitForFunction(() => document.querySelectorAll("#ideas .idea").length === 40);
  const tags = A.locator("#ideas .idea .sq-odds");
  for (let i = 0; i < 40; i++) {
    const presses = i < 14 ? 1 : i < 27 ? 2 : 3;
    for (let k = 0; k < presses; k++) { await tags.nth(i).click(); await sleep(60); }
  }
  await sleep(600);
  const tiers = await A.evaluate(() => [0, 1, 2].map(t => document.querySelectorAll(`#ideas .sq-odds.t${t}.mine`).length));
  check(tiers[0] === 14 && tiers[1] === 13 && tiers[2] === 13, `odds tags show the ratings (${tiers})`);

  const B = await page("Bo", BASE + "?c=" + slug);
  const C = await page("Cy", BASE + "?c=" + slug);
  for (const P of [B, C]) {
    await P.waitForSelector("#grid .sq");
    await P.click('#modeSeg [data-mode="play"]');
    await P.click("#dealBtn");
  }
  await A.click("#dealBtn");
  await sleep(1200);
  const rows = await A.locator("#raceList .race-row").count();
  check(rows === 3, `race box lists the three own cards (${rows})`);
  const pcts = await A.$$eval("#raceList .r-pct", els => els.map(e => parseInt(e.textContent, 10)));
  const sum = pcts.reduce((a, x) => a + x, 0);
  check(pcts.every(x => x >= 0 && x <= 100) && sum >= 97 && sum <= 103, `who's-likely-next shares add up to ~100% (${pcts})`);
  const raceNote = await A.textContent("#raceNote");
  check(/\d+% chance someone gets/.test(raceNote), `race note: "${raceNote}"`);
  if (SHOTS) await A.screenshot({ path: SHOTS + "/1-race.png" });

  // Ann stamps Bo's card's predictions in his first row until he is one away
  const boCard = await B.evaluate(() => [...document.querySelectorAll("#grid .sq")].map(c => c.dataset.id));
  const row = boCard.slice(0, 5).filter(id => id !== "free");
  // stamp them from Ann's full list (Play mode), by text
  const texts = await B.evaluate(ids => ids.map(id => document.querySelector(`#grid .sq[data-id="${id}"] .sq-text`).textContent), row);
  for (const t of texts.slice(0, texts.length - 1)) {
    await A.locator("#ideas .idea .sq-text").filter({ hasText: new RegExp("^" + t + "$") }).click();
    await sleep(250);
  }
  await sleep(900);
  const need = await B.locator("#grid .sq.need").count();
  check(need >= 1, `Bo's winning squares glow (${need})`);
  const noteText = await B.textContent("#note");
  check(/One away|stamped/.test(noteText || ""), `Bo gets a note: "${noteText}"`);
  if (SHOTS) await B.screenshot({ path: SHOTS + "/2-one-away.png" });

  // Big screen on Cy's page
  await C.click("#tvBtn");
  await sleep(500);
  const tv = await C.evaluate(() => ({ on: document.body.classList.contains("bg-tv"), recent: document.querySelectorAll("#recent li:not(.muted)").length,
    dock: getComputedStyle(document.getElementById("dock")).display }));
  check(tv.on && tv.recent >= 3 && tv.dock === "none", `big screen: latest stamps listed, tools hidden (${JSON.stringify(tv)})`);
  if (SHOTS) await C.screenshot({ path: SHOTS + "/3-big-screen.png" });
  await C.click("#tvBtn");

  // Finish Bo's line, then a long shot happens; recap
  await A.locator("#ideas .idea .sq-text").filter({ hasText: new RegExp("^" + texts[texts.length - 1] + "$") }).click();
  const longShot = [40, 39, 38, 37, 36, 35].map(n => `Thing number ${n} happens`).find(t => !texts.includes(t));   // rated long shot
  await A.locator("#ideas .idea .sq-text").filter({ hasText: new RegExp("^" + longShot + "$") }).click();
  await sleep(900);
  const placed = await A.evaluate(() => [...document.querySelectorAll("#raceList .race-row.done")].length);
  check(placed >= 1, "the race shows Bo's BINGO");
  await A.click('#modeSeg [data-mode="recap"]');
  await sleep(400);
  const recap = await A.evaluate(() => ({ ups: document.querySelectorAll("#recapUpsets li:not(.muted)").length,
    reads: document.querySelectorAll("#recapReads li:not(.muted)").length }));
  check(recap.ups >= 1 && recap.reads === 1, `recap: upsets and Ann's read score (${JSON.stringify(recap)})`);
  if (SHOTS) await A.screenshot({ path: SHOTS + "/4-recap.png", fullPage: true });

  // Phone size: the card and race still fit
  await B.setViewportSize({ width: 390, height: 844 });
  await sleep(400);
  if (SHOTS) await B.screenshot({ path: SHOTS + "/5-phone.png", fullPage: true });
  const overflow = await B.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
  check(!overflow, "no sideways scrolling on a phone");

  check(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
  console.log(fails.length ? `\n${fails.length} failed` : "\nall passed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
