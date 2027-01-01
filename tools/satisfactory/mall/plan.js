// plan.js: works out how many machines each part needs so every shop fills at the rate you ask for.
//
// Usage: node plan.js specs/tier1-2.targets.json > specs/tier1-2.json
//
// The targets file says, per variant ("standard" = default recipes, "alt" = alternates), which recipe
// makes each item and how many per minute should reach that item's shop. Parts that other parts are
// made from get extra machines for that. Machine counts are rounded up and every machine in a group
// runs at the same clock (no Power Shards), so the shop gets exactly the target.
'use strict';
const fs = require('fs');
const path = require('path');
const { recipes, items } = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'recipes.json')));
const T = JSON.parse(fs.readFileSync(process.argv[2]));

function solve(variant) {
  const pick = T.variants[variant]; // item -> recipe
  const need = {};                  // item -> per minute made
  for (const [item, r] of Object.entries(T.shops)) need[item] = r;
  // demand flows down from the finished parts; repeat until nothing changes (no loops in these recipes)
  const order = [];
  const visit = (it, seen = new Set()) => {
    if (seen.has(it)) throw new Error('loop at ' + it); seen.add(it);
    const rec = pick[it]; if (!rec) return;
    for (const i of recipes[rec].in) visit(i.item, new Set(seen));
    if (!order.includes(it)) order.push(it);
  };
  for (const it of Object.keys(pick)) visit(it);
  const made = {}; for (const it of order) made[it] = 0;
  const raw = {};
  for (const it of order.slice().reverse()) {
    const r = recipes[pick[it]];
    const out = r.out.find(o => o.item === it).amount;
    const total = (T.shops[it] || 0) + (made[it] || 0);
    made[it] = total;
    const runs = total / out; // recipe runs per minute
    for (const i of r.in) { if (pick[i.item]) made[i.item] = (made[i.item] || 0) + runs * i.amount; else raw[i.item] = (raw[i.item] || 0) + runs * i.amount; }
  }
  const groups = order.map(it => {
    const rec = pick[it], r = recipes[rec];
    const out = r.out.find(o => o.item === it).amount * 60 / r.time; // per machine at 100 %
    const count = Math.max(1, Math.ceil(made[it] / out - 1e-9));
    const clock = Math.round(made[it] / (count * out) * 10000) / 10000;
    return { item: it, name: items[it].name, shop: true, [variant]: { recipe: rec, name: r.name, building: r.machine.replace('Desc_', 'Build_'), count, clock, perMin: Math.round(made[it] * 100) / 100, toShop: T.shops[it] || 0 } };
  });
  return { groups, raw };
}

const out = { name: T.name, description: T.description, tiers: T.tiers, streetLength: T.streetLength, style: T.style, inputs: [], groups: [] };
const byItem = new Map();
const rawAll = {};
for (const v of Object.keys(T.variants)) {
  const s = solve(v);
  for (const g of s.groups) { if (!byItem.has(g.item)) { byItem.set(g.item, { item: g.item, name: g.name, shop: true }); out.groups.push(byItem.get(g.item)); } byItem.get(g.item)[v] = g[v]; }
  for (const [k, n] of Object.entries(s.raw)) { rawAll[k] = rawAll[k] || {}; rawAll[k][v] = Math.round(n * 100) / 100; }
  out[v + 'Power'] = null;
}
// one plug-in belt per belt's worth of ore (Mk n belt speeds below)
const SPEED = { 1: 60, 2: 120, 3: 270, 4: 480, 5: 780, 6: 1200 }[(T.tiers && (T.tiers.input || T.tiers.belt)) || 4];
for (const [k, v] of Object.entries(rawAll)) { const rate = Math.max(...Object.values(v)); out.inputs.push({ item: k, name: items[k].name, rate, perVariant: v, fluid: items[k].form !== 'solid' && items[k].form !== 'RF_SOLID', lines: Math.ceil(rate / SPEED - 1e-9) }); }
process.stdout.write(JSON.stringify(out, null, 1) + '\n');
