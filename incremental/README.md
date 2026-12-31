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
| `fusion.js` | Area 2 (Fusion): every rule and number (`FBAL`, `PARTS`, `FRESEARCH`); plugs into core.js through `CM.HOOKS` |
| `fusion-ui.js` | The Fusion screen: tokamak drawing with the wall-slot ring, Trim bar, Plasma / Wall Ring / Research panes, header numbers |
| `save.js` | Save safety: versioned envelope + checksum, migrations, backups, export/import (see "Saves" below) |
| `sim/check.js` | Pacing test (in `tools/test/run.py` quick set), also runs the whole-journey sim |
| `sim/journey.js` | A bot plays from a new save to the Star Forge door: `node incremental/sim/journey.js [--lazy] [--quiet]` |
| `sim/save_test.js` | Save safety test (quick set) |
| `../server/incremental_cloud.py` | Cloud save on the games server: `/api/incremental/save|load|revs|rev` (test: `server/playtest/incremental_cloud_check.py`) |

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

## Fusion (area 2, Dec 31)

Bought with 6 Fallout once the Dead Man's Switch (auto Meltdown) is owned. The reactor keeps running beside it:
Fusion never resets it, and opening Fusion builds every reactor autobuyer + the Pressure Valve (kept through Meltdowns).
Research behind it: `/mnt/project-files/critical-mass/research/reports/Incremental later layer design.md` (project files).

- **Helium** = Density x Temperature x Confinement x streak x wall x Q milestones. Three buy lines (Injectors, Heaters,
  Coils); each 10 levels doubles. Coils also cost reactor **Steam** (mixed costs keep area 1 useful).
- **Wall ring** (12 slots, 16 and 20 with research): Blankets breed **Tritium**, Multipliers next to Blankets +50%,
  Ports raise the Injector/Heater cap, Shields soften missed bursts. Taking a part out refunds it, so layouts are free
  to try. Breeding below burning starves the plasma (x0.05) once the tank is empty.
  With the tank dry and breeding below burning, a Blanket can be paid in Helium (100 per Tritium of its price),
  so the ring can never get stuck at 0 Tritium (the sim bot doesn't use this, so pacing numbers are unchanged).
- **Trim** (the active part): bursts (ELMs) come every 6-11 s with a 1.6 s warning and a 1 s window. A hit raises the
  streak (+5% Helium each, max 20); a miss wears the wall (it heals by itself, output never drops below 40%); trimming
  early costs 3 streak. Away from the page bursts pass harmlessly.
- **Q** = Density x Confinement x 0.005 x streak. Q 1, Q 5, Q 10 give x2, x3, x2 for good.
- **Quench** (Fusion's reset) at 10M Helium held: Flux = floor(2 x sqrt(peak / 1e7)), paid only on beating the best
  peak, x(1 + trim quality). Keeps the ring, Tritium and research; each Quench done gives Helium x1.5 more.
- **Research** (Flux): Active branch (Fast Hands, Deep Streak, Perfect Pulse) vs Idle branch (Steady Field, ELM Coils,
  Calm Plasma); tiers 2-3 are pick-one, respec at any Quench. Core: autobuy rail, Lithium-6, bigger vessels,
  Superconductors, Turbine Link, and the Star Forge door (8 Flux + Q 10).

Sim (`sim/journey.js`): Fusion opens ~60 min (lazy ~87). Then first Quench ~10 min, Q 10 ~34 min, Star Forge door
~37 min attentive / ~49 min lazy; longest wait with nothing to buy ~2.4 min.

## Saves (progress must never be lost)

- Key `criticalmass.save` holds `{fmt, v, t, play, score, sum, data}`; `sum` is a checksum of `data`. The old
  `critical-mass-save` key is read once and never deleted. `MIGRATIONS` in save.js upgrade old versions step by step.
- A save is refused if it holds NaN/Infinity or if progress (`score`) went backwards, unless the player chose it
  (wipe, import, backup). A save that can't be read is copied aside and the game falls back to the newest backup;
  if nothing can be read the tab runs read-only and never writes over it.
- Backups by themselves (1 min, 10 min, 1 h, 1 day) plus "Before the last reset" (Meltdown, Quench, wipe) and
  "Before the last import / load". Logbook lists them with Load.
- Export text `CRITMASS1:...:END` (old base64 saves still load), Download save file, drop a file on the page.
- Only one tab saves (Web Locks); a second tab offers "Play here instead".
- Cloud save: a private 32-hex code made in the browser; syncs every minute and on leaving the page. A newer
  cloud save from another device is offered, never loaded over a further-along game without asking.
- games.aceclan.lol/incremental offers "Move my save" to incremental.aceclan.lol (the save rides in the link hash).

## Next areas (planned)

- **Area 3, Star Forge** (active): build heavier elements up a ladder toward a supernova.
- **Area 4, the Grid** (calmer): route the power to a growing city.
