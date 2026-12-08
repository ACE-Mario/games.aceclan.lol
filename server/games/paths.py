"""Where a game's files are on the site. Game folders are grouped by category (party/sketch/, gameshows/summit/...)
and a game's id is still its own folder name, so code asks for game_dir("sketch") rather than joining paths itself.
The browser's list is in shared/paths.js; this one just looks, so moving a game to another category needs no change here."""
import os

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # the games.aceclan.lol folder
CATEGORIES = ("daily", "party", "gameshows", "cards-and-boards", "together")


def game_dir(game):
    """The folder of a game's page, e.g. game_dir("punchline") -> <site>/gameshows/punchline."""
    for cat in CATEGORIES:
        path = os.path.join(SITE, cat, game)
        if os.path.isdir(path):
            return path
    return os.path.join(SITE, game)          # a folder that isn't in a category (hangout, discord) or an old layout


def moved(path):
    """An old flat site path ("poker/index.html") in its new place ("cards-and-boards/poker/index.html"), else None."""
    first, _, rest = path.partition("/")
    if not first or first in CATEGORIES or not first.replace("-", "").isalnum():
        return None
    new = game_dir(first)
    if new == os.path.join(SITE, first):
        return None
    return os.path.relpath(new, SITE).replace(os.sep, "/") + "/" + rest
