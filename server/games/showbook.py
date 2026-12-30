"""The game shows' memory: which questions a show has used lately, and its records.

    from .showbook import fresh, mark, add_result, records_view

No repeats
    fresh("longshot", pool, key=lambda q: q["title"], want=8) gives `want` items from `pool`, picking ones the
    show hasn't used lately first (random among them). Call mark("longshot", keys) once they're really played.
    Every show keeps the keys it played (newest last). When fewer than `want` unplayed items are left, the
    oldest plays are forgotten until there are enough, so a bank goes round fully before anything repeats.

Records
    add_result("summit", [{"name": "Mario", "score": 64000, "won": True}, ...], label="points") saves a finished
    show. Bots never count. It returns {name: ["best", "record"]} for people who set a personal best ("best")
    or the show's all-time top score ("record"), so the page can celebrate it. `low=True` for shows where the
    lowest score wins (Long Shot). records_view("summit") is what the lobby shows: the top scores, the most
    wins and the last few winners.

Feats
    set_feat("kaboom", "longest", "Longest word", "Mario", 14, "EXTRAORDINARILY") keeps one all-time best per
    feat (low=True where smaller is better). The Hall of Fame card lists them under "All-time feats".

Saved in server/saved/shows/ (not in git), written atomically. Tests can point ACE_SHOWBOOK_DIR somewhere else.
"""
import json
import os
import random
import threading
import time

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIR = os.environ.get("ACE_SHOWBOOK_DIR") or os.path.join(SITE, "server", "saved", "shows")
SEEN_FILE = "seen.json"
RECORDS_FILE = "records.json"
KEEP_SEEN = 6000          # keys kept per show
TOP = 10                  # top scores kept per show

_lock = threading.Lock()
_mem = {}


def _path(name):
    return os.path.join(DIR, name)


def _load(name):
    if name in _mem:
        return _mem[name]
    try:
        with open(_path(name), encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            data = {}
    except (OSError, ValueError):
        data = {}
    _mem[name] = data
    return data


def _save(name):
    try:
        os.makedirs(DIR, exist_ok=True)
        tmp = _path(name) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(_mem.get(name, {}), f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, _path(name))
    except OSError:
        pass                                 # a full disk must never stop a show


# ---- No repeats --------------------------------------------------------------------------------
def fresh(game, pool, key, want, rng=random):
    """`want` items from `pool` (fewer if the pool is smaller), unplayed ones first, in random order."""
    pool = list(pool)
    if want <= 0 or not pool:
        return []
    with _lock:
        played = list(_load(SEEN_FILE).get(game, []))
    keys = [str(key(x)) for x in pool]
    in_pool = set(keys)
    played = [k for k in played if k in in_pool]          # forget keys whose question was deleted
    order = {k: i for i, k in enumerate(played)}          # older plays have smaller numbers
    unplayed = [x for x, k in zip(pool, keys) if k not in order]
    rng.shuffle(unplayed)
    if len(unplayed) >= want:
        return unplayed[:want]
    # Not enough new ones: top up with the ones played longest ago.
    rest = sorted((x for x, k in zip(pool, keys) if k in order), key=lambda x: order[str(key(x))])
    head = rest[:max(want - len(unplayed), 0) * 2]        # a little shuffle among the oldest, so it isn't fixed
    rng.shuffle(head)
    picked = unplayed + head[:want - len(unplayed)]
    rng.shuffle(picked)
    return picked


def mark(game, keys):
    keys = [str(k) for k in keys if k is not None]
    if not keys:
        return
    with _lock:
        data = _load(SEEN_FILE)
        lst = [k for k in data.get(game, []) if k not in set(keys)] + keys
        data[game] = lst[-KEEP_SEEN:]
        _save(SEEN_FILE)


def seen_count(game):
    with _lock:
        return len(_load(SEEN_FILE).get(game, []))


# ---- Records -----------------------------------------------------------------------------------
def _who(name):
    return " ".join(str(name or "").split()).lower()[:40]


def add_result(game, results, label="points", low=False, when=None):
    """Save one finished show. results: [{"name", "score", "won", "detail"?}] for people (no bots).
    Returns {name: ["best"/"record", ...]}."""
    when = when or time.time()
    results = [r for r in results if r.get("name") and isinstance(r.get("score"), (int, float))]
    if not results:
        return {}
    better = (lambda a, b: a < b) if low else (lambda a, b: a > b)
    out = {}
    with _lock:
        data = _load(RECORDS_FILE)
        book = data.setdefault(game, {"top": [], "players": {}, "winners": [], "shows": 0})
        book["shows"] = book.get("shows", 0) + 1
        book["label"] = label
        book["low"] = bool(low)
        top = book.setdefault("top", [])
        old_record = top[0]["score"] if top else None
        for r in results:
            who = _who(r["name"])
            p = book["players"].setdefault(who, {"name": r["name"], "played": 0, "wins": 0, "best": None})
            p["name"] = r["name"]
            p["played"] += 1
            if r.get("won"):
                p["wins"] += 1
            flags = []
            if p["best"] is None or better(r["score"], p["best"]):
                if p["best"] is not None:
                    flags.append("best")
                p["best"] = r["score"]
            if old_record is None or better(r["score"], old_record):
                flags.append("record")
            if flags:
                out[r["name"]] = flags
            top.append({"name": r["name"], "score": r["score"], "at": int(when),
                        **({"detail": str(r["detail"])[:60]} if r.get("detail") else {})})
        top.sort(key=lambda e: (e["score"] if low else -e["score"], e["at"]))
        del top[TOP:]
        if old_record is None:
            # The very first show: nobody "broke" a record, it's simply the first one.
            out = {n: [f for f in fl if f != "record"] for n, fl in out.items()}
            out = {n: fl for n, fl in out.items() if fl}
        won = [r["name"] for r in results if r.get("won")]
        if won:
            book.setdefault("winners", []).append({"names": won, "at": int(when),
                                                   "score": max((r["score"] for r in results if r.get("won")),
                                                                default=0) if not low else
                                                   min((r["score"] for r in results if r.get("won")), default=0)})
            del book["winners"][:-20]
        _save(RECORDS_FILE)
    return out


# ---- A rolling jackpot (Long Shot) ---------------------------------------------------------------
def jackpot(game, base):
    """The jackpot a show is playing for now (it grows every time nobody wins it)."""
    with _lock:
        book = _load(RECORDS_FILE).get(game) or {}
        return int(book.get("jackpot", base))


def jackpot_result(game, base, grow, name=None, amount=0):
    """After a jackpot round: `name` won `amount` (reset to base), or nobody did (it grows). Returns the new value."""
    with _lock:
        data = _load(RECORDS_FILE)
        book = data.setdefault(game, {"top": [], "players": {}, "winners": [], "shows": 0})
        if name:
            book.setdefault("jackpots", []).append({"name": name, "amount": int(amount), "at": int(time.time())})
            del book["jackpots"][:-20]
            book["jackpot"] = int(base)
        else:
            book["jackpot"] = int(book.get("jackpot", base)) + int(grow)
        _save(RECORDS_FILE)
        return book["jackpot"]


# ---- Tallies (Hunted: how each computer Hunter is doing) --------------------------------------
def tally(game, key, field, by=1):
    with _lock:
        data = _load(RECORDS_FILE)
        book = data.setdefault(game, {"top": [], "players": {}, "winners": [], "shows": 0})
        row = book.setdefault("tally", {}).setdefault(str(key), {})
        row[field] = row.get(field, 0) + by
        _save(RECORDS_FILE)


def tallies(game):
    with _lock:
        return dict((_load(RECORDS_FILE).get(game) or {}).get("tally", {}))


# ---- Bests by key (Spotlight: the record for each specialist subject) -----------------------------
def best_of(game, key, name, score, low=False):
    """Keep the best score for `key`; True if this one is new."""
    with _lock:
        data = _load(RECORDS_FILE)
        book = data.setdefault(game, {"top": [], "players": {}, "winners": [], "shows": 0})
        cur = book.setdefault("bests", {}).get(str(key))
        if cur and not (score < cur["score"] if low else score > cur["score"]):
            return False
        book["bests"][str(key)] = {"name": name, "score": score, "at": int(time.time())}
        _save(RECORDS_FILE)
        return True


def bests(game):
    with _lock:
        return dict((_load(RECORDS_FILE).get(game) or {}).get("bests", {}))


# ---- Feats (Kaboom: longest word ever, quickest throw ...) --------------------------------------
def set_feat(game, key, title, name, score, detail="", low=False, unit="", show=None):
    """Keep the all-time best for one feat. `show` is what the card prints (else the score and unit).
    True only when an earlier record was beaten (the very first one just sets it, nobody broke anything)."""
    with _lock:
        data = _load(RECORDS_FILE)
        book = data.setdefault(game, {"top": [], "players": {}, "winners": [], "shows": 0})
        feats = book.setdefault("feats", {})
        cur = feats.get(str(key))
        if cur and not (score < cur["score"] if low else score > cur["score"]):
            return False
        feats[str(key)] = {"title": title, "name": name, "score": score, "detail": str(detail)[:60], "low": bool(low),
                           "unit": unit, "show": show, "at": int(time.time()), "order": len(feats) if not cur else cur.get("order", 0)}
        _save(RECORDS_FILE)
        return cur is not None


# ---- Best lines (Punchline's Hall of Laughs) -----------------------------------------------------
def _laugh_key(e):
    return (e["votes"] / max(1, e["total"]), e["votes"], e["at"])


def add_laughs(game, lines, keep_best=25, keep_recent=30):
    """Save the night's best lines: [{"prompt", "text", "name", "votes", "total"}]."""
    lines = [dict(x, at=int(time.time())) for x in lines if x.get("text") and x.get("name") and x.get("votes")]
    if not lines:
        return
    with _lock:
        data = _load(RECORDS_FILE)
        book = data.setdefault(game, {"top": [], "players": {}, "winners": [], "shows": 0})
        best = book.setdefault("laughs", []) + lines
        best.sort(key=_laugh_key, reverse=True)
        book["laughs"] = best[:keep_best]
        book.setdefault("laughs_recent", []).extend(lines)
        del book["laughs_recent"][:-keep_recent]
        _save(RECORDS_FILE)


def records_view(game):
    """The lobby's Hall of Fame: top 5 scores, most wins, last 5 winners, shows played."""
    with _lock:
        book = _load(RECORDS_FILE).get(game)
        if not book or not (book.get("top") or book.get("jackpots") or book.get("laughs") or book.get("tally")):
            return None
        players = sorted(book.get("players", {}).values(), key=lambda p: (-p.get("wins", 0), -p.get("played", 0)))
        return {
            "label": book.get("label", "points"), "low": book.get("low", False), "shows": book.get("shows", 0),
            "top": book.get("top", [])[:5],
            "wins": [{"name": p["name"], "wins": p["wins"], "played": p["played"]} for p in players if p.get("wins")][:5],
            "recent": list(reversed(book.get("winners", [])[-5:])),
            **({"jackpot": book.get("jackpot"), "jackpots": list(reversed(book.get("jackpots", [])[-5:]))}
               if "jackpot" in book else {}),
            **({"laughs": book["laughs"][:8]} if book.get("laughs") else {}),
            **({"tally": book["tally"]} if book.get("tally") else {}),
            **({"feats": sorted(book["feats"].values(), key=lambda f: f.get("order", 0))} if book.get("feats") else {}),
        }


def people(room, pids):
    """Drop bots: only people go in the record book."""
    return [p for p in pids if not room.players.get(p, {}).get("bot")]


def save_show(game, room, s, scores, winners, label="points", low=False, detail=None, names=None):
    """Called once when a show ends: saves the people's scores and puts the record flags and the Hall of Fame
    in the state for the end screen. scores {pid: number}, winners [pid], detail {pid: text} (optional).
    names {key: shown name} for entries that aren't one player (a whole team)."""
    if s.get("book_saved"):
        return
    s["book_saved"] = True
    res = []
    names = names or {}
    for pid in [k for k in scores if k in names] + people(room, [k for k in scores if k not in names]):
        name = names.get(pid) or room.players.get(pid, {}).get("name")
        if not name:
            continue
        res.append({"name": name, "score": scores[pid], "won": pid in winners,
                    **({"detail": detail[pid]} if detail and detail.get(pid) else {})})
    try:
        flags = add_result(game, res, label=label, low=low)
    except Exception:                       # the record book must never break the end of a show
        flags = {}
    score = {r["name"]: r["score"] for r in res}
    s["new_records"] = [{"name": n, "flags": f, "score": score.get(n)} for n, f in flags.items()]


def view(game, s):
    """What a show's game_view adds: the Hall of Fame (lobby and end screen) and any new records."""
    if s.get("started") and not s.get("over"):
        return {}
    try:
        return {"records": records_view(game), "newRecords": s.get("new_records", [])}
    except Exception:
        return {}


def _reset_for_tests():
    _mem.clear()
