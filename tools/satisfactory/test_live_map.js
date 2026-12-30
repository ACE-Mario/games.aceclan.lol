// Browser test for the live map's explore tools (satisfactory/app.js + explore.js) on the made-up test factory (?sample).
//   node tools/satisfactory/test_live_map.js      (serves the repo itself on port 5079 with python's http.server)
// Checks: every sample machine is matched to its /world outline, clicking a smelter lights its belts back to the miners,
// Shift + drag makes an Area summary, search finds items / resource nodes, the view lands in the address (?at=),
// the floor slider hides the mezzanine, and nothing throws. Desktop size, then the phone bottom sheet.
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const PORT = 5079;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) { console.error("FAIL: " + msg); process.exitCode = 1; throw new Error(msg); }
function check(ok, msg) { if (!ok) fail(msg); console.log("ok - " + msg); }

(async () => {
  const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
  await wait(800);
  const browser = await chromium.launch();
  try {
    // ---------------- desktop ----------------
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/satisfactory/?sample`);
    await page.waitForFunction(() => window.AceMap && AceMap.data && AceMap.world);
    await wait(500);

    const m = await page.evaluate(() => ({ n: AceMap.data.buildings.length, matched: AceMap.data.buildings.filter((b) => AceMap.footOf(b)).length }));
    check(m.n > 0 && m.matched === m.n, `all ${m.n} machines matched to their outlines (${m.matched})`);

    // click the last smelter's outline: its trace should reach the miners and the constructor
    const trace = await page.evaluate(async () => {
      const it = AceMap.data.buildings.filter((b) => /Smelter/i.test(b.name)).pop(), wb = AceMap.footOf(it);
      AceMap.map.setView(AceMap.LL(it), 1.5, { animate: false });
      let lyr = null;
      AceMap.map.eachLayer((l) => { if (!lyr && l instanceof AceMap.L.Polygon && l.getPopup()) { const c = AceMap.corners(wb)[0], ll = l.getLatLngs()[0][0]; if (Math.abs(ll.lat - c.lat) < 1e-9 && Math.abs(ll.lng - c.lng) < 1e-9) lyr = l; } });
      lyr.openPopup();
      await new Promise((r) => setTimeout(r, 200));
      return document.querySelector(".trace")?.innerText || "";
    });
    check(/Fed by 3 × Miner/.test(trace) && /Feeds Constructor/.test(trace), "smelter trace: fed by the 3 miners, feeds a constructor");

    // Shift + drag a box round the factory -> Area tab
    await page.evaluate(() => { AceMap.map.closePopup(); AceMap.map.setView(AceMap.LL(AceMap.data.buildings[2]), -0.25, { animate: false }); });
    await wait(300);
    const box = await page.evaluate(() => {
      const xs = AceMap.data.buildings.map((b) => b.x), ys = AceMap.data.buildings.map((b) => b.y), P = (x, y) => AceMap.map.latLngToContainerPoint(AceMap.LL({ x, y }));
      const a = P(Math.min(...xs) - 4000, Math.min(...ys) - 4000), z = P(Math.max(...xs) + 4000, Math.max(...ys) + 4000);
      return [a.x, a.y, z.x, z.y];
    });
    await page.keyboard.down("Shift");
    await page.mouse.move(box[0], box[1]); await page.mouse.down(); await page.mouse.move(box[2], box[3], { steps: 6 }); await page.mouse.up();
    await page.keyboard.up("Shift");
    await wait(300);
    const area = await page.evaluate(() => [AceMap.tab, document.getElementById("panel").innerText]);
    check(area[0] === "area" && /Goes out/i.test(area[1]) && /Iron Rod/.test(area[1]), "Shift + drag opens the Area tab with what the box makes");
    check(await page.evaluate(() => !document.getElementById("arPlan").disabled), "Open in planner is ready");

    // search
    await page.fill("#msq", "pure iron");
    const found = await page.evaluate(() => [...document.querySelectorAll("#msr button")].map((b) => b.innerText));
    check(found.some((t) => /Pure Iron Ore node/.test(t)), "search finds free resource nodes");
    await page.fill("#msq", "iron rod");
    await page.keyboard.press("Enter");
    await wait(1500);
    check(/[?&]at=-?\d+,-?\d+,/.test(page.url()), "the view is kept in the address: " + page.url());

    // floor slider: floor 1 hides the mezzanine machines
    const floors = await page.evaluate(async () => {
      const r = document.getElementById("flr"), before = AceMap.world.buildings.filter((b) => AceMap.zOK(b.z)).length;
      r.value = 0; r.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((res) => setTimeout(res, 200));
      return { shown: !document.getElementById("floors").hidden, before, after: AceMap.world.buildings.filter((b) => AceMap.zOK(b.z)).length, label: document.getElementById("flv").textContent };
    });
    check(floors.shown && floors.after < floors.before && floors.label === "Floor 1", `floor slider: ${floors.before} -> ${floors.after} buildings on Floor 1`);
    check(!errors.length, "no page errors (desktop) " + errors.join(" | "));

    // ---------------- phone: bottom sheet ----------------
    const ph = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const perr = [];
    ph.on("pageerror", (e) => perr.push(e.message));
    await ph.goto(`http://localhost:${PORT}/satisfactory/?sample`);
    await ph.waitForFunction(() => window.AceMap && AceMap.data);
    const closedH = await ph.evaluate(() => document.getElementById("side").getBoundingClientRect().height);
    await ph.tap("#grab");
    await wait(400);
    const openH = await ph.evaluate(() => document.getElementById("side").getBoundingClientRect().height);
    check(closedH < 200 && openH > closedH + 150, `phone sheet: ${Math.round(closedH)} px closed, ${Math.round(openH)} px open`);
    const cut = await ph.evaluate(() => [...document.querySelectorAll(".kpi b")].some((b) => b.scrollWidth > b.clientWidth + 1));
    check(!cut, "no cut-off numbers on the phone");
    check(!perr.length, "no page errors (phone) " + perr.join(" | "));
  } finally { await browser.close(); srv.kill(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
