// ACE Kangaroo Court browser playtest: two real browsers (headless Chromium, fake microphone) and three bots play a
// short session through the real page and the real games server. The people present cards, object, rule, vote and
// give verdicts with the page's own buttons whenever it's their turn; the test checks the 3D court and HUD at each
// phase, and saves screenshots.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/court_browsers.js [--shots /tmp/court-shots] [--base http://localhost:5050] [--cases 2]
const { chromium } = require("playwright");
const fs = require("fs");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", process.env.ACE_BASE || "http://localhost:5050") + "/party/court/";
const SHOTS = arg("shots", "/tmp/court-shots");
const CASES = arg("cases", "2");
const W = +arg("w", 1280), H = +arg("h", 720);
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });
const problems = [];
const fail = m => { problems.push(m); console.log("  PROBLEM:", m); };
// a Playwright error's first line plus whatever it says got in the way
const why = e => { const l = String(e.message || e).split("\n"); return [l[0], ...l.filter(x => /intercepts|waiting for locator|not visible|not enabled|detached/.test(x)).slice(-2)].join(" / "); };

(async () => {
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required",
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const errors = [];
  const pages = [];
  for (const n of ["Ann", "Bo"]) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); localStorage.setItem("ace-court-debug", "1"); localStorage.setItem("ace-court-fps", "3"); }, n);
    const p = await ctx.newPage();
    p.on("pageerror", e => errors.push(`${n}: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon/.test(m.text())) errors.push(`${n} console: ${m.text().slice(0, 240)}`); });
    p.name = n;
    pages.push(p);
  }
  const [A, B] = pages;
  await A.goto(BASE);
  await A.waitForSelector("#createBtn");
  await A.fill("#playerName", "Ann");
  await A.evaluate(c => { for (const [k, v] of Object.entries(c)) { const s = document.querySelector(`#startView [data-opt="${k}"]`); if (s) { s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); } } }, { cases: CASES, exchanges: "1", pace: "quick" });
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  const code = await A.textContent("#roomCode");
  console.log("room", code);
  await B.goto(BASE + "?room=" + code);
  await B.waitForSelector("#roomCode");
  await sleep(800);
  await A.click("#fillBots");
  await sleep(600);
  await A.screenshot({ path: `${SHOTS}/00-lobby.png` });
  await A.click("#startGame");
  for (const p of pages) await p.waitForSelector(".kc-gate .btn", { timeout: 30000 });
  await sleep(1500);
  await A.screenshot({ path: `${SHOTS}/01-gate.png` });
  for (const p of pages) await p.click(".kc-gate .btn");
  await sleep(1500);

  const st = p => p.evaluate(() => { const c = window.__court; return c ? JSON.parse(JSON.stringify(c.st)) : null; });
  const shot = async (p, name) => {
    await p.screenshot({ path: `${SHOTS}/${name}.png` });
    const c = await p.evaluate(() => {
      const C = window.__court; if (!C) return "";
      const cv = document.querySelector(".kc-canvas"), top = document.elementFromPoint(innerWidth * 0.6, innerHeight * 0.4);
      return `${C.cam.kind} ${C.camera.position.toArray().map(v => v.toFixed(1))} | canvas ${cv.width}x${cv.height} css ${cv.clientWidth}x${cv.clientHeight} | centre ${top ? top.className || top.tagName : "-"}`;
    }).catch(() => "");
    console.log("  shot", name, "| camera", c);
  };
  const seen = new Set();
  let lastKey = "";
  const t0 = Date.now();
  const did = new Set(), dids = new Set(), used = new Set();
  while (Date.now() - t0 < +arg("minutes", 14) * 60 * 1000) {
    if (await A.evaluate(() => /Court is adjourned/.test(document.body.innerText) && !document.querySelector(".kc-canvas"))) break;
    const s = await st(A);
    if (!s) { await sleep(500); continue; }
    const key = `${s.ci}/${s.phase}/${s.step}`;
    if (key !== lastKey) {
      lastKey = key;
      console.log(`case ${s.ci + 1} ${s.phase} step ${s.step} floor ${s.floor}`);
      // checks: everyone in the court has a character, the HUD shows the phase
      for (const p of pages) {
        const c = await p.evaluate(() => ({ people: window.__court.people.size, phase: document.querySelector(".kc-ph-main b")?.textContent || "", seats: window.__court.st.seats.length, court: !!document.querySelector(".kc-canvas") }));
        // after the last case's ruling the courtroom closes for the Game over screen (no HUD then): nothing to check
        if (!c.court) continue;
        if (c.people < c.seats + 3) fail(`${p.name}: only ${c.people} characters for ${c.seats} seats`);
        if (!c.phase) fail(`${p.name}: no phase shown in ${key}`);
      }
      const tag = `${s.ci}-${s.phase}`;
      if (!seen.has(tag)) { seen.add(tag); await sleep(s.phase === "intro" ? 2500 : 1600); for (const p of pages) await shot(p, `c${s.ci + 1}-${String(s.step + 1).padStart(2, "0")}-${s.phase}-${p.name}`); }
    }
    // each person acts with the page's buttons when it's their turn
    for (const p of pages) {
      const m = await st(p);
      if (!m || !m.case) continue;
      const k = `${m.ci}/${m.phase}/${m.step}`;
      const r = m.myRole, mine = m.mySeat;
      const once = async (what, fn) => { const id = p.name + k + what; if (did.has(id)) return; did.add(id); await fn(); };
      // a click that failed: a problem only if the court is still at the same moment (same case, phase, step)
      const failIfStill = async (what, e) => {
        await p.keyboard.press("Escape").catch(() => {});
        const n = await st(p);
        if (n && n.ci === m.ci && n.phase === m.phase && n.step === m.step) fail(`${p.name}: ${what}: ${why(e)}`);
        else console.log(`  ${p.name}: ${what}: the court moved on (${m.phase} -> ${n && n.phase}) before the click, trying again later (${why(e).slice(0, 120)})`);
      };
      // A power that fails is only a problem if the court is still where it was when we decided to use it. On a slow
      // machine `m` can be seconds old by the time of the click (screenshots of the 3D court are slow in software GL), and
      // on quick pace the phase may have moved on, taking the button with it: then try again at the next chance.
      const power = (what, fn) => once(what + m.ci, async () => {
        try { await fn(); used.add(what); }
        catch (e) { await failIfStill(what, e); }
      });
      if ((r === "prosecution" || r === "defence") && m.floor === mine && ["opening", "turn", "closing"].includes(m.phase) && m.prompts) await power("tips", async () => {
        const now2 = await st(p);           // still on the floor? (they may have rested a moment ago: try the next time)
        if (now2.floor !== mine || !["opening", "turn", "closing"].includes(now2.phase) || !now2.prompts) { did.delete(p.name + k + "tips" + m.ci); return; }
        // the floor can still end while we look (they rested, the timer ran out): only fault the card if the same turn
        // is still going after the check
        const same = async () => { const n = await st(p); return n && n.ci === now2.ci && n.phase === now2.phase && n.step === now2.step && n.floor === mine && n.prompts; };
        if (!(await p.$(".kc-tips:not([hidden])")) && await same()) fail(`${p.name}: no "Stuck?" card on the floor (${m.phase})`);
        const q1 = await p.textContent(".kc-tips q").catch(() => "");
        await p.keyboard.press("t"); await sleep(300);
        const q2 = await p.textContent(".kc-tips q").catch(() => "");
        if (q1 && q1 === q2 && m.prompts.lines.length > 1 && await same()) fail(`${p.name}: T didn't flick to another line`);
        await shot(p, `c${m.ci + 1}-tips-${p.name}`);
      });
      if ((r === "prosecution" || r === "defence") && m.floor === mine) {
        if (m.phase === "turn" && m.presented == null && (m.hand || []).length) await once("present", async () => {
          // `m` can be seconds old by now (the "Stuck?" check and its screenshots run first, and a screenshot of the 3D
          // court is slow in software GL), and on quick pace the turn may already be over. So: look again right before
          // each click. If the moment passed it isn't a fault; try again next time round. Only a Present button that
          // stays off while it really is my evidence turn is a problem.
          const stillMine = async () => { const n = await st(p); return n && n.phase === "turn" && n.floor === mine && n.presented == null; };
          const retry = async () => { await p.keyboard.press("Escape").catch(() => {}); did.delete(p.name + k + "present"); };
          try {
            if (!(await stillMine())) return retry();
            await p.click(".kc-hand button[data-card]", { timeout: 8000 });
            await p.waitForSelector(".kc-modal [data-present]", { timeout: 8000 });
            await shot(p, `c${m.ci + 1}-card-${p.name}`);
            if (!(await stillMine())) return retry();
            await p.click(".kc-modal [data-present]", { timeout: 8000 });
            await sleep(1300); await shot(p, `c${m.ci + 1}-exhibit-${p.name}`);
            used.add("present");
          } catch (e) {
            if (await stillMine()) fail(`${p.name}: present: ${why(e)}`);
            else console.log(`  ${p.name}: the evidence turn ended before Present (${why(e).slice(0, 80)}), trying again later`);
            await retry();
          }
        });
        if (m.phase === "opening") await once("rest", async () => { await sleep(2500); await p.click("[data-act=rest]").catch(() => {}); });
        if (m.phase === "closing") await once("rest", async () => { await sleep(1500); await p.click("[data-act=rest]").catch(() => {}); });
      }
      if ((r === "prosecution" || r === "defence") && m.phase === "turn" && m.floor !== mine && m.presented != null && (m.objectionsLeft || {})[mine] > 0) {
        await once("object", async () => {
          await sleep(3200);
          if (!(await p.$(".kc-object:not([disabled])"))) return;
          const where = await p.evaluate(() => { const b = document.querySelector(".kc-object:not([disabled])"); if (!b) return "gone"; const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e === b || b.contains(e) ? "ok" : (e ? e.className || e.tagName : "nothing"); });
          if (where !== "ok") console.log(`  ${p.name}: OBJECTION! button covered by: ${where}`);
          await p.click(".kc-object:not([disabled])", { timeout: 3000, force: true }).catch(() => {});
          await sleep(400);
          if (!(await p.$(".kc-reasons button"))) {
            // fine if the moment passed (the other lawyer rested, a bot objected first); not fine if the button is still there
            if (await p.$(".kc-object:not([disabled])")) fail(`${p.name}: OBJECTION! didn't open the reasons`);
            return;
          }
          await p.click(".kc-reasons button"); await sleep(900); await shot(p, `c${m.ci + 1}-objection-${p.name}`);
        });
      }
      if (r === "judge" && m.phase === "objection") await once("rule", async () => { await sleep(1200); await p.click("[data-act=sustain]", { timeout: 8000, force: true }).catch(e => failIfStill("sustain", e)); await sleep(700); await shot(p, `c${m.ci + 1}-sustained-${p.name}`); });
      if (r === "judge" && ["opening", "turn"].includes(m.phase) && m.floor != null && !m.nodded) await once("nod", async () => { await sleep(2500); await p.click("[data-act=nod]").catch(() => {}); });
      if (r === "judge" && (m.phase === "verdict" || (m.phase === "deliberate" && m.jury && m.jury.guilty + m.jury.not >= m.jury.of))) await once("verdict", async () => {
        try {
          const o = { timeout: 8000, force: true };
          // the panel can take a moment on a slow machine; if the timer ran out first the court moves on (that's fine)
          if (!(await p.waitForSelector("[data-v=guilty]", { timeout: 15000 }).catch(() => null))) {
            const ph = (await st(p)).phase;
            if (ph === "verdict" || ph === "deliberate") fail(`${p.name}: the judge's verdict panel never showed (phase ${ph})`);
            return;
          }
          console.log(`  ${p.name}: verdict panel up (${(await st(p)).remaining | 0} s left)`);
          await p.click("[data-v=guilty]", o); await sleep(200); await p.click("[data-sent]", o); await sleep(200);
          await p.selectOption(".kc-star select", { index: 1 }, o); await sleep(200);
          await shot(p, `c${m.ci + 1}-verdictpanel-${p.name}`);
          await p.click("[data-act=deliver]", o); await sleep(3200); await shot(p, `c${m.ci + 1}-verdict-${p.name}`);
        } catch (e) {
          // the panel stays up from deliberate into verdict, so only a move to the ruling (the timer ran out) excuses it
          const n = await st(p);
          if (n && n.ci === m.ci && (n.phase === "verdict" || n.phase === "deliberate")) fail(`${p.name}: verdict panel: ${why(e)} (phase ${n.phase})`);
          else console.log(`  ${p.name}: verdict panel: the court moved on (${n && n.phase}) before the verdict was delivered (${why(e).slice(0, 160)})`);
        }
      });
      // courtroom powers, each tried once a case through the page's own buttons
      const draw = async sel => {
        const b = await p.$(sel); if (!b) return;
        const r0 = await b.boundingBox();
        await p.mouse.move(r0.x + r0.width * 0.2, r0.y + r0.height * 0.3); await p.mouse.down();
        for (let i = 1; i <= 8; i++) await p.mouse.move(r0.x + r0.width * (0.2 + i * 0.075), r0.y + r0.height * (0.3 + Math.sin(i) * 0.25));
        await p.mouse.up();
      };
      const pick = async (sel, hold = 0) => {
        // a popup left open (a card, a sign pad) sits over the power buttons: a force click would land on its backdrop and
        // just close it, so the target list never comes. Close it first.
        if (await p.$(".kc-modal:not([hidden])")) { await p.keyboard.press("Escape"); await sleep(200); }
        await p.click(sel, { timeout: 8000, force: true }); await p.waitForSelector(".kc-target", { timeout: 8000 });
        if (!hold) { await p.click(".kc-target", { timeout: 8000, force: true }); return; }
        const t = await (await p.$(".kc-target")).boundingBox();
        await p.mouse.move(t.x + t.width / 2, t.y + t.height / 2); await p.mouse.down(); await sleep(hold); await p.mouse.up();
      };
      if (r === "prosecution" && (m.phase === "prep" || (m.phase === "opening" && m.step === 0)) && !m.ownCharge) await power("charge", async () => {
        await p.click("[data-act=charge]", { force: true, timeout: 8000 }); await p.fill(".kc-cname", "Big Kev"); await p.fill(".kc-ccharge", "stealing the office microwave"); await p.click("[data-set]"); await sleep(1500);
        if (!(await st(p)).case.charge.includes("microwave")) fail(`${p.name}: own charge didn't stick`);
        await shot(p, `c${m.ci + 1}-owncharge-${p.name}`);
      });
      if (["opening", "turn", "closing"].includes(m.phase) && m.balls > 0 && !dids.has(p.name + "ball" + m.ci)) await power("ball", async () => {
        await pick("[data-pow=throw]"); await sleep(900); await shot(p, `c${m.ci + 1}-ball-${p.name}`); dids.add(p.name + "ball" + m.ci);
      });
      if (r === "judge" && m.phase === "turn") await power("bonk", async () => { await sleep(1000); await pick("[data-pow=bonk]", 1200); await sleep(700); await shot(p, `c${m.ci + 1}-bonk-${p.name}`); });
      if (r === "judge" && m.phase === "closing") await power("order", async () => { await p.click("[data-act=order]", { force: true, timeout: 8000 }); await sleep(600); });
      // whoever is stunned (or hushed by Order!) must have their mic track off
      const mic = await p.evaluate(() => { const C = window.__court, me = C.st.you; const tr = C.voice && C.voice.stream && C.voice.stream.getAudioTracks()[0]; return { stun: C.left("stun", me), sil: C.silenced(me), on: tr ? tr.enabled : null }; });
      if (mic.sil && mic.on === true && mic.stun > 0.6) { await sleep(400); const again = await p.evaluate(() => { const C = window.__court; const tr = C.voice && C.voice.stream && C.voice.stream.getAudioTracks()[0]; return C.silenced(C.st.you) && tr && tr.enabled; }); if (again) fail(`${p.name}: silenced but the mic is still on`); }
      if (mic.sil) used.add("silenced-" + (mic.stun > 0 ? "stun" : "order") + (mic.on === false ? "-mic-off" : mic.on === null ? "-no-mic" : ""));
      if (r === "bailiff" && m.phase === "turn") await power("wand", async () => { await pick("[data-pow=wand]"); await sleep(1800); await shot(p, `c${m.ci + 1}-joey-${p.name}`); });
      if (r === "bailiff" && m.phase === "closing") await power("baton", async () => { await pick("[data-pow=baton]"); await sleep(600); });
      if (r === "journalist" && m.phase === "turn" && m.pressLeft) await power("press", async () => {
        await p.click("[data-pow=press]", { force: true, timeout: 8000 }); await p.fill(".kc-headline", "Microwave found in defendant's car"); await draw(".kc-padbox canvas");
        await p.fill(".kc-cap", "Exhibit: a microwave"); await p.click("[data-print]"); await sleep(1600); await shot(p, `c${m.ci + 1}-press-${p.name}`);
      });
      if ((r === "jury" || (r === "witness" && m.stand !== mine)) && m.phase === "turn") await power("sign", async () => {
        await p.click("[data-lean=guilty]", { force: true, timeout: 8000 }); await sleep(300);
        await p.click("[data-act=sign]", { force: true, timeout: 8000 }); await p.fill(".kc-signin", "SHE DID IT"); await draw(".kc-signpad canvas"); await p.click("[data-hold]"); await sleep(1500);
        await shot(p, `c${m.ci + 1}-sign-${p.name}`);
      });
      if ((r === "witness" || r === "jury" || mine == null) && m.phase === "deliberate" && !m.myVote) await once("vote", async () => { await p.click("[data-vote=not]").catch(() => {}); });
      // Dec 29: the jury's favourite, the crowd buttons, the "Stuck?" card
      if ((r === "witness" || r === "jury" || mine == null) && m.phase === "deliberate" && m.myFav == null) await power("fav", async () => {
        await p.click("[data-fav]", { force: true, timeout: 8000 }); await sleep(900);
        if ((await st(p)).myFav == null) fail(`${p.name}: the jury's favourite pick didn't stick`);
        await shot(p, `c${m.ci + 1}-fav-${p.name}`);
      });
      if (m.phase === "turn" && m.floor !== mine) await power("react", async () => {
        // the floor can move on between reading the state and clicking (then the buttons are rightly gone): try again later
        if (!(await p.$("[data-react=laugh]"))) { did.delete(p.name + k + "react" + m.ci); return; }
        const mineN = s2 => Math.max(0, ...((s2.events || []).filter(e => e.kind === "react" && e.by === s2.you).map(e => e.n)));
        const n0 = mineN(await st(p));
        await p.click("[data-react=laugh]", { force: true, timeout: 8000 }); await sleep(250); await shot(p, `c${m.ci + 1}-react-${p.name}`); await sleep(650);
        if (mineN(await st(p)) <= n0) fail(`${p.name}: the laugh button sent nothing`);
      });
    }
    await sleep(350);
  }
  await sleep(1500);
  await A.screenshot({ path: `${SHOTS}/99-final.png` });
  // the court record: close the Game over card, open the first case and check the new lines are there
  await A.mouse.click(20, 400).catch(() => {}); await sleep(600);
  const rec = await A.evaluate(() => { const d = document.querySelector(".kc-hist details"); if (!d) return null; d.open = true; d.scrollIntoView({ block: "center" }); return d.innerText; });
  await sleep(500); await A.screenshot({ path: `${SHOTS}/99-record.png` });
  if (rec) console.log("court record, case 1:", rec.replace(/\s+/g, " ").slice(0, 400));
  else fail("no court record at the end");
  const end = await A.evaluate(() => (document.body.innerText.match(/Court is adjourned[^\n]*/) || [""])[0]);
  console.log("result:", end);
  console.log("powers used by the browsers:", [...used].join(", ") || "none");
  // what the bots' powers looked like on a browser: events seen
  const evs = await A.evaluate(() => (window.__court ? window.__court.st.events || [] : []).map(e => e.kind));
  console.log("last events:", evs.join(" "));
  if (!end) fail("the session didn't finish");
  for (const e of errors) fail(e);
  console.log(problems.length ? `${problems.length} problem(s)` : "OK");
  await browser.close();
  process.exit(problems.length ? 1 : 0);
})();
