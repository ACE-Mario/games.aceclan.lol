"""ACE Casino craps: one shared table, one shooter at a time.

Bets: Pass / Don't Pass (on the come-out roll), Pass Odds (once a point is on, up to 3x your Pass bet, paid at
true odds), and the one-roll and hardway bets in the middle (Field, Any 7, Any Craps, Yo 11, Hard 4/6/8/10).
Pass and Don't Pass stay on the table until they win or lose; the rest is settled by the roll.

Once someone has a bet down the shooter has ROLL_SECONDS to roll (the dice roll by themselves after that).
The shooter keeps the dice until they seven out, then they pass to the next person at the table.
"""
import random
import time

import wallet

from .casino_base import CasinoTable, amount_of, money

ROLL_SECONDS = 15
SHOW_SECONDS = 3.2
KEYS = ("pass", "dontpass", "odds", "field", "any7", "anycraps", "yo", "hard4", "hard6", "hard8", "hard10")
ONE_ROLL = ("field", "any7", "anycraps", "yo")
ODDS = {4: (2, 1), 10: (2, 1), 5: (3, 2), 9: (3, 2), 6: (6, 5), 8: (6, 5)}
LABEL = {"pass": "Pass Line", "dontpass": "Don't Pass", "odds": "Pass Odds", "field": "Field", "any7": "Any 7",
         "anycraps": "Any Craps", "yo": "Yo 11", "hard4": "Hard 4", "hard6": "Hard 6", "hard8": "Hard 8",
         "hard10": "Hard 10"}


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
            for key in list(mine):
                if key in ("pass", "dontpass") and s["point"]:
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
        if key in ("pass", "dontpass") and s["point"]:
            return "Pass and Don't Pass go down on the come-out roll. Wait for this point to be decided."
        if key == "odds":
            if not s["point"]:
                return "Odds go behind your Pass bet once a point is on."
            if not mine.get("pass"):
                return "You need a Pass Line bet to take odds."
            room_left = mine["pass"] * 3 - mine.get("odds", 0)
            if room_left <= 0:
                return "You already have 3x odds, the most you can take."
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
            won, lost, back = [], [], 0
            for key, amt in list(mine.items()):
                pay = None                                  # None: stays on the table
                if key == "pass":
                    if point is None:
                        pay = 2 if t in (7, 11) else 0 if t in (2, 3, 12) else None
                    else:
                        pay = 2 if t == point else 0 if t == 7 else None
                elif key == "dontpass":
                    if point is None:
                        pay = 2 if t in (2, 3) else 1 if t == 12 else 0 if t in (7, 11) else None
                    else:
                        pay = 0 if t == point else 2 if t == 7 else None
                elif key == "odds":
                    if point is not None and t == point:
                        a, b = ODDS[point]
                        pay = 1 + a / b
                    elif t == 7:
                        pay = 0
                elif key == "field":
                    pay = 3 if t == 2 else 4 if t == 12 else 2 if t in (3, 4, 9, 10, 11) else 0
                elif key == "any7":
                    pay = 5 if t == 7 else 0
                elif key == "anycraps":
                    pay = 8 if t in (2, 3, 12) else 0
                elif key == "yo":
                    pay = 16 if t == 11 else 0
                elif key.startswith("hard"):
                    n = int(key[4:])
                    if t == n and hard:
                        pay = 8 if n in (4, 10) else 10
                    elif t == 7 or t == n:
                        pay = 0
                if pay is None:
                    continue
                del mine[key]
                got = int(amt * pay)
                back += got
                (won if got > amt else lost if got < amt else []).append(LABEL[key])
                if got:
                    self.pay(room, s, pid, got, amt, f"on {LABEL[key]} (rolled {t})")
            if not mine:
                del s["bets"][pid]
            if won or lost:
                results[pid] = {"won": won, "lost": lost, "back": back}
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
        return {
            "phase": s["phase"], "left": max(0.0, round(s["ends"] - time.time(), 1)) if s["ends"] else None,
            "duration": ROLL_SECONDS if s["phase"] == "bets" else SHOW_SECONDS,
            "point": s["point"], "dice": s["dice"], "rolls": s["rolls"], "rolling": s["phase"] == "roll",
            "shooter": shooter, "shooterName": self.name_of(room, shooter) if shooter else None,
            "iShoot": shooter == pid or (shooter is None and pid in s["bets"]),
            "mine": s["bets"].get(pid, {}), "history": s["history"],
            "everyone": [{"id": q, "name": self.name_of(room, q), "bets": b} for q, b in s["bets"].items()],
            "myResult": s["results"].get(pid) if s["phase"] != "roll" else None,
        }
