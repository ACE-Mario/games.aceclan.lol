"""ACE Bingo: a prediction bingo card everyone makes together, live (made for The Game Awards).

One card per room. Anyone in the room can type predictions into the squares, add more ideas to the
"ideas" list beside the card, drag squares and ideas around, shuffle, and change the size (3x3, 4x4 or
5x5, with an optional free middle square). Typing travels as small live messages (relay below), so
everyone sees each letter as it's typed; whoever is typing in a square "holds" it, and everyone else
sees their name on it until they click away (holds are only a courtesy on the page: the last change wins).

During the show anyone can stamp a square when it happens (a stamp is kept by the prediction, not
the square, so it shows on every card that has it). Each player can also be dealt their own card,
picked at random from every prediction (the card and the ideas list), to race the others to a line;
the server counts lines on every card and calls out each new BINGO.

Cards are kept like ACE Board's boards: named by their maker ("Game Awards 2026"), room name
"bingo:<slug>", link bingo/?c=<slug>, saved to server/saved/bingo/<slug>.json a few seconds after each
change, listed at /api/bingo/list, brought back after a restart, and only their maker can delete them.
The maker can also lock the predictions once the show starts (stamps still work).

The maker (or leader) picks what wins: a line, two lines, an X, the four corners, the outside edge or the
whole card. Cards are placed 1st, 2nd, 3rd... in the order they get there. Before the predictions are locked,
each player can back up to CALLS predictions as their calls ("I called it"): when one happens, everyone who
backed it scores, more the fewer people backed it, and whoever wrote it gets a bonus. Each stamp keeps the time
it happened, so the page can show a recap of the night in order. Players can pick their own card by hand
instead of being dealt one, and a card can be copied as the start of a new one (next year's show).

Odds (Dec 29): before the lock, everyone can rate each prediction "likely", "maybe" or "long shot". The crowd's
average turns into a chance (CHANCE below), which is used three ways: dealt cards take an even spread of
likely and unlikely predictions and are laid out so every line is about as hard as every other (_stratified,
_arrange; "balance" does the same for the shared card), the page works out each card's live chance of
finishing next (a quick simulation in bingo.js), and the recap ranks who read the show best (_reads: a
Brier score over the predictions they rated, stamped = happened).

Not a SeatedGame: no seats, turns or phases, everyone in the room edits the one card. State:
    card, slug, title       the card's name (fixed), its file name, and the heading typed on it
    size, free, grid        n x n places in reading order, each a square id or FREE
    squares                 {id: {"id", "text", "by" (who wrote it)}}: every prediction, on the card or not
    ideas                   square ids in the ideas list, in order
    marks, times            stamped square ids -> who stamped it / when
    cards                   {pid: {"grid", "size", "picked"}}: players' own cards; names = {pid: name} (for people gone)
    made, places, calls     lines per card ("" = the shared card), the finishing order, the last BINGO calls (seq)
    goal, backs             what wins (a GOALS key); {pid: [square ids they called]}
    odds                    {square id: {pid: 0 likely / 1 maybe / 2 long shot}}: everyone's rating
    holds                   {square id or "title": pid typing in it} (not saved)
    locked, owner, created, deleted, dirty, changed   lock / maker / file bookkeeping (saved SAVE_AFTER s later)

Page -> server: size, free, shuffle, pick, move ({from, to} places), add, import, delete, clear_card, deal, own,
drop_card, back, odds, balance, goal, mark, clear_marks, lock, delete_card; live "relay" messages: hold, free, text. Nothing is
hidden: everyone sees the whole card, every own card and every call.
"""
import json
import math
import os
import random
import re
import threading
import time

from . import util

SIZES = (3, 4, 5)
MAX_TEXT = 140                     # characters in one prediction
MAX_TITLE = 80
MAX_IDEAS = 200                    # predictions in the ideas list
MAX_IMPORT = 200                   # lines pasted at once
MAX_NAME = 40
MAX_CARDS = 300                    # cards kept on disk at most
SAVE_AFTER = 3                     # seconds of quiet after a change before the card is saved
CALLS = 5                          # predictions each player can back as their calls
WRITER_BONUS = 3                   # points to whoever wrote a prediction that happens
GOALS = {"line": "a line", "two": "two lines", "x": "an X", "corners": "the four corners",
         "edge": "the outside edge", "full": "the whole card"}
FREE = "free"                      # the free middle square's place in a grid
ODDS = ("likely", "maybe", "long shot")   # what a rating means, by its number
CHANCE = (0.75, 0.45, 0.15)        # the chance each rating stands for (the crowd's chance = the average of these)
UNRATED = 0.4                      # the chance of a prediction nobody has rated yet
MIN_READS = 5                      # predictions you must rate to be ranked in "who read the show best"

SAVE_DIR = os.environ.get("ACE_BINGO_DIR") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "saved", "bingo")
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
SQ_ID = re.compile(r"^[A-Za-z0-9]{6,24}$")
PREFIX = "bingo:"


def clean_text(value, limit=MAX_TEXT):
    """Typed text with control characters and double spaces taken out (kept as typed otherwise: it's live typing)."""
    return util.live_text(value, limit)


def clean_name(value):
    """A card name: one line, trimmed."""
    return util.clean_name(value, MAX_NAME)


def slug_of(name):
    """A card's file / link name: "Game Awards 2026" -> "game-awards-2026"."""
    return util.slug_of(name, MAX_NAME)


def slug_from_key(code):
    """The slug in a room name like "bingo:game-awards-2026", or None if it isn't one."""
    if not isinstance(code, str) or not code.startswith(PREFIX):
        return None
    slug = code[len(PREFIX):]
    return slug if SLUG.match(slug) and len(slug) <= MAX_NAME else None


def new_id():
    """A random 10-character square id."""
    abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    return "".join(random.choice(abc) for _ in range(10))


def lines_of(n, free):
    """Every row, column and both diagonals of an n x n grid, as lists of places (diagonals last). `free` is unused."""
    rows = [[r * n + c for c in range(n)] for r in range(n)]
    cols = [[r * n + c for r in range(n)] for c in range(n)]
    return rows + cols + [[i * n + i for i in range(n)], [i * n + n - 1 - i for i in range(n)]]


def middle(n):
    """The middle place of an odd-sized grid (where the free square goes), None for even sizes."""
    return (n * n) // 2 if n % 2 else None


def goal_met(goal, done, n):
    """Does a card with these places done (a list of n*n bools) meet the goal?"""
    lines = lines_of(n, False)
    full = sum(1 for line in lines if all(done[i] for i in line))
    if goal == "two":
        return full >= 2
    if goal == "x":
        return all(done[i] for i in lines[-2]) and all(done[i] for i in lines[-1])
    if goal == "corners":
        return all(done[i] for i in (0, n - 1, n * (n - 1), n * n - 1))
    if goal == "edge":
        return all(done[i] for i in range(n * n) if i // n in (0, n - 1) or i % n in (0, n - 1))
    if goal == "full":
        return all(done)
    return full >= 1


def call_points(backers):
    """Points for a call that happened: 10 if you were the only one to back it, less the more people did."""
    return max(2, -(-10 // max(1, backers)))           # -(-a // b) = a / b rounded up


# ---- Saving cards (one background thread writes the files) ----------------------------------
_writes = {}
_wake = threading.Condition()
_writer = None
_index = None


def norm_text(text):
    """A prediction's text for spotting the same one typed twice: lower case, single spaces, no end punctuation."""
    return " ".join(str(text).lower().split()).strip(" .!?")


def _load_squares(body):
    """The squares, size and grid from a saved card's body (bad squares dropped). Raises on a broken save."""
    squares = {k: {"id": k, "text": clean_text(v.get("text")), "by": v.get("by")}
               for k, v in body["squares"].items() if SQ_ID.match(k) and isinstance(v, dict)}
    size = body["size"] if body.get("size") in SIZES else 5
    grid = [g for g in body["grid"] if g == FREE or g in squares]
    return squares, size, grid


def _path(slug):
    """A card's save file."""
    return os.path.join(SAVE_DIR, slug + ".json")


def _write_loop():
    """The saver thread: writes (or deletes, text None) queued card files one by one, newest text per card only."""
    while True:
        with _wake:
            while not _writes:
                _wake.wait()
            slug, text = _writes.popitem()
        try:
            os.makedirs(SAVE_DIR, exist_ok=True)
            if text is None:
                if os.path.exists(_path(slug)):
                    os.remove(_path(slug))
            else:
                util.write_atomic(_path(slug), text)
        except OSError as e:
            print(time.strftime("%H:%M:%S"), f"bingo card {slug} not saved: {e!r}", flush=True)


def _queue_write(slug, text):
    """Hand a card's file to the saver thread (None = delete it). A newer save replaces one still waiting."""
    global _writer
    with _wake:
        _writes[slug] = text
        if _writer is None:
            _writer = threading.Thread(target=_write_loop, name="bingo-saver", daemon=True)
            _writer.start()
        _wake.notify()


def _cards():
    """Summaries of every saved card (the first line of each file), read once."""
    global _index
    if _index is None:
        _index = {}
        try:
            files = [f for f in os.listdir(SAVE_DIR) if f.endswith(".json")]
        except OSError:
            files = []
        for f in files:
            try:
                with open(os.path.join(SAVE_DIR, f), encoding="utf-8") as fh:
                    meta = json.loads(fh.readline())
                if isinstance(meta, dict) and meta.get("slug") == f[:-5]:
                    _index[meta["slug"]] = meta
            except (OSError, ValueError):
                pass
    return _index


SAVED_KEYS = ("title", "size", "free", "grid", "ideas", "squares", "marks", "cards", "names", "locked", "made",
              "goal", "places", "times", "backs", "seq", "odds")


def ordinal(n):
    """1st, 2nd, 3rd, 4th ... 11th, 12th, 13th ... 21st."""
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


class Bingo:
    id = "bingo"
    name = "ACE Bingo"

    def new_state(self, options=None, old=None):
        """A new card named options["name"]; options["copy"] = start from another card's predictions."""
        name = clean_name((options or {}).get("name"))
        s = {"card": name, "slug": slug_of(name), "title": name, "size": 5, "free": True,
             "grid": [], "ideas": [], "squares": {}, "marks": {}, "cards": {}, "names": {},
             "locked": False, "made": {}, "holds": {}, "calls": [], "seq": 0, "log": [],
             "goal": "line", "places": [], "times": {}, "backs": {}, "odds": {},
             "owner": None, "created": int(time.time()), "deleted": False, "dirty": True, "changed": 0.0}
        self._layout(s, 5, True)
        src = slug_of(str((options or {}).get("copy") or ""))
        if src and src in _cards():                    # a copy of another card: its predictions, nothing else
            try:
                with open(_path(src), encoding="utf-8") as f:
                    f.readline()
                    body = json.loads(f.readline() or "{}")
                squares, size, grid = _load_squares(body)
                if len(grid) == size * size:
                    s.update(squares=squares, size=size, grid=grid, free=FREE in grid,
                             ideas=[i for i in body.get("ideas", []) if i in squares],
                             title=name if (body.get("title") or "") in ("", _cards()[src].get("name")) else clean_text(body.get("title"), MAX_TITLE),
                             goal=body.get("goal") if body.get("goal") in GOALS else "line",
                             names={str(k): str(v)[:20] for k, v in (body.get("names") or {}).items()})
                    self._tidy(s)
                    self._log(s, f"Copied from “{_cards()[src].get('name') or src}”.")
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                pass
        return s

    def default_seat(self, room):
        """No seats: everyone edits the card."""
        return {}

    def _log(self, s, text, kind=""):
        """Add a line to the card's log (the last 30 are kept)."""
        s["log"].append({"text": text, "kind": kind})
        del s["log"][:-30]

    def _changed(self, s):
        """Something changed: save it soon (tick saves once it's been quiet for SAVE_AFTER seconds)."""
        s["dirty"] = True
        s["changed"] = time.time()

    # ---- Squares and layout ----------------------------------------------------------------
    def _blank(self, s):
        """A new empty square (with an unused id); returns its id."""
        sid = new_id()
        while sid in s["squares"]:
            sid = new_id()
        s["squares"][sid] = {"id": sid, "text": "", "by": None}
        return sid

    def _filled(self, s, sid):
        """Has this square got a prediction typed in it?"""
        sq = s["squares"].get(sid)
        return bool(sq and sq["text"].strip())

    def _tidy(self, s):
        """Blank ideas are dropped, and squares nobody uses any more are forgotten (unless a dealt card has them)."""
        s["ideas"] = [i for i in s["ideas"] if self._filled(s, i)]
        used = set(s["grid"]) | set(s["ideas"])
        for c in s["cards"].values():
            used |= set(c["grid"])
        for sid in [k for k in s["squares"] if k not in used]:
            del s["squares"][sid]
            s["marks"].pop(sid, None)
            s["times"].pop(sid, None)
        for pid in list(s["backs"]):
            s["backs"][pid] = [i for i in s["backs"][pid] if i in s["squares"]]
        for sid in [k for k in s.get("odds", {}) if k not in s["squares"]]:
            del s["odds"][sid]

    def _layout(self, s, size, free):
        """Make the grid size x size, keeping the predictions in reading order; extras go to the ideas list."""
        old = [g for g in s["grid"] if g != FREE]
        blanks = [g for g in old if not self._filled(s, g)]
        mid = middle(size) if free else None
        slots = size * size - (1 if mid is not None else 0)
        if len(old) <= slots:
            ids = old + [s["ideas"].pop(0) for _ in range(min(len(s["ideas"]), slots - len(old)))]
        else:                                        # smaller: blanks go first, then the last predictions move to ideas
            ids = list(old)
            while len(ids) > slots and blanks:
                ids.remove(blanks.pop())
            extra = ids[slots:]
            ids = ids[:slots]
            s["ideas"][:0] = extra
        while len(ids) < slots:
            ids.append(self._blank(s))
        if mid is not None:
            ids.insert(mid, FREE)
        s["grid"], s["size"], s["free"] = ids, size, mid is not None
        self._tidy(s)

    def _all_predictions(self, s):
        """Every filled square, the card's first (in reading order), then the ideas list's."""
        return [g for g in s["grid"] if g != FREE and self._filled(s, g)] + [i for i in s["ideas"] if self._filled(s, i)]

    def _key(self, s, sid):                                # a prediction's text, for spotting the same one typed twice
        return norm_text((s["squares"].get(sid) or {}).get("text", ""))

    def _unique(self, s, ids):                             # first of each text only, so a dealt card never shows one twice
        seen, out = set(), []
        for sid in ids:
            k = self._key(s, sid)
            if k not in seen:
                seen.add(k)
                out.append(sid)
        return out

    # ---- Odds: the crowd's chance of each prediction, and fair cards from it -------------------
    def _chance(self, s, sid):
        """The crowd's chance (0-1) that this prediction happens: the average of everyone's ratings, or UNRATED."""
        votes = list((s.get("odds") or {}).get(sid, {}).values())
        return sum(CHANCE[v] for v in votes) / len(votes) if votes else UNRATED

    def _stratified(self, s, pool, need):
        """`need` predictions from `pool` with the same spread of odds as the whole pool: the pool is sorted from
        likeliest to least likely and one is picked at random from each of `need` equal slices. So nobody gets
        a card of only sure things (or only long shots) by luck of the draw. Ties are broken at random."""
        ids = list(pool)
        random.shuffle(ids)
        ids.sort(key=lambda i: -self._chance(s, i))      # sort is stable, so equal chances stay shuffled
        n = len(ids)                                     # slice k is ids[k*n//need : (k+1)*n//need], never empty as n >= need
        return [ids[random.randrange(k * n // need, (k + 1) * n // need)] for k in range(need)]

    def _arrange(self, s, grid, size, tries=900):
        """Lay a card out so its lines are about equally hard. A line's chance is the product of its squares'
        chances, so its "hardness" is the sum of their logs; this swaps squares at random and keeps a swap when
        the spread (variance) of the line hardnesses doesn't get worse. The free square stays in the middle.
        Returns a new grid list."""
        grid = list(grid)
        places = [i for i, g in enumerate(grid) if g != FREE]
        if len(places) < 2:
            return grid
        lines = lines_of(size, False)
        logs = {g: math.log(max(0.02, self._chance(s, g))) for g in grid if g != FREE}
        def spread(gr):
            sums = [sum(logs.get(gr[i], 0.0) for i in line) for line in lines]
            mean = sum(sums) / len(sums)
            return sum((v - mean) ** 2 for v in sums)
        ids = [grid[i] for i in places]
        random.shuffle(ids)
        for i, g in zip(places, ids):
            grid[i] = g
        best = spread(grid)
        for _ in range(tries):
            a, b = random.sample(places, 2)
            grid[a], grid[b] = grid[b], grid[a]
            now = spread(grid)
            if now <= best:
                best = now
            else:
                grid[a], grid[b] = grid[b], grid[a]
        return grid

    def _reads(self, s):
        """Who read the show best: for everyone who rated at least MIN_READS predictions, 100 x (1 - their Brier
        score), where a stamped prediction counts as "happened" and every other one as "not (yet)". 100 would
        be a perfect read; saying "maybe" to everything lands about 75. Best first."""
        per = {}
        for sid, votes in (s.get("odds") or {}).items():
            if not self._filled(s, sid):
                continue
            hit = 1.0 if sid in s["marks"] else 0.0
            for pid, v in votes.items():
                per.setdefault(pid, []).append((CHANCE[v] - hit) ** 2)
        out = [{"pid": pid, "score": round(100 * (1 - sum(e) / len(e))), "rated": len(e)}
               for pid, e in per.items() if len(e) >= MIN_READS]
        return sorted(out, key=lambda r: (-r["score"], -r["rated"]))

    # ---- Lines and BINGO calls -------------------------------------------------------------
    def _count(self, s, grid, size):
        """How many full lines (rows, columns, diagonals) this card has."""
        done = self._done(s, grid, size)
        return sum(1 for line in lines_of(size, False) if all(done[i] for i in line))

    def _done(self, s, grid, size):
        """Per place on this card: stamped (or the free square)?"""
        mid = middle(size)
        done = [g == FREE or (g in s["marks"]) for g in grid]
        if mid is not None and grid[mid] == FREE:
            done[mid] = True
        return done

    def _boards(self, s):
        """Every card in play: {"" (the shared card) or pid: (grid, size)}."""
        boards = {"": (s["grid"], s["size"])}
        for pid, c in s["cards"].items():
            boards[pid] = (c["grid"], c["size"])
        return boards

    def _check_bingos(self, s, room):
        """After a stamp: count lines, and any card that has just met the goal gets its place and a BINGO call.
        A card that no longer meets it (a stamp taken off by mistake) loses its place."""
        goal = s.get("goal", "line")
        boards = self._boards(s)
        s["places"] = [p for p in s["places"] if p["who"] in boards
                       and goal_met(goal, self._done(s, *boards[p["who"]]), boards[p["who"]][1])]
        placed = {p["who"] for p in s["places"]}
        for key, (grid, size) in boards.items():
            n = self._count(s, grid, size)
            s["made"][key] = n
            if key in placed or not goal_met(goal, self._done(s, grid, size), size):
                continue
            who = "The shared card" if key == "" else (room.players.get(key, {}).get("name") or s["names"].get(key) or "Someone")
            place = len([p for p in s["places"] if p["who"]]) + 1 if key else None   # the shared card isn't placed
            s["places"].append({"who": key, "name": who, "at": int(time.time())})
            s["seq"] += 1
            s["calls"].append({"seq": s["seq"], "who": key, "name": who, "lines": n, "place": place, "goal": goal})
            del s["calls"][:-10]
            self._log(s, f"BINGO! {who} got {GOALS[goal]}" + (f" and finished {ordinal(place)}." if key else "."), "win")

    def _scores(self, s):
        """Points for calls that happened and for writing predictions that happened: [{pid, name, points, hits, wrote}]."""
        backers = {}
        for pid, ids in s["backs"].items():
            for sid in ids:
                backers.setdefault(sid, []).append(pid)
        table = {}
        def row(pid):
            return table.setdefault(pid, {"pid": pid, "points": 0, "hits": 0, "wrote": 0})
        for sid in s["marks"]:
            for pid in backers.get(sid, []):
                r = row(pid)
                r["points"] += call_points(len(backers[sid]))
                r["hits"] += 1
            sq = s["squares"].get(sid)
            if sq and sq.get("by"):
                r = row(sq["by"])
                r["points"] += WRITER_BONUS
                r["wrote"] += 1
        for pid in s["backs"]:
            row(pid)
        return sorted(table.values(), key=lambda r: (-r["points"], -r["hits"]))

    # ---- Names, saving, listing (server.py calls these) -------------------------------------
    def room_key(self, options):
        """server.py: the room name for a new card, or an error (no name, taken, or too many cards)."""
        name = clean_name(options.get("name"))
        slug = slug_of(name)
        if len(slug) < 2:
            return None, 'Give the card a name, using letters or numbers (like "Game Awards 2026").'
        if slug in _cards():
            return None, f'There\'s already a card called "{_cards()[slug]["name"]}". Open it from the list, or pick another name.'
        if len(_cards()) >= MAX_CARDS:
            return None, f"There are {MAX_CARDS} cards already, which is the most the server keeps. Delete an old one first."
        return PREFIX + slug, None

    def reserved(self, code):
        """server.py: this room name belongs to a saved card (only restore() may make it)."""
        slug = slug_from_key(code)
        return bool(slug) and slug in _cards()

    def closed(self, room):
        """server.py: the card was deleted, so its room closes."""
        return room.state.get("deleted")

    def tick(self, room, now):
        """The first leader becomes the card's owner; saves the card once it's been quiet for SAVE_AFTER seconds.
        The file's first line is a short summary (for the list), the second the whole card."""
        s = room.state
        told = False
        if not s.get("owner") and room.host:
            s["owner"] = room.host
            told = True
        if s.get("dirty") and not s.get("deleted") and now - s["changed"] >= SAVE_AFTER:
            s["dirty"] = False
            filled = len(self._all_predictions(s))
            meta = {"name": s["card"], "slug": s["slug"], "owner": s["owner"], "created": s["created"],
                    "updated": int(now), "title": s["title"], "size": s["size"], "filled": filled,
                    "marks": len(s["marks"]), "locked": s["locked"]}
            body = {k: s[k] for k in SAVED_KEYS}
            _cards()[s["slug"]] = meta
            _queue_write(s["slug"], json.dumps(meta) + "\n" + json.dumps(body, separators=(",", ":")))
        return told

    def restore(self, code):
        """server.py: bring a saved card back as a room (after a restart, or the first visit since)."""
        slug = slug_from_key(code)
        if not slug or slug not in _cards():
            return None
        try:
            with open(_path(slug), encoding="utf-8") as f:
                meta = json.loads(f.readline())
                body = json.loads(f.readline() or "{}")
        except (OSError, ValueError):
            return None
        s = self.new_state({"name": meta.get("name") or slug})
        s.update(slug=slug, owner=meta.get("owner"), created=meta.get("created") or int(time.time()), dirty=False)
        try:
            squares, size, grid = _load_squares(body)
            if len(grid) != size * size:
                raise ValueError("grid")
            s.update(title=clean_text(body.get("title"), MAX_TITLE), size=size, free=FREE in grid, grid=grid,
                     squares=squares, ideas=[i for i in body.get("ideas", []) if i in squares],
                     marks={k: v for k, v in (body.get("marks") or {}).items() if k in squares},
                     cards={p: c for p, c in (body.get("cards") or {}).items()
                            if isinstance(c, dict) and c.get("size") in SIZES and len(c.get("grid", [])) == c["size"] ** 2
                            and all(g == FREE or g in squares for g in c["grid"])},
                     names={str(k): str(v)[:20] for k, v in (body.get("names") or {}).items()},
                     locked=bool(body.get("locked")), made=dict(body.get("made") or {}),
                     seq=body["seq"] if isinstance(body.get("seq"), int) else 0,
                     goal=body.get("goal") if body.get("goal") in GOALS else "line",
                     places=[p for p in (body.get("places") or []) if isinstance(p, dict) and isinstance(p.get("who"), str)],
                     times={k: int(v) for k, v in (body.get("times") or {}).items() if k in squares and isinstance(v, (int, float))},
                     backs={str(p): [i for i in v if i in squares][:CALLS] for p, v in (body.get("backs") or {}).items()
                            if isinstance(v, list)},
                     odds={k: {str(p): v for p, v in r.items() if v in (0, 1, 2)}
                           for k, r in (body.get("odds") or {}).items() if k in squares and isinstance(r, dict)})
        except (KeyError, TypeError, ValueError, AttributeError):
            pass                                       # an unreadable save: a fresh card with the same name
        return s

    def listing(self, online):
        """/api/bingo/list: every saved card, the busiest and newest first. `online` = {room name: people in it}."""
        cards = [{"name": m.get("name") or slug, "slug": slug, "title": m.get("title") or "", "size": m.get("size", 5),
                  "filled": m.get("filled", 0), "marks": m.get("marks", 0), "locked": bool(m.get("locked")),
                  "updated": m.get("updated", 0), "online": online.get(PREFIX + slug, 0)}
                 for slug, m in _cards().items()]
        cards.sort(key=lambda c: (-c["online"], -c["updated"]))
        return {"cards": cards, "max": MAX_CARDS}

    # ---- Room actions ----------------------------------------------------------------------
    def _place(self, s, ref):
        """A place on the card or in the ideas list, from the page: {"g": 7} or {"i": 2}."""
        if not isinstance(ref, dict):
            return None
        if "g" in ref:
            try:
                i = int(ref["g"])
            except (TypeError, ValueError):
                return None
            return ("g", i) if 0 <= i < len(s["grid"]) and s["grid"][i] != FREE else None
        if "i" in ref:
            try:
                i = int(ref["i"])
            except (TypeError, ValueError):
                return None
            return ("i", i) if 0 <= i <= len(s["ideas"]) else None     # len(ideas): the end of the list
        return None

    def stamp(self, room, pid, name, sid, on):
        """Stamp a prediction (it happened!) or take the stamp off. Also used by the Hangout cinema's bingo board
        (server/cinema_bingo.py), whose people aren't players in the card's room. True if anything changed."""
        s = room.state
        if sid not in s["squares"] or not self._filled(s, sid):
            return False
        text = s["squares"][sid]["text"]
        if on and sid not in s["marks"]:
            s["marks"][sid] = pid
            s["times"][sid] = int(time.time())
            self._log(s, f"{name} stamped “{text[:60]}”.")
        elif not on and sid in s["marks"]:
            del s["marks"][sid]
            s["times"].pop(sid, None)
            self._log(s, f"{name} took the stamp off “{text[:60]}”.")
        else:
            return False
        self._check_bingos(s, room)
        return True

    def handle(self, room, pid, action, data):
        """One change to the card (see the top of the file for the list). Returns an error or None."""
        s = room.state
        name = room.players[pid]["name"]
        s["names"][pid] = name
        editing = action in ("size", "free", "shuffle", "move", "add", "delete", "import", "title", "back", "balance")
        if editing and s["locked"]:
            return "The predictions are locked. The card's maker can unlock them in the Card menu."
        if action in ("deal", "own") and s["locked"] and (s["marks"] or pid in s["cards"]):
            # Once the show has started (locked, and something's been stamped) nobody gets a new card.
            return ("The predictions are locked and the stamps have started, so own cards can't change now."
                    if s["marks"] else "The predictions are locked, so your own card stays as it is.")

        if action == "size":
            size = data.get("size")
            if size not in SIZES:
                return "Pick 3, 4 or 5."
            free = s["free"] if size % 2 else False
            if size == s["size"]:
                return None
            self._layout(s, size, free)
            self._log(s, f"{name} made the card {size}×{size}.")
        elif action == "free":
            on = bool(data.get("on"))
            if on and s["size"] % 2 == 0:
                return "A free square needs a middle, so it only works on 3×3 and 5×5."
            if on == s["free"]:
                return None
            if on:                                         # whatever is in the middle moves to the ideas list
                mid = middle(s["size"])
                if self._filled(s, s["grid"][mid]):
                    s["ideas"].insert(0, s["grid"][mid])
                s["grid"][mid] = FREE
                s["free"] = True
            else:
                s["grid"][s["grid"].index(FREE)] = s["ideas"].pop(0) if s["ideas"] else self._blank(s)
                s["free"] = False
            self._tidy(s)
            self._log(s, f"{name} turned the free square {'on' if on else 'off'}.")
        elif action == "shuffle":
            places = [i for i, g in enumerate(s["grid"]) if g != FREE]
            ids = [s["grid"][i] for i in places]
            random.shuffle(ids)
            for i, g in zip(places, ids):
                s["grid"][i] = g
            self._log(s, f"{name} shuffled the card.")
        elif action == "pick":
            if s["locked"]:
                return "The predictions are locked. The card's maker can unlock them in the Card menu."
            pool = self._unique(s, self._all_predictions(s))
            places = [i for i, g in enumerate(s["grid"]) if g != FREE]
            # An even spread of odds when there are enough to choose from (see _stratified), else all of them.
            chosen = self._stratified(s, pool, len(places)) if len(pool) > len(places) else list(pool)
            rest = [i for i in self._all_predictions(s) if i not in chosen]
            random.shuffle(chosen)
            for i in places:
                s["grid"][i] = chosen.pop() if chosen else self._blank(s)
            s["ideas"] = rest
            s["grid"] = self._arrange(s, s["grid"], s["size"])
            self._tidy(s)
            self._log(s, f"{name} picked the card's squares at random from every prediction.")
        elif action == "balance":                          # lay the shared card out so every line is about as hard
            if not any(self._filled(s, g) for g in s["grid"] if g != FREE):
                return "Put some predictions on the card first."
            s["grid"] = self._arrange(s, s["grid"], s["size"])
            self._log(s, f"{name} evened out the card's lines by their odds.")
        elif action == "move":
            a, b = self._place(s, data.get("from")), self._place(s, data.get("to"))
            if not a or not b or a == b:
                return None
            if a[0] == "i" and a[1] >= len(s["ideas"]):
                return None
            take = lambda p: s["grid"][p[1]] if p[0] == "g" else s["ideas"][p[1]]
            if a[0] == "g" and b[0] == "g":                # swap two squares
                s["grid"][a[1]], s["grid"][b[1]] = s["grid"][b[1]], s["grid"][a[1]]
            elif a[0] == "i" and b[0] == "i":              # reorder the ideas
                item = s["ideas"].pop(a[1])
                s["ideas"].insert(min(b[1], len(s["ideas"])), item)
            elif a[0] == "i" and b[0] == "g":              # an idea onto the card: the square it lands on becomes an idea
                idea, old = s["ideas"][a[1]], s["grid"][b[1]]
                s["grid"][b[1]] = idea
                s["ideas"][a[1]] = old
            else:                                          # a square into the ideas list: a blank takes its place
                sq = take(a)
                if not self._filled(s, sq):
                    return None
                if len(s["ideas"]) >= MAX_IDEAS:
                    return f"The ideas list is full ({MAX_IDEAS})."
                s["grid"][a[1]] = self._blank(s)
                s["ideas"].insert(min(b[1], len(s["ideas"])), sq)
            self._tidy(s)
        elif action == "add":                              # a new idea (typed in the box under the list)
            text = clean_text(data.get("text")).strip()
            if not text:
                return None
            if len(s["ideas"]) >= MAX_IDEAS:
                return f"The ideas list is full ({MAX_IDEAS})."
            norm = norm_text(text)
            if any(self._key(s, g) == norm for g in self._all_predictions(s)):
                return "That prediction is already on the card or the ideas list."
            sid = self._blank(s)
            s["squares"][sid].update(text=text, by=pid)
            if data.get("card"):                           # "add to the card": the first empty square, if there is one
                empty = next((i for i, g in enumerate(s["grid"]) if g != FREE and not self._filled(s, g)), None)
                if empty is not None:
                    s["grid"][empty] = sid
                    self._tidy(s)
                    self._changed(s)
                    return None
            s["ideas"].append(sid)
        elif action == "import":
            lines = [clean_text(re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", l)).strip()
                     for l in str(data.get("text") or "").splitlines()]
            lines = [l for l in lines if l][:MAX_IMPORT]
            if not lines:
                return "Paste some predictions first, one on each line."
            seen = {self._key(s, g) for g in self._all_predictions(s)}
            fresh = []
            for text in lines:                             # skip ones already there (or pasted twice)
                k = norm_text(text)
                if k not in seen:
                    seen.add(k)
                    fresh.append(text)
            if not fresh:
                return "Those predictions are all on the list already."
            skipped = len(lines) - len(fresh)
            lines = fresh
            empties = [i for i, g in enumerate(s["grid"]) if g != FREE and not self._filled(s, g)]
            onto = 0
            for text in lines:
                sid = self._blank(s)
                s["squares"][sid].update(text=text, by=pid)
                if empties:
                    s["grid"][empties.pop(0)] = sid
                    onto += 1
                elif len(s["ideas"]) < MAX_IDEAS:
                    s["ideas"].append(sid)
            self._tidy(s)
            self._log(s, f"{name} added {len(lines)} prediction{'s' if len(lines) != 1 else ''}."
                         + (f" {skipped} already on the list {'was' if skipped == 1 else 'were'} skipped." if skipped else ""))
        elif action == "delete":                           # rub out a square, or take an idea off the list
            sid = str(data.get("id", ""))
            if sid in s["ideas"]:
                s["ideas"].remove(sid)
            elif sid in s["grid"] and sid != FREE:
                s["grid"][s["grid"].index(sid)] = self._blank(s)
            else:
                return None
            s["holds"].pop(sid, None)
            self._tidy(s)
        elif action == "clear_card":
            if s["locked"]:
                return "The predictions are locked. The card's maker can unlock them in the Card menu."
            if not room.is_host(pid) and pid != s.get("owner"):
                return "Only the leader can empty the card."
            kept = [g for g in s["grid"] if g != FREE and self._filled(s, g)]
            room_left = max(0, MAX_IDEAS - len(s["ideas"]))
            s["ideas"][:0] = kept[:room_left]             # the predictions go to the ideas list, as the log says
            for i, g in enumerate(s["grid"]):
                if g != FREE:
                    s["grid"][i] = self._blank(s)
            self._tidy(s)
            self._log(s, f"{name} emptied the card. The predictions went to the ideas list.", "admin")
        elif action == "deal":                             # your own card, picked at random from every prediction
            pool = self._unique(s, self._all_predictions(s))
            size = s["size"]
            mid = middle(size) if s["free"] else None
            need = size * size - (1 if mid is not None else 0)
            if len(pool) < need:
                return f"There are {len(pool)} predictions. Your own {size}×{size} card needs at least {need}: add more ideas first."
            grid = self._stratified(s, pool, need)       # an even spread of likely and unlikely predictions
            if mid is not None:
                grid.insert(mid, FREE)
            grid = self._arrange(s, grid, size)           # and every line about as hard as the others
            s["cards"][pid] = {"grid": grid, "size": size}
            s["made"][pid] = self._count(s, grid, size)
            self._log(s, f"{name} got their own card.")
        elif action == "own":                              # a card you picked yourself, square by square
            pool = set(self._all_predictions(s))
            size = s["size"]
            mid = middle(size) if s["free"] else None
            grid = data.get("grid")
            if not isinstance(grid, list) or len(grid) != size * size:
                return "Fill every square of your card first."
            grid = [str(g) for g in grid]
            picks = [g for i, g in enumerate(grid) if i != mid]
            if mid is not None and grid[mid] != FREE:
                return "The middle square is the free one."
            if any(g not in pool for g in picks) or len(set(picks)) != len(picks):
                return "Each square needs a different prediction from the list."
            s["cards"][pid] = {"grid": grid, "size": size, "picked": True}
            self._log(s, f"{name} picked their own card.")
        elif action == "back":                             # back a prediction as one of your calls (or stop backing it)
            sid = str(data.get("id", ""))
            mine = s["backs"].setdefault(pid, [])
            if data.get("on"):
                if not self._filled(s, sid):
                    return None
                if sid not in mine:
                    if len(mine) >= CALLS:
                        return f"You've made all {CALLS} of your calls. Take one back first."
                    mine.append(sid)
            elif sid in mine:
                mine.remove(sid)
            self._changed(s)
            return None
        elif action == "odds":                             # rate a prediction: 0 likely, 1 maybe, 2 long shot, None = clear
            if s["locked"]:
                return "The odds are locked along with the predictions."
            sid = str(data.get("id", ""))
            if not self._filled(s, sid):
                return None
            v = data.get("v")
            if isinstance(v, bool):                        # True == 1 in Python: not a rating
                return None
            rates = s["odds"].setdefault(sid, {})
            if v in (0, 1, 2):
                rates[pid] = v
            else:
                rates.pop(pid, None)
            if not rates:
                del s["odds"][sid]
            self._changed(s)
            return None
        elif action == "goal":
            goal = data.get("goal")
            if not isinstance(goal, str) or goal not in GOALS:
                return None
            if pid != s.get("owner") and not room.is_host(pid):
                return "Only the card's maker (or the leader) can change what wins."
            if goal == s.get("goal"):
                return None
            s["goal"] = goal
            s["places"] = []
            self._log(s, f"{name} changed what wins to {GOALS[goal]}.", "admin")
            self._check_bingos(s, room)
            self._changed(s)
            return None
        elif action == "drop_card":
            if s["cards"].pop(pid, None) is None:
                return None
            s["made"].pop(pid, None)
            self._tidy(s)
        elif action == "mark":                             # stamp a prediction (it happened!) or take the stamp off
            if not self.stamp(room, pid, name, str(data.get("id", "")), bool(data.get("on"))):
                return None
        elif action == "clear_marks":
            if not room.is_host(pid) and pid != s.get("owner"):
                return "Only the leader can take every stamp off."
            s["marks"].clear()
            s["times"].clear()
            s["places"] = []
            s["made"] = {}
            self._log(s, f"{name} took every stamp off.", "admin")
        elif action == "lock":
            if pid != s.get("owner") and not room.is_host(pid):
                return "Only the card's maker (or the leader) can lock the predictions."
            s["locked"] = bool(data.get("on"))
            s["holds"].clear()
            self._log(s, f"{name} {'locked' if s['locked'] else 'unlocked'} the predictions.", "admin")
        elif action == "delete_card":
            if pid != s.get("owner"):
                return "Only the person who made this card can delete it."
            s["deleted"] = True
            _cards().pop(s["slug"], None)
            _queue_write(s["slug"], None)
            return None
        else:
            return "Unknown action."
        if action not in ("mark", "clear_marks"):         # the squares moved: recount lines quietly (no BINGO calls)
            s["made"] = {"": self._count(s, s["grid"], s["size"]),
                         **{p: self._count(s, c["grid"], c["size"]) for p, c in s["cards"].items()}}
        self._changed(s)
        return None

    # ---- Live typing -----------------------------------------------------------------------
    def relay(self, room, pid, data):
        """Live typing: hold / free a square, or its text as it's typed. The returned message goes to everyone."""
        s = room.state
        kind = data.get("k")
        sid = str(data.get("id", ""))
        if kind == "hold":                                 # "I'm typing in this square"
            if s["locked"] or (sid != "title" and sid not in s["squares"]):
                return None
            for k in [k for k, v in s["holds"].items() if v == pid]:
                del s["holds"][k]
            s["holds"][sid] = pid
            return {"k": "hold", "id": sid, "by": pid}
        if kind == "free":
            if s["holds"].get(sid) == pid:
                del s["holds"][sid]
            return {"k": "free", "id": sid, "by": pid}
        if kind == "text":
            if s["locked"]:
                return None
            if sid == "title":
                s["title"] = clean_text(data.get("text"), MAX_TITLE)
                self._changed(s)
                return {"k": "text", "id": "title", "text": s["title"], "by": pid}
            sq = s["squares"].get(sid)
            if not sq:
                return None
            sq["text"] = clean_text(data.get("text"))
            sq["by"] = pid
            s["names"][pid] = room.players[pid]["name"]
            if not sq["text"].strip() and sid in s["marks"]:   # rubbed out: its stamp goes, and any BINGO it made
                s["marks"].pop(sid, None)
                s["times"].pop(sid, None)
                self._check_bingos(s, room)
            self._changed(s)
            return {"k": "text", "id": sid, "text": sq["text"], "by": pid}
        return None

    # ---- View ------------------------------------------------------------------------------
    def view(self, room, pid):
        """The whole card for everyone; holds only show for people still online."""
        s = room.state
        online = {p for p, v in room.players.items() if v["sids"]}
        cards = {p: {**c, "name": room.players.get(p, {}).get("name") or s["names"].get(p) or "Someone",
                     "lines": s["made"].get(p, 0)} for p, c in s["cards"].items()}
        return {
            "card": {"name": s["card"], "slug": s["slug"]}, "isOwner": pid == s.get("owner"),
            "deleted": bool(s.get("deleted")),
            "title": s["title"], "size": s["size"], "free": s["free"], "grid": s["grid"], "ideas": s["ideas"],
            "squares": s["squares"], "marks": s["marks"], "cards": cards, "lines": s["made"].get("", 0),
            "locked": s["locked"], "holds": {k: v for k, v in s["holds"].items() if v in online},
            "calls": s["calls"][-5:], "names": s["names"],
            "goal": s.get("goal", "line"), "goals": GOALS, "places": s["places"], "times": s["times"],
            "backs": s["backs"], "maxCalls": CALLS, "scores": self._scores(s), "writerBonus": WRITER_BONUS,
            "odds": s.get("odds", {}), "oddsNames": ODDS, "chances": CHANCE, "unrated": UNRATED,
            "reads": self._reads(s), "minReads": MIN_READS,
            "colours": {p: n for n, p in enumerate(room.players)},
            "log": s["log"][-12:], "limits": {"text": MAX_TEXT, "title": MAX_TITLE, "ideas": MAX_IDEAS},
        }
