# Critical Mass

ACE's incremental game: run a reactor, ride the heat, vent it by hand, go critical, melt down.
Lives at **incremental.aceclan.lol** (the games server serves this folder for that address) and at
games.aceclan.lol/incremental (GitHub Pages copy that works with the PC off). Saves are per address, in the browser.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page: top bar, "Next" strip, reactor drawing (SVG), heat gauge, vent wheel, tabs |
| `style.css` | The look: worn control room, painted steel + cream paper labels, matte (no glows) |
| `core.js` | Every rule and number. Edit `BAL`, `SHOP`, `LAB`, `FALLOUT` to rebalance |
| `ui.js` | Draws the state, input (Space vent, M max all, C critical, 1-6 buy), save/load, sounds, time away |
| `sim/sim.js` | A bot plays with the real rules and prints a timeline: `node incremental/sim/sim.js [--runs 3] [--lazy]` |
| `sim/check.js` | Pacing test (in `tools/test/run.py` quick set) |

## Design rules (from the person)

- Incremental, **not idle**: you play it. The heat gauge needs you to vent; venting in the green band
  ("clean vent") gives x2 Steam. Away time counts, but only up to 1 hour and without your venting.
- Always something close to buy (sim: longest wait between purchases under 60 s).
- Several currencies with mixed costs: Energy, Steam (Steam Shop = Energy + Steam), Isotopes (Lab = Isotopes + Steam),
  Fallout (permanent).
- Balance with maths and sims, not playtests.
- Hand-made look, no "AI" look: one art style, drawn icons, no neon.

## How a run goes (sim, Dec 29 balance)

Fuel Rod -> Cell -> Pile at the start; Criticality 1 ~3 min (Core), 2 ~7 min (Reactor), 3 ~12 min (Array),
then more Criticalities until 1e80 Energy: Meltdown ~25 min (late venting ~33 min). Second run ~20 min, then faster.
Fallout buys Half-Life, Spare Parts, Clean Burn, Head Start, Lab Notes, then **Fusion** (10 Fallout): the door to
area 2, still to be designed. Each new area should add a whole new system, not just bigger numbers.

## Numbers

Plain JS doubles (fine to 1e308). If a later area needs more, swap in break_eternity.js.
