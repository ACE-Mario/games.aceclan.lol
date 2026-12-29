// Browser test of ACE Cryptic (Dec 29 deep pass): two solvers on one grid.
// Checks word breaks on a (5,4) answer, pencil letters (seen grey by the other solver, then
// written over in pen), a shared clue note, the clue strip's next arrow, the scratch pad writing
// its try in pencil, and the finish card counting letters per person.
//
// Use a throwaway save file so it never touches real progress:
//   ACE_CRYPTIC_SAVE=/tmp/cx.json python server/server.py --local     # in another terminal
//   node server/playtest/cryptic_browsers.js
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const U = `${process.env.ACE_BASE || `http://localhost:${process.env.PORT || 5050}`}/cards-and-boards/cryptic/`;
const NO = process.env.CX_PUZZLE || "2";             // No. 2 has DEBIT CARD (5,4)
const puzzle = JSON.parse(fs.readFileSync(path.join(__dirname, "../../cards-and-boards/cryptic/puzzles.json"), "utf8"))
  .puzzles.find(p => String(p.no) === NO);
let bad = 0;
const check = (ok, what) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) bad++; };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const mk = async n => {
    const c = await b.newContext({ viewport: { width: 1400, height: 900 } });
    await c.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await c.newPage();
    p.on("pageerror", e => errs.push(n + ": " + e.message));
    return p;
  };
  const A = await mk("Ann");
  await A.goto(U); await A.click("#createBtn");
  await A.waitForFunction(() => document.getElementById("roomCode").textContent.length === 4);
  const code = await A.textContent("#roomCode");
  const B = await mk("Bo");
  await B.goto(U + "?room=" + code);
  await sleep(1200);
  await A.waitForSelector(`#shelf [data-no="${NO}"]`);
  await A.evaluate(no => document.querySelector(`#shelf [data-no="${no}"]`).click(), NO);
  await A.waitForSelector("#grid .cx-sq[data-k]");
  await B.waitForSelector("#grid .cx-sq[data-k]");
  await sleep(500);

  // Word breaks
  const bars = await A.locator("#grid .brk.bar-r, #grid .brk.bar-b").count();
  check(bars >= 1, `word break bar drawn for the (5,4) answer (${bars})`);

  // Pencil: Ann pencils a letter into the first square of 1 across
  const e0 = puzzle.entries[0];
  const k0 = `${e0.row},${e0.col}`;
  const sq = p => p.locator(`#grid .cx-sq[data-k="${k0}"]`);
  await sq(A).click();
  await A.keyboard.press(".");
  check(await A.evaluate(() => document.querySelector('[data-do="pencil"]').classList.contains("on")), "pencil button lights up");
  await sq(A).click(); await sleep(150);                      // back to the square (typing the full stop didn't move)
  await A.keyboard.press("Q");
  await sleep(800);
  check((await sq(B).innerText()).includes("Q") && await sq(B).evaluate(d => d.classList.contains("pencil")),
    "Bo sees Ann's pencilled Q in grey");
  await A.keyboard.press(".");                                // pen again
  await sq(A).click(); await sleep(150);
  // (the click may have switched direction, which doesn't matter for one square)
  await A.keyboard.press(e0.answer[0]);
  await sleep(800);
  check(!(await sq(B).evaluate(d => d.classList.contains("pencil"))) && (await sq(B).innerText()).includes(e0.answer[0]),
    "writing over it in pen turns it into a sure letter for Bo");

  // Shared note
  await A.evaluate(() => document.querySelector('#noteRow [data-note="edit"]').click());
  await A.fill("#noteRow input", "anagram of something?");
  await A.press("#noteRow input", "Enter");
  await sleep(800);
  const noteB = await B.locator(".cx-list .note").allInnerTexts();
  check(noteB.some(t => t.includes("anagram of something?")), "Bo sees Ann's note in the clue list");

  // Next arrow moves to another clue
  const before = await A.textContent("#current .cx-num");
  await A.evaluate(() => document.querySelector('#current [data-go="1"]').click());
  const after = await A.textContent("#current .cx-num");
  check(before !== after, `next arrow moves on (${before} -> ${after})`);

  // Scratch pad: open on the current clue, type its letters, tap them into the squares, write in pencil
  const cur = await A.evaluate(() => document.querySelector("#current .cx-num").textContent);
  const [num, dirWord] = cur.split(" ");
  const e1 = puzzle.entries.find(e => String(e.num) === num && e.dir === (dirWord === "across" ? "a" : "d"));
  await A.evaluate(() => document.querySelector('[data-do="wheel"]').click());
  await A.fill("#wheelIn", e1.answer);
  for (const ch of e1.answer) {
    await A.evaluate(ch => { const b = document.querySelector(`#wheelRing [data-ch="${ch}"]`); if (b) b.click(); }, ch);
  }
  const slots = await A.locator("#wheelSlots button").allInnerTexts();
  check(slots.join("") === e1.answer, `scratch pad squares read ${slots.join("")} (${e1.answer})`);
  await A.evaluate(() => document.getElementById("wheelWrite").click());
  await sleep(900);
  const cells1 = [...e1.answer].map((_, i) => e1.dir === "a" ? `${e1.row},${e1.col + i}` : `${e1.row + i},${e1.col}`);
  const pen1 = await B.evaluate(ks => ks.map(k => { const d = document.querySelector(`#grid .cx-sq[data-k="${k}"]`); return d.classList.contains("pencil") || d.querySelector("b").textContent === ""; }), cells1);
  check(pen1.filter(Boolean).length >= cells1.length - 1, "scratch pad's try lands in the grid as pencil (Bo's view)");
  await A.screenshot({ path: "/tmp/cx-play.png" });

  // Solve the rest by typing: Ann types the across answers, Bo the downs
  for (const e of puzzle.entries) {
    const p = e.dir === "a" ? A : B;
    await p.evaluate(i => document.querySelector(`.cx-list li[data-i="${i}"]`).click(), puzzle.entries.indexOf(e));
    await p.keyboard.type(e.answer, { delay: 15 });
    await sleep(120);
  }
  await sleep(1500);
  const doneText = await A.locator("#done").innerText().catch(() => "");
  check(/Solved/i.test(doneText) && /Letters each of you wrote/.test(doneText), "finish card shows and counts letters");
  const result = await A.evaluate(() => AceRoom.__state().result || "");
  check(/Most letters/.test(result), `server finish line credits letters: "${result}"`);
  await A.screenshot({ path: "/tmp/cx-done.png" });

  check(!errs.length, "no page errors" + (errs.length ? ": " + errs.join(" | ") : ""));
  await b.close();
  console.log(bad ? `${bad} FAILED` : "PASS");
  process.exit(bad ? 1 : 0);
})();
