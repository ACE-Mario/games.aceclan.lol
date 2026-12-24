"""ACE Casino craps: one shared table, one shooter at a time.

Bets (standard Vegas craps):
    Pass / Don't Pass        on the come-out roll; Don't Pass pushes on 12
    Odds / Lay odds          behind Pass (3-4-5x: 3x on 4/10, 4x on 5/9, 5x on 6/8) or Don't Pass (lay up to 6x),
                             paid at true odds
    Come / Don't Come        once a point is on: like Pass / Don't Pass, the next roll moves the bet to its own
                             number (come4..come10, dc4..dc10), which can take odds too (codds4.., dcodds4..)
    Place 4 5 6 8 9 10       pays 9 to 5 (4, 10), 7 to 5 (5, 9), 7 to 6 (6, 8) and stays up after a win
    Field, Any 7, Any Craps, Yo 11 (one roll), Hard 4/6/8/10
Place bets, hardways and come odds are off on the come-out roll (they neither win nor lose), as at a real table.
Flat Pass/Don't Pass/Come/Don't Come bets stay until they win or lose; the rest can be taken down between rolls.
Payouts round down to the dollar, like a casino paying a $5 place six (7 to 6 pays $5).

Once someone has a bet down the shooter has ROLL_SECONDS to roll (the dice roll by themselves after that).
The shooter keeps the dice until they seven out, then they pass to the next person at the table.
"""
import random
import time

import wallet

from .casino_base import CasinoTable, amount_of, money

ROLL_SECONDS = 15
SHOW_SECONDS = 3.2
POINTS = (4, 5, 6, 8, 9, 10)
ONE_ROLL = ("field", "any7", "anycraps", "yo")
HARD = tuple(f"hard{n}" for n in (4, 6, 8, 10))
PLACE = tuple(f"place{n}" for n in POINTS)
KEYS = ("pass", "dontpass", "odds", "dpodds", "come", "dontcome") + ONE_ROLL + HARD + PLACE + \
    tuple(f"codds{n}" for n in POINTS) + tuple(f"dcodds{n}" for n in POINTS)
ODDS = {4: (2, 1), 10: (2, 1), 5: (3, 2), 9: (3, 2), 6: (6, 5), 8: (6, 5)}     # true odds against the point
MULT = {4: 3, 10: 3, 5: 4, 9: 4, 6: 5, 8: 5}                                     # 3-4-5x odds
LAY_MULT = 6                                                                    # lay odds: up to 6x the flat bet
PLACE_PAYS = {4: (9, 5), 10: (9, 5), 5: (7, 5), 9: (7, 5), 6: (7, 6), 8: (7, 6)}
BASE = {"pass": "Pass Line", "dontpass": "Don't Pass", "odds": "Pass Odds", "dpodds": "Lay Odds", "come": "Come",
        "dontcome": "Don't Come", "field": "Field", "any7": "Any 7", "anycraps": "Any Craps", "yo": "Yo 11"}


def label(key):
    if key in BASE:
        return BASE[key]
    for pre, word in (("hard", "Hard "), ("place", "Place "), ("codds", "Odds on Come "), ("dcodds", "Lay on Don't Come "),
                      ("come", "Come "), ("dc", "Don't Come ")):
        if key.startswith(pre) and key[len(pre):].isdigit():
            return word + key[len(pre):]
    return key


LABEL = {k: label(k) for k in KEYS}


def _num(key, pre):
    rest = key[len(pre):]
    return int(rest) if key.startswith(pre) and rest.isdigit() and int(rest) in POINTS else None


def decide(key, amt, t, hard, point):
    """One bet against one roll -> ("stay", 0), ("back", money returned with the stake, 0 = lost),
    ("keep", winnings paid while the bet stays up) or ("move", number) for a come bet going to its number."""
    comeout = point is None
    if key == "pass":
        if comeout:
            return ("back", 2 * amt) if t in (7, 11) else ("back", 0) if t in (2, 3, 12) else ("stay", 0)
        return ("back", 2 * amt) if t == point else ("back", 0) if t == 7 else ("stay", 0)
    if key == "dontpass":
        if comeout:
            return ("back", 2 * amt) if t in (2, 3) else ("back", amt) if t == 12 else ("back", 0) if t in (7, 11) else ("stay", 0)
        return ("back", 0) if t == point else ("back", 2 * amt) if t == 7 else ("stay", 0)
    if key == "odds":
        if point and t == point:
            a, b = ODDS[point]
            return ("back", amt + amt * a // b)
        return ("back", 0) if t == 7 else ("stay", 0)
    if key == "dpodds":
        if point and t == 7:
            a, b = ODDS[point]
            return ("back", amt + amt * b // a)
        return ("back", 0) if point and t == point else ("stay", 0)
    if key == "come":
        return ("back", 2 * amt) if t in (7, 11) else ("back", 0) if t in (2, 3, 12) else ("move", t)
    if key == "dontcome":
        return ("back", 2 * amt) if t in (2, 3) else ("back", amt) if t == 12 else ("back", 0) if t in (7, 11) else ("move", t)
    n = _num(key, "codds")
    if n:
        if t == n:
            a, b = ODDS[n]
            return ("back", amt) if comeout else ("back", amt + amt * a // b)   # off on the come-out: handed back
        if t == 7:
            return ("back", amt if comeout else 0)
        return ("stay", 0)
    n = _num(key, "dcodds")
    if n:
        a, b = ODDS[n]
        return ("back", amt + amt * b // a) if t == 7 else ("back", 0) if t == n else ("stay", 0)
    n = _num(key, "come")
    if n:
        return ("back", 2 * amt) if t == n else ("back", 0) if t == 7 else ("stay", 0)
    n = _num(key, "dc")
    if n:
        return ("back", 2 * amt) if t == 7 else ("back", 0) if t == n else ("stay", 0)
    n = _num(key, "place")
    if n:
        if comeout:
            return ("stay", 0)
        a, b = PLACE_PAYS[n]
        return ("keep", amt * a // b) if t == n else ("back", 0) if t == 7 else ("stay", 0)
    if key == "field":
        return ("back", 3 * amt if t == 2 else 4 * amt if t == 12 else 2 * amt if t in (3, 4, 9, 10, 11) else 0)
    if key == "any7":
        return ("back", 5 * amt if t == 7 else 0)
    if key == "anycraps":
        return ("back", 8 * amt if t in (2, 3, 12) else 0)
    if key == "yo":
        return ("back", 16 * amt if t == 11 else 0)
    n = _num(key, "hard")
    if n:
        if comeout:
            return ("stay", 0)
        if t == n and hard:
            return ("back", amt * (8 if n in (4, 10) else 10))
        return ("back", 0) if t in (7, n) else ("stay", 0)
    return ("stay", 0)


CONTRACT = ("pass", "dontpass")          # with a point on these can't come down; nor can come/don't come on a number


def contract(key, point):
    return (key in CONTRACT and point) or _num(key, "come") or _num(key, "dc")


def odds_room(mine, key, point):
    """How much more odds this player can put on `key` (0 = none allowed)."""
    if key == "odds":
        return max(0, mine.get("pass", 0) * MULT[point] - mine.get("odds", 0)) if point else 0
    if key == "dpodds":
        return max(0, mine.get("dontpass", 0) * LAY_MULT - mine.get("dpodds", 0)) if point else 0
    n = _num(key, "codds")
    if n:
        return max(0, mine.get(f"come{n}", 0) * MULT[n] - mine.get(key, 0))
    n = _num(key, "dcodds")
    if n:
        return max(0, mine.get(f"dc{n}", 0) * LAY_MULT - mine.get(key, 0))
    return None


class Craps(CasinoTable):
    id = "craps"
    name = "Craps"
    tables = {"casino-craps-1": "Craps"}

    def setup(self, s):
        s.update({"phase": "open", "ends": 0, "point": None, "shooter": None, "bets": {}, "dice": None,
                  "rolls": 0, "history": [], "results": {}, "order": []})

    # ---- Moves -------------------------------------------------------------------------------
    def act(self, room, s, pid, action, data):
        if action == "bet":
            return self._bet(room, s, pid, str(data.get("key", "")), amount_of(data))
        if action == "clear":
            if s["phase"] == "roll":
                return "Wait for the dice to land."
            mine = s["bets"].get(pid, {})
            back = 0
            only = str(data.get("key") or "")              # one bet, or everything that can come down
            for key in list(mine):
                if contract(key, s["point"]) or (only and key != only):
                    continue                                # contract bets stay till they're decided
                back += mine.pop(key)
            if not mine:
                s["bets"].pop(pid, None)
            wallet.refund(pid, back, game=self.id)
            self._maybe_close(s)
            return None if back else "None of your bets can come off right now."
        if action == "roll":
            if s["phase"] != "bets":
                return "Put a bet down first." if s["phase"] == "open" else "The dice are rolling."
            shooter = self._shooter(room, s)
            if shooter and shooter != pid:
                return f"{self.name_of(room, shooter)} is the shooter."
            if not shooter:
                s["shooter"] = pid
            self._roll(room, s)
            return None
        return "Unknown move."

    def _bet(self, room, s, pid, key, amount):
        if key not in KEYS:
            return "You can't bet on that."
        if not amount:
            return "Pick a chip first."
        if s["phase"] == "roll":
            return "Wait for the dice to land."
        mine = s["bets"].get(pid, {})
        point = s["point"]
        if key in ("pass", "dontpass") and point:
            return "Pass and Don't Pass go down on the come-out roll. Use Come or Don't Come while a point is on."
        if key in ("come", "dontcome") and not point:
            return "Come bets go down once a point is on. On the come-out, bet the Pass Line."
        room_left = odds_room(mine, key, point)
        if room_left is not None:
            n = _num(key, "codds") or _num(key, "dcodds") or point
            flat = {"odds": "Pass Line", "dpodds": "Don't Pass"}.get(key) or (f"Come bet on {n}" if key.startswith("codds") else f"Don't Come bet on {n}")
            if key in ("odds", "dpodds") and not point:
                return "Odds go behind your line bet once a point is on."
            has = mine.get({"odds": "pass", "dpodds": "dontpass"}.get(key) or (f"come{n}" if key.startswith("codds") else f"dc{n}"))
            if not has:
                return f"You need a {flat} bet to take odds on it."
            if room_left <= 0:
                most = f"{LAY_MULT}x" if key in ("dpodds",) or key.startswith("dcodds") else f"{MULT[n]}x"
                return f"That's the most odds you can take ({most})."
            amount = min(amount, room_left)
        if not wallet.take(pid, amount, game=self.id):
            return f"You haven't got {money(amount)}. You have {money(wallet.balance(pid))}."
        mine = s["bets"].setdefault(pid, {})
        mine[key] = mine.get(key, 0) + amount
        if pid not in s["order"]:
            s["order"].append(pid)
        if s["phase"] == "open":
            s["phase"], s["ends"] = "bets", time.time() + ROLL_SECONDS
        return None

    def _shooter(self, room, s):
        """The shooter, if they're still at the table. Otherwise the dice go to the next person with a bet."""
        if s["shooter"] and self.here(room, s["shooter"]):
            return s["shooter"]
        s["order"] = [q for q in s["order"] if q in room.players]
        for q in s["order"]:
            if self.here(room, q) and q in s["bets"]:
                s["shooter"] = q
                self._log(s, f"{self.name_of(room, q)} has the dice.")
                return q
        s["shooter"] = None
        return None

    def _next_shooter(self, room, s):
        s["order"] = [q for q in s["order"] if q in room.players]
        if s["shooter"] in s["order"]:
            i = s["order"].index(s["shooter"])
            s["order"] = s["order"][i + 1:] + s["order"][: i + 1]
        s["shooter"] = None
        self._shooter(room, s)

    def _roll(self, room, s):
        d = [random.randint(1, 6), random.randint(1, 6)]
        s["dice"] = d
        s["rolls"] += 1
        s["phase"], s["ends"] = "roll", time.time() + SHOW_SECONDS
        s["pending"] = d

    def _settle(self, room, s):
        d = s.pop("pending")
        t = sum(d)
        hard = d[0] == d[1]
        point = s["point"]
        results = {}
        for pid, mine in list(s["bets"].items()):
            won, lost, moved, back = [], [], [], 0
            moves = []
            for key, amt in list(mine.items()):            # decided on the roll as it stood (a come bet moving to
                kind, v = decide(key, amt, t, hard, point)    # the 6 doesn't also win with the 6 already there)
                if kind == "stay":
                    continue
                if kind == "move":
                    moves.append((key, amt, v))
                    continue
                if kind == "keep":                          # place bet: paid, and it stays up
                    back += v
                    won.append(label(key))
                    self.pay(room, s, pid, v, 0, f"on {label(key)}")
                    continue
                del mine[key]
                back += v
                (won if v > amt else lost if v < amt else []).append(label(key))
                if v:
                    self.pay(room, s, pid, v, amt, f"on {label(key)} (rolled {t})")
            for key, amt, n in moves:
                del mine[key]
                to = f"come{n}" if key == "come" else f"dc{n}"
                mine[to] = mine.get(to, 0) + amt
                moved.append(f"{label(key)} to {n}")
            if not mine:
                del s["bets"][pid]
            if won or lost or moved:
                results[pid] = {"won": won, "lost": lost, "moved": moved, "back": back}
        s["results"] = results
        word = f"{t}" + (" the hard way" if hard and t in (4, 6, 8, 10) else "")
        shooter = self.name_of(room, s["shooter"]) if s["shooter"] else "The table"
        if point is None:
            if t in (7, 11):
                self._log(s, f"{shooter} rolls {word}: a natural. Pass wins.", "win")
            elif t in (2, 3, 12):
                self._log(s, f"{shooter} rolls {word}: craps. Pass loses.", "bad")
            else:
                s["point"] = t
                self._log(s, f"{shooter} rolls {word}. The point is {t}.", "go")
        elif t == point:
            s["point"] = None
            self._log(s, f"{shooter} hits the point {t}! Pass wins.", "win")
        elif t == 7:
            s["point"] = None
            self._log(s, f"{shooter} sevens out. Don't Pass wins.", "bad")
            self._next_shooter(room, s)
        else:
            self._log(s, f"{shooter} rolls {word}.")
        for pid, r in results.items():
            name = self.name_of(room, pid)
            if r["won"]:
                self._log(s, f"{name} wins on {', '.join(r['won'])}.", "win")
        s["history"] = ([d] + s["history"])[:14]
        s["stats"] = st = s.get("stats") or {"totals": [0] * 13, "best": 0, "now": 0}
        st["totals"][t] += 1
        st["now"] += 1                                      # rolls by this shooter
        if point and t == 7:
            st["best"] = max(st["best"], st["now"])
            st["now"] = 0
        s["phase"] = "open"
        s["ends"] = 0
        self._maybe_close(s)

    def _maybe_close(self, s):
        if s["phase"] in ("open", "bets"):
            if s["bets"] and s["phase"] == "open":
                s["phase"], s["ends"] = "bets", time.time() + ROLL_SECONDS
            elif not s["bets"]:
                s["phase"], s["ends"] = "open", 0

    def tick(self, room, now):
        s = room.state
        if s["phase"] == "bets" and now >= s["ends"]:
            if not self._shooter(room, s):
                s["shooter"] = next(iter(s["bets"]), None)
            self._roll(room, s)
            return True
        if s["phase"] == "roll" and now >= s["ends"]:
            self._settle(room, s)
            return True
        return False

    def on_table(self, s):
        return {pid: sum(b.values()) for pid, b in s["bets"].items()}

    # ---- View --------------------------------------------------------------------------------
    def table_view(self, room, s, pid):
        shooter = s["shooter"] if s["shooter"] and self.here(room, s["shooter"]) else None
        mine = s["bets"].get(pid, {})
        room_for = {k: odds_room(mine, k, s["point"]) for k in KEYS if odds_room(mine, k, s["point"])}
        st = s.get("stats") or {"totals": [0] * 13, "best": 0, "now": 0}
        return {
            "phase": s["phase"], "left": max(0.0, round(s["ends"] - time.time(), 1)) if s["ends"] else None,
            "duration": ROLL_SECONDS if s["phase"] == "bets" else SHOW_SECONDS,
            "point": s["point"], "dice": s["dice"], "rolls": s["rolls"], "rolling": s["phase"] == "roll",
            "shooter": shooter, "shooterName": self.name_of(room, shooter) if shooter else None,
            "iShoot": shooter == pid or (shooter is None and pid in s["bets"]),
            "mine": mine, "history": s["history"], "oddsRoom": room_for, "stats": st,
            "fixed": [k for k in mine if contract(k, s["point"])],
            "everyone": [{"id": q, "name": self.name_of(room, q), "bets": b} for q, b in s["bets"].items()],
            "myResult": s["results"].get(pid) if s["phase"] != "roll" else None,
        }
