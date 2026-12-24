"""ACE Casino wallet: everyone's play money (no real money, ever).

Each player has one balance, kept by their player id: "d" + Discord id inside Discord (the ACE Games activity and
the Hangout), or the random id a browser keeps in localStorage on the website. Everyone earns HOURLY dollars for
every hour the games server has been running since they first walked into the casino: the first hour is paid the
moment they arrive, the next after one more hour of server uptime, and so on (time the server is off doesn't count).

Saved to server/saved/casino/wallets.json a few seconds after each change.

Jerry (the Discord bot on this PC) sets, adds and takes money with the /api/wallet/admin/ routes. They only answer
programs on this PC, never anything through the tunnel (same rule as Songbank's admin routes).
"""
import json
import os
import re
import threading
import time

from flask import abort, jsonify, request
import local_only

HOURLY = int(os.environ.get("ACE_CASINO_HOURLY", "100"))
MAX_BALANCE = 10 ** 12                      # a trillion: keeps numbers sane if Jerry gets carried away
SAVE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "saved", "casino")
SAVE_FILE = os.path.join(SAVE_DIR, "wallets.json")
PLAYER_ID = re.compile(r"^[A-Za-z0-9]{8,40}$")

_lock = threading.RLock()
_data = {"uptime": 0.0, "players": {}, "jackpot": None, "links": {}, "feedId": 0}   # links: other id -> the wallet it shares
_dirty = False
_listeners = []                             # called (pid) after Jerry changes someone's money, so tables refresh
_feed = []                                  # recent big wins across the casino, newest last


def _load():
    global _data
    try:
        with open(SAVE_FILE, encoding="utf-8") as f:
            d = json.load(f)
        if isinstance(d, dict) and isinstance(d.get("players"), dict):
            _data = {"uptime": float(d.get("uptime", 0)), "players": d["players"], "jackpot": d.get("jackpot"),
                     "links": d.get("links") or {}, "feedId": int(d.get("feedId") or 0)}
            _feed[:] = [_tidy(f) for f in d.get("feed", [])[-30:]]
            # Money that was out on the tables when the server stopped (bets, poker chips) goes back to its owners.
            back = 0
            # Saved as {player id: {table type: amount}} (older files: {player id: amount}). Coming back counts as
            # paid back on that table type, like a cash-out, so the floor's "Your casino" totals stay right.
            for pid, amount in (d.get("escrow") or {}).items():
                acct = _acct(pid)
                per_game = amount if isinstance(amount, dict) else {None: amount}
                for game, amt in per_game.items():
                    amt = int(amt or 0)
                    if not acct or amt <= 0:
                        continue
                    acct["balance"] = min(MAX_BALANCE, acct["balance"] + amt)
                    if game:
                        _game_row(acct, game)["back"] += amt
                    back += amt
            if back:
                print(f"casino: handed back ${back:,} that was on the tables when the server stopped", flush=True)
                _changed()
                with _lock:
                    _write({})                  # straight away, so a second restart can't hand it back again
    except FileNotFoundError:
        pass
    except Exception as e:                  # a broken file must not stop the server: keep a copy and start fresh
        print("wallets.json could not be read:", e, flush=True)
        try:
            os.replace(SAVE_FILE, SAVE_FILE + ".broken-" + time.strftime("%Y%m%d-%H%M%S"))
        except OSError:
            pass


_escrow = {"source": None, "lock": None, "last": {}}


def escrow_from(source, lock):
    """source() -> {player id: {table type: money they have out on it right now}}, read while holding the server's lock.
    It's saved with the wallets, so a restart in the middle of a hand hands it back (see _load)."""
    _escrow["source"], _escrow["lock"] = source, lock


def _save():
    global _dirty
    esc = None
    if _escrow["source"]:
        with _escrow["lock"]:
            esc = {}
            for p, v in _escrow["source"]().items():
                per = {g: int(a) for g, a in (v.items() if isinstance(v, dict) else [(None, v)]) if a}
                if per:
                    esc[p] = per
            with _lock:
                if esc != _escrow["last"]:
                    _escrow["last"] = esc
                    _changed()
                return _write(esc)
    with _lock:
        return _write(esc)


def _write(esc):
    """Write the file (called holding the wallet lock, and the server lock when there's an escrow source)."""
    global _dirty
    if not _dirty:
        return
    text = json.dumps({**_data, "feed": _feed, "escrow": esc or {}}, separators=(",", ":"))
    _dirty = False
    os.makedirs(SAVE_DIR, exist_ok=True)
    tmp = SAVE_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, SAVE_FILE)


def _changed():
    global _dirty
    _dirty = True


_OLD_WORDING = [(re.compile(r"^a (\d+) at blackjack$"), r"with \1"), (re.compile(r"^Blackjack!$"), "with a blackjack")]


def _tidy(f):
    """Feed entries from before they had ids, or with the old wording ("a 21 at blackjack")."""
    f = dict(f)
    if not f.get("id"):
        _data["feedId"] = _data.get("feedId", 0) + 1
        f["id"] = _data["feedId"]
    for pat, new in _OLD_WORDING:
        f["text"] = pat.sub(new, str(f.get("text", "")))
    return f


def _main(pid):
    """The wallet id a player id uses: their own, or the one it was linked to (a website id linked to a Discord id)."""
    return _data["links"].get(pid, pid)


def _acct(pid):
    return _data["players"].get(_main(pid))


def _settle(acct):
    """Pay any hourly money this player has earned since we last looked."""
    hours = int((_data["uptime"] - acct["start"]) // 3600) + 1      # +1: the first hour is paid on arrival
    if hours > acct["paid"]:
        acct["balance"] = min(MAX_BALANCE, acct["balance"] + HOURLY * (hours - acct["paid"]))
        acct["earned"] = acct.get("earned", 0) + HOURLY * (hours - acct["paid"])
        acct["paid"] = hours
        _changed()


def _new(pid, name):
    acct = {"name": name or "Player", "balance": 0, "start": _data["uptime"], "paid": 0, "joined": int(time.time()),
            "earned": 0, "wagered": 0, "won": 0, "biggest": 0}
    _data["players"][pid] = acct
    _settle(acct)
    _changed()
    return acct


def touch(pid, name=None):
    """A player walked in (or did something): make their wallet if it's new, keep their name up to date,
    pay what they've earned. Returns their balance."""
    if not PLAYER_ID.match(pid or ""):
        return 0
    with _lock:
        acct = _acct(pid)
        if acct is None:
            acct = _new(pid, name)
        elif name and name != "Agent" and acct.get("name") != name and _main(pid) == pid:   # a linked id keeps the main name
            acct["name"] = name
            _changed()
        _settle(acct)
        return acct["balance"]


def balance(pid):
    with _lock:
        acct = _acct(pid)
        if not acct:
            return 0
        _settle(acct)
        return acct["balance"]


def next_pay_in(pid):
    """Seconds of server uptime until this player's next hourly pay."""
    with _lock:
        acct = _acct(pid)
        if not acct:
            return 0
        return max(0, int(acct["start"] + acct["paid"] * 3600 - _data["uptime"]))


def _game_row(acct, game):
    """Per-game totals for the floor's "Your casino" panel: bet (stakes in), back (paid out, stake included),
    best (biggest single profit), last (when they last played it)."""
    rows = acct.setdefault("games", {})
    row = rows.get(game)
    if row is None:
        row = rows[game] = {"bet": 0, "back": 0, "best": 0, "last": 0}
    return row


def game_stats(pid):
    with _lock:
        acct = _acct(pid)
        if not acct:
            return None
        return {"wagered": acct.get("wagered", 0), "won": acct.get("won", 0), "biggest": acct.get("biggest", 0),
                "earned": acct.get("earned", 0), "games": {g: dict(r) for g, r in (acct.get("games") or {}).items()}}


def take(pid, amount, game=None):
    """Take a bet. False if they haven't got it. `game` (the table type) keeps their per-game totals."""
    amount = int(amount)
    if amount <= 0:
        return False
    with _lock:
        acct = _acct(pid)
        if not acct:
            return False
        _settle(acct)
        if acct["balance"] < amount:
            return False
        acct["balance"] -= amount
        acct["wagered"] = acct.get("wagered", 0) + amount
        if game:
            row = _game_row(acct, game)
            row["bet"] += amount
            row["last"] = int(time.time())
        _changed()
        return True


def give(pid, amount, staked=0, game=None):
    """Pay out `amount` (stake included). `staked` is what they bet, so a big win can go in the casino feed."""
    amount = int(amount)
    if amount <= 0:
        return
    with _lock:
        acct = _acct(pid)
        if not acct:
            return
        acct["balance"] = min(MAX_BALANCE, acct["balance"] + amount)
        profit = amount - int(staked or 0)
        if profit > 0:
            acct["won"] = acct.get("won", 0) + profit
            acct["biggest"] = max(acct.get("biggest", 0), profit)
        if game:
            row = _game_row(acct, game)
            row["back"] += amount
            row["best"] = max(row["best"], profit)
            row["last"] = int(time.time())
        _changed()


def refund(pid, amount, game=None):
    """Hand back a bet that never played (taken off the table, or the round was cancelled)."""
    amount = int(amount)
    if amount <= 0:
        return
    with _lock:
        acct = _acct(pid)
        if acct:
            acct["balance"] = min(MAX_BALANCE, acct["balance"] + amount)
            acct["wagered"] = max(0, acct.get("wagered", 0) - amount)
            if game and game in (acct.get("games") or {}):
                row = acct["games"][game]
                row["bet"] = max(0, row["bet"] - amount)
            _changed()


def shout(pid, game, text, amount):
    """Put a big win in the feed every table shows."""
    with _lock:
        name = (_acct(pid) or {}).get("name", "Someone")
        _data["feedId"] = _data.get("feedId", 0) + 1
        _feed.append({"id": _data["feedId"], "name": name, "game": game, "text": text, "amount": int(amount), "at": int(time.time())})
        del _feed[:-30]
        _changed()


def feed(n=8):
    with _lock:
        return list(reversed(_feed[-n:]))


def jackpot(seed):
    with _lock:
        return int(_data.get("jackpot") or seed)


def jackpot_add(amount, seed):
    with _lock:
        _data["jackpot"] = float(_data.get("jackpot") or seed) + amount
        _changed()


def jackpot_win(seed):
    """Someone hit it: hand over the whole pot and start it again from the seed."""
    with _lock:
        won = int(_data.get("jackpot") or seed)
        _data["jackpot"] = float(seed)
        _changed()
        return won


def name_of(pid):
    with _lock:
        return (_acct(pid) or {}).get("name", "Someone")


def leaders(n=10):
    with _lock:
        for a in _data["players"].values():
            _settle(a)
        rows = sorted(_data["players"].items(), key=lambda kv: -kv[1]["balance"])[:n]
        return [{"name": a["name"], "balance": a["balance"], "discord": pid.startswith("d")} for pid, a in rows]


# ---- Server uptime -----------------------------------------------------------------------------
def uptime_loop(sleep):
    """Count how long the server has been running (pass socketio.sleep). A gap longer than a minute (the PC was
    asleep) only counts as a minute. Saves every few seconds when something changed."""
    last = time.time()
    while True:
        sleep(5)
        now = time.time()
        with _lock:
            _data["uptime"] += min(60.0, max(0.0, now - last))
            _changed()
        last = now
        try:
            _save()
        except OSError as e:
            print("wallets.json could not be saved:", e, flush=True)


# ---- Admin (Jerry) -----------------------------------------------------------------------------
def _find(target):
    """Who Jerry means: a player id, a Discord id (with or without the "d"), a Discord mention, or a name."""
    t = str(target or "").strip()
    m = re.fullmatch(r"<@!?(\d+)>", t)
    if m:
        t = m.group(1)
    players = _data["players"]
    if t in _data["links"]:
        return _main(t), None
    if t in players:
        return t, None
    if t.isdigit() and ("d" + t) in _data["links"]:
        return _main("d" + t), None
    if t.isdigit() and ("d" + t) in players:
        return "d" + t, None
    if t.isdigit() and 15 <= len(t) <= 22:
        return "d" + t, None                          # a Discord account that hasn't been in yet: make its wallet
    want = t.casefold()
    found = [pid for pid, a in players.items() if a.get("name", "").casefold() == want]
    if len(found) == 1:
        return found[0], None
    if len(found) > 1:
        return None, f"{len(found)} players are called {t}. Use their Discord @mention or id instead."
    return None, f"Nobody called {t} has been in the casino yet."


def _row(pid, a):
    return {"id": pid, "name": a["name"], "balance": a["balance"], "discord": pid[1:] if pid.startswith("d") and pid[1:].isdigit() else None,
            "earned": a.get("earned", 0), "wagered": a.get("wagered", 0), "won": a.get("won", 0),
            "biggest": a.get("biggest", 0), "joined": a.get("joined", 0),
            "linked": [{"id": o, "discord": o[1:] if o.startswith("d") and o[1:].isdigit() else None}
                       for o, m in _data["links"].items() if m == pid]}


def admin(op, target, amount=0, name=None):
    """op: set / add / remove / get. Returns (row, error)."""
    with _lock:
        pid, err = _find(target)
        if err:
            return None, err
        acct = _data["players"].get(pid) or _new(pid, name or ("Discord " + pid[1:][-4:]))
        if name and acct["name"].startswith("Discord "):
            acct["name"] = name
        _settle(acct)
        if op != "get":
            amount = int(amount)
            if amount < 0:
                return None, "Use a number of 0 or more."
            if op == "set":
                acct["balance"] = min(MAX_BALANCE, amount)
            elif op == "add":
                acct["balance"] = min(MAX_BALANCE, acct["balance"] + amount)
            elif op == "remove":
                acct["balance"] = max(0, acct["balance"] - amount)
            else:
                return None, "Unknown change."
            _changed()
        row = _row(pid, acct)
    if op != "get":
        for fn in _listeners:
            try:
                fn(pid)
            except Exception:
                pass
    return row, None


def link(other, into):
    """Make `other` share `into`'s wallet (one person on the website and in Discord). Its money moves across.
    Returns (row, error)."""
    with _lock:
        a, err = _find(other)
        if err:
            return None, err
        b, err = _find(into)
        if err:
            return None, err
        if a == b:
            return None, "Those are already the same wallet."
        if b not in _data["players"]:
            return None, "The wallet to keep has never been in the casino."
        keep = _data["players"][b]
        gone = _data["players"].pop(a, None)
        if gone:
            _settle(gone)
            _settle(keep)
            keep["balance"] = min(MAX_BALANCE, keep["balance"] + gone["balance"])
            for k in ("earned", "wagered", "won"):
                keep[k] = keep.get(k, 0) + gone.get(k, 0)
            keep["biggest"] = max(keep.get("biggest", 0), gone.get("biggest", 0))
            for g, r in (gone.get("games") or {}).items():
                row = _game_row(keep, g)
                row["bet"] += r.get("bet", 0)
                row["back"] += r.get("back", 0)
                row["best"] = max(row["best"], r.get("best", 0))
                row["last"] = max(row["last"], r.get("last", 0))
            keep["start"] = min(keep["start"], gone["start"])       # the earlier arrival keeps counting the hours,
            keep["paid"] = int((_data["uptime"] - keep["start"]) // 3600) + 1   # and both were just paid up to now
            # One person only earns the hourly money once: the hours both wallets were paid for come back off
            # (a brand-new Discord wallet's first $100, or a fresh website id made just to merge it in).
            twice = keep.get("earned", 0) - HOURLY * keep["paid"]
            if twice > 0:
                back = min(twice, keep["balance"])
                keep["balance"] -= back
                keep["earned"] -= twice
        for o, m in list(_data["links"].items()):                   # anything linked to the old wallet follows it
            if m == a:
                _data["links"][o] = b
        _data["links"][a] = b
        _data["links"].pop(b, None)
        _changed()
        row = _row(b, keep)
    for fn in _listeners:
        for p in (a, b):
            try:
                fn(p)
            except Exception:
                pass
    return row, None


def merge_web(web, into):
    """Discord sign-in on the website: the browser's own website wallet joins its Discord wallet. Only a plain
    website wallet that isn't linked to anything yet can move (never a name, a Discord id, or another person's
    linked wallet). Returns the website wallet's money that moved across (0 when nothing did)."""
    with _lock:
        if (not PLAYER_ID.match(web or "") or web.startswith("d") or web == into or web in _data["links"]
                or web not in _data["players"] or into not in _data["players"]):
            return 0
        acct = _data["players"][web]
        _settle(acct)
        moving = acct["balance"]
    row, err = link(web, into)
    return min(moving, row["balance"]) if row else 0


def unlink(other):
    """Give a linked id its own wallet again (starting from $0, and no fresh hourly money)."""
    with _lock:
        if other not in _data["links"]:
            return None, "That id isn't linked to anything."
        main = _data["links"].pop(other)
        _data["players"][other] = {"name": _data["players"].get(main, {}).get("name", "Player"), "balance": 0,
                                    "start": _data["uptime"], "paid": 1, "joined": int(time.time()),
                                    "earned": 0, "wagered": 0, "won": 0, "biggest": 0}
        _changed()
        return _row(other, _data["players"][other]), None


def feed_admin(op, fid=None, amount=None, text=None, name=None):
    """Jerry's admin panel edits the Big wins list: delete one, clear all, or edit one. Returns (list, error)."""
    with _lock:
        if op == "clear":
            _feed.clear()
        elif op in ("delete", "edit"):
            f = next((f for f in _feed if f.get("id") == fid), None)
            if not f:
                return None, "That win isn't in the list any more."
            if op == "delete":
                _feed.remove(f)
            else:
                if amount is not None:
                    if amount < 0:
                        return None, "Use a number of 0 or more."
                    f["amount"] = int(amount)
                if text is not None:
                    f["text"] = str(text).strip()[:80]
                if name is not None and str(name).strip():
                    f["name"] = str(name).strip()[:20]
        elif op != "list":
            return None, "Unknown change."
        if op != "list":
            _changed()
        return list(reversed(_feed)), None


def on_change(fn):
    _listeners.append(fn)


def register(app, log):
    """HTTP routes: a player's own balance (the casino lobby), and Jerry's admin routes (this PC only)."""
    _load()

    from_this_pc = local_only.from_this_pc

    @app.route("/api/wallet", methods=["POST"])
    def wallet_me():
        d = local_only.json_body()          # text/plain: no CORS preflight
        pid = str(d.get("playerId", ""))
        if not PLAYER_ID.match(pid):
            return jsonify(error="bad player"), 400
        name = re.sub(r"\s+", " ", str(d.get("name") or "")).strip()[:20] or None
        bal = touch(pid, name)
        return jsonify(balance=bal, hourly=HOURLY, nextPayIn=next_pay_in(pid), leaders=leaders(), feed=feed(),
                       mine=game_stats(pid))

    @app.route("/api/wallet/admin/list")
    def wallet_list():
        if not from_this_pc():
            abort(403)
        with _lock:
            for a in _data["players"].values():
                _settle(a)
            rows = sorted((_row(p, a) for p, a in _data["players"].items()), key=lambda r: -r["balance"])
            # Website wallets with the same name as a Discord wallet: probably one person, worth linking.
            discord = {r["name"].casefold(): r for r in rows if r["discord"]}
            maybe = [{"other": r["id"], "otherName": r["name"], "into": discord[r["name"].casefold()]["id"]}
                     for r in rows if not r["discord"] and r["name"].casefold() in discord]
            return jsonify(ok=True, players=rows, hourly=HOURLY, uptimeHours=round(_data["uptime"] / 3600, 2), maybeSame=maybe)

    @app.route("/api/wallet/admin/link", methods=["POST"])
    def wallet_link():
        if not from_this_pc():
            abort(403)
        d = request.get_json(force=True, silent=True) or {}
        if d.get("undo"):
            row, err = unlink(str(d.get("other", "")))
        else:
            row, err = link(d.get("other", ""), d.get("into", ""))
        if err:
            return jsonify(ok=False, error=err), 400
        log(f"casino: Jerry {'unlinked' if d.get('undo') else 'linked'} {d.get('other')} {'' if d.get('undo') else '-> ' + row['name']}")
        return jsonify(ok=True, player=row)

    @app.route("/api/wallet/admin/feed", methods=["GET", "POST"])
    def wallet_feed():
        if not from_this_pc():
            abort(403)
        d = request.get_json(force=True, silent=True) or {} if request.method == "POST" else {}
        try:
            amount = int(float(d["amount"])) if d.get("amount") not in (None, "") else None
            fid = int(d["id"]) if d.get("id") not in (None, "") else None
        except (TypeError, ValueError):
            return jsonify(ok=False, error="That isn't a number."), 400
        rows, err = feed_admin(str(d.get("op", "list")), fid, amount, d.get("text"), d.get("name"))
        if err:
            return jsonify(ok=False, error=err), 400
        if d.get("op") and d.get("op") != "list":
            log(f"casino: Jerry {d.get('op')} big win {fid or ''}")
        return jsonify(ok=True, feed=rows)

    @app.route("/api/wallet/admin/<op>", methods=["POST"])
    def wallet_admin(op):
        if not from_this_pc():
            abort(403)
        if op not in ("set", "add", "remove", "get"):
            abort(404)
        d = request.get_json(force=True, silent=True) or {}
        try:
            amount = int(float(d.get("amount", 0) or 0))
        except (TypeError, ValueError):
            return jsonify(ok=False, error="That amount isn't a number."), 400
        row, err = admin(op, d.get("target", ""), amount, d.get("name"))
        if err:
            return jsonify(ok=False, error=err), 400
        if op != "get":
            log(f"casino: Jerry {op} {amount:,} for {row['name']} (now {row['balance']:,})")
        return jsonify(ok=True, player=row)
