// Builds data/recipes.json from SatisfactoryTools data1.0.json (MIT, https://github.com/greeny/SatisfactoryTools):
// every recipe (machine + building recipes) and every item's name and form (solid / liquid / gas).
// Usage: node extract/recipes.js <data1.0.json> data/recipes.json
const fs = require('fs');
const [src, out] = process.argv.slice(2);
const d = JSON.parse(fs.readFileSync(src));
const recipes = {}, items = {};
for (const r of Object.values(d.recipes)) recipes[r.className] = { name: r.name, alt: r.alternate, time: r.time,
  in: r.ingredients, out: r.products, machine: (r.producedIn || []).filter(m => !/BuildGun|Workbench|Workshop|Converter_C$/.test(m) || /Converter/.test(m))[0] || null,
  forBuilding: r.forBuilding };
for (const i of Object.values(d.items)) items[i.className] = { name: i.name, form: i.liquid ? 'fluid' : 'solid', stack: i.stackSize };
// building recipes in data1.0 list ingredients under the same keys, keep them for the header's cost
const buildings = {};
for (const b of Object.values(d.buildings)) buildings[b.className] = { name: b.name, power: b.metadata && b.metadata.powerConsumption };
fs.writeFileSync(out, JSON.stringify({ src: 'SatisfactoryTools data1.0.json (MIT); names and numbers (c) Coffee Stain Studios', recipes, items, buildings }));
console.log(Object.keys(recipes).length, 'recipes', Object.keys(items).length, 'items');
