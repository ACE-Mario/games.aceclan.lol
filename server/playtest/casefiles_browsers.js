// Browser check for ACE Case Files cases: three real browsers (Ann, Bo, Cy) open a room, the leader opens a case from
// the shelf, every player opens every card in their hand (a card with a bad shape fails to draw), the leader opens
// every sealed lead, picks the right answer from cases.json, everyone readies up, and the reveal must say
// "Case solved". Along the way it also uses the Dec 29 tools: the Timeline view on every screen, a red string tied
// between two board cards (and its tag), the Find box, a hunch, and the detective report after the reveal. Run it after adding or editing a case, alongside `python -I party/case/tools/check_cases.py`.
//
//   python server/server.py --local                       # in another terminal
//   node server/playtest/casefiles_browsers.js [case ids, comma separated (default: all)] [width 1280] [height 800]
//   e.g. node server/playtest/casefiles_browsers.js tilted,castle 390 844        (phone size)
//
// Each case gets a fresh room. Screenshots (brief, first cards, desk, reveal) go to /tmp/ace-casefiles/
// (SHOTDIR=... to change). Exits with 1 if a case isn't solved or a page throws an error.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const ALL = JSON.parse(fs.readFileSync(path.join(__dirname, "../../party/case/cases.json"), "utf8")).cases;
const [ids = ALL.map(c => c.id).join(","), W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-casefiles";
// ACE_BASE (set by tools/test/run.py) points at a throwaway test server; otherwise the usual local one.
const BASE = (process.env.ACE_BASE || "http://localhost:5050") + "/party/case/";
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Click with the page's own click(): Playwright's real clicks refuse elements under the stage drawer on small screens.
const tap = (page, selector) => page.$eval(selector, el => el.click());

async function playCase(browser, c) {
  const errors = [];
  const pages = [];
  for (const name of ["Ann", "Bo", "Cy"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(n => localStorage.setItem("ace-name", n), name);
    const page = await ctx.newPage();
    page.on("pageerror", e => errors.push(`${name}: ${e.message}`));
    page.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load|net::/.test(m.text())) errors.push(`${name} console: ${m.text()}`); });
    pages.push(page);
  }
  const [leader, ...others] = pages;

  // ---- Room: the leader makes it, the other two join and take seats --------------------------------------
  await leader.goto(BASE);
  await leader.fill("#playerName", "Ann").catch(() => {});
  await leader.click("#createBtn");
  await leader.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  const code = await leader.textContent("#roomCode");
  for (const page of others) {
    await page.goto(`${BASE}?room=${code}`);
    await sleep(800);
    // Only press "Take a seat": joining players are often seated already, and the other button is "Just watch".
    await page.evaluate(() => [...document.querySelectorAll("#seatBtns button")].find(b => /take a seat/i.test(b.textContent))?.click());
  }
  await sleep(800);

  // ---- Open the case from the shelf and close the briefing on every screen --------------------------------
  await leader.waitForSelector(`[data-case="${c.id}"]`, { state: "attached", timeout: 10000 });
  await tap(leader, `[data-case="${c.id}"]`);
  await sleep(1200);
  for (const page of pages) {
    const go = await page.$("#briefGo");
    if (go && await go.isVisible()) {
      if (page === leader) await page.screenshot({ path: `${OUT}/${c.id}-brief.png` });
      await go.evaluate(el => el.click());
    }
  }
  await sleep(500);

  // ---- Everyone reads every card in their hand -------------------------------------------------------------
  for (const page of pages) {
    const count = (await page.$$(".cf-hand .mini[data-card]")).length;
    for (let i = 0; i < count; i++) {
      const card = (await page.$$(".cf-hand .mini[data-card]"))[i];
      if (!card) continue;
      await card.evaluate(el => el.click());
      await sleep(150);
      if (page === leader && i < 2) await page.screenshot({ path: `${OUT}/${c.id}-card${i}.png` });
      await page.keyboard.press("Escape");
      await sleep(80);
    }
  }
  await leader.screenshot({ path: `${OUT}/${c.id}-desk.png` });

  // ---- The board tools: timeline, find, red string, hunch -------------------------------------------------
  for (const page of pages) {
    await tap(page, '[data-view="time"]');
    await sleep(250);
    if (!await page.$(".cf-timeline li, .cf-timeline .cf-empty")) errors.push(`${await page.evaluate(() => localStorage.getItem("ace-name"))}: the timeline didn't draw`);
    await tap(page, '[data-view="cork"]');
  }
  await leader.fill("#find", c.suspects[0].name.split(" ")[0]);
  await sleep(250);
  await leader.fill("#find", "");
  const boardIds = await leader.$$eval("#board .mini[data-card]", els => els.map(e => e.dataset.card));
  if (boardIds.length >= 2) {
    await tap(leader, `#board [data-card="${boardIds[0]}"]`);
    await sleep(200);
    await tap(leader, '[data-do="tie"]');
    await sleep(200);
    await tap(leader, `#board [data-card="${boardIds[1]}"]`);
    await sleep(700);
    if (await leader.$("#noteIn")) {
      await leader.fill("#noteIn", "test tag");
      await tap(leader, '[data-note="save"]');
    }
    await sleep(600);
    const knots = await others[0].$$eval(".knot", els => els.map(e => e.textContent));
    if (W > 860 && !knots.includes("test tag")) errors.push(`Bo can't see the red string's tag (${JSON.stringify(knots)})`);
  }
  await tap(others[0], '.nb-mode [data-mode="hunch"]');
  await sleep(150);
  await tap(others[0], `.nb-pick[data-part="who"][data-v="${c.answer.who}"]`);
  await sleep(300);
  await tap(others[0], '.nb-mode [data-mode="team"]');

  // ---- Open every lead (a lead needs two taps: arm, then confirm) -------------------------------------------
  for (let k = 0; k < (c.leads || []).length; k++) {
    const LEAD = '[data-lead]:not([data-lead="hint"]):not([data-lead="check"])';      // not the chief's hint or theory check
    if (!await leader.$(LEAD)) break;
    await tap(leader, LEAD);
    await sleep(150);
    if (await leader.$(LEAD)) await tap(leader, LEAD);
    await sleep(400);
  }

  // ---- Accuse with the right answer -------------------------------------------------------------------------
  for (const part of ["who", "how", "why"]) {
    await tap(leader, `.nb-pick[data-part="${part}"][data-v="${c.answer[part]}"]`);
    await sleep(300);
  }
  for (const page of pages) {
    if (await page.$("#readyBtn")) await tap(page, "#readyBtn");
    await sleep(300);
  }
  await sleep(16000);                                    // the reveal turns its three cards over one at a time
  await leader.screenshot({ path: `${OUT}/${c.id}-reveal.png` });
  const reveal = (await leader.evaluate(() => document.querySelector(".cf-reveal")?.innerText || "")).replace(/\s+/g, " ");
  for (const page of pages) await page.context().close();
  if (!/detective report/i.test(reveal)) errors.push("no detective report after the reveal");
  if (!/suspected the culprit first/i.test(reveal)) errors.push("the report doesn't say who called it first (Bo's hunch)");
  return { solved: /case solved/i.test(reveal), reveal: reveal.slice(0, 160), errors };
}

(async () => {
  const browser = await chromium.launch();
  let failed = 0;
  for (const id of ids.split(",")) {
    const c = ALL.find(x => x.id === id);
    if (!c) { console.log(`${id}: no such case`); failed++; continue; }
    const r = await playCase(browser, c);
    const ok = r.solved && !r.errors.length;
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${id}: ${r.reveal || "no reveal"}`);
    r.errors.forEach(e => console.log("     " + e));
  }
  await browser.close();
  console.log(failed ? `${failed} case(s) failed` : "All cases solved in the browser.");
  process.exit(failed ? 1 : 0);
})();
