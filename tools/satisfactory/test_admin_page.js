// Browser test for the Satisfactory admin page layout (Dec 30): server line, live Pioneers bar + pioneer card
// (noclip, collect everything), tabs, Give shelves + stack-size buttons + ready-made kits, and the log filters.
//   node tools/satisfactory/test_admin_page.js        (starts tools/satisfactory/admin_api_mock.py on port 5079 itself)
// SHOTS=/some/dir saves desktop + phone screenshots there.
// "Take down a build" has its own test: tools/satisfactory/test_admin_area.js.
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const PORT = 5079;
const URL = `http://localhost:${PORT}/satisfactory/admin/`;
const SHOTS = process.env.SHOTS || "";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) { console.error("FAIL: " + msg); process.exitCode = 1; throw new Error(msg); }
function check(ok, msg) { if (!ok) fail(msg); console.log("ok - " + msg); }
const text = (page, sel) => page.textContent(sel).then((t) => t.replace(/\s+/g, " "));

async function withMock(args, viewport, fn) {
  const mock = spawn("python3", [path.join(ROOT, "tools/satisfactory/admin_api_mock.py"), "--port", String(PORT), ...args], { stdio: "ignore" });
  await wait(800);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL);
    await page.fill("#key", "testkey-testkey-1");
    await page.click("#keyform button");
    await page.waitForSelector("#app:not([hidden])");
    await fn(page);
    check(!errors.length, "no page errors " + errors.join(" | "));
  } finally { await browser.close(); mock.kill(); }
}

(async () => {
  await withMock([], { width: 1280, height: 900 }, async (page) => {
    // Server line
    await page.waitForFunction(() => /Losers Inc/.test(document.getElementById("health").textContent) && /1\.7\.1\+/.test(document.getElementById("health").textContent));
    const h = await text(page, "#health");
    check(/2 online/.test(h) && /29 tick/.test(h) && /Tier 4/.test(h), "server line shows players, tick rate and tier: " + h);

    // Tabs: Give opens first, one pane at a time, the address follows
    check(await page.isVisible('[data-pane="give"]') && await page.isHidden('[data-pane="teleport"]') && await page.isHidden('[data-pane="area"]'), "only the Give tab shows at first");
    await page.click('[data-tab="teleport"]');
    check(await page.isVisible("#tpmap") && await page.isHidden('[data-pane="give"]'), "Teleport tab swaps the pane");
    check(page.url().endsWith("#teleport"), "the address names the tab");
    const mapW = await page.evaluate(() => document.querySelector("#tpmap .leaflet-image-layer")?.getBoundingClientRect().width || 0);
    check(mapW > 300, "teleport map is sized when its tab opens (" + Math.round(mapW) + " px)");

    // Pioneer card: Mario is first online and picked
    await page.waitForSelector("#pcard:not([hidden])");
    check(/Mario/.test(await text(page, "#pcard")) && /X 4 · Y 4 m/.test(await text(page, "#pcard")), "pioneer card names the picked pioneer and where they are");
    await page.click('#players [data-who="Peach"]');
    check(/Peach/.test(await text(page, "#pcard")) && /42 m up/.test(await text(page, "#pcard")), "picking Peach switches the card");
    await page.click('#pcard [data-act="noclip-on"]');
    await page.waitForFunction(() => /Noclip on for Peach/.test(document.getElementById("toast").textContent));
    check(true, "Noclip On sends and reports");
    await page.click('#pcard [data-act="collect"]');
    await page.waitForSelector("#pcard .pc-ask");
    const ask = await text(page, "#pcard .pc-ask");
    check(/41 power slugs/.test(ask) && /12 somersloops/.test(ask) && /saves first/.test(ask), "collect everything shows a dry run first: " + ask);
    await page.click('#pcard [data-act="collect-yes"]');
    await page.waitForFunction(() => /Collected for Peach/.test(document.getElementById("toast").textContent));
    check(await page.isHidden("#pcard .pc-ask"), "Yes, collect runs it and the question goes");
    await page.click('#pcard [data-act="collect"]');
    await page.waitForFunction(() => /Nothing left/.test(document.getElementById("pcard").textContent));
    check(await page.isDisabled('#pcard [data-act="collect-yes"]'), "a second dry run finds nothing and can't be run");
    await page.click('#pcard [data-act="collect-no"]');

    // Live: the bar says how fresh the list is
    await page.waitForFunction(() => /Live · /.test(document.getElementById("live").textContent));
    check(true, "Pioneers bar says it's live");

    // Give: shelves, stack-size buttons, ready-made kits
    await page.click('#pcard [data-act="give"]');
    check(await page.isVisible('[data-pane="give"]'), "Give… on the card opens the Give tab");
    const shelves = await text(page, "#shelves");
    check(/Parts/.test(shelves) && /Equipment/.test(shelves) && /Space Elevator/.test(shelves), "shelves list the kinds of items: " + shelves);
    check(!/Water/.test(await page.evaluate(() => JSON.stringify([...document.querySelectorAll("#results .item")].map((b) => b.textContent)))), "fluids aren't offered");
    await page.click('[data-shelf="equip"]');
    check(/Jetpack/.test(await text(page, "#results")) && !/Iron Plate/.test(await text(page, "#results")), "Equipment shelf lists only equipment");
    await page.fill("#q", "iron plate");
    check(/stack 200/.test(await text(page, "#results")), "search shows the stack size");
    await page.press("#q", "Enter");
    check(/1 stack/.test(await text(page, "#basket")) && /5 stacks/.test(await text(page, "#basket")), "basket offers 1 stack / 5 stacks");
    await page.click('#basket [data-set="1000"]');
    check(await page.inputValue("#basket input") === "1000" && /5 stacks/.test(await text(page, "#basket .bn")), "5 stacks of iron plate = 1,000");
    await page.click("#clear");
    const ready = await text(page, "#readykits");
    check(/Explorer/.test(ready) && /Jetpack/.test(ready) && !/Hazmat/.test(ready), "ready-made kits only hold items this server has: " + ready.slice(0, 120));
    await page.click('#readykits [data-ready="0"]');
    check((await page.$$("#basket .bline")).length >= 4, "a ready-made kit fills the basket");
    await page.click("#give");
    await page.waitForFunction(() => /Gave Peach/.test(document.getElementById("toast").textContent));
    check(true, "kit gives to the picked pioneer");

    // Log: kinds + text filter
    await page.click('[data-tab="log"]');
    await page.waitForFunction(() => /Noclip on for Peach/.test(document.getElementById("log").textContent));
    check(/Collected everything for Peach/.test(await text(page, "#log")), "log names noclip and collect everything");
    await page.click('[data-kind="powers"]');
    check(!/Gave/.test(await text(page, "#log")), "Noclip & collect filter hides gives");
    await page.click('[data-kind="all"]');
    await page.fill("#logq", "jetpack");
    check(/Gave 1 × Jetpack/.test(await text(page, "#log")) && (await page.$$("#log .lline")).length === 1, "text filter finds one line");
    await page.fill("#logq", "");

    // Reload keeps the tab
    await page.click('[data-tab="teleport"]');
    await page.goto(URL.replace(/#.*/, ""));
    await page.waitForSelector("#app:not([hidden])");
    check(await page.isVisible('[data-pane="teleport"]'), "the last tab opens again after a reload");
    if (SHOTS) {
      await page.click('[data-tab="give"]'); await page.click('#readykits [data-ready="0"]');
      await page.screenshot({ path: SHOTS + "/admin-give.png" });
      await page.click('[data-tab="teleport"]'); await wait(400);
      await page.screenshot({ path: SHOTS + "/admin-teleport.png" });
    }
  });

  // Phone: nothing wider than the screen, tabs reachable
  await withMock([], { width: 390, height: 844 }, async (page) => {
    await page.waitForSelector("#pcard:not([hidden])");
    for (const t of ["give", "teleport", "area", "log"]) {
      await page.click(`[data-tab="${t}"]`); await wait(150);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(over <= 1, `phone: ${t} tab fits the screen (${over} px over)`);
    }
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    check(h < 2000, "phone: the Log tab page is " + h + " px tall (was ~2,300 for everything)");
    if (SHOTS) { await page.click('[data-tab="give"]'); await page.screenshot({ path: SHOTS + "/admin-phone.png", fullPage: true }); }
  });

  // A 1.4 server: noclip / collect say which update they need
  await withMock(["--old"], { width: 1280, height: 900 }, async (page) => {
    await page.waitForFunction(() => /older than 1\.7\.1/.test(document.getElementById("health").textContent));
    check(true, "older mod shows in the server line");
    await page.waitForSelector("#pcard:not([hidden])");
    await page.click('#pcard [data-act="noclip-on"]');
    await page.waitForFunction(() => /needs ACE Stats 1\.5/.test(document.getElementById("toast").textContent));
    check(true, "noclip on an older mod says it needs 1.5");
  });
})().catch((e) => { console.error(e); process.exitCode = 1; });
