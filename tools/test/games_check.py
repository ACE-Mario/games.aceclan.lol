"""games.aceclan.lol's own wiring checks: the places a new or moved game has to be listed all agree.

    python -I tools/test/games_check.py

A game is listed in several places by hand (OVERVIEW.md "Shared pieces" and "Rules to keep" say which). This checks:
  - every game id in shared/paths.js has its folder, <category>/<id>/index.html, and every game folder with an
    index.html is listed in shared/paths.js (otherwise AcePaths.path(id), Watch links and rejoin links break);
  - every id in hidden.json is a real game (a typo there hides nothing and nobody notices);
  - the home page (index.html) has a card linking to every game, unless the game is hidden;
  - OVERVIEW.md mentions every game folder (its "Keep it current" rule);
  - every game the server hosts (server/games/__init__.py) that has a page in a category folder is a known id;
  - every party, game show and cards & boards game has a cabinet in the Hangout Arcade (hangout/rooms/arcade.js),
    apart from the ones in NO_CABINET (it got 10 games behind once without anyone noticing).
Exit code 0 = all fine, 1 = something is out of step (each problem is printed).
"""
import json
import os
import re
import sys
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Category folders that hold shared code, not a game page (OVERVIEW.md "Shared pieces").
NOT_GAMES = {"daily/kit", "cards-and-boards/table3d"}
# Games with no Arcade cabinet on purpose: the Casino has its own Hangout room, civics/aussie are solo practice tests.
NO_CABINET = {"casino", "civics", "aussie"}
CABINET_CATS = ("party", "gameshows", "cards-and-boards")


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


class CardParser(HTMLParser):
    """Walks the home page and checks each game card (<a class="game">) is whole and closed before the next one.

    Why: Dec 27 a hand-fixed merge conflict dropped the end of the Blend In card (its closing </div>, Play button and
    </a>). Browsers don't allow a link inside a link, so they quietly mended it in a way that broke the party shelf:
    Blend In lost its picture and every card after it stacked in one tall column. Every other check still passed,
    because the card's href was there and the page had no script errors. This catches it from the HTML itself."""

    VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr",
            "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "stop", "use"}

    def __init__(self):
        super().__init__()
        self.stack = []          # open tags (name, is_card), so we know where each card ends
        self.card = None         # the card being read: {"href", "line", "h3", "play", "art"}
        self.problems = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = (a.get("class") or "").split()
        if tag == "a" and self.card is not None:
            self.problems.append(f"index.html line {self.getpos()[0]}: a link starts inside the {self.card['href']} "
                                 f"card (line {self.card['line']}), so that card was never closed")
        if tag == "section" and self.card is not None:
            self.problems.append(f"index.html: the {self.card['href']} card (line {self.card['line']}) runs into the next shelf")
        is_card = tag == "a" and "game" in classes
        if is_card:
            self.card = {"href": a.get("href", "?"), "line": self.getpos()[0], "h3": 0, "play": 0, "art": 0}
        elif self.card is not None:
            self.card["h3"] += tag == "h3"
            self.card["play"] += "play" in classes
            self.card["art"] += "art" in classes
        if tag not in self.VOID:
            self.stack.append((tag, is_card))

    def handle_startendtag(self, tag, attrs):
        # <path .../> etc: self-closing, nothing to push. Still a start tag for the card checks.
        self.handle_starttag(tag, attrs)
        if tag not in self.VOID and self.stack:
            self.stack.pop()

    def handle_endtag(self, tag):
        if tag in self.VOID:
            return
        # Pop back to the matching open tag. Anything skipped over was left open.
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                skipped = self.stack[i + 1:]
                if skipped and self.card is not None:
                    self.problems.append(f"index.html line {self.getpos()[0]}: <{skipped[-1][0]}> left open in the "
                                         f"{self.card['href']} card")
                closed_card = any(c for _, c in self.stack[i:])
                del self.stack[i:]
                if closed_card and self.card is not None:
                    c = self.card
                    for part, want in (("art", "a picture (.art)"), ("h3", "a title (<h3>)"), ("play", "a Play button (.play)")):
                        if c[part] != 1:
                            self.problems.append(f"index.html: the {c['href']} card (line {c['line']}) should have one "
                                                 f"{want}, has {c[part]}")
                    self.card = None
                return
        self.problems.append(f"index.html line {self.getpos()[0]}: </{tag}> with nothing open to close")

    def close(self):
        super().close()
        if self.card is not None:
            self.problems.append(f"index.html: the {self.card['href']} card (line {self.card['line']}) is never closed")


def home_card_problems(home):
    parser = CardParser()
    parser.feed(home)
    parser.close()
    return parser.problems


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
    problems += home_card_problems(home)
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

    # 6. every party / game show / cards game has a cabinet in the Arcade (listed there as ["<id>", "Title", "#colour"])
    arcade = read("hangout/rooms/arcade.js")
    cabinets = set(re.findall(r'\[\s*"(\w+)",\s*"[^"]+",\s*"#[0-9a-fA-F]{6}"\s*\]', arcade))
    for game, cat in sorted(ids.items()):
        if cat in CABINET_CATS and game not in NO_CABINET and game not in cabinets:
            problems.append(f"the Hangout Arcade has no cabinet for {game!r} (add it to a list in hangout/rooms/arcade.js, "
                            "or to NO_CABINET in this file if it shouldn't have one)")

    for p in problems:
        print("FAIL " + p)
    print(f"{len(problems)} problem(s)" if problems else f"games wiring OK ({len(ids)} games, {len(hidden)} hidden)")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
