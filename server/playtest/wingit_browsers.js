// Browser playthrough of ACE Winging It (party/wingit): three real browsers (Ann, Bo, Cy) + one bot play a whole
// scored game the way people would (fill titles, swap one, pick a title, present with Space, line up slides,
// tap thumbs, comment with a suggestion chip, hand out awards), then watch a talk again. Then a second game in
// Free play: past 8 slides, Wrap up, no points. Fails on any page error or a missing step.
//
//   python server/server.py --local            # in another terminal (or ACE_BASE=http://... for another server)
//   node server/playtest/wingit_browsers.js [width 1280] [height 800]
// Screenshots go to /tmp/ace-wingit/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const [W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-wingit"; fs.mkdirSync(OUT, { recursive: true });
const BASE = (process.env.ACE_BASE || "http://localhost:5050").replace(/\/$/, "");
const URL = `${BASE}/party/wingit/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo", "Cy"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); localStorage.setItem("ace-voice", "off"); }, n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C] = pages;
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const has = (p, sel) => p.$(sel).then(Boolean);
  const click = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, sel);   // elements re-render
  // wait until one of the pages shows sel; returns that page (or null)
  const anyHas = async (sel, ms = 30000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      for (const p of pages) if (await has(p, sel)) return p;
      await sleep(250);
    }
    return null;
  };
  const role = p => p.evaluate(() => { const t = document.querySelector(".wi-talk"); return t ? (t.className.match(/as-(\w+)/) || [])[1] : ""; });

  // ---- Room: Ann makes it, Bo and Cy join by link, one bot fills the 4th seat ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  for (const p of [B, C]) {
    await p.goto(`${URL}?room=${code}`);
    await p.waitForSelector("#roomCode");
    await sleep(600);
    const seat = await p.$("#seatBtns button:text-is('Take a seat')");   // joining by link usually seats you already
    if (seat) await seat.evaluate(b => b.click());
  }
  await sleep(800);
  await click(A, "#addBot");
  await sleep(800);
  await shot(A, "00-lobby");

  async function setOpt(key, value) {
    await A.evaluate(([k, v]) => {
      const sel = document.querySelector(`#hostOpts [data-opt="${k}"]`);
      if (sel) { sel.value = v; sel.dataset.touched = "1"; sel.dispatchEvent(new Event("change")); }
    }, [key, value]);
  }

  // ---- Game 1: scored ----
  await setOpt("mode", "scored");
  await click(A, "#startGame");
  check(!!(await anyHas(".wi-write .wi-f", 20000)), "prep: the title blanks show");
  // Bo swaps his first template: it changes, and its arrow greys out
  const before = await B.evaluate(() => document.querySelector(".wi-blank").innerText);
  await click(B, ".wi-swap[data-i='0']");
  await sleep(900);
  const after = await B.evaluate(() => ({ t: document.querySelector(".wi-blank").innerText, d: document.querySelector(".wi-swap[data-i='0']").disabled }));
  check(after.t !== before && after.d, "swap: Bo's first title changed and can't be swapped again");
  await shot(B, "01-prep");
  for (const p of pages) {
    await p.evaluate(nm => { document.querySelectorAll(".wi-f").forEach((x, i) => { x.value = `${nm}'s thing ${i + 1}`; }); }, p.nm);
    await click(p, ".wi-write button[type=submit]");
  }

  // talks: up to 3 people present (one each); each loop plays one talk
  let talks = 0, sawChip = false, sawBest = false;
  for (let guard = 0; guard < 6; guard++) {
    const picker = await anyHas(".wi-tbtn", 60000);
    if (!picker) break;
    if (talks === 0) await shot(picker, "02-pick");
    await click(picker, ".wi-tbtn");
    const presenter = await anyHas(".wi-next", 15000);
    check(!!presenter, `talk ${talks + 1}: the presenter has Next slide`);
    if (!presenter) break;
    for (const p of pages) if (p !== presenter && (await role(p)) === "assistant") await click(p, ".wi-opt");
    for (let i = 0; i < 12 && (await has(presenter, ".wi-next")); i++) {
      // the audience taps along, the assistant lines up a slide, the presenter presses Space
      for (const p of pages) {
        const r = await role(p);
        if (r === "audience") for (let k = 0; k < 3; k++) { await p.keyboard.press("2"); await sleep(280); }
        else if (r === "assistant") await p.keyboard.press(String(1 + (i % 2)));
      }
      if (talks === 0 && i === 3) { for (const p of pages) await shot(p, `03-talk-${await role(p)}`); }
      await sleep(900);
      await presenter.keyboard.press("Space");
      await sleep(400);
    }
    // comments: anyone who can comment taps a suggestion chip and sends it
    if (await anyHas(".wi-commentform", 15000)) {
      for (const p of pages) {
        if (await has(p, ".wi-chipc")) {
          sawChip = true;
          await click(p, ".wi-chipc");
          if (talks === 0) await shot(p, "04-comment");
          await click(p, ".wi-commentform button[type=submit]");
        } else if (await has(p, ".wi-commentform")) {
          await p.fill("#wiComment", "Solid.");
          await click(p, ".wi-commentform button[type=submit]");
        }
      }
    }
    const rev = await anyHas(".wi-review", 45000);
    check(!!rev, `talk ${talks + 1}: the review shows`);
    if (rev) {
      const info = await rev.evaluate(() => ({ by: !!document.querySelector(".wi-byline"), per: document.querySelectorAll(".wi-slidem").length,
        best: !!document.querySelector(".wi-stripcell.best") }));
      check(info.by && info.per >= 5, `talk ${talks + 1}: title credit + crowd meter on ${info.per} slides`);
      sawBest = sawBest || info.best;
      if (talks === 0) await shot(rev, "05-review");
    }
    talks++;
    await sleep(500);
    if (await anyHas(".wi-awardform, .wi-final", 15000).then(p => !!p && !(talks < 3))) break;
  }
  check(talks >= 3, `every person gave a talk (${talks})`);
  check(sawChip, "comment suggestions showed");
  check(sawBest, "a review marked the crowd's favourite slide");

  // awards
  if (await anyHas(".wi-awardform", 30000)) {
    for (const p of pages) {
      if (!(await has(p, ".wi-awardform"))) continue;
      await p.fill("#wiAward", `${p.nm}'s Award`);
      await click(p, ".wi-nom");
      await sleep(300);
      await click(p, ".wi-awardform button[type=submit]");
    }
  }
  const fin = await anyHas(".wi-final", 90000);
  check(!!fin, "final screen");
  if (fin) {
    await sleep(1500);
    await A.evaluate(() => document.querySelectorAll(".fx-banner").forEach(b => b.remove()));   // the "You win" pop-up
    const hl = await A.evaluate(() => document.querySelectorAll(".wi-high").length);
    check(hl >= 2, `end-of-game highlights (${hl})`);
    await shot(A, "06-final");
    await click(A, ".wi-again");
    await sleep(700);
    const head = await A.evaluate(() => { const h = document.querySelector(".wi-rhead"); return h && h.style.width; });
    check(!!head, "watch again: the meter graph with this slide lit");
    await A.keyboard.press("ArrowRight"); await sleep(500);
    await shot(A, "07-replay");
    await A.keyboard.press("Escape");
  }

  // ---- Game 2: free play ----
  await click(A, "#newGame");
  await sleep(1200);
  await setOpt("mode", "free");
  await click(A, "#startGame");
  if (await anyHas(".wi-write .wi-f", 20000)) for (const p of pages) await click(p, ".wi-pick");
  const fp = await anyHas(".wi-tbtn", 90000);
  if (fp) await click(fp, ".wi-tbtn");
  const fpres = await anyHas(".wi-next", 15000);
  check(!!fpres, "free play: a talk starts");
  if (fpres) {
    for (let i = 0; i < 9; i++) { await fpres.keyboard.press("Space"); await sleep(500); }
    const n = await fpres.evaluate(() => document.querySelectorAll(".wi-plan li").length);
    check(n >= 10, `free play: past 8 slides (${n} dots)`);
    await shot(fpres, "08-free-talk");
    await fpres.keyboard.press("w");
    await sleep(700);
    const txt = await fpres.evaluate(() => document.querySelector(".wi-count").textContent);
    check(/Closing/.test(txt), `free play: Wrap up lines up the closing slide ("${txt}")`);
    await fpres.keyboard.press("Space"); await sleep(500);
    await fpres.keyboard.press("Space"); await sleep(800);
    const rv = await anyHas(".wi-commentform, .wi-review", 20000);
    check(!!rv, "free play: the talk ends after the closing slide");
    const pts = await anyHas(".wi-review", 60000).then(p => p && p.evaluate(() => document.querySelectorAll(".wi-review .wi-pts").length));
    check(pts === 0, "free play: the review shows no points");
  }

  check(!errs.size, "no page errors" + (errs.size ? ":\n  " + [...errs].join("\n  ") : ""));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} check(s) failed. Screens in ${OUT}` : `\nAll good. Screens in ${OUT}`);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
