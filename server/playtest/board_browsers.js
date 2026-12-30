// Browser check of ACE Board (together/board) with two real browsers, Ann and Bo, on one new board. It goes
// through what the Dec 29 deep pass added and fails on any page error:
//   sticky notes + pen (drawn as smooth curves), the diamond shape, smart guides (a note dragged near another
//   snaps level with it), arrow-key nudge + undo, the laser pointer (Bo sees Ann's trail, nothing is kept),
//   the shared timer (both count down, Stop clears it), a dot vote (dots limited, hidden while voting,
//   totals + winners list after), and Clear board followed by Bring the board back.
//
//   python server/server.py --local            # in another terminal (or ACE_BASE=http://host:port)
//   node server/playtest/board_browsers.js [width 1280] [height 800]
// Screenshots go to /tmp/ace-board/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const [W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-board"; fs.mkdirSync(OUT, { recursive: true });
const BASE = (process.env.ACE_BASE || "http://localhost:5050").replace(/\/$/, "");
const URL = BASE + "/together/board/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B] = pages;
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const count = (p, sel) => p.$$eval(sel, l => l.length);

  // ---- Ann makes a board, Bo opens its link ----
  const name = "Deep pass " + Date.now().toString(36);
  await A.goto(URL);
  await A.waitForSelector("#boardName");
  await A.fill("#boardName", name);
  await A.click("#createBtn");
  await A.waitForFunction(() => /\?b=/.test(location.search) && !document.getElementById("gameView").hidden, null, { timeout: 15000 });
  const slug = new URLSearchParams(await A.evaluate(() => location.search)).get("b");
  await B.goto(URL + "?b=" + slug);
  await B.waitForFunction(() => !document.getElementById("gameView").hidden, null, { timeout: 15000 });
  await sleep(800);
  check(await A.textContent("#playerCount") === "2 here", "both are on the board");

  // ---- Two sticky notes (N tool, click, type, Escape) ----
  const vp = await A.$("#viewport");
  const box = await vp.boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const addNote = async (x, y, text) => {
    await A.keyboard.press("n");
    await A.mouse.click(x, y);
    await sleep(150);
    await A.keyboard.type(text);
    await A.keyboard.press("Escape");                                  // finish typing
    await A.keyboard.press("v");
    await sleep(300);
  };
  await addNote(cx - 250, cy - 60, "Bedwars night");
  await addNote(cx + 80, cy + 37, "Movie night");
  await sleep(500);
  check(await count(B, ".bd-text.note") === 2, "Bo sees Ann's two sticky notes");
  await shot(A, "01-notes");

  // ---- Smart guides: drag the second note so its top is 4 px off the first's: it snaps level ----
  const tops = async () => A.$$eval(".bd-text.note", l => l.map(e => parseFloat(e.style.top)));
  const [t0, t1] = await tops();
  const n2 = (await A.$$(".bd-text.note"))[1];
  const nb = await n2.boundingBox();
  await A.mouse.move(nb.x + 20, nb.y + 20);
  await A.mouse.down();
  const z = await A.evaluate(() => parseFloat(getComputedStyle(document.getElementById("world")).getPropertyValue("--iz")) || 1);
  const want = (t0 - t1) / z + 4;                                       // screen pixels up to 4 px from level
  for (let i = 1; i <= 8; i++) await A.mouse.move(nb.x + 20, nb.y + 20 + want * i / 8);
  check(await A.$eval(".bd-guide.gy", e => !e.hidden), "a guide line shows while it lines up");
  await shot(A, "02-guide");
  await A.mouse.up();
  await sleep(400);
  const [s0, s1] = await tops();
  check(s0 === s1, `the moved note snapped level with the other (tops ${s0} and ${s1})`);
  check(await A.$eval(".bd-guide.gy", e => e.hidden), "the guide goes when you let go");
  await sleep(300);
  const bTops = await B.$$eval(".bd-text.note", l => l.map(e => parseFloat(e.style.top)));
  check(bTops[0] === bTops[1], "Bo sees the snapped place too");

  // ---- Arrow keys nudge the selected note; one Ctrl+Z puts a run of presses back ----
  const left0 = await A.$$eval(".bd-text.note", l => parseFloat(l[1].style.left));
  await A.keyboard.press("Shift+ArrowRight");
  await A.keyboard.press("ArrowRight");
  await A.keyboard.press("ArrowRight");
  const left1 = await A.$$eval(".bd-text.note", l => parseFloat(l[1].style.left));
  check(left1 === left0 + 12, `arrow keys nudge it (moved ${left1 - left0}, want 12)`);
  await sleep(700);
  await A.keyboard.press("Control+z");
  await sleep(200);
  check(await A.$$eval(".bd-text.note", l => parseFloat(l[1].style.left)) === left0, "one undo puts the whole nudge back");
  await A.keyboard.press("Escape");

  // ---- A pen line is drawn as a smooth curve; a diamond shape ----
  await A.keyboard.press("p");
  await A.mouse.move(cx - 300, cy + 150); await A.mouse.down();
  for (let i = 0; i < 20; i++) await A.mouse.move(cx - 300 + i * 12, cy + 150 + Math.sin(i / 2) * 30);
  await A.mouse.up();
  await sleep(300);
  check(/Q/.test(await A.$eval(".bd-pen .line", e => e.getAttribute("d"))), "pen line uses smooth curves");
  await A.keyboard.press("s");
  await A.click('#sizes button[title^="Diamond"]');
  await A.mouse.move(cx + 200, cy - 250); await A.mouse.down();
  await A.mouse.move(cx + 260, cy - 200); await A.mouse.move(cx + 320, cy - 150);
  await A.mouse.up();
  await sleep(500);
  const dia = await B.$$eval(".bd-shape .line", l => l.map(e => e.getAttribute("d")).filter(d => /Z$/.test(d) && (d.match(/L/g) || []).length === 3));
  check(dia.length === 1, "Bo sees the diamond");
  await A.keyboard.press("v");

  // ---- Laser: Bo sees Ann's trail, it fades, and nothing is added to the board ----
  const before = await count(A, ".bd-item");
  await A.keyboard.press("l");
  await A.mouse.move(cx - 100, cy - 200); await A.mouse.down();
  for (let i = 0; i < 12; i++) { await A.mouse.move(cx - 100 + i * 15, cy - 200 + i * 6); await sleep(16); }
  const seen = await B.waitForFunction(() => [...document.querySelectorAll(".bd-laser .lz-core")].some(e => (e.getAttribute("d") || "").length > 20), null, { timeout: 3000 }).then(() => true, () => false);
  check(seen, "Bo sees Ann's laser trail");
  await shot(B, "03-laser");
  await A.mouse.up();
  await sleep(1500);
  check(await count(B, ".bd-laser path") === 0, "the laser trail fades away");
  check(await count(A, ".bd-item") === before, "the laser adds nothing to the board");
  await A.keyboard.press("v");

  // ---- Timer: Ann starts 1 minute, Bo counts down too, Ann stops it ----
  await A.click("#timerBtn");
  await A.click('#timerPresets button:text-is("1 min")');
  await sleep(1600);
  const tb = await B.textContent("#timerText");
  check(/^0:5\d$/.test(tb), `Bo's timer counts down (${tb})`);
  await shot(B, "04-timer");
  await A.click("#timerBtn");
  await A.click("#timerStop");
  await sleep(600);
  check(await B.textContent("#timerText") === "Timer", "stopping clears it for Bo");

  // ---- Dot vote: 1 dot each, hidden while voting, totals + winners after ----
  await A.click("#voteBtn");
  await A.click('#voteDots button:text-is("1")');
  await A.click("#voteStart");
  await sleep(600);
  check(!(await B.$eval("#voteBar", e => e.hidden)), "Bo sees the vote bar");
  check(await count(B, ".bd-vote.open .vt-plus:not([hidden])") === 2, "both notes have a + for Bo");
  const plus = async (p, i) => { const b = (await p.$$(".bd-vote .vt-plus"))[i]; await b.click(); await sleep(300); };
  await plus(B, 1);
  await plus(B, 0);                                     // only 1 dot: refused
  await plus(A, 1);
  await sleep(400);
  const bLabels = await B.$$eval(".bd-vote b", l => l.map(e => e.textContent));
  check(bLabels.filter(t => t === "●").length === 1 && !bLabels.includes("2"), `while voting Bo sees only his own dot (${bLabels})`);
  await shot(B, "05-voting");
  await A.click("#voteEnd");
  await sleep(700);
  check(await B.$eval("#voteBar", e => e.hidden), "the vote bar goes when it ends");
  check(!(await B.$eval("#votePop", e => e.hidden)), "the winners list opens for Bo");
  const top = await B.$eval("#voteList li", e => e.textContent);
  check(/^2\s*Movie night/.test(top), `Movie night wins with 2 dots (${top})`);
  await shot(B, "06-results");
  await B.mouse.click(box.x + 30, box.y + 300);

  // ---- Clear board, then bring it back ----
  const all = await count(B, ".bd-item");
  await A.click("#panelBtn");
  await A.click("#clearAll"); await A.click("#clearAll");
  await sleep(700);
  check(await count(B, ".bd-item") === 0, "the board is cleared for Bo");
  check(!(await A.$eval("#unclearBtn", e => e.hidden)), "Ann (leader) gets Bring the board back");
  await A.click("#unclearBtn");
  await sleep(900);
  check(await count(B, ".bd-item") === all, `everything comes back for Bo (${await count(B, ".bd-item")} of ${all})`);
  check(await A.$eval("#unclearBtn", e => e.hidden), "the button goes once it's used");
  await shot(A, "07-back");

  // ---- A reload keeps the votes on the notes ----
  await B.reload();
  await B.waitForFunction(() => document.querySelectorAll(".bd-item").length > 0, null, { timeout: 10000 });
  await sleep(500);
  check((await B.$$eval(".bd-vote b", l => l.map(e => e.textContent))).includes("2"), "after a reload the totals still show");

  for (const e of errs) check(false, e);
  await browser.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : "\nall passed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
