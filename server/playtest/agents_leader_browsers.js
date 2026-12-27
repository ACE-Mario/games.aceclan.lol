// Browser test of Ace Agents' Leader tools (same panel as shared/room.js's): five browsers make two teams and a
// watcher, the purple spymaster drops out mid-game, the leader gets a card and puts the watcher in, then kicks someone.
//   python server/server.py --local            # in another terminal
//   node server/playtest/agents_leader_browsers.js
const { chromium } = require("playwright");
const sleep = ms => new Promise(r => setTimeout(r, ms));
// ACE_BASE (set by tools/test/run.py) points at a test server; PORT is the older way to pick one.
const U = `${process.env.ACE_BASE || `http://localhost:${process.env.PORT || 5050}`}/party/agents/`;
let bad = 0;
const check = (ok, what) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) bad++; };
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const mk = async n => { const c = await b.newContext({ viewport: { width: 1280, height: 800 } });
    await c.addInitScript(nm => localStorage.setItem("ace-name", nm), n); const p = await c.newPage();
    p.on("pageerror", e => errs.push(n + ": " + e.message)); p.c = c; return p; };
  const click = (p, q) => p.evaluate(q => document.querySelector(q).click(), q);
  const A = await mk("Ann"); await A.goto(U); await A.click("#createBtn");
  await A.waitForFunction(() => document.getElementById("roomCode").textContent.length === 4);
  const code = await A.textContent("#roomCode");
  const ps = {};
  for (const n of ["Bo", "Cy", "Di", "Ed"]) { ps[n] = await mk(n); await ps[n].goto(U + "?room=" + code); await sleep(400); }
  await click(A, '[data-seat="red:spymaster"]'); await click(ps.Bo, '[data-seat="red:operative"]');
  await click(ps.Cy, '[data-seat="purple:spymaster"]'); await click(ps.Di, '[data-seat="purple:operative"]'); await click(ps.Ed, '[data-seat="watch"]');
  await sleep(600);
  check(await A.locator("#adminPeople li").count() === 5, "Leader tools list everyone");
  await click(A, "#startGame"); await sleep(600);
  await ps.Cy.c.close(); await sleep(10000);
  const alert = await A.textContent("#adminAlerts");
  check(/Cy dropped out · Purple spymaster/.test(alert) && /Put Ed in/.test(alert), "dropped-out card for Cy with Put Ed in");
  check(await A.evaluate(() => document.querySelector(".stage-drawer-btn").classList.contains("alert")), "red dot on the Teams button");
  await click(A, "#adminAlerts .pill.go"); await sleep(600);
  const purple = (await A.textContent("#team-purple")).replace(/\s+/g, " ");
  check(/Ed ?spymaster/.test(purple) && !/Cy/.test(purple), "Ed is Purple's spymaster, Cy is out of the team: " + purple);
  check(/moved Ed to Purple spymaster in place of Cy/.test(await A.textContent("#log")), "the log says so");
  await A.evaluate(() => { const li = [...document.querySelectorAll("#adminPeople li")].find(l => l.textContent.startsWith("Di"));
    const k = li.querySelector(".pill.danger"); k.click(); k.click(); });
  await sleep(800);
  check(/removed you/.test(await ps.Di.textContent("#startError")), "Di's page is back on the start screen");
  await ps.Di.goto(U + "?room=" + code); await sleep(1500);
  check(/removed/.test(await ps.Di.textContent("body")), "Di can't come straight back in");
  check(!/\bDi\b/.test(await A.textContent("#adminPeople")), "Di is gone from the room");
  check(!errs.length, "no page errors " + errs.join(" | "));
  await b.close();
  console.log(bad ? `${bad} problem(s)` : "all good");
  process.exit(bad ? 1 : 0);
})();
