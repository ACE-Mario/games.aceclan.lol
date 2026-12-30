// Hangout build mode in a real browser: start a build, place a table, set a trophy on its top (surface snapping),
// hang pictures on the wall (wall snapping), Shift+click and Ctrl+A to select several, nudge them with the arrows,
// turn them as one piece, undo/redo, copy and paste, the grid sizes and the search box. Fails on any page error.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/hangout_build_browsers.js
const { chromium } = require("playwright");
const BASE = (process.env.ACE_BASE || "http://localhost:5050") + "/hangout/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (what, ok, got) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `  (got ${got})`}`); if (!ok) fails++; };

(async () => {
  const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const pg = await b.newPage({ viewport: { width: 1400, height: 860 } });
  const errs = [];
  pg.on("pageerror", e => errs.push(e.message));
  await pg.goto(BASE);
  await sleep(4000);
  if (await pg.isVisible("#nameInput")) { await pg.fill("#nameInput", "Builder"); await pg.click("#lookDone"); }
  await sleep(3000);
  await pg.click("#buildBtn"); await sleep(1500);
  await pg.click("#bmGo"); await sleep(6000);
  const status = () => pg.textContent("#bmStatus");
  const count = async () => Number((await status()).split(" ")[0]);
  // Screen spot of a point in the room, and every item's x,z,y.
  const scr = (x, y, z) => pg.evaluate(([x, y, z]) => { const H = window.hangout; const v = new H.THREE.Vector3(x, y, z).project(H.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [x, y, z]);
  const items = () => pg.evaluate(() => { const g = [...window.hangoutData.values()].find(x => x.items); return [...g.items.values()].map(r => r.group.position.toArray().map(v => Math.round(v * 100) / 100)); });

  // Look down on the room, put a table under the pointer.
  await pg.keyboard.press("v"); await sleep(1500);
  await pg.click(".bm-cat[data-cat=furniture]"); await pg.click("[data-kind=table]");
  await pg.mouse.move(700, 430); await sleep(400); await pg.mouse.click(700, 430); await sleep(500);
  check("table placed", (await count()) === 1, await status());
  // A trophy pointed at the table top sits on it.
  await pg.click(".bm-cat[data-cat=deco]"); await pg.click("[data-kind=trophy]");
  const [t] = await items();
  const top = await scr(t[0] + 0.3, 0.81, t[2]);
  await pg.mouse.move(...top); await sleep(500);
  check("readout says it's on the table", (await pg.textContent("#bmPos")).includes("on Table"), await pg.textContent("#bmPos"));
  await pg.mouse.click(...top); await sleep(500);
  await pg.keyboard.press("Escape");
  check("trophy sits on the table top", (await items())[1][1] > 0.7, JSON.stringify(await items()));

  // Select both: click the trophy, then Ctrl+A.
  await pg.mouse.click(...top); await sleep(400);
  check("one thing selected", (await pg.textContent(".bm-side header")).includes("Trophy"), await pg.textContent(".bm-side header"));
  await pg.keyboard.press("Control+a"); await sleep(400);
  check("Ctrl+A selects both", (await pg.textContent(".bm-side header")).includes("2 things"), await pg.textContent(".bm-side header"));
  const before = JSON.stringify(await items());
  await pg.keyboard.press("ArrowRight"); await sleep(400);
  const nudged = JSON.stringify(await items());
  check("arrows move the selection", nudged !== before, nudged);
  await pg.keyboard.press("r"); await sleep(400);
  const turned = JSON.stringify(await items());
  await pg.keyboard.press("Control+z"); await sleep(900);
  check("undo puts the group back", JSON.stringify(await items()) === nudged, JSON.stringify(await items()));
  check("redo button is on after undo", !(await pg.isDisabled("#bmRedo")), "disabled");
  await pg.keyboard.press("Control+y"); await sleep(900);
  check("redo turns it again", JSON.stringify(await items()) === turned, JSON.stringify(await items()));
  // Copy and paste the pair.
  await pg.keyboard.press("Control+c"); await sleep(300);
  await pg.mouse.move(420, 320); await pg.keyboard.press("Control+v"); await sleep(400);
  await pg.mouse.move(440, 330); await sleep(300); await pg.mouse.click(440, 330); await sleep(500);
  check("paste adds both", (await count()) === 4, await status());
  await pg.keyboard.press("Escape");

  // Grid sizes and search.
  const sizes = [];
  for (let i = 0; i < 4; i++) { await pg.click("#bmSnap"); sizes.push(await pg.textContent("#bmSnap")); }
  check("grid button steps through the sizes", sizes.join("|") === "Grid 1 m|Grid 0.25 m|Grid off|Grid 0.5 m", sizes.join("|"));
  await pg.fill("#bmFind", "lamp"); await sleep(300);
  const found = await pg.$$eval("#bmItems [data-kind]", a => a.map(x => x.dataset.kind).join(","));
  check("search finds the lamps", found === "ceilinglamp,floorlamp", found);

  // Hang pictures on the north wall: face it from inside, aim high (above the horizon) and low.
  await pg.keyboard.press("v"); await sleep(300);
  await pg.evaluate(() => { const H = window.hangout; H.cam.yaw = 0; H.cam.pitch = 0.25; H.cam.want = 9; });
  await sleep(1500);
  await pg.fill("#bmFind", "picture"); await pg.keyboard.press("Enter"); await sleep(300);
  check("Enter in the search box doesn't open chat", await pg.evaluate(() => document.activeElement === document.body), "focus moved");
  const n0 = await count();
  for (const y of [1.5, 3.2]) { const p = await scr(-2 + y, y, -8); await pg.mouse.move(...p); await sleep(300); await pg.mouse.click(...p); await sleep(400); }
  check("both pictures hung on the wall", (await count()) === n0 + 2, await status());
  const wall = (await items()).slice(-2);
  check("pictures sit against the wall, facing in", wall.every(p => p[2] < -7.8), JSON.stringify(wall));
  await pg.keyboard.press("Escape");
  // Shift+click a second picture: two selected, and no shift lock.
  await pg.mouse.click(...(await scr(-0.5, 1.8, -7.95))); await sleep(300);
  await pg.keyboard.down("Shift"); await pg.mouse.click(...(await scr(1.2, 1.8, -7.95))); await pg.keyboard.up("Shift"); await sleep(400);
  check("Shift+click adds to the selection", (await pg.textContent(".bm-side header")).includes("2 things"), await pg.textContent(".bm-side header"));
  check("Shift didn't turn on shift lock", await pg.evaluate(() => !document.pointerLockElement), "locked");

  check("no page errors", !errs.length, errs.join(" | "));
  await b.close();
  console.log(fails ? `${fails} check(s) failed` : "Hangout build mode: all good");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
