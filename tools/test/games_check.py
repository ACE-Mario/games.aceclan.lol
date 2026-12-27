"""games.aceclan.lol's own wiring checks: the places a new or moved game has to be listed all agree.

    python -I tools/test/games_check.py

A game is listed in several places by hand (OVERVIEW.md "Shared pieces" and "Rules to keep" say which). This checks:
  - every game id in shared/paths.js has its folder, <category>/<id>/index.html, and every game folder with an
    index.html is listed in shared/paths.js (otherwise AcePaths.path(id), Watch links and rejoin links break);
  - every id in hidden.json is a real game (a typo there hides nothing and nobody notices);
  - the home page (index.html) has a card linking to every game, unless the game is hidden;
  - OVERVIEW.md mentions every game folder (its "Keep it current" rule);
  - every game the server hosts (server/games/__init__.py) that has a page in a category folder is a known id.
Exit code 0 = all fine, 1 = something is out of step (each problem is printed).
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Category folders that hold shared code, not a game page (OVERVIEW.md "Shared pieces").
NOT_GAMES = {"daily/kit", "cards-and-boards/table3d"}


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def paths_js():
    """The CATS table from shared/paths.js: {"party": ["sketch", ...], ...}. Parsed as JSON after quoting fixes,
    so it breaks loudly (rather than silently checking nothing) if the file's layout changes."""
    text = read("shared/paths.js")
    m = re.search(r"var CATS = (\{.*?\});", text, re.S)
    if not m:
        raise SystemExit("FAIL shared/paths.js: couldn't find `var CATS = {...};` (did its layout change?)")
    body = re.sub(r",\s*([}\]])", r"\1", m.group(1))          # JSON doesn't allow trailing commas
    return json.loads(body)


def main():
    problems = []
    cats = paths_js()
    ids = {g: c for c, games in cats.items() for g in games}

    # 1. paths.js <-> folders
    for game, cat in ids.items():
        if not os.path.isfile(os.path.join(ROOT, cat, game, "index.html")):
            problems.append(f"shared/paths.js lists {game} under {cat}, but {cat}/{game}/index.html doesn't exist")
    for cat in cats:
        for name in sorted(os.listdir(os.path.join(ROOT, cat))):
            rel = f"{cat}/{name}"
            if rel in NOT_GAMES or not os.path.isfile(os.path.join(ROOT, rel, "index.html")):
                continue
            if ids.get(name) != cat:
                problems.append(f"{rel}/ has a game page but shared/paths.js doesn't list {name!r} under {cat!r}")

    # 2. hidden.json
    hidden = json.loads(read("hidden.json")).get("hidden", [])
    for game in hidden:
        if game not in ids:
            problems.append(f"hidden.json hides {game!r}, which isn't a game id in shared/paths.js")

    # 3. home page cards
    home = read("index.html")
    for game, cat in ids.items():
        if f'href="{cat}/{game}/"' not in home and game not in hidden:
            problems.append(f"index.html has no card linking to {cat}/{game}/ (new game = add a card, OVERVIEW.md)")

    # 4. OVERVIEW.md mentions every game folder (it lists them as `<id>/`)
    overview = read("OVERVIEW.md")
    for game in ids:
        if f"`{game}/`" not in overview:
            problems.append(f"OVERVIEW.md doesn't mention the {game}/ folder (its 'Keep it current' rule)")

    # 5. server games with a page in a category folder must be known ids (the server finds folders by name)
    init = read("server/games/__init__.py")
    for mod in sorted(set(re.findall(r"^from \.(\w+) import", init, re.M))):
        src = read(f"server/games/{mod}.py")
        for name in re.findall(r"^\s+id = [\"'](\w+)[\"']", src, re.M):
            for cat in cats:
                if os.path.isdir(os.path.join(ROOT, cat, name)) and ids.get(name) != cat:
                    problems.append(f"server/games/{mod}.py hosts {name!r}, which has a folder in {cat}/ but isn't in shared/paths.js")

    for p in problems:
        print("FAIL " + p)
    print(f"{len(problems)} problem(s)" if problems else f"games wiring OK ({len(ids)} games, {len(hidden)} hidden)")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
