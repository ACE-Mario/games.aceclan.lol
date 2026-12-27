# Ready-made adventures

The adventures on the ACE Tabletop start screen ("Ready-made adventures"). Pressing **Start** on one makes a new
campaign and loads its file, exactly like *Start from a campaign file…* would.

| File | What it is |
| --- | --- |
| `index.json` | The list the start screen reads. Made by `make_index.py`: don't edit it by hand |
| `make_index.py` | Rebuilds `index.json` from the campaign files here (`python together/dnd/adventures/make_index.py`) |
| `<id>.json` | An ACE Tabletop campaign file with a `shelf` block (kind, level, players, length, blurb, preview map) |
| `<id>-guide.docx` | The DM guide (Word): every room, read-aloud, clue, monster and stat block |
| `<id>-handouts.docx` | The player handouts (Word) |

Adventures now: The Hollow Deep (5-floor dungeon crawl, levels 1-5), Murder at the Gilded Goose (mystery, level 2),
The Hush of Thornbury (folk horror, levels 1-2), The Masquerade at Vell House (heist, level 3). All original;
monsters and magic items use SRD 5.1 rules (CC BY 4.0, see `../CREDITS.md`).

**Spoilers:** these files are public, like everything on the site. Players who open them see the whole plot.

**Making or changing one:** the Python that writes these maps and Word guides is in the project's campaign folder on the
PC (`G:\AceClan\Projects\D&D campaigns\ACE one-shots\generator`, The Hollow Deep's in `...\The Hollow Deep\generator`).
`python build.py OUT` writes the campaign files, `python docs.py OUT` the Word docs too, `python test_sim.py GAMES_REPO
OUT/*.json` loads each file into the real Tabletop rules and fires every trigger. Copy the results here as
`<id>.json`, `<id>-guide.docx`, `<id>-handouts.docx`, then run `make_index.py`.

The Forgotten Realms campaign is deliberately NOT here: it's the person's own campaign for their friends.
