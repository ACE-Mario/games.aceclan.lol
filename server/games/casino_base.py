"""ACE Casino: shared rules for every casino table (play money only, see server/wallet.py).

Each table is a room with a fixed name like "casino-roulette-1". Nobody creates them: the first person to walk up to a
table opens it (restore() makes a fresh one), and it stays open while people use it. Everyone in the room can see the
table; money comes from and goes back to their wallet straight away, so leaving a table never loses anything.

RoundTable is the shape of the "everyone bets, then one result for the whole table" games (roulette, the money
wheel, baccarat): open -> bets (a countdown starts with the first chip) -> spin (the result plays out) -> result.
A game fills in:
    keys / valid(key)           what can be bet on
    draw(s)                     the result for this round
    pays(key, outcome)          what one dollar on `key` returns (stake included), 0 if it lost
    describe(outcome)           the result in words, for the log
"""
import random
import time

import wallet

BET_SECONDS = 20          # betting stays open this long after the first chip goes down
RESULT_SECONDS = 6        # winners shown before the next round opens
BIG_WIN = 500             # a win this big (profit) goes in the casino feed
MAX_CHIPS = 1_000_000_000


def money(n):
    return f"${int(n):,}"


def amount_of(data, most=MAX_CHIPS):
    try:
        n = int(float(data.get("amount", 0)))
    except (TypeError, ValueError):
        return None
    return n if 1 <= n <= most else None


class CasinoTable:
    id = ""
    name = ""
    casino = True
    tables = {}            # room name -> label shown in the lobby
    rules = ""

    # ---- Rooms -----------------------------------------------------------------------------
    def restore(self, code):
        """The casino's tables always exist: walking up to one that isn't open opens a fresh one."""
        return self.new_state({"table": code}) if code in self.tables else None

    def reserved(self, code):
        return code in self.tables

    def default_seat(self, room):
        return {"role": None, "team": None}

    def new_state(self, options=None):
        table = (options or {}).get("table", "")
        s = {"table": table, "label": self.tables.get(table, self.name), "log": [], "v": 0}
        self.setup(s)
        return s

    def setup(self, s):
        pass

    def _log(self, s, text, kind=""):
        s["log"].append({"text": text, "kind": kind, "at": round(time.time(), 1)})
        del s["log"][:-60]

    def here(self, room, pid):
        p = room.players.get(pid) or {}
        return bool(p.get("sids"))

    def name_of(self, room, pid):
        p = room.players.get(pid)
        return p["name"] if p else wallet.name_of(pid)

    def pay(self, room, s, pid, returned, staked, what):
        """Pay a win into someone's wallet; a big one goes in the casino feed."""
        if returned <= 0:
            return
        wallet.give(pid, returned, staked, game=self.id)
        profit = returned - staked
        if profit >= BIG_WIN:
            wallet.shout(pid, self.name, what, profit)

    # ---- Server hooks ------------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        wallet.touch(pid, room.players[pid]["name"])
        err = self.act(room, room.state, pid, action, data or {})
        if not err:
            room.state["v"] += 1
        return err

    def view(self, room, pid):
        s = room.state
        me = room.players.get(pid, {})
        bal = wallet.touch(pid, me.get("name"))
        out = {"kind": self.id, "table": s["table"], "label": s["label"], "balance": bal,
               "nextPayIn": wallet.next_pay_in(pid), "hourly": wallet.HOURLY, "feed": wallet.feed(6),
               "log": s["log"][-25:], "now": round(time.time(), 2)}
        out.update(self.table_view(room, s, pid))
        return out

    def act(self, room, s, pid, action, data):
        return "Unknown move."

    def on_table(self, s):
        """{player id: money of theirs sitting on this table right now} (bets not settled, poker chips)."""
        return {}

    def table_view(self, room, s, pid):
        return {}


class RoundTable(CasinoTable):
    spin_seconds = 8
    history_len = 16

    def setup(self, s):
        s.update({"phase": "open", "ends": 0, "bets": {}, "last": {}, "ready": [], "outcome": None,
                  "history": [], "round": 0, "results": {}})

    def on_table(self, s):
        return {pid: sum(b.values()) for pid, b in s["bets"].items()}

    # ---- Subclass ----------------------------------------------------------------------------
    def valid(self, key):
        return False

    def draw(self, s):
        raise NotImplementedError

    def pays(self, key, outcome):
        return 0

    def describe(self, outcome):
        return str(outcome)

    def history_item(self, outcome):
        return outcome

    def key_label(self, key):
        return key

    # ---- Moves -------------------------------------------------------------------------------
    def act(self, room, s, pid, action, data):
        if action == "bet":
            return self._bet(room, s, pid, str(data.get("key", "")), amount_of(data))
        if action == "clear":
            if s["phase"] not in ("open", "bets"):
                return "The bets are locked for this round."
            mine = s["bets"].pop(pid, {})
            wallet.refund(pid, sum(mine.values()), game=self.id)
            if pid in s["ready"]:
                s["ready"].remove(pid)
            if not s["bets"]:
                s["phase"], s["ends"] = "open", 0
            return None
        if action in ("repeat", "double"):
            # All or nothing: half a repeat (the money ran out on the third bet) isn't what anyone asked for.
            bets = dict(s["last"].get(pid) or {}) if action == "repeat" else dict(s["bets"].get(pid) or {})
            if not bets:
                return "You didn't bet last round." if action == "repeat" else "Put a bet down first."
            if s["phase"] not in ("open", "bets"):
                return "No more bets: wait for the next round."
            need = sum(bets.values())
            if wallet.balance(pid) < need:
                return f"That needs {money(need)}. You have {money(wallet.balance(pid))}."
            for key, amt in bets.items():
                err = self._bet(room, s, pid, key, amt)
                if err:
                    return err
            return None
        if action == "ready":
            if s["phase"] != "bets" or pid not in s["bets"]:
                return "Put a bet down first."
            if pid not in s["ready"]:
                s["ready"].append(pid)
            waiting = [q for q in s["bets"] if q not in s["ready"] and self.here(room, q)]
            if not waiting:
                self._start(room, s)
            return None
        return "Unknown move."

    def _bet(self, room, s, pid, key, amount):
        if s["phase"] not in ("open", "bets"):
            return "No more bets: wait for the next round."
        if not self.valid(key):
            return "You can't bet on that."
        if not amount:
            return "Pick a chip first."
        if not wallet.take(pid, amount, game=self.id):
            return f"You haven't got {money(amount)}. You have {money(wallet.balance(pid))}."
        mine = s["bets"].setdefault(pid, {})
        mine[key] = mine.get(key, 0) + amount
        if pid in s["ready"]:
            s["ready"].remove(pid)
        if s["phase"] == "open":
            s["phase"], s["ends"] = "bets", time.time() + BET_SECONDS
            self._log(s, f"{self.name_of(room, pid)} opens the betting. {BET_SECONDS} seconds to get your chips down.")
        return None

    def _start(self, room, s):
        s["phase"] = "spin"
        s["ends"] = time.time() + self.spin_seconds
        s["round"] += 1
        s["outcome"] = self.draw(s)
        s["ready"] = []

    def _settle(self, room, s):
        o = s["outcome"]
        s["results"] = {}
        self._log(s, self.describe(o), "go")
        for pid, mine in s["bets"].items():
            staked = sum(mine.values())
            back = sum(int(amt * self.pays(key, o)) for key, amt in mine.items())
            s["results"][pid] = {"staked": staked, "back": back,
                                 "wins": [k for k, amt in mine.items() if self.pays(k, o) > 0]}
            name = self.name_of(room, pid)
            if back > staked:
                self._log(s, f"{name} wins {money(back - staked)}.", "win")
            elif back == staked:
                self._log(s, f"{name} gets their {money(staked)} back.")
            elif staked:
                self._log(s, f"{name} loses {money(staked - back)}.", "bad")
            self.pay(room, s, pid, back, staked, self.describe_short(o))
        s["last"] = {pid: dict(m) for pid, m in s["bets"].items()}
        s["bets"] = {}
        s["history"] = ([self.history_item(o)] + s["history"])[: self.history_len]
        s["phase"], s["ends"] = "result", time.time() + RESULT_SECONDS

    def describe_short(self, o):
        return self.describe(o)

    def tick(self, room, now):
        s = room.state
        if s["phase"] == "bets" and now >= s["ends"]:
            self._start(room, s)
            return True
        if s["phase"] == "spin" and now >= s["ends"]:
            self._settle(room, s)
            return True
        if s["phase"] == "result" and now >= s["ends"]:
            s["phase"], s["ends"], s["outcome"] = "open", 0, None
            s["results"] = {}
            return True
        return False

    # ---- View --------------------------------------------------------------------------------
    def table_view(self, room, s, pid):
        show = s["phase"] in ("spin", "result")
        everyone = []
        for q, mine in s["bets"].items():
            everyone.append({"id": q, "name": self.name_of(room, q), "bets": mine, "ready": q in s["ready"]})
        res = s["results"].get(pid) if s["phase"] == "result" else None
        return {
            "phase": s["phase"], "left": max(0.0, round(s["ends"] - time.time(), 1)) if s["ends"] else None,
            "duration": self.spin_seconds if s["phase"] == "spin" else BET_SECONDS if s["phase"] == "bets" else RESULT_SECONDS,
            "round": s["round"], "outcome": s["outcome"] if show else None, "history": s["history"],
            "mine": s["bets"].get(pid, {}), "canRepeat": bool(s["last"].get(pid)), "ready": pid in s["ready"],
            "everyone": everyone, "myResult": res,
            "results": [{"name": self.name_of(room, q), "net": r["back"] - r["staked"]}
                        for q, r in s["results"].items()] if s["phase"] == "result" else [],
        }


def shoe(decks):
    cards = [r + u for r in "23456789TJQKA" for u in "shdc"] * decks
    random.shuffle(cards)
    return cards
