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
| `ui.js` | Draws the state, input (Space vent, M max all, C critical, 1-6 buy, Q/W/E buy mode, hold to repeat, Shift-click shop max), save/load, options, sounds, time away, phone Vent dock |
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

## Dec 29 deep pass (what was added and why)

- **Rhythm**: clean vents in a row add +5% Steam each (up to +50% at 10). A vent outside the band or a SCRAM
  breaks it; Pressure Valve vents don't count either way. Makes timing matter all run, not just once.
- **Hold to buy** (tier Buy buttons and Steam Shop cards), **Shift-click / Max** for Steam Shop levels,
  **Q/W/E** for the tier buy mode.
- **"in 12s"** on tier buttons and shop cards that only lack Energy.
- **Meltdown look-ahead**: the Meltdown card says how much Energy gives one more Fallout.
- **Lab switches**: built Rod/Core/Array Lines and the Pressure Valve can be clicked on and off.
- **Phone Vent dock**: on narrow screens a heat bar + Vent button sits at the bottom once the big one scrolls away.
- **Logbook**: Past Meltdowns (time, how much faster than the run before, Fallout, clean %), Best Rhythm,
  number format option (letters / scientific / engineering), green band chime, key list.
- **Fixes**: a tab the browser froze for over a minute now gets the away catch-up (it used to lose everything
  past a minute); hidden-tab time is added up and reported once you look again; away time breeds Isotopes at a
  quarter rate (`BAL.awayIso`: an unattended core sits hot, so an hour away bred more than an hour of play);
  "10.00K"-style rounding now carries to the next letter; vent preview shows Steam and the Energy burst separately.

## How a run goes (sim, Dec 29 balance)

Fuel Rod -> Cell -> Pile at the start; Criticality 1 ~3 min (Core), 2 ~7 min (Reactor), 3 ~11 min (Array),
then more Criticalities until 1e80 Energy: Meltdown ~22 min for a perfect-timing bot (late venting ~33 min,
real players land in between). Second run ~18 min, then 13, 12, 11, 10. Fusion (10 Fallout) after ~7 runs.
Fallout buys Half-Life, Spare Parts, Clean Burn, Head Start, Lab Notes, then **Fusion** (10 Fallout): the door to
area 2, still to be designed. Each new area should add a whole new system, not just bigger numbers.

## Numbers

Plain JS doubles (fine to 1e308). If a later area needs more, swap in break_eternity.js.
