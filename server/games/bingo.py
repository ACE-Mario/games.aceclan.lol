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
"""
import json
import os
import random
import re
import threading
import time

SIZES = (3, 4, 5)
MAX_TEXT = 140                     # characters in one prediction
MAX_TITLE = 80
MAX_IDEAS = 200                    # predictions in the ideas list
MAX_IMPORT = 200                   # lines pasted at once
MAX_NAME = 40
MAX_CARDS = 300                    # cards kept on disk at most
SAVE_AFTER = 3
FREE = "free"                      # the free middle square's place in a grid

SAVE_DIR = os.environ.get("ACE_BINGO_DIR") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "saved", "bingo")
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
SQ_ID = re.compile(r"^[A-Za-z0-9]{6,24}$")
PREFIX = "bingo:"


def clean_text(value, limit=MAX_TEXT):
    text = re.sub(r"[\x00-\x1f\x7f]", " ", str(value or ""))
    return re.sub(r" {2,}", " ", text)[:limit]


def clean_name(value):
    return re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f\x7f]", "", str(value or ""))).strip()[:MAX_NAME].strip()


def slug_of(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:MAX_NAME].strip("-")


def slug_from_key(code):
    if not isinstance(code, str) or not code.startswith(PREFIX):
        return None
    slug = code[len(PREFIX):]
    return slug if SLUG.match(slug) and len(slug) <= MAX_NAME else None


def new_id():
    abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    return "".join(random.choice(abc) for _ in range(10))


def lines_of(n, free):
    """Every row, column and both diagonals of an n x n grid, as lists of places."""
    rows = [[r * n + c for c in range(n)] for r in range(n)]
    cols = [[r * n + c for r in range(n)] for c in range(n)]
    return rows + cols + [[i * n + i for i in range(n)], [i * n + n - 1 - i for i in range(n)]]


def middle(n):
    return (n * n) // 2 if n % 2 else None


# ---- Saving cards (one background thread writes the files) ----------------------------------
_writes = {}
_wake = threading.Condition()
_writer = None
_index = None


def _path(slug):
    return os.path.join(SAVE_DIR, slug + ".json")


def _write_loop():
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
                tmp = _path(slug) + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    f.write(text)
                os.replace(tmp, _path(slug))
        except OSError as e:
            print(time.strftime("%H:%M:%S"), f"bingo card {slug} not saved: {e!r}", flush=True)


def _queue_write(slug, text):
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


SAVED_KEYS = ("title", "size", "free", "grid", "ideas", "squares", "marks", "cards", "names", "locked", "made")


class Bingo:
    id = "bingo"
    name = "ACE Bingo"

    def new_state(self, options=None, old=None):
        name = clean_name((options or {}).get("name"))
        s = {"card": name, "slug": slug_of(name), "title": name, "size": 5, "free": True,
             "grid": [], "ideas": [], "squares": {}, "marks": {}, "cards": {}, "names": {},
             "locked": False, "made": {}, "holds": {}, "calls": [], "seq": 0, "log": [],
             "owner": None, "created": int(time.time()), "deleted": False, "dirty": True, "changed": 0.0}
        self._layout(s, 5, True)
        return s

    def default_seat(self, room):
        return {}

    def _log(self, s, text, kind=""):
        s["log"].append({"text": text, "kind": kind})
        del s["log"][:-30]

    def _changed(self, s):
        s["dirty"] = True
        s["changed"] = time.time()

    # ---- Squares and layout ----------------------------------------------------------------
    def _blank(self, s):
        sid = new_id()
        while sid in s["squares"]:
            sid = new_id()
        s["squares"][sid] = {"id": sid, "text": "", "by": None}
        return sid

    def _filled(self, s, sid):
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

    def _layout(self, s, size, free):
        """Make the grid size x size, keeping the predictions in reading order; extras go to the ideas list."""
        old = [g for g in s["grid"] if g != FREE]
        keep = [g for g in old if self._filled(s, g)]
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
        return [g for g in s["grid"] if g != FREE and self._filled(s, g)] + [i for i in s["ideas"] if self._filled(s, i)]

    # ---- Lines and BINGO calls -------------------------------------------------------------
    def _count(self, s, grid, size):
        mid = middle(size)
        done = [g == FREE or (g in s["marks"]) for g in grid]
        if mid is not None and grid[mid] == FREE:
            done[mid] = True
        return sum(1 for line in lines_of(size, False) if all(done[i] for i in line))

    def _check_bingos(self, s, room):
        """After a stamp: anyone (or the shared card) with more lines than before gets a BINGO call."""
        boards = {"": (s["grid"], s["size"])}
        for pid, c in s["cards"].items():
            boards[pid] = (c["grid"], c["size"])
        for key, (grid, size) in boards.items():
            n = self._count(s, grid, size)
            before = s["made"].get(key, 0)
            if n > before:
                who = "The shared card" if key == "" else (room.players.get(key, {}).get("name") or s["names"].get(key) or "Someone")
                s["seq"] += 1
                s["calls"].append({"seq": s["seq"], "who": key, "name": who, "lines": n})
                del s["calls"][:-10]
                self._log(s, f"BINGO! {who} has {n} line{'s' if n != 1 else ''}.", "win")
            s["made"][key] = n

    # ---- Names, saving, listing (server.py calls these) -------------------------------------
    def room_key(self, options):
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
        slug = slug_from_key(code)
        return bool(slug) and slug in _cards()

    def closed(self, room):
        return room.state.get("deleted")

    def tick(self, room, now):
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
            squares = {k: {"id": k, "text": clean_text(v.get("text")), "by": v.get("by")}
                       for k, v in body["squares"].items() if SQ_ID.match(k) and isinstance(v, dict)}
            size = body["size"] if body.get("size") in SIZES else 5
            grid = [g for g in body["grid"] if g == FREE or g in squares]
            if len(grid) != size * size:
                raise ValueError("grid")
            s.update(title=clean_text(body.get("title"), MAX_TITLE), size=size, free=FREE in grid, grid=grid,
                     squares=squares, ideas=[i for i in body.get("ideas", []) if i in squares],
                     marks={k: v for k, v in (body.get("marks") or {}).items() if k in squares},
                     cards={p: c for p, c in (body.get("cards") or {}).items()
                            if isinstance(c, dict) and c.get("size") in SIZES and len(c.get("grid", [])) == c["size"] ** 2
                            and all(g == FREE or g in squares for g in c["grid"])},
                     names={str(k): str(v)[:20] for k, v in (body.get("names") or {}).items()},
                     locked=bool(body.get("locked")), made=dict(body.get("made") or {}))
        except (KeyError, TypeError, ValueError, AttributeError):
            pass                                       # an unreadable save: a fresh card with the same name
        return s

    def listing(self, online):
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
            self._log(s, f"{name} stamped “{text[:60]}”.")
        elif not on and sid in s["marks"]:
            del s["marks"][sid]
            self._log(s, f"{name} took the stamp off “{text[:60]}”.")
        else:
            return False
        self._check_bingos(s, room)
        return True

    def handle(self, room, pid, action, data):
        s = room.state
        name = room.players[pid]["name"]
        s["names"][pid] = name
        editing = action in ("size", "free", "shuffle", "move", "add", "delete", "import", "deal", "title")
        if editing and s["locked"]:
            return "The predictions are locked. The card's maker can unlock them in the Card menu."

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
            pool = self._all_predictions(s)
            places = [i for i, g in enumerate(s["grid"]) if g != FREE]
            random.shuffle(pool)
            chosen = pool[:len(places)]
            rest = pool[len(places):]
            for i in places:
                s["grid"][i] = chosen.pop() if chosen else self._blank(s)
            s["ideas"] = rest
            self._tidy(s)
            self._log(s, f"{name} picked the card's squares at random from every prediction.")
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
            self._log(s, f"{name} added {len(lines)} prediction{'s' if len(lines) != 1 else ''}.")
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
            for i, g in enumerate(s["grid"]):
                if g != FREE:
                    s["grid"][i] = self._blank(s)
            self._tidy(s)
            self._log(s, f"{name} emptied the card. The predictions went to the ideas list.", "admin")
        elif action == "deal":                             # your own card, picked at random from every prediction
            pool = self._all_predictions(s)
            size = s["size"]
            mid = middle(size) if s["free"] else None
            need = size * size - (1 if mid is not None else 0)
            if len(pool) < need:
                return f"There are {len(pool)} predictions. Your own {size}×{size} card needs at least {need}: add more ideas first."
            grid = random.sample(pool, need)
            if mid is not None:
                grid.insert(mid, FREE)
            s["cards"][pid] = {"grid": grid, "size": size}
            s["made"][pid] = self._count(s, grid, size)
            self._log(s, f"{name} got their own card.")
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
            if not sq["text"].strip():
                s["marks"].pop(sid, None)
            self._changed(s)
            return {"k": "text", "id": sid, "text": sq["text"], "by": pid}
        return None

    # ---- View ------------------------------------------------------------------------------
    def view(self, room, pid):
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
            "colours": {p: n for n, p in enumerate(room.players)},
            "log": s["log"][-12:], "limits": {"text": MAX_TEXT, "title": MAX_TITLE, "ideas": MAX_IDEAS},
        }
