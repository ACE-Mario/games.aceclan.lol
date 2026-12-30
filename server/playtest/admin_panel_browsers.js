// Browser part of the admin panel test (started by server/playtest/admin_panel_check.py, which makes the test
// server, the token and a room with Ann, Bo and Cy in it). Opens games.aceclan.lol/admin with that token and checks
// the page itself: it draws the room, the graph box and the games list; a "Sure?" (×?) button stays armed across the
// 4-second redraw (before Dec 29 the redraw quietly undid the first press); the room's own Message box sends; the
// room filter and "/" shortcut work; no page errors; and it fits a phone screen. Screenshots go to SHOTDIR.
//
// Env: ACE_BASE, ACE_ADMIN_TOKEN, ACE_ADMIN_ROOM, SHOTDIR. Exit 3 = Playwright isn't installed (skipped).
let chromium;
try { ({ chromium } = require("playwright")); } catch { console.log("no Playwright"); process.exit(3); }
const fs = require("fs");

const BASE = process.env.ACE_BASE, TOKEN = process.env.ACE_ADMIN_TOKEN, ROOM = process.env.ACE_ADMIN_ROOM;
const SHOTS = process.env.SHOTDIR || "/tmp/admin-shots";
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [];
const check = (ok, m) => { console.log(ok ? "  ok  " : "  FAIL", m); if (!ok) problems.push(m); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async viewport => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    await ctx.addInitScript(t => sessionStorage.setItem("ace-admin-token", t), TOKEN);
    const p = await ctx.newPage();
    p.on("pageerror", e => errors.push(e.message));
    p.on("console", m => { if (m.type() === "error" && !/favicon|ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
    // The page asks AceLive.SERVER (games.aceclan.lol's server) unless it's opened from localhost: on
    // localhost:<port> shared/live.js points at the same origin.
    await p.goto(BASE + "/admin/");
    return p;
  };

  const p = await open({ width: 1366, height: 900 });
  await p.waitForSelector(".room", { timeout: 20000 }).catch(() => {});
  check(await p.isVisible("#app"), "the panel opens with the token (gate hidden)");
  check(await p.locator(".room").count() >= 1, "Live rooms shows the room");
  check((await p.textContent("#rooms")).includes(ROOM), `the room card shows code ${ROOM}`);
  check(await p.locator(".game").count() > 20, "the Games list is filled");
  check(await p.isVisible("#graph"), "the people-on graph box is there");
  check(/live|updated/.test(await p.textContent("#updated")), "the 'live' marker shows");
  await p.screenshot({ path: `${SHOTS}/admin-desktop.png`, fullPage: true });

  // "Sure?" survives a redraw: press × on Cy once, then make the rooms redraw (typing in the room filter redraws
  // them, like the 4-second status does) and check it's still waiting for the second press.
  const cyX = () => p.locator(".person", { hasText: "Cy" }).locator("button[aria-label^='Remove']");
  await cyX().click();
  const before = await p.evaluateHandle(() => document.querySelector(".room"));
  await p.fill("#room-filter", "x");
  await p.fill("#room-filter", "");
  const sawRedraw = await p.evaluate(b => !b.isConnected, before);
  check((await cyX().textContent()) === "×?", `× stays armed after the rooms redraw (redraw seen: ${sawRedraw})`);
  await sleep(4200);
  check((await cyX().textContent()) === "×", "× goes back to normal after 4 s");

  // The room's own message box.
  await p.locator(".room", { hasText: ROOM }).getByRole("button", { name: "Message" }).click();
  await p.fill(`[data-msg="${ROOM}"]`, "Hello from the panel test");
  await p.screenshot({ path: `${SHOTS}/admin-room-message.png` });
  await p.press(`[data-msg="${ROOM}"]`, "Enter");
  await p.waitForSelector("#toast:not([hidden])", { timeout: 5000 }).catch(() => {});
  check(/Sent to/.test(await p.textContent("#toast")), "room message sends from its own box");
  await sleep(500);
  check((await p.textContent("#actions")).includes("Hello from the panel test"), "the action log shows it in words");

  // Filter + "/" shortcut.
  await p.click("body");
  await p.keyboard.press("/");
  check(await p.evaluate(() => document.activeElement.id === "room-filter"), "'/' jumps to the room filter");
  await p.keyboard.type("zzzz-nothing");
  check((await p.textContent("#rooms")).includes("No room matches"), "the filter hides rooms that don't match");
  await p.keyboard.press("Escape");
  check(await p.locator(".room").count() >= 1, "Esc clears the filter");

  // Make leader with the star (two presses).
  const star = p.locator(".person", { hasText: "Ann" }).locator("button.lead");
  if (await star.count()) {
    await star.click();
    await star.click();
    await sleep(800);
    check(/Ann · ★ leader/.test(await p.textContent("#rooms")), "★ twice makes Ann the leader");
  } else check(false, "Ann has a ★ make-leader button");

  // Phone size: nothing wider than the screen.
  const phone = await open({ width: 390, height: 844 });
  await phone.waitForSelector(".room", { timeout: 20000 }).catch(() => {});
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth);
  check(wide <= 392, `fits a phone screen (page is ${wide}px wide)`);
  await phone.screenshot({ path: `${SHOTS}/admin-phone.png`, fullPage: true });

  check(!errors.length, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
  await browser.close();
  console.log(problems.length ? `\n${problems.length} browser check(s) failed` : "\nbrowser checks passed");
  process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
