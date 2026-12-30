// Browser check of the Australian Citizenship Test (gameshows/aussie): plays every mode through at desktop and
// phone size and lists page errors. Static page only, no games server needed.
//
//   python -m http.server 8790          # from the repo root, in another terminal
//   node server/playtest/aussie_browsers.js
// Screenshots go to /tmp/ace-aussie/ (SHOTDIR=... to change).
const fs = require("fs");
const { chromium } = require("playwright");

const BASE = process.env.BASE || process.env.ACE_BASE || "http://localhost:8790";
const OUT = process.env.SHOTDIR || "/tmp/ace-aussie";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const must = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };

async function open(browser, w, h, seed = {}) {
  const phone = w < 600;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1 });
  await ctx.addInitScript((s) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));
  }, seed);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${w}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(`${w} console: ${m.text().slice(0, 200)}`); });
  await p.goto(`${BASE}/gameshows/aussie/`);
  await p.waitForSelector(".modes");
  fs.mkdirSync(OUT, { recursive: true });
  p.shot = async (name) => { await sleep(300); await p.screenshot({ path: `${OUT}/${name}-${w}.png`, fullPage: true }); };
  return p;
}
// Index (0-3) of the right / a wrong choice on the question showing now.
const choiceIndex = (p, right) => p.evaluate((right) => {
  const texts = [...document.querySelectorAll(".choice span")].map((s) => s.textContent);
  // Some questions share wording ("Which of these is a privilege..."), so match on the choices too.
  const q = window.AUSSIE.find((x) => x.q === document.querySelector(".card .q").textContent && texts.includes(x.a) && x.x.every((o) => texts.includes(o)));
  return right ? texts.indexOf(q.a) : texts.findIndex((t) => t !== q.a);
}, right);
const isValuesQ = (p) => p.evaluate(() => !!document.querySelector(".card .val"));
const store = (p, k) => p.evaluate((k) => JSON.parse(localStorage.getItem("ace-aussie." + k)), k);

async function run(browser, w, h) {
  console.log(`--- ${w}x${h}`);
  const p = await open(browser, w, h);
  must(await p.locator(".ready").isVisible(), "home shows the readiness panel");
  must(!(await p.locator(".chance").count()), "no pass chance before any answers");
  await p.shot("home-empty");

  // Daily practice: 20 questions, at least 5 values, answers right for the first 15, wrong after.
  await p.click('[data-mode="smart"]');
  let values = 0;
  for (let i = 0; i < 20; i++) {
    if (await isValuesQ(p)) values++;
    const k = await choiceIndex(p, i < 15);
    await p.keyboard.press(String(k + 1));
    if (i === 0) await p.shot("practice-verdict");
    await p.keyboard.press("Enter");
  }
  if (!(await p.locator(".result").count())) console.log((await p.locator("#app").innerText()).slice(0, 400));
  must(values >= 5, `daily practice had ${values} values questions (needs 5+)`);
  must(await p.locator(".result.pass").isVisible(), "daily practice 15/20 is a pass");
  const rec = await store(p, "rec");
  const boxes = Object.values(rec).map((r) => r[3]);
  must(boxes.filter((b) => b === 1).length === 15 && boxes.filter((b) => b === 0).length === 5, "right answers go to box 1, wrong to box 0");
  await p.shot("practice-results");
  await p.click('[data-act="home"]');
  must(await p.locator(".chance").isVisible(), "pass chance shows after 20 answers");
  must((await p.locator('[data-mode="misses"]').isDisabled()) === false, "Practise misses is on");
  await p.shot("home-after-practice");

  // Test mode: all right, flag question 3 with F, Enter after picking moves on, review screen, finish = pass.
  await p.click('[data-mode="test"]');
  for (let i = 0; i < 20; i++) {
    const k = await choiceIndex(p, true);
    await p.keyboard.press(String(k + 1));
    if (i === 2) { await p.keyboard.press("f"); must(await p.locator(".dot.flagged").count() === 1, "F flags the question"); await p.shot("test-flagged"); }
    await p.keyboard.press("Enter");
  }
  must(await p.locator(".reviewcard").isVisible(), "last question leads to the check screen");
  must((await p.locator(".reviewcard").textContent()).includes("1 flagged"), "check screen counts the flag");
  await p.shot("test-review");
  await p.click('[data-act="flagged"]');
  must((await p.locator(".qhead b").textContent()) === "3", "First flagged one goes to question 3");
  await p.click('[data-go="19"]'); await p.click('[data-act="next"]');
  await p.click('[data-act="finish"]');
  must(await p.locator(".result.pass").isVisible(), "test with every answer right is a pass");
  must(await p.locator(".partsum").isVisible(), "results show the per-part breakdown");
  await p.shot("test-pass");

  // Test mode: one values question wrong, everything else right = fail with the values reason.
  await p.click('[data-act="again"]');
  let missedValue = false;
  for (let i = 0; i < 20; i++) {
    const wrong = !missedValue && (await isValuesQ(p));
    if (wrong) missedValue = true;
    await p.keyboard.press(String((await choiceIndex(p, !wrong)) + 1));
    await p.keyboard.press("Enter");
  }
  await p.click('[data-act="finish"]');
  if (!(await p.locator(".result").count())) console.log((await p.locator("#app").innerText()).slice(0, 600));
  must(await p.locator(".result.fail").isVisible() && (await p.locator(".result").textContent()).includes("values questions right"), "one values miss fails the test (19/20)");
  await p.shot("test-fail-values");
  await p.click('[data-act="home"]');

  // Flashcards: flip with Space, Knew it with 2, Didn't with 1, leave, carry on.
  await p.click('[data-mode="cards"]');
  await p.shot("cards-front");
  await p.keyboard.press(" ");
  must(await p.locator(".flash.flipped .ans").isVisible(), "Space flips the card");
  await p.shot("cards-back");
  await p.keyboard.press("2");
  await p.keyboard.press(" "); await p.keyboard.press("1");
  must((await p.locator(".qhead b").textContent()) === "3", "two cards marked");
  await p.click('[data-act="quit"]');
  must((await p.locator(".resume").textContent()).includes("Card 3"), "flashcards can be carried on");
  await p.click('[data-act="resume"]');
  must(await p.locator(".flash").isVisible(), "Carry on goes back to the card");
  await p.click('[data-act="quit"]');
  await p.click('[data-act="drop"]');

  // Test day + study list filters.
  const d = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  await p.fill('[data-act="date"]', d);
  await p.dispatchEvent('[data-act="date"]', "change");
  must((await p.locator(".testday").textContent()).includes("10 days to go"), "test day shows days to go");
  await p.click('[data-act="study"]');
  await p.selectOption('[data-act="filter"]', "miss");
  const n = await p.locator(".sq").count();
  must(n > 0 && n === (await p.locator(".sq[data-miss]").count()), `study filter "Wrong last time" shows only misses (${n})`);
  await p.shot("study-misses");
  await p.close();

  // Old saves: a [right, wrong, lastOk] record loads, and a run whose answer was reworded is dropped, not broken.
  const old = await open(browser, w, h, {
    "ace-aussie.rec": { "p1-01": [2, 0, true], "p1-03": [0, 1, false] },
    "ace-aussie.run": { mode: "full", part: 0, list: ["p2-05"], i: 0, ans: {}, order: { "p2-05": ["old wording", "b", "c", "d"] }, used: 0 },
  });
  must(!(await old.locator(".resume").count()), "a run with reworded answers is dropped");
  must((await old.locator('[data-mode="misses"]').textContent()).includes("1 question"), "old-format record still counts misses");
  await old.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser, 1280, 800);
    await run(browser, 390, 844);
  } finally { await browser.close(); }
  if (errors.length) console.log("page errors:\n" + errors.join("\n"));
  console.log(fails.length || errors.length ? `${fails.length} failed, ${errors.length} page errors` : "all ok");
  process.exit(fails.length || errors.length ? 1 : 0);
})();
