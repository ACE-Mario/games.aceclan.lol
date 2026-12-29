"""ACE Game Kit tool: make a new game in one command, check it, or take it out again.

    python tools/gamekit/gamekit.py new pushluck "ACE Push Your Luck"                    # a turn game in party/
    python tools/gamekit/gamekit.py new guessit "ACE Guess It" --template rounds --category gameshows
    python tools/gamekit/gamekit.py check pushluck        # is everything wired up? then bots play it (preflight)
    python tools/gamekit/gamekit.py sim pushluck          # bots play 200 games in a second: length, who wins, scores
    python tools/gamekit/gamekit.py remove pushluck       # undo "new" (only for games this tool made)
    python tools/gamekit/gamekit.py templates             # list the starter templates

"new" writes a game that works straight away, and wires it into every place a game has to be listed:

    <category>/<id>/index.html, <id>.js, style.css, game.json (+ the template's data files)   the page
    server/games/<id>.py                                                                     the rules
    server/games/__init__.py      the server's list of games (GAMES)
    shared/paths.js               which category folder the game is in
    index.html                    a card on the home page shelf for its category
    hidden.json                   the game starts HIDDEN, so nobody finds it half-built (Jerry's Games tab, or
                                  "gamekit.py show <id>", shows it when it's ready). Hidden games still open by link.
    OVERVIEW.md                     a line for the game (the repo overview)
    hangout/rooms/arcade.js       a cabinet in the Hangout Arcade (party, game show and cards & boards games)

Then run the server locally (python server/server.py --local) and open http://localhost:5050/<category>/<id>/.
GAMEKIT.md (repo root) explains how to change the game from there.

Uses only Python's standard library. Every file is written with \\n line ends and UTF-8, the same as the repo.
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
TEMPLATES = os.path.join(HERE, "templates")
NO_WINDOW = 0x08000000 if os.name == "nt" else 0     # CREATE_NO_WINDOW: never flash a console window on the PC

# The version tag on shared/kit.js + kit.css links. Bump it when you change those files so browsers fetch them again.
KIT_VERSION = "20261227"

# Category folder -> the home page shelf it goes on (index.html <section class="shelf shelf-...">).
SHELVES = {"daily": "shelf-daily", "party": "shelf-party", "gameshows": "shelf-show",
           "cards-and-boards": "shelf-table", "together": "shelf-make"}
# Words the home page card shows after the player count (the count must stay the first tag: shared/shelves.js).
TEMPLATE_TAGS = {"turns": ["Turns", "Quick"], "rounds": ["Everyone at once", "Quick"]}
# A plain card picture per template (the game's own art can replace it in index.html later).
ART = {
    "turns": ('<svg class="icon" viewBox="0 0 110 66" aria-hidden="true">'
              '<rect x="30" y="10" width="46" height="46" rx="10" fill="#f4f1ea"/>'
              '<circle cx="42" cy="22" r="5" fill="#1b1b24"/><circle cx="53" cy="33" r="5" fill="#1b1b24"/>'
              '<circle cx="64" cy="44" r="5" fill="#1b1b24"/></svg>'),
    "rounds": ('<svg class="icon" viewBox="0 0 110 66" aria-hidden="true">'
               '<rect x="16" y="12" width="78" height="42" rx="8" fill="#f4f1ea"/>'
               '<text x="55" y="42" text-anchor="middle" font-family="Rajdhani, sans-serif" font-weight="700" '
               'font-size="26" fill="#1b1b24">? 42 ?</text></svg>'),
}


# ---- Small file helpers ---------------------------------------------------------------------------------------
def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def rel(path):
    return os.path.relpath(path, REPO).replace(os.sep, "/")


def fail(msg):
    print("Stopped: " + msg)
    sys.exit(1)


# ---- What's already there --------------------------------------------------------------------------------------
def paths_js():
    return os.path.join(REPO, "shared", "paths.js")


def listed_ids():
    """Every game id in shared/paths.js (the site's list of game folders)."""
    return set(re.findall(r'"([a-z0-9]+)"', re.search(r"var CATS = \{(.*?)\};", read(paths_js()), re.S).group(1)))


def category_of(gid):
    for cat in SHELVES:
        if os.path.isdir(os.path.join(REPO, cat, gid)):
            return cat
    return None


def class_name(name, gid):
    """ "ACE Push Your Luck" -> "PushYourLuck" (the Python class). Falls back to the id."""
    words = [w for w in re.findall(r"[A-Za-z0-9]+", name) if w.upper() != "ACE"]
    out = "".join(w[:1].upper() + w[1:] for w in words) or gid.title()
    if out[0].isdigit():
        out = "Game" + out
    return out


# ---- new ------------------------------------------------------------------------------------------------------
def cmd_new(args):
    gid, name, cat, tpl = args.id.lower(), args.name.strip(), args.category, args.template
    if not re.fullmatch(r"[a-z][a-z0-9]{1,15}", gid):
        fail("the id must be 2-16 lowercase letters/numbers starting with a letter (it becomes the folder name and "
             "the server's game type, and can never change later).")
    if cat not in SHELVES:
        fail(f"category must be one of: {', '.join(SHELVES)}")
    src = os.path.join(TEMPLATES, tpl)
    if not os.path.isdir(src):
        fail(f"no template called {tpl!r}. Try: {', '.join(templates())}")
    if gid in listed_ids() or category_of(gid) or os.path.exists(os.path.join(REPO, gid)):
        fail(f"there's already a game or folder called {gid!r}.")
    server_file = os.path.join(REPO, "server", "games", gid + ".py")
    if os.path.exists(server_file):
        fail(f"{rel(server_file)} already exists.")
    cls = class_name(name, gid)
    init = os.path.join(REPO, "server", "games", "__init__.py")
    if re.search(rf"\b{cls}\b", read(init)):
        cls += "Game"                                   # don't clash with a class the server already imports
    players = json.loads(read(os.path.join(src, "game.json")))["players"]
    blurb = args.blurb or json.loads(read(os.path.join(src, "game.json")))["blurb"]

    fill = {"__ID__": gid, "__NAME__": name, "__CLASS__": cls, "__CAT__": cat, "__KITV__": KIT_VERSION,
            "__DATE__": datetime.date.today().strftime("%Y%m%d"), "__BLURB__": html_text(blurb)}

    def sub(text):
        for k, v in fill.items():
            text = text.replace(k, v)
        return text

    # 1. The page folder: every template file except server.py; page.js becomes <id>.js.
    folder = os.path.join(REPO, cat, gid)
    made = []
    for fn in sorted(os.listdir(src)):
        if fn == "server.py":
            continue
        out = os.path.join(folder, gid + ".js" if fn == "page.js" else fn)
        text = sub(read(os.path.join(src, fn)))
        if fn == "game.json":
            man = json.loads(text)
            man["blurb"] = blurb                       # json.dumps escapes it properly
            text = json.dumps(man, indent=2, ensure_ascii=False) + "\n"
        write(out, text)
        made.append(rel(out))
    # 2. The rules.
    write(server_file, sub(read(os.path.join(src, "server.py"))))
    made.append(rel(server_file))

    # 3-7. The lists every game must be on.
    register_server(gid, cls)
    register_paths(gid, cat)
    add_home_card(gid, name, cat, tpl, players, blurb)
    if not args.show:
        set_hidden(gid, True)
    add_overview_line(gid, name, cat, tpl)
    cabinet = add_arcade_cabinet(gid, name, cat)

    print(f"Made {name} ({gid}) from the {tpl!r} template:")
    for m in made:
        print("  new   " + m)
    print("  edit  server/games/__init__.py, shared/paths.js, index.html (home card), OVERVIEW.md"
          + (", hangout/rooms/arcade.js (Arcade cabinet)" if cabinet else "")
          + ("" if args.show else ", hidden.json (hidden until you show it)"))
    print()
    print("Next:")
    print("  python server/server.py --local")
    print(f"  open http://localhost:5050/{cat}/{gid}/   (Fill with bots lets you play it alone)")
    print(f"  python tools/gamekit/gamekit.py check {gid}   (bots play it through the real server)")


def templates():
    return sorted(d for d in os.listdir(TEMPLATES) if os.path.isdir(os.path.join(TEMPLATES, d)))


def html_text(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def register_server(gid, cls):
    """server/games/__init__.py: import the class and add it to GAMES (at the end of the list)."""
    path = os.path.join(REPO, "server", "games", "__init__.py")
    text = read(path)
    imports_end = text.index("\n\nGAMES = ")
    text = text[:imports_end] + f"\nfrom .{gid} import {cls}" + text[imports_end:]
    close = text.index(")}", text.index("GAMES = "))
    text = text[:close] + f", {cls}()" + text[close:]
    write(path, text)


def register_paths(gid, cat):
    """shared/paths.js: add the id to its category's list."""
    path = paths_js()
    text = read(path)
    m = re.search(rf'("{re.escape(cat)}": \[)(.*?)(\])', text)
    text = text[:m.end(2)] + f', "{gid}"' + text[m.end(2):]
    write(path, text)


def add_home_card(gid, name, cat, tpl, players, blurb):
    """index.html: a card at the end of the category's shelf. The player count must be the first tag."""
    path = os.path.join(REPO, "index.html")
    text = read(path)
    start = text.index(f'<section class="shelf {SHELVES[cat]}"')
    end = text.index("    </div>\n  </section>", start)          # the end of that shelf's <div class="games">
    lo, hi = players
    tags = "".join(f"<span>{t}</span>" for t in [f"{lo}–{hi} players"] + TEMPLATE_TAGS.get(tpl, []))
    card = (f'      <a class="game" href="{cat}/{gid}/" style="--g1:#22213a;--g2:#111019;--glow:#8b7bff" data-kit="{gid}">\n'
            f'        <div class="art">{ART.get(tpl, ART["turns"])}</div>\n'
            f'        <div class="body">\n'
            f'          <h3>{html_text(name)}</h3>\n'
            f'          <p>{html_text(blurb)}</p>\n'
            f'          <div class="tags">{tags}</div>\n'
            f'        </div>\n'
            f'        <span class="play">Play <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>\n'
            f'      </a>\n')
    write(path, text[:end] + card + text[end:])


def set_hidden(gid, hide):
    path = os.path.join(REPO, "hidden.json")
    data = json.loads(read(path))
    ids = [g for g in data.get("hidden", []) if g != gid]
    if hide:
        ids.append(gid)
    data["hidden"] = sorted(ids)
    write(path, json.dumps(data, indent=2) + "\n")


def add_overview_line(gid, name, cat, tpl):
    """OVERVIEW.md: one line under the category's heading, after its last bullet."""
    path = os.path.join(REPO, "OVERVIEW.md")
    text = read(path)
    head = text.index(f"**{cat}/**")
    nxt = text.find("\n\n", head)                    # each category block ends with a blank line
    line = (f"\n- `{gid}/`: {name}, made with the Game Kit ({tpl} template; settings in `game.json`, page `{gid}.js` "
            f"on `shared/kit.js`). `{gid}.py` (KitGame, `server/games/kit.py`)")
    write(path, text[:nxt] + line + text[nxt:])


# The Hangout Arcade's cabinet lists (hangout/rooms/arcade.js) for each category. Hidden games get no cabinet in the
# Arcade by themselves (kit.cabinet skips them), so the cabinet appears when the game is shown.
ARCADE_LISTS = {"party": "MORE_PARTY", "gameshows": "SHOWS", "cards-and-boards": "TABLE"}


def arcade_js():
    return os.path.join(REPO, "hangout", "rooms", "arcade.js")


def add_arcade_cabinet(gid, name, cat):
    """hangout/rooms/arcade.js: a cabinet at the end of the category's list. Returns False for categories with none."""
    const = ARCADE_LISTS.get(cat)
    if not const or not os.path.exists(arcade_js()):
        return False
    text = read(arcade_js())
    start = text.index(f"const {const} = [")
    end = text.index("\n];", start)                  # the list's closing bracket, on its own line
    title = re.sub(r"^(ACE|Ace) ", "", name).replace('"', "'")
    write(arcade_js(), text[:end] + f'\n  ["{gid}", "{title}", "#8b7bff"],' + text[end:])
    return True


def remove_arcade_cabinet(gid):
    if os.path.exists(arcade_js()):
        write(arcade_js(), re.sub(rf'\n  \["{gid}", "[^"]*", "#[0-9a-fA-F]{{6}}"\],', "", read(arcade_js())))


# ---- show / hide ------------------------------------------------------------------------------------------------
def cmd_show(args):
    set_hidden(args.id, False)
    print(f"{args.id} is on the home page now (removed from hidden.json).")


def cmd_hide(args):
    set_hidden(args.id, True)
    print(f"{args.id} is hidden from the home page (in hidden.json).")


# ---- check ------------------------------------------------------------------------------------------------------
def cmd_check(args):
    """Is the game wired up everywhere? Then bots play it through the real server code (preflight)."""
    gid = args.id
    problems = []
    cat = category_of(gid)
    if not cat:
        problems.append(f"no folder {gid}/ in any category ({', '.join(SHELVES)})")
    else:
        folder = os.path.join(REPO, cat, gid)
        for fn in ("index.html", "game.json", f"{gid}.js"):
            if not os.path.isfile(os.path.join(folder, fn)):
                problems.append(f"{cat}/{gid}/{fn} is missing")
        try:
            man = json.loads(read(os.path.join(folder, "game.json")))
            problems += check_manifest(man, gid)
        except (OSError, ValueError) as e:
            problems.append(f"game.json doesn't read: {e}")
        if f'href="{cat}/{gid}/"' not in read(os.path.join(REPO, "index.html")):
            problems.append("no card on the home page (index.html)")
    if gid not in listed_ids():
        problems.append("not listed in shared/paths.js")
    if not re.search(rf"from \.{gid} import", read(os.path.join(REPO, "server", "games", "__init__.py"))):
        problems.append("not imported in server/games/__init__.py (so the server can't host it)")
    if f"`{gid}/`" not in read(os.path.join(REPO, "OVERVIEW.md")):
        problems.append("no line in OVERVIEW.md")
    hidden = gid in json.loads(read(os.path.join(REPO, "hidden.json"))).get("hidden", [])
    for p in problems:
        print("  problem  " + p)
    if problems:
        fail(f"{len(problems)} thing(s) to fix before the bot test.")
    print(f"{gid}: wired up everywhere" + (" (hidden from the home page)." if hidden else "."))
    print("Bots are playing it through the real server code (preflight.py --worktree)...")
    cmd = [sys.executable, os.path.join(REPO, "server", "playtest", "preflight.py"), "--worktree", "--games", gid]
    sys.exit(subprocess.call(cmd, cwd=REPO, creationflags=NO_WINDOW))


def check_manifest(man, gid):
    out = []
    if man.get("id") != gid:
        out.append(f"game.json id is {man.get('id')!r}, not {gid!r}")
    if not man.get("name"):
        out.append("game.json has no name")
    p = man.get("players")
    if not (isinstance(p, list) and len(p) == 2 and all(isinstance(x, int) for x in p) and 1 <= p[0] <= p[1]):
        out.append('game.json "players" should be [fewest, most], e.g. [2, 6]')
    for o in man.get("options", []):
        if not o.get("key") or not o.get("choices"):
            out.append(f"game.json option {o!r} needs a key and choices")
    return out


# ---- sim --------------------------------------------------------------------------------------------------------
class SimClock:
    """A pretend clock, so bot pauses and round timers take no real time (same idea as round_bots.py)."""
    def __init__(self):
        self.now = 1_000_000.0

    def __call__(self):
        return self.now


class SimRoom:
    """Just enough of server.py's Room for a game's rules to run: players, state, who the leader is."""
    def __init__(self, n):
        self.players = {f"bot{i}": {"name": f"Bot {i + 1}", "sids": set(), "bot": True, "role": "player", "team": None}
                        for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "bot0"


def cmd_sim(args):
    """Bots play many whole games of one game straight through its rules (no server, no browser) and the
    numbers come out: how long a game lasts, whether going first helps, how close the scores are. Good for
    balancing a game with maths before anyone plays it."""
    import importlib
    import random
    import statistics
    import time
    sys.path.insert(0, os.path.join(REPO, "server"))
    clock = SimClock()
    time.time = clock                                   # every time.time() in the rules now reads the pretend clock
    mod = importlib.import_module(f"games.{args.id}")
    from games.base import SeatedGame
    cls = next((c for c in vars(mod).values() if isinstance(c, type) and issubclass(c, SeatedGame)
                and getattr(c, "id", None) == args.id), None)
    if not cls:
        fail(f"server/games/{args.id}.py has no game class with id = {args.id!r}.")
    game = cls()
    if not game.bots:
        fail(f"{args.id} has no bots, so it can't be simulated.")
    players = args.players or max(game.min_players, min(game.max_players, 4))
    options = dict(kv.split("=", 1) for kv in args.option or [])
    random.seed(args.seed)
    lengths, firsts, spreads, stuck = [], 0, [], 0
    wins = [0] * players
    for _ in range(args.games):
        room = SimRoom(players)
        s = room.state = game.new_state(options)
        s["seats"] = list(room.players)                 # seat order fixed: seat 0 always goes first
        s["started"] = True
        err = game.begin(room, s)
        if err:
            fail(f"the game didn't start: {err}")
        start = clock.now
        while not s["over"] and clock.now - start < args.max_minutes * 60:
            clock.now += 0.5
            game.tick(room, clock.now)
            s = room.state
        if not s["over"]:
            stuck += 1
            continue
        lengths.append((clock.now - start) / 60)
        winners = s["winner"] if isinstance(s["winner"], list) else [s["winner"]]
        for w in winners:
            if isinstance(w, int) and 0 <= w < players:
                wins[w] += 1 / len(winners)
        if 0 in winners:
            firsts += 1
        if s.get("scores"):
            spreads.append(max(s["scores"]) - min(s["scores"]))
    done = len(lengths)
    print(f"{game.name}: {args.games} games, {players} bots" + (f", options {options}" if options else ""))
    if not done:
        fail(f"no game finished within {args.max_minutes} minutes of game time.")
    print(f"  game length   median {statistics.median(lengths):.1f} min, shortest {min(lengths):.1f}, "
          f"longest {max(lengths):.1f} (game time, with bots' {1.2:.1f} s pauses)")
    print("  wins by seat  " + ", ".join(f"seat {i + 1}: {w / done:.0%}" for i, w in enumerate(wins))
          + f"   (fair would be {1 / players:.0%} each; seat 1 goes first)")
    if spreads:
        print(f"  score gap     median {statistics.median(spreads):.0f} points between first and last")
    if stuck:
        print(f"  NOT FINISHED  {stuck} game(s) were still going after {args.max_minutes} minutes: check for a stuck phase")


# ---- remove -----------------------------------------------------------------------------------------------------
def cmd_remove(args):
    """Undo "new": only for games whose game.json says the kit made them, and only with --yes."""
    gid = args.id
    cat = category_of(gid)
    if not cat:
        fail(f"no game folder called {gid!r}.")
    folder = os.path.join(REPO, cat, gid)
    try:
        man = json.loads(read(os.path.join(folder, "game.json")))
    except (OSError, ValueError):
        man = {}
    if not str(man.get("made_with", "")).startswith("gamekit"):
        fail(f"{gid} wasn't made by the Game Kit (game.json has no made_with). Take it out by hand.")
    if not args.yes:
        print(f"This deletes {cat}/{gid}/ and server/games/{gid}.py and takes {gid} off every list.")
        print(f"Run again with --yes to do it:  python tools/gamekit/gamekit.py remove {gid} --yes")
        return
    shutil.rmtree(folder)
    server_file = os.path.join(REPO, "server", "games", gid + ".py")
    if os.path.exists(server_file):
        os.remove(server_file)
    init = os.path.join(REPO, "server", "games", "__init__.py")
    text = read(init)
    m = re.search(rf"\nfrom \.{gid} import (\w+)", text)
    if m:
        text = text.replace(m.group(0), "")
        text = re.sub(rf",\s*{m.group(1)}\(\)", "", text, count=1)
        write(init, text)
    text = read(paths_js())
    write(paths_js(), text.replace(f', "{gid}"', "").replace(f'"{gid}", ', ""))
    home = os.path.join(REPO, "index.html")
    write(home, re.sub(rf'      <a class="game" href="{cat}/{gid}/".*?</a>\n', "", read(home), flags=re.S))
    set_hidden(gid, False)
    md = os.path.join(REPO, "OVERVIEW.md")
    write(md, re.sub(rf"\n- `{gid}/`: [^\n]*", "", read(md)))
    remove_arcade_cabinet(gid)
    print(f"Removed {gid}.")


def main():
    ap = argparse.ArgumentParser(description="ACE Game Kit: make, check or remove a game. See GAMEKIT.md.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("new", help="make a new working game from a template")
    p.add_argument("id", help="folder name and game id: lowercase, e.g. pushluck (can never change later)")
    p.add_argument("name", help='the name players see, e.g. "ACE Push Your Luck"')
    p.add_argument("--template", default="turns", help="starter game: " + ", ".join(templates()))
    p.add_argument("--category", default="party", help="folder / home shelf: " + ", ".join(SHELVES))
    p.add_argument("--blurb", help="one line for the home card and title screen (default: the template's)")
    p.add_argument("--show", action="store_true", help="put it on the home page straight away (default: hidden)")
    p.set_defaults(fn=cmd_new)
    for name, fn, text in (("check", cmd_check, "check the wiring, then bots play it"),
                           ("show", cmd_show, "take it out of hidden.json"), ("hide", cmd_hide, "add it to hidden.json")):
        p = sub.add_parser(name, help=text)
        p.add_argument("id")
        p.set_defaults(fn=fn)
    p = sub.add_parser("sim", help="bots play many games: length, seat win rates, score gaps")
    p.add_argument("id")
    p.add_argument("--games", type=int, default=200)
    p.add_argument("--players", type=int, help="how many bots (default: 4, within the game's limits)")
    p.add_argument("--option", action="append", metavar="KEY=VALUE", help="a leader option, e.g. --option target=100")
    p.add_argument("--max-minutes", type=int, default=120, help="give up on a game after this much game time")
    p.add_argument("--seed", type=int, default=1, help="same seed, same games (change it for a fresh batch)")
    p.set_defaults(fn=cmd_sim)
    p = sub.add_parser("remove", help="undo new (kit-made games only)")
    p.add_argument("id")
    p.add_argument("--yes", action="store_true")
    p.set_defaults(fn=cmd_remove)
    p = sub.add_parser("templates", help="list the starter templates")
    p.set_defaults(fn=lambda a: print("\n".join(f"{t}: {first_doc_line(t)}" for t in templates())))
    args = ap.parse_args()
    args.fn(args)


def first_doc_line(tpl):
    """The template's one-line summary: the "Starter game:" sentence in its server.py."""
    m = re.search(r"Starter game: ([^.]*\.)", read(os.path.join(TEMPLATES, tpl, "server.py")))
    return m.group(1) if m else ""


if __name__ == "__main__":
    main()
