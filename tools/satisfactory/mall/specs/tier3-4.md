# ACE Mall T3-4 ("Steel Quarter")

Stocks every part that any Tier 3-4 building needs (Coal Generator, Water Extractor, pipes, Foundry,
Miner Mk.2, Industrial Storage, Mk.3 belts/lifts, Blueprint Designer, Hypertubes, Power Storage,
Power Tower, Tractor, Truck Station) plus the Tier 3-4 space elevator parts (Versatile Framework,
Automated Wiring), so it works on its own without the Tier 1-2 mall.

Shop rates are sized so each box fills in about an hour and the raw inputs stay near one Mk.4 belt each.

## Why each alternate (the `alt` variant)

No refinery recipes: there's no oil at Tier 3-4.

| Item | Alternate | Why it's better |
| --- | --- | --- |
| Iron Ingot | Iron Alloy Ingot | 15 ingots from 8 iron + 2 copper ore |
| Copper Ingot | Copper Alloy Ingot | 10 ingots from 5 copper + 5 iron ore, 100/min per foundry |
| Steel Ingot | Solid Steel Ingot | 60/min per foundry from iron ingot + coal |
| Steel Beam | Molded Beam | 2.7 steel ingots per beam instead of 4 |
| Steel Pipe | Molded Steel Pipe | 1 steel ingot per pipe instead of 1.5 |
| Encased Industrial Beam | Encased Industrial Pipe | pipes + concrete, cheaper in steel |
| Quickwire | Fused Quickwire | 12 per caterium ingot instead of 5 |
| Stator | Quickwire Stator | no wire, 8/min per assembler |
| Rotor | Steel Rotor | pipe + wire, no screws or rods |
| Wire | Fused Wire | 90/min per assembler |
| Iron Plate | Steel Cast Plate | 45/min per foundry |
| Iron Rod | Steel Rod | 4 rods per steel ingot |
| Screw | Steel Screw | 52 screws per beam |
| Reinforced Iron Plate | Stitched Iron Plate | plates + wire, no screws |
| Modular Frame | Steeled Frame | 3 frames from 2 reinforced plates |

Kept default: Motor (Rigor Motor needs Crystal Oscillators), Cable and Concrete (the better ones need
rubber, quartz or water), Copper Sheet (Steamed needs a refinery), Caterium Ingot.

Rebuild: `node plan.js specs/tier3-4.targets.json > specs/tier3-4.json && node build.js specs/tier3-4.json out`
