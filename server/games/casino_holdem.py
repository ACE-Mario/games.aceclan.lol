"""ACE Casino poker: no-limit Texas hold'em cash tables (play money from your wallet).

Sit down with a buy-in from your wallet; your chips go back to your wallet when you stand up. Hands deal by
themselves whenever two or more people are sitting in. Somebody who's gone (closed the page) is folded quickly and
sat out; after AWAY_CASHOUT seconds away their chips go back to their wallet and the seat is freed.
The hand ranking and pot rules are the same as Ace Poker Night (poker.py).
"""
import random
import time

import wallet

from .casino_base import CasinoTable, amount_of, money
from .poker import Poker, best_hand, describe, pretty, RANKS, SUITS

SEATS = 6
TURN_SECONDS = 25
AWAY_TURN = 4              # someone who's gone gets this long on their turn
NEXT_HAND = 6
AWAY_CASHOUT = 300
STREETS = ["preflop", "flop", "turn", "river"]
MAX_BOTS = 3               # house bots per table (they bring their own chips, never anyone's wallet money)
BOT_NAMES = ["Dealer Dan", "Lucky Lou", "Chip Charlie", "River Rita", "Bluffing Bea", "All-in Al"]
_rules = Poker()           # for its hand-strength guess


class Holdem(CasinoTable):
    id = "holdem"
    name = "Hold'em"
    tables = {"casino-holdem-1": "Hold'em $1/$2", "casino-holdem-2": "High Rollers Hold'em $10/$20"}
    blinds = {"casino-holdem-1": 2, "casino-holdem-2": 20}

    def setup(self, s):
        big = self.blinds.get(s["table"], 2)
        s.update({"big": big, "minBuy": big * 20, "maxBuy": big * 250, "phase": "waiting", "ends": 0,
                  "seats": [None] * SEATS, "dealer": random.randrange(SEATS), "hand": 0, "board": [], "deck": [],
                  "turn": None, "to_call": 0, "min_raise": 0, "street": None, "results": None, "no_reraise": []})

    def _blank(self, s):
        for p in s["seats"]:
            if p:
                p.update({"cards": None, "bet": 0, "put": 0, "folded": True, "allin": False, "acted": False,
                          "shown": False, "action": None, "inhand": False})

    def _seat(self, s, pid):
        for i, p in enumerate(s["seats"]):
            if p and p["id"] == pid:
                return i
        return None

    # ---- House bots --------------------------------------------------------------------------
    @staticmethod
    def _is_bot(pid):
        return str(pid).startswith("hbot")

    def here(self, room, pid):
        return self._is_bot(pid) or super().here(room, pid)

    def name_of(self, room, pid):
        if self._is_bot(pid):
            return next((p["name"] for p in room.state.get("seats", []) if p and p["id"] == pid), "House bot")
        return super().name_of(room, pid)

    def _humans(self, s):
        return [p for p in s["seats"] if p and not self._is_bot(p["id"])]

    def _add_bot(self, room, s, pid):
        if self._seat(s, pid) is None:
            return "Sit down first, then add bots to play against."
        if sum(1 for p in s["seats"] if p and self._is_bot(p["id"])) >= MAX_BOTS:
            return f"There are already {MAX_BOTS} bots at this table."
        free = [i for i, p in enumerate(s["seats"]) if not p]
        if not free:
            return "The table's full."
        used = {p.get("name") for p in s["seats"] if p}
        name = next((n for n in BOT_NAMES if n not in used), "House bot")
        bid = "hbot" + "".join(random.choice("abcdefghijklmnopqrstuvwxyz") for _ in range(10))
        seat = {"id": bid, "name": name, "bot": True, "chips": s["big"] * 100, "out": False, "leaving": False, "timeouts": 0}
        self._blank_one(seat)
        s["seats"][random.choice(free)] = seat
        self._log(s, f"{name} (bot) sits down with {money(seat['chips'])} of house chips.")
        return None

    def _remove_bots(self, room, s):
        for i, p in enumerate(s["seats"]):
            if p and self._is_bot(p["id"]):
                if p["inhand"] and s["phase"] == "betting":         # their chips in the pot stay till the hand ends
                    p["leaving"] = True
                else:
                    self._cash_out(room, s, i)

    def _bot_move(self, room, s, i):
        """Same thinking as the Poker Night bots: chance of winning (dealt out a few hundred times) against
        the price of a call, with a style per bot and the odd bluff."""
        p = s["seats"][i]
        owe = max(0, s["to_call"] - p["bet"])
        stack, big = p["chips"], s["big"]
        pot = sum(q["put"] for q in s["seats"] if q)
        style = _rules.STYLES[("tight", "loose", "aggro")[sum(map(ord, p["id"])) % 3]]
        opps = sum(1 for j, q in enumerate(s["seats"]) if q and j != i and q.get("cards") and not q.get("folded"))
        eq = _rules._equity(p["cards"], s["board"], opps, sims=max(70, 440 // (opps + 1))) + random.uniform(-0.03, 0.03)
        fair = 1 / (opps + 1)
        can_raise = stack > owe and not (i in s["no_reraise"] and p["acted"])
        r = random.random()

        def raise_by(frac):
            target = s["to_call"] + max(s["min_raise"], int(max(pot, big * 2) * frac))
            step = max(1, big // 2)
            target = -(-target // step) * step
            if target >= p["bet"] + stack:
                return self._act(room, s, i, "allin", {})
            return self._act(room, s, i, "raise", {"to": target})

        def passive():
            return self._act(room, s, i, "check" if owe == 0 else "call", {})

        if eq >= max(style["value"], fair * 1.9) and can_raise and r < 0.8:
            return raise_by(style["size"] + (0.3 if eq > 0.85 else 0))
        if owe == 0:
            if can_raise and eq >= max(0.5, fair * 1.4) and r < 0.55:
                return raise_by(style["size"] * 0.75)
            if can_raise and s["street"] != "preflop" and r < style["bluff"]:
                return raise_by(0.5)
            return passive()
        price = owe / (pot + owe)
        margin = style["call"] + (0.08 if owe > stack * 0.5 else 0)
        if eq >= price + margin:
            if can_raise and eq >= max(0.55, fair * 1.6) and r < 0.35:
                return raise_by(style["size"])
            return passive()
        if s["street"] == "preflop" and owe <= big // 2 and eq > 0.25:
            return passive()
        return self._act(room, s, i, "fold", {})

    # ---- Seating -----------------------------------------------------------------------------
    def act(self, room, s, pid, action, data):
        if action == "add_bot":
            return self._add_bot(room, s, pid)
        if action == "remove_bots":
            if self._seat(s, pid) is None:
                return "Sit down first."
            self._remove_bots(room, s)
            return None
        i = self._seat(s, pid)
        if action == "sit":
            if i is not None:
                return "You're already sitting here."
            try:
                want = int(data.get("seat"))
            except (TypeError, ValueError):
                return "Pick a seat."
            if not 0 <= want < SEATS or s["seats"][want]:
                return "That seat's taken."
            buy = amount_of(data, s["maxBuy"])
            if not buy or buy < s["minBuy"]:
                return f"Buy in for {money(s['minBuy'])} to {money(s['maxBuy'])}."
            if not wallet.take(pid, buy, game=self.id):
                return f"You haven't got {money(buy)}. You have {money(wallet.balance(pid))}."
            s["seats"][want] = {"id": pid, "chips": buy, "buyin": buy, "out": False, "leaving": False, "timeouts": 0}
            self._blank_one(s["seats"][want])
            self._log(s, f"{self.name_of(room, pid)} sits down with {money(buy)}.")
            return None
        if i is None:
            return "Take a seat first."
        p = s["seats"][i]
        if action == "leave":
            if p["inhand"] and s["phase"] == "betting":
                # Stay in the seat till the hand's over: what they've put in is in the pot (a folded hand's chips
                # still belong to whoever wins it), and an all-in hand still plays out. Cashed out at _end.
                if not p["leaving"]:
                    self._log(s, f"{self.name_of(room, pid)} stands up after this hand.")
                p["leaving"] = True
                if p["folded"] or p["allin"]:
                    return None
                if s["turn"] == i:
                    self._act(room, s, i, "fold", {})
                else:
                    p["folded"], p["action"] = True, "Fold"
                    live = self._live(s)
                    if len(live) == 1:
                        self._award(room, s, live[0])
                return None
            self._cash_out(room, s, i)
            return None
        if action == "topup":
            if p["inhand"] and s["phase"] == "betting":
                return "Top up between hands."
            add = amount_of(data, max(0, s["maxBuy"] - p["chips"]))
            if not add:
                return f"You can have up to {money(s['maxBuy'])} at this table."
            if not wallet.take(pid, add, game=self.id):
                return f"You haven't got {money(add)}."
            p["chips"] += add
            p["buyin"] = p.get("buyin", 0) + add
            self._log(s, f"{self.name_of(room, pid)} tops up to {money(p['chips'])}.")
            return None
        if action == "sitout":
            p["out"] = bool(data.get("out"))
            p["timeouts"] = 0
            return None
        if action == "show":
            if s["phase"] == "betting" or not p["cards"]:
                return "You can show your cards once the hand is over."
            p["shown"] = True
            self._log(s, f"{self.name_of(room, pid)} shows {' '.join(pretty(c) for c in p['cards'])}.")
            return None
        if action not in ("fold", "check", "call", "raise", "allin"):
            return "Unknown move."
        if s["phase"] != "betting":
            return "Wait for the next hand."
        if s["turn"] != i:
            return "It's not your turn."
        p["timeouts"] = 0
        return self._act(room, s, i, action, data)

    def _blank_one(self, p):
        p.update({"cards": None, "bet": 0, "put": 0, "folded": True, "allin": False, "acted": False,
                  "shown": False, "action": None, "inhand": False})

    def _cash_out(self, room, s, i):
        p = s["seats"][i]
        if self._is_bot(p["id"]):                       # house chips go back to the house
            self._log(s, f"{p['name']} (bot) leaves the table.")
            s["seats"][i] = None
            return
        if p["chips"]:
            wallet.give(p["id"], p["chips"], p.get("buyin", p["chips"]), game=self.id)   # profit = what they stand up with less what they brought
        self._log(s, f"{self.name_of(room, p['id'])} stands up with {money(p['chips'])}.")
        s["seats"][i] = None

    # ---- Hands -------------------------------------------------------------------------------
    def _ready(self, room, s):
        ready = [i for i, p in enumerate(s["seats"]) if p and p["chips"] > 0 and not p["out"] and not p["leaving"]
                 and self.here(room, p["id"])]
        if all(self._is_bot(s["seats"][i]["id"]) for i in ready):
            return []                                   # bots don't play on their own
        return ready

    def _next(self, s, i, pred):
        for k in range(1, SEATS + 1):
            j = (i + k) % SEATS
            if s["seats"][j] and pred(s["seats"][j]):
                return j
        return i

    def _deal(self, room, s, players):
        s["hand"] += 1
        deck = [r + u for r in RANKS for u in SUITS]
        random.shuffle(deck)
        s["deck"], s["board"], s["results"] = deck, [], None
        self._blank(s)
        for i in players:
            p = s["seats"][i]
            p.update({"inhand": True, "folded": False, "cards": [deck.pop(), deck.pop()]})
        inh = lambda p: p["inhand"]
        s["dealer"] = self._next(s, s["dealer"], inh)
        if len(players) == 2:
            sb, bb = s["dealer"], self._next(s, s["dealer"], inh)
        else:
            sb = self._next(s, s["dealer"], inh)
            bb = self._next(s, sb, inh)
        self._post(s, sb, s["big"] // 2)
        self._post(s, bb, s["big"])
        s["seats"][sb]["action"] = f"Small blind {money(s['seats'][sb]['bet'])}"
        s["seats"][bb]["action"] = f"Big blind {money(s['seats'][bb]['bet'])}"
        s["sb"], s["bb"] = sb, bb
        s["to_call"], s["min_raise"], s["no_reraise"] = s["big"], s["big"], []
        s["street"], s["phase"], s["turn"] = "preflop", "betting", None
        self._set_turn(room, s, self._next(s, bb, inh))

    def _post(self, s, i, amount):
        p = s["seats"][i]
        amount = min(amount, p["chips"])
        p["chips"] -= amount
        p["bet"] += amount
        p["put"] += amount
        if p["chips"] == 0:
            p["allin"] = True

    def _live(self, s):
        return [i for i, p in enumerate(s["seats"]) if p and p["inhand"] and not p["folded"]]

    def _can_act(self, p):
        return p and p["inhand"] and not p["folded"] and not p["allin"]

    def _set_turn(self, room, s, start):
        live = self._live(s)
        if len(live) == 1:
            self._award(room, s, live[0])
            return
        for k in range(SEATS):
            i = (start + k) % SEATS
            p = s["seats"][i]
            if self._can_act(p) and (not p["acted"] or p["bet"] < s["to_call"]):
                s["turn"] = i
                s["ends"] = time.time() + (TURN_SECONDS if self.here(room, p["id"]) else AWAY_TURN)
                return
        self._next_street(room, s)

    def _next_street(self, room, s):
        for p in s["seats"]:
            if p:
                p["bet"], p["acted"] = 0, False
        s["to_call"], s["min_raise"], s["no_reraise"], s["turn"] = 0, s["big"], [], None
        idx = STREETS.index(s["street"])
        if idx == 3:
            self._showdown(room, s)
            return
        s["street"] = STREETS[idx + 1]
        s["deck"].pop()
        s["board"].extend(s["deck"].pop() for _ in range(3 if s["street"] == "flop" else 1))
        if len([i for i in self._live(s) if not s["seats"][i]["allin"]]) <= 1:
            self._next_street(room, s)
            return
        self._set_turn(room, s, self._next(s, s["dealer"], lambda p: p["inhand"]))

    def _pots(self, s, live=False):
        seats = [p for p in s["seats"] if p and p["put"]]
        levels = sorted({p["put"] for p in seats if not p["folded"] and (not live or p["allin"])})
        if live:
            top = max((p["put"] for p in seats), default=0)
            if not levels or levels[-1] < top:
                levels.append(top)
        pots, prev = [], 0
        for lvl in levels:
            amount = sum(max(0, min(p["put"], lvl) - prev) for p in seats)
            eligible = [i for i, p in enumerate(s["seats"]) if p and p["inhand"] and not p["folded"] and p["put"] >= lvl]
            if amount:
                pots.append({"amount": amount, "eligible": eligible})
            prev = lvl
        extra = sum(max(0, p["put"] - prev) for p in seats)
        if extra and pots:
            pots[-1]["amount"] += extra
        return pots

    def _award(self, room, s, w):
        total = sum(p["put"] for p in s["seats"] if p)
        s["seats"][w]["chips"] += total
        s["results"] = {"pots": [{"amount": total, "winners": [w], "hand": None}], "showdown": False}
        self._log(s, f"{self.name_of(room, s['seats'][w]['id'])} wins {money(total)}.", "win")
        self._end(room, s)

    def _showdown(self, room, s):
        live = self._live(s)
        scores = {i: best_hand(s["seats"][i]["cards"] + s["board"]) for i in live}
        for i in live:
            s["seats"][i]["shown"] = True
        results = []
        for pot in self._pots(s):
            if len(pot["eligible"]) == 1:
                s["seats"][pot["eligible"][0]]["chips"] += pot["amount"]
                continue
            best = max(scores[i][0] for i in pot["eligible"])
            winners = [i for i in pot["eligible"] if scores[i][0] == best]
            share, odd = divmod(pot["amount"], len(winners))
            for k, i in enumerate(sorted(winners, key=lambda i: (i - s["dealer"] - 1) % SEATS)):
                s["seats"][i]["chips"] += share + (1 if k < odd else 0)
            results.append({"amount": pot["amount"], "winners": winners, "hand": describe(best)})
            names = " and ".join(self.name_of(room, s["seats"][i]["id"]) for i in winners)
            self._log(s, f"{names} {'split' if len(winners) > 1 else 'wins'} {money(pot['amount'])} with {describe(best)}.", "win")
            if pot["amount"] >= 1000 and len(winners) == 1 and not self._is_bot(s["seats"][winners[0]]["id"]):
                wallet.shout(s["seats"][winners[0]]["id"], self.name, f"with {describe(best).lower()} ({money(pot['amount'])} pot)", pot["amount"])
        s["results"] = {"pots": results, "showdown": True,
                        "hands": {str(i): describe(scores[i][0]) for i in live},
                        "best": {str(i): scores[i][1] for i in live}}
        self._end(room, s)

    def _end(self, room, s):
        s["turn"], s["phase"], s["ends"] = None, "between", time.time() + NEXT_HAND
        for i, p in enumerate(s["seats"]):
            if p and p["leaving"]:
                self._cash_out(room, s, i)

    # ---- Betting -----------------------------------------------------------------------------
    def _act(self, room, s, i, action, data):
        p = s["seats"][i]
        name = self.name_of(room, p["id"])
        owe = s["to_call"] - p["bet"]
        if action == "fold":
            p["folded"], p["action"] = True, "Fold"
        elif action == "check":
            if owe > 0:
                return f"You can't check: it's {money(owe)} to call."
            p["action"] = "Check"
        elif action == "call":
            if owe <= 0:
                return "There's nothing to call. Check instead."
            pay = min(owe, p["chips"])
            self._post(s, i, pay)
            p["action"] = f"Call {money(pay)}" + (" (all in)" if p["allin"] else "")
        else:
            if action == "allin":
                target = p["bet"] + p["chips"]
            else:
                try:
                    target = int(data.get("to"))
                except (TypeError, ValueError):
                    return "Enter how much to raise to."
            if target > p["bet"] + p["chips"]:
                return f"You only have {money(p['chips'])}."
            if target <= s["to_call"]:
                if action == "allin":
                    return self._act(room, s, i, "call", data) if owe > 0 else "Check instead."
                return f"A raise has to go above {money(s['to_call'])}."
            raise_by = target - s["to_call"]
            full = raise_by >= s["min_raise"]
            if not full and target < p["bet"] + p["chips"]:
                return f"The smallest raise is to {money(s['to_call'] + s['min_raise'])}."
            if i in s["no_reraise"] and p["acted"]:
                return "You can only call or fold: the last raise was a short all-in."
            word = "Bet" if s["to_call"] == 0 else "Raise to"
            self._post(s, i, target - p["bet"])
            p["action"] = f"{word} {money(target)}" + (" (all in)" if p["allin"] else "")
            self._log(s, f"{name}: {p['action']}.", "go")
            if full:
                s["min_raise"], s["no_reraise"] = raise_by, []
                for q in s["seats"]:
                    if q and q is not p:
                        q["acted"] = False
            else:
                s["no_reraise"] = [j for j, q in enumerate(s["seats"]) if q and q["acted"] and j != i]
            s["to_call"] = target
        p["acted"] = True
        self._set_turn(room, s, (i + 1) % SEATS)
        return None

    def tick(self, room, now):
        s = room.state
        changed = False
        if s["phase"] != "betting":
            for i, p in enumerate(s["seats"]):          # bots go when the people do, or when they're broke
                if p and self._is_bot(p["id"]) and (p["chips"] <= 0 or not any(self.here(room, q["id"]) for q in self._humans(s))):
                    self._cash_out(room, s, i)
                    changed = True
        if s["phase"] == "betting" and s["turn"] is not None and s["seats"][s["turn"]] and self._is_bot(s["seats"][s["turn"]]["id"]):
            key = [s["hand"], s["street"], s["turn"], s["to_call"]]
            if s.get("bot_key") != key:
                s["bot_key"], s["bot_due"] = key, now + random.uniform(1.2, 2.6)
            elif now >= s["bot_due"]:
                s.pop("bot_key", None)
                if self._bot_move(room, s, s["turn"]):
                    self._act(room, s, s["turn"], "check" if s["to_call"] <= s["seats"][s["turn"]]["bet"] else "fold", {})
                return True
        for i, p in enumerate(s["seats"]):              # gone for good: chips back to their wallet
            if p and not (p["inhand"] and s["phase"] == "betting"):
                gone = room.players.get(p["id"], {}).get("left_at", 0)
                if not self.here(room, p["id"]) and now - gone > AWAY_CASHOUT:
                    self._cash_out(room, s, i)
                    changed = True
        if s["phase"] == "betting" and s["turn"] is not None and now >= s["ends"]:
            i = s["turn"]
            p = s["seats"][i]
            p["timeouts"] += 1
            owe = s["to_call"] - p["bet"]
            if p["timeouts"] >= 2 or not self.here(room, p["id"]):
                p["out"] = True
            self._act(room, s, i, "check" if owe <= 0 else "fold", {})
            return True
        if s["phase"] in ("waiting", "between") and now >= s["ends"]:
            ready = self._ready(room, s)
            if len(ready) >= 2:
                self._deal(room, s, ready)
                return True
            if s["phase"] == "between":
                s["phase"] = "waiting"
                changed = True
        return changed

    def on_table(self, s):
        """Chips in front of each player, plus what they've put in a pot that isn't decided yet."""
        out = {}
        for p in s["seats"]:
            if p and not self._is_bot(p["id"]):
                out[p["id"]] = out.get(p["id"], 0) + p["chips"] + (p["put"] if s["phase"] == "betting" else 0)
        return out

    # ---- View --------------------------------------------------------------------------------
    def table_view(self, room, s, pid):
        me = self._seat(s, pid)
        seats = []
        for i, p in enumerate(s["seats"]):
            if not p:
                seats.append(None)
                continue
            visible = p["cards"] and (i == me or p["shown"])
            seats.append({"id": p["id"], "name": self.name_of(room, p["id"]), "chips": p["chips"], "bet": p["bet"],
                          "folded": p["folded"], "allin": p["allin"], "inhand": p["inhand"], "out": p["out"],
                          "away": not self.here(room, p["id"]), "action": p["action"], "bot": self._is_bot(p["id"]),
                          "cards": p["cards"] if visible else (["??", "??"] if p["cards"] and not p["folded"] else None)})
        you = {}
        if me is not None and s["phase"] == "betting" and s["turn"] == me:
            p = s["seats"][me]
            owe = s["to_call"] - p["bet"]
            max_to = p["bet"] + p["chips"]
            you = {"owe": max(0, owe), "callAmount": min(max(0, owe), p["chips"]), "maxTo": max_to,
                   "minTo": min(s["to_call"] + s["min_raise"], max_to), "canCheck": owe <= 0,
                   "canRaise": max_to > s["to_call"] and not (me in s["no_reraise"] and p["acted"])}
        return {
            "phase": s["phase"], "left": max(0.0, round(s["ends"] - time.time(), 1)) if s["ends"] else None,
            "duration": TURN_SECONDS if s["phase"] == "betting" else NEXT_HAND,
            "seats": seats, "mySeat": me, "board": s["board"], "dealer": s["dealer"], "turn": s["turn"],
            "sb": s.get("sb"), "bb": s.get("bb"), "big": s["big"], "minBuy": s["minBuy"], "maxBuy": s["maxBuy"],
            "pot": sum(p["put"] for p in s["seats"] if p),
            "pots": [p["amount"] for p in self._pots(s, live=True)] if s["phase"] == "betting" else [],
            "toCall": s["to_call"], "street": s["street"], "results": s["results"], "act": you, "hand": s["hand"],
            "bots": sum(1 for p in s["seats"] if p and self._is_bot(p["id"])), "maxBots": MAX_BOTS,
        }
