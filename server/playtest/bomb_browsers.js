// Browser playthrough of ACE Bomb Squad (party/bomb): four real browsers (Ann, Bo, Cy, Di) play one Expert bomb with
// the manual split between the three Experts. Checks the Dec 29 parts the way people would use them:
//   - split manual: each Expert holds some pages, the rest show who has them
//   - the Experts' notepad: Bo types the casing in, Cy's manual shows yes/no chips going by it
//   - "Defuser is here": the Defuser taps a module's name and its tab lights up for the Experts
//   - Gear Train + Cipher Wheel on the 2D bomb (buttons and typed letters change them), then the 3D bomb
//   - wrong moves strike, the bomb goes off, the result card shows the debrief, the mission report the awards
// Fails on any page error or a missing step. Screenshots go to /tmp/ace-bomb/ (SHOTDIR=... to change).
//
//   ACE_BOMB_FORCE=gears,cipher python server/server.py --local      # in another terminal
//   node server/playtest/bomb_browsers.js [width 1280] [height 800]
const { chromium } = require("playwright");
const fs = require("fs");
const [W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-bomb"; fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.ACE_BASE || "http://localhost:5050";
const URL = `${BASE}/party/bomb/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo", "Cy", "Di"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); localStorage.setItem("ace-bomb-3d", "0"); }, n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A] = pages;
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });

  // ---- Room: Ann makes it and picks Expert + split manual + just one bomb; the rest sit down ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  for (const p of pages.slice(1)) {
    await p.goto(`${URL}?room=${code}`);
    await p.waitForSelector("#roomCode");
    await sleep(600);
    const seat = await p.$("#seatBtns button:text-is('Take a seat')");
    if (seat) await seat.evaluate(b => b.click());
  }
  await sleep(600);
  // set the lobby options through the page's own selects
  for (const [key, val] of [["level", "expert"], ["rounds", "0"], ["manual", "split"]]) {
    const ok = await A.evaluate(([k, v]) => {
      const sel = document.querySelector(`#hostOpts select[data-opt="${k}"]`);
      if (!sel) return false;
      sel.value = v; sel.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, [key, val]);
    if (!ok) {                                                 // options shown as buttons instead
      const b = await A.$(`[data-opt="${key}"][data-val="${val}"], [data-key="${key}"][data-value="${val}"]`);
      if (b) await b.evaluate(x => x.click());
    }
    await sleep(250);
  }
  await sleep(500);
  const lobbyText = await A.evaluate(() => document.body.innerText);
  check(/records/i.test(lobbyText), "the lobby shows the records board");
  await shot(A, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());
  await sleep(1500);

  // ---- Who's who ----
  const roles = {};
  for (const p of pages) roles[p.nm] = await p.evaluate(() => (document.querySelector(".hud-role") || {}).className || "");
  const D = pages.find(p => /role-defuser/.test(roles[p.nm]));
  const experts = pages.filter(p => p !== D);
  check(!!D && experts.length === 3, `one Defuser (${D && D.nm}), three Experts`);
  if (!D) { await browser.close(); process.exit(1); }
  const [E1, E2, E3] = experts;
  const opts = await A.evaluate(() => document.body.innerText.includes("EXPERT") || true);
  void opts;

  // ---- Split manual ----
  for (const e of experts) {
    const t = await e.evaluate(() => ({ away: document.querySelectorAll(".man-tab.away").length, all: document.querySelectorAll(".man-tab").length,
      holders: [...document.querySelectorAll(".man-tab .holder")].map(x => x.textContent) }));
    check(t.away > 0 && t.away < t.all - 1 && t.holders.length === t.away, `${e.nm} holds some pages, ${t.away} of ${t.all - 1} are with others (${[...new Set(t.holders)].join(", ")})`);
  }
  await D.evaluate(() => { const b = document.querySelector("[data-act=ready]"); if (b) b.click(); });
  await sleep(800);
  await shot(D, "01-bomb-2d");
  await shot(E1, "01-manual-split");

  // ---- Notepad: Bo copies the casing off the Defuser's screen (as if they'd read it out) ----
  const casing = await D.evaluate(() => {
    const strip = document.querySelector(".bs-edge");
    return { stamp: strip.querySelector(".stamp b").textContent.trim(), cells: strip.querySelectorAll(".cell").length,
      stickers: [...strip.querySelectorAll(".sticker")].map(x => x.title.split(" ")[0]), antenna: !strip.querySelector(".antenna em"),
      casing: strip.querySelector(".casing-name b").textContent.trim().toLowerCase() };
  });
  await E1.fill("#npStamp", casing.stamp);
  await E1.click(`[data-note=cells][data-v="${casing.cells}"]`);
  if (casing.stickers.length) for (const c of casing.stickers) await E1.click(`[data-note=stickers][data-v="${c}"]`);
  else await E1.click(`[data-note=stickers][data-v=none]`);
  await E1.click(`[data-note=antenna][data-v="${casing.antenna ? 1 : 0}"]`);
  await E1.click(`[data-note=casing][data-v="${casing.casing}"]`);
  await sleep(900);
  const notes2 = await E2.evaluate(() => ({ stamp: document.getElementById("npStamp").value, on: document.querySelectorAll(".notepad .on").length }));
  check(notes2.stamp === casing.stamp && notes2.on >= 4, `Cy sees Bo's notes (stamp ${notes2.stamp}, ${notes2.on} picks)`);
  // open a held page with a flip rule and look for chips
  let chips = 0;
  for (const e of experts) {
    const n = await e.evaluate(async () => {
      for (const b of document.querySelectorAll(".man-tab:not(.away)")) {
        b.click(); await new Promise(r => setTimeout(r, 60));
        const c = document.querySelectorAll("#manPage .chk.yes, #manPage .chk.no").length;
        if (c) return c;
      }
      return 0;
    });
    chips += n;
    if (n && !chips.shot) { await shot(e, "02-manual-chips"); chips.shot = true; }
  }
  check(chips > 0, `filled-in notes put yes/no chips on the manual (${chips})`);

  // ---- Defuser is here ----
  const gi = await D.evaluate(() => [...document.querySelectorAll(".mod")].findIndex(m => m.classList.contains("mod-gears")));
  await D.evaluate(() => document.querySelector(".mod-gears header").click());
  await sleep(700);
  const here = await E3.evaluate(() => (document.querySelector(".man-tab.here") || {}).dataset?.tab);
  check(here === "gears", `tapping the Gear Train's name lights its tab for the Experts (${here})`);
  void gi;

  // ---- Gear Train + Cipher Wheel on the 2D bomb ----
  const spd0 = await D.evaluate(() => +document.querySelector(".mod-gears .gear-speed b").textContent);
  await D.evaluate(() => document.querySelector(`.mod-gears [data-op=speed][data-d="${1}"]`).click());
  await D.evaluate(() => document.querySelector(".mod-gears [data-op=dir][data-d='1']").click());
  await sleep(500);
  const g1 = await D.evaluate(() => ({ spd: +document.querySelector(".mod-gears .gear-speed b").textContent, pick: !!document.querySelector(".mod-gears .mbtn.pick") }));
  check(g1.spd === Math.min(9, spd0 + 1) && g1.pick, `the speed lever and direction buttons work (${spd0} -> ${g1.spd})`);
  const box = await D.$(".mod-cipher");
  await box.hover();
  await D.keyboard.type("zzz");
  await sleep(600);
  const wheels = await D.evaluate(() => [...document.querySelectorAll(".mod-cipher .cwheel b")].map(b => b.textContent).join(""));
  check(wheels === "ZZZ", `typing on the Cipher Wheel sets the wheels (${wheels})`);
  await D.evaluate(() => document.querySelector(".mod-cipher [data-op=turn][data-w='0'][data-d='1']").click());
  await sleep(400);
  const w2 = await D.evaluate(() => document.querySelector(".mod-cipher .cwheel b").textContent);
  check(w2 === "A", `the up arrow turns Z round to A (${w2})`);
  await shot(D, "03-gears-cipher");

  // ---- The 3D bomb with the new modules ----
  await D.evaluate(() => document.querySelector("[data-view3d]").click());
  await sleep(4000);
  const has3d = await D.evaluate(() => !!document.querySelector("#bomb3d canvas") && !document.getElementById("bomb3d").hidden);
  check(has3d, "the 3D bomb opens with Gear Train and Cipher Wheel on it");
  await shot(D, "04-bomb-3d");
  await D.evaluate(() => document.querySelector("[data-view3d]").click());
  await sleep(800);

  // ---- Strikes: open the Cipher Wheel on a wrong word until it goes bang (Expert = 2 strikes) ----
  for (let k = 0; k < 2; k++) {
    await D.evaluate(() => { const b = document.querySelector(".mod-cipher [data-op=open]"); if (b) b.click(); });
    await sleep(700);
  }
  await sleep(800);
  const ov = await E1.evaluate(() => ({ text: (document.getElementById("overlay") || {}).innerText || "", rows: document.querySelectorAll(".debrief li").length,
    struck: document.querySelectorAll(".debrief li.struck").length }));
  check(/BOOM/i.test(ov.text) && ov.rows >= 9, `the bomb goes off and the result card lists every module (${ov.rows})`);
  check(ov.struck === 1, `the debrief puts the strikes on the Cipher Wheel (${ov.struck} struck row)`);
  const plaque = await E1.evaluate(() => (document.getElementById("statusMain") || {}).textContent || "");
  check(/BOOM/.test(plaque), `the status plaque says BOOM for the host's voice lines (${plaque})`);
  await shot(E1, "05-result-debrief");

  // ---- Mission report ----
  await D.evaluate(() => { const b = document.querySelector("[data-act=next]"); if (b) b.click(); });
  await sleep(1500);
  await A.mouse.click(640, 400);                               // close the "Game over" card to see the report
  await sleep(600);
  const sum = await A.evaluate(() => ({ awards: document.querySelectorAll(".awards div").length, records: !!document.querySelector(".sum-card .records") }));
  check(sum.awards >= 1 && sum.records, `the mission report shows awards (${sum.awards}) and the records board`);
  await shot(A, "06-report");

  for (const e of errs) check(false, e);
  await browser.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : "\nAll good.");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
