"""ACE Casino video poker: a bank of draw-poker machines, each player on their own.

Two games on every machine, both with full-pay tables a careful player can nearly break even on:
    Jacks or Better (9/6)   pays from a pair of jacks up, about 99.5% back with perfect holds
    Deuces Wild (NSUD)      every 2 is wild, pays from three of a kind up, about 99.7% back

Bet 1 to 5 coins at $1, $5, $25 or $100 a coin. A royal flush pays 250 a coin, or 800 a coin on a five-coin bet.
Deal -> hold the cards you want -> draw -> paid. The money is on the machine between the deal and the draw, so a
server restart mid-hand hands it back (on_table). The page works out the best hold itself (tables/vp-worker.js)
for the "Best hold" hint and the trainer; the server only deals, draws and pays.
"""
import random
import time

import wallet

from .casino_base import CasinoTable, money

RANKS = "23456789TJQKA"
DENOMS = (1, 5, 25, 100)
MAX_COINS = 5
ROYAL_MAX = 800            # per coin, on a five-coin bet

GAMES = {
    "jacks": {
        "name": "Jacks or Better",
        "pays": [("royal", "Royal Flush", 250), ("sflush", "Straight Flush", 50), ("four", "Four of a Kind", 25),
                 ("full", "Full House", 9), ("flush", "Flush", 6), ("straight", "Straight", 4),
                 ("three", "Three of a Kind", 3), ("twopair", "Two Pair", 2), ("jacks", "Jacks or Better", 1)],
    },
    "deuces": {
        "name": "Deuces Wild",
        "pays": [("royal", "Natural Royal", 250), ("deuces", "Four Deuces", 200), ("wroyal", "Wild Royal", 25),
                 ("five", "Five of a Kind", 16), ("sflush", "Straight Flush", 10), ("four", "Four of a Kind", 4),
                 ("full", "Full House", 4), ("flush", "Flush", 3), ("straight", "Straight", 2),
                 ("three", "Three of a Kind", 1)],
    },
}
PAY = {g: {k: p for k, _, p in d["pays"]} for g, d in GAMES.items()}
LABEL = {g: {k: n for k, n, _ in d["pays"]} for g, d in GAMES.items()}


def deck():
    cards = [r + u for r in RANKS for u in "shdc"]
    random.shuffle(cards)
    return cards


def _rv(card):
    return RANKS.index(card[0]) + 2          # 2..14


def _straight(vals):
    """vals: distinct ranks (2..14). True if they fit in one run of five, counting the ace as low too."""
    if not vals:
        return True
    for vs in (vals, [1 if v == 14 else v for v in vals]):
        if max(vs) - min(vs) <= 4:
            return True
    return False


def rank_jacks(cards):
    vals = sorted(_rv(c) for c in cards)
    counts = sorted((vals.count(v) for v in set(vals)), reverse=True)
    flush = len({c[1] for c in cards}) == 1
    straight = counts[0] == 1 and _straight(vals)
    if straight and flush:
        return "royal" if min(vals) == 10 else "sflush"
    if counts[0] == 4:
        return "four"
    if counts[:2] == [3, 2]:
        return "full"
    if flush:
        return "flush"
    if straight:
        return "straight"
    if counts[0] == 3:
        return "three"
    if counts[:2] == [2, 2]:
        return "twopair"
    if counts[0] == 2 and any(vals.count(v) == 2 for v in vals if v >= 11):
        return "jacks"
    return None


def rank_deuces(cards):
    w = sum(1 for c in cards if c[0] == "2")
    rest = [c for c in cards if c[0] != "2"]
    vals = [_rv(c) for c in rest]
    counts = sorted((vals.count(v) for v in set(vals)), reverse=True) or [0]
    flush = len({c[1] for c in rest}) <= 1
    distinct = len(set(vals)) == len(vals)
    straight = distinct and _straight(vals)
    if w == 0 and flush and straight and min(vals) == 10:
        return "royal"
    if w == 4:
        return "deuces"
    if w and flush and distinct and all(v >= 10 for v in vals):
        return "wroyal"
    if counts[0] + w >= 5:
        return "five"
    if flush and straight:
        return "sflush"
    if counts[0] + w >= 4:
        return "four"
    if (w == 0 and counts[:2] == [3, 2]) or (w == 1 and counts[:2] == [2, 2]):
        return "full"
    if flush:
        return "flush"
    if straight:
        return "straight"
    if counts[0] + w >= 3:
        return "three"
    return None


RANKERS = {"jacks": rank_jacks, "deuces": rank_deuces}


def payout(game, hand, coins):
    """Coins paid (stake included) for a final hand."""
    if not hand:
        return 0
    if hand == "royal" and coins == MAX_COINS:
        return ROYAL_MAX * coins
    return PAY[game][hand] * coins


class VideoPoker(CasinoTable):
    id = "videopoker"
    name = "Video Poker"
    tables = {"casino-videopoker": "Video Poker"}

    def setup(self, s):
        s.update({"hands": {}, "recent": [], "n": 0, "best": []})

    def on_table(self, s):
        return {pid: h["stake"] for pid, h in s["hands"].items() if h["phase"] == "dealt"}

    def act(self, room, s, pid, action, data):
        h = s["hands"].get(pid)
        if action == "deal":
            if h and h["phase"] == "dealt":
                return "Draw this hand first."
            game = str(data.get("game", "jacks"))
            if game not in GAMES:
                return "Pick a game."
            try:
                coins, denom = int(data.get("coins")), int(data.get("denom"))
            except (TypeError, ValueError):
                return "Pick a bet."
            if not 1 <= coins <= MAX_COINS or denom not in DENOMS:
                return "Pick a bet."
            stake = coins * denom
            if not wallet.take(pid, stake, game=self.id):
                return f"You haven't got {money(stake)}. You have {money(wallet.balance(pid))}."
            d = deck()
            cards = [d.pop() for _ in range(5)]
            s["n"] += 1
            old = h or {}
            s["hands"][pid] = {"id": s["n"], "game": game, "coins": coins, "denom": denom, "stake": stake,
                               "cards": cards, "dealt": list(cards), "deck": d, "held": [False] * 5,
                               "phase": "dealt", "hand": RANKERS[game](cards), "won": 0, "at": time.time(),
                               "tally": old.get("tally") or {"hands": 0, "bet": 0, "back": 0, "best": None}}
            return None
        if action == "draw":
            if not h or h["phase"] != "dealt":
                return "Deal first."
            held = data.get("held")
            if not isinstance(held, list) or len(held) != 5:
                return "Pick the cards to hold."
            held = [bool(x) for x in held]
            for i in range(5):
                if not held[i]:
                    h["cards"][i] = h["deck"].pop()
            h["held"] = held
            h["deck"] = []
            game = h["game"]
            hand = RANKERS[game](h["cards"])
            won = payout(game, hand, h["coins"]) * h["denom"]
            h.update({"phase": "done", "hand": hand, "won": won, "at": time.time()})
            t = h["tally"]
            t["hands"] += 1
            t["bet"] += h["stake"]
            t["back"] += won
            if hand and (t["best"] is None or won > t["best"][2]):
                t["best"] = [game, LABEL[game][hand], won]
            if won:
                self.pay(room, s, pid, won, h["stake"], f"with a {LABEL[game][hand]}")
            name = self.name_of(room, pid)
            if hand and won >= h["stake"] * 25:
                self._log(s, f"{name} draws a {LABEL[game][hand]} for {money(won)}!", "win")
                s["best"] = ([{"name": name, "hand": LABEL[game][hand], "won": won, "at": time.time()}] + s["best"])[:6]
            if won > h["stake"]:
                s["recent"] = ([{"name": name, "hand": LABEL[game][hand], "won": won, "bet": h["stake"],
                                 "at": time.time()}] + s["recent"])[:8]
            return None
        return "Unknown move."

    def table_view(self, room, s, pid):
        h = s["hands"].get(pid)
        mine = None
        if h:
            mine = {k: h[k] for k in ("id", "game", "coins", "denom", "stake", "cards", "dealt", "held", "phase",
                                      "hand", "won", "tally")}
        others = [{"name": self.name_of(room, q), "hand": LABEL[o["game"]].get(o["hand"]) if o["phase"] == "done" else None,
                   "won": o["won"] if o["phase"] == "done" else 0, "game": o["game"]}
                  for q, o in s["hands"].items() if q != pid and self.here(room, q) and time.time() - o["at"] < 120]
        return {"hand": mine, "games": {g: {"name": d["name"], "pays": d["pays"]} for g, d in GAMES.items()},
                "denoms": DENOMS, "maxCoins": MAX_COINS, "royalMax": ROYAL_MAX, "recent": s["recent"],
                "best": s["best"], "others": others}
