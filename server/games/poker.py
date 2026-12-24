"""Ace Poker Night rules for live rooms: Texas hold'em played for points (no real money).

The server shuffles and deals, so hole cards only ever go to the player holding them (and to
everyone at a showdown). It runs the blinds, the four betting rounds, all-ins and side pots,
and ranks the hands. Busted players stay in the room and watch; the last one with points wins.

Cards are strings like "As" (ace of spades), "Td" (ten of diamonds).
"""
import itertools
import random
import time

from .base import SeatedGame

RANKS = "23456789TJQKA"
SUITS = "shdc"
RANK_NAMES = {r: n for r, n in zip(RANKS, ["2", "3", "4", "5", "6", "7", "8", "9", "10", "Jack", "Queen", "King", "Ace"])}
PLURAL = {r: n + "s" for r, n in RANK_NAMES.items()}
HAND_NAMES = ["High card", "Pair", "Two pair", "Three of a kind", "Straight", "Flush", "Full house",
              "Four of a kind", "Straight flush"]
NEXT_HAND_SECONDS = 8
STREETS = ["preflop", "flop", "turn", "river"]
REPLAYS_KEPT = 30          # finished hands kept per table for watchers to replay
PREFLOP_SIMS = 700         # random boards dealt for a pre-flop win chance (flop and later are exact)


# ---- Hand ranking ---------------------------------------------------------------------------
def rank5(cards):
    """Score five cards: a tuple that compares higher for better hands."""
    vals = sorted((RANKS.index(c[0]) for c in cards), reverse=True)
    flush = len({c[1] for c in cards}) == 1
    uniq = sorted(set(vals), reverse=True)
    straight_high = None
    if len(uniq) == 5:
        if uniq[0] - uniq[4] == 4:
            straight_high = uniq[0]
        elif uniq == [12, 3, 2, 1, 0]:                  # A-2-3-4-5, the wheel
            straight_high = 3
    counts = sorted(((vals.count(v), v) for v in uniq), reverse=True)
    if straight_high is not None and flush:
        return (8, straight_high)
    if counts[0][0] == 4:
        return (7, counts[0][1], counts[1][1])
    if counts[0][0] == 3 and counts[1][0] == 2:
        return (6, counts[0][1], counts[1][1])
    if flush:
        return (5, *vals)
    if straight_high is not None:
        return (4, straight_high)
    if counts[0][0] == 3:
        return (3, counts[0][1], *[v for c, v in counts[1:]])
    if counts[0][0] == 2 and counts[1][0] == 2:
        return (2, counts[0][1], counts[1][1], counts[2][1])
    if counts[0][0] == 2:
        return (1, counts[0][1], *[v for c, v in counts[1:]])
    return (0, *vals)


def best_hand(cards):
    """Best five of up to seven cards -> (score, the five cards)."""
    return max(((rank5(combo), list(combo)) for combo in itertools.combinations(cards, 5)), key=lambda x: x[0])


def _straight(vals):
    """Highest straight in a set of rank indexes (A-2-3-4-5 counts, with 5 high), or None."""
    for hi in range(12, 3, -1):
        if all(v in vals for v in range(hi - 4, hi + 1)):
            return hi
    if {12, 0, 1, 2, 3} <= vals:
        return 3
    return None


def rank7(cards):
    """The same score as best_hand(cards)[0], worked out directly (about six times faster), for
    win chances, where hands get scored many thousands of times."""
    vals = [RANKS.index(c[0]) for c in cards]
    by_suit = {}
    for c, v in zip(cards, vals):
        by_suit.setdefault(c[1], []).append(v)
    flush = next((sorted(vs, reverse=True) for vs in by_suit.values() if len(vs) >= 5), None)
    if flush:
        sf = _straight(set(flush))
        if sf is not None:
            return (8, sf)
    cnt = {}
    for v in vals:
        cnt[v] = cnt.get(v, 0) + 1
    quads = [v for v, c in cnt.items() if c == 4]
    if quads:
        return (7, quads[0], max(v for v in cnt if v != quads[0]))
    trips = sorted((v for v, c in cnt.items() if c == 3), reverse=True)
    pairs = sorted((v for v, c in cnt.items() if c == 2), reverse=True)
    if trips and (len(trips) > 1 or pairs):
        return (6, trips[0], max(trips[1:] + pairs))
    if flush:
        return (5, *flush[:5])
    st = _straight(set(vals))
    if st is not None:
        return (4, st)
    single = sorted((v for v, c in cnt.items() if c == 1), reverse=True)
    if trips:
        return (3, trips[0], *single[:2])
    if len(pairs) >= 2:
        return (2, pairs[0], pairs[1], max(pairs[2:] + single))
    if pairs:
        return (1, pairs[0], *single[:3])
    return (0, *single[:5])


def win_chances(hands, board, sims=PREFLOP_SIMS):
    """Each player's chance of winning (ties count as a share) when everyone's cards are known:
    {seat: 0..1}. Every possible turn and river is dealt out from the flop on; before the flop it
    deals `sims` random boards."""
    seats = list(hands)
    if len(seats) == 1:
        return {seats[0]: 1.0}
    known = set(board).union(*map(set, hands.values()))
    rest = [r + u for r in RANKS for u in SUITS if r + u not in known]
    need = 5 - len(board)
    boards = (itertools.combinations(rest, need) if need <= 2
              else (random.sample(rest, need) for _ in range(sims)))
    won = dict.fromkeys(seats, 0.0)
    total = 0
    for extra in boards:
        full = board + list(extra)
        scores = {i: rank7(hands[i] + full) for i in seats}
        top = max(scores.values())
        best = [i for i in seats if scores[i] == top]
        for i in best:
            won[i] += 1 / len(best)
        total += 1
    return {i: won[i] / total for i in seats}


def describe(score):
    kind = score[0]
    r = lambda i: RANK_NAMES[RANKS[score[i]]]
    p = lambda i: PLURAL[RANKS[score[i]]]
    if kind == 8:
        return "Royal flush" if score[1] == 12 else f"Straight flush, {r(1)} high"
    if kind == 7:
        return f"Four {p(1)}"
    if kind == 6:
        return f"Full house, {p(1)} full of {p(2)}"
    if kind == 5:
        return f"Flush, {r(1)} high"
    if kind == 4:
        return f"Straight, {r(1)} high"
    if kind == 3:
        return f"Three {p(1)}"
    if kind == 2:
        return f"Two pair, {p(1)} and {p(2)}"
    if kind == 1:
        return f"Pair of {p(1)}"
    return f"{r(1)} high"


class Poker(SeatedGame):
    id = "poker"
    name = "Ace Poker Night"
    min_players = 2
    max_players = 9
    bots = True
    stand_in = True       # the house plays an away player's turn ("away" option, base.py)
    lobby_text = "Take a seat (2 to 9 players), then the leader deals the first hand. Points only, no real money."
    options = {
        "stack": [("1000", "1,000 points each"), ("500", "500 points each"), ("2000", "2,000 points each"),
                  ("5000", "5,000 points each")],
        "blinds": [("10", "Blinds 5 / 10"), ("20", "Blinds 10 / 20"), ("50", "Blinds 25 / 50"), ("100", "Blinds 50 / 100")],
        "rise": [("10", "Blinds double every 10 hands"), ("5", "Blinds double every 5 hands"),
                 ("0", "Blinds never go up")],
    }

    # ---- Table set-up ----------------------------------------------------------------------
    def begin(self, room, s):
        n = len(s["seats"])
        stack = int(s["options"]["stack"])
        s.update({
            "chips": [stack] * n, "out": [False] * n, "dealer": random.randrange(n), "hand": 0,
            "big": int(s["options"]["blinds"]), "phase": "between", "next_at": 0, "hands": [None] * n,
            "board": [], "deck": [], "bet": [0] * n, "put": [0] * n, "folded": [False] * n,
            "allin": [False] * n, "acted": [False] * n, "turn": None, "to_call": 0, "min_raise": 0,
            "street": None, "results": None, "shown": [False] * n, "last_action": [None] * n,
            "pots": [], "replays": [], "rec": None,
            "pstats": [{"won": 0, "biggest": 0, "showdowns": 0, "ko": 0, "peak": stack, "allins": 0} for _ in range(n)],
        })
        s["dealer"] = (s["dealer"] - 1) % n          # _deal moves the button on before each hand
        self._log(s, f"The game is on. Everyone starts with {stack:,} points.", "go")
        self._deal(room, s)
        return None

    def _alive(self, s):
        return [i for i in range(len(s["seats"])) if not s["out"][i]]

    def _next_alive(self, s, i):
        n = len(s["seats"])
        for k in range(1, n + 1):
            j = (i + k) % n
            if not s["out"][j]:
                return j
        return i

    def _deal(self, room, s):
        n = len(s["seats"])
        s["hand"] += 1
        rise = int(s["options"]["rise"])
        if rise and s["hand"] > 1 and (s["hand"] - 1) % rise == 0:
            s["big"] *= 2
            self._log(s, f"Blinds go up to {s['big'] // 2:,} / {s['big']:,}.", "go")
        deck = [r + u for r in RANKS for u in SUITS]
        random.shuffle(deck)
        s["deck"] = deck
        s["board"] = []
        s["hands"] = [None] * n
        s["bet"] = [0] * n
        s["put"] = [0] * n
        s["folded"] = [s["out"][i] for i in range(n)]
        s["allin"] = [False] * n
        s["acted"] = [False] * n
        s["shown"] = [False] * n
        s["last_action"] = [None] * n
        s["results"] = None
        s["pots"] = []
        s["dealer"] = self._next_alive(s, s["dealer"])
        alive = self._alive(s)
        for i in alive:
            s["hands"][i] = [deck.pop(), deck.pop()]
        if len(alive) == 2:                         # heads-up: the button posts the small blind
            sb, bb = s["dealer"], self._next_alive(s, s["dealer"])
        else:
            sb = self._next_alive(s, s["dealer"])
            bb = self._next_alive(s, sb)
        self._post(s, sb, s["big"] // 2)
        self._post(s, bb, s["big"])
        s["last_action"][sb] = f"Small blind {s['bet'][sb]:,}"
        s["last_action"][bb] = f"Big blind {s['bet'][bb]:,}"
        # Everyone still has to put in the full big blind, even when the big blind was short and all in
        # (unless nobody is left to bet against: then the short blind is all there is to match).
        s["to_call"] = max(max(s["bet"]), s["big"])
        if self._nobody_to_bet_against(s):
            s["to_call"] = max(s["bet"])
        s["min_raise"] = s["big"]
        s["no_reraise"] = []
        s["street"] = "preflop"
        s["phase"] = "betting"
        s["sb"], s["bb"] = sb, bb
        # The replay of this hand, for watchers only (spectator_ask): never part of a player's view.
        s["rec"] = {"no": s["hand"], "names": [self.seat_name(room, s, i) for i in range(n)],
                    "dealer": s["dealer"], "sb": sb, "bb": bb, "big": s["big"],
                    "start": [s["chips"][i] + s["put"][i] for i in range(n)],
                    "hole": {str(i): list(s["hands"][i]) for i in alive},
                    "blinds": {str(sb): s["put"][sb], str(bb): s["put"][bb]},
                    "steps": [], "results": None}
        self._log(s, f"Hand {s['hand']}: {self.seat_name(room, s, s['dealer'])} has the button. "
                     f"Blinds {s['big'] // 2:,} / {s['big']:,}.")
        s["turn"] = None
        self._set_turn(room, s, self._next_alive(s, bb))

    def _post(self, s, i, amount):
        amount = min(amount, s["chips"][i])
        s["chips"][i] -= amount
        s["bet"][i] += amount
        s["put"][i] += amount
        if s["chips"][i] == 0:
            s["allin"][i] = True
            if s.get("pstats") and s.get("street"):
                s["pstats"][i]["allins"] += 1

    # ---- Betting flow ----------------------------------------------------------------------
    def _can_act(self, s, i):
        return not s["folded"][i] and not s["allin"][i] and not s["out"][i]

    def _nobody_to_bet_against(self, s):
        """At most one player can still bet and they've already matched everyone else (who are all in)."""
        n = len(s["seats"])
        can = [i for i in range(n) if self._can_act(s, i)]
        others = [s["bet"][j] for j in range(n) if not s["folded"][j] and j not in can]
        return len(can) <= 1 and all(s["bet"][i] >= max(others, default=0) for i in can)

    def _set_turn(self, room, s, start):
        """Give the turn to the first player from `start` who still needs to act, or move on."""
        live = [i for i in range(len(s["seats"])) if not s["folded"][i]]
        if len(live) == 1:
            self._award_uncontested(room, s, live[0])
            return
        if self._nobody_to_bet_against(s):                  # everyone else is all in: deal it out
            self._next_street(room, s)
            return
        n = len(s["seats"])
        for k in range(n):
            i = (start + k) % n
            if self._can_act(s, i) and (not s["acted"][i] or s["bet"][i] < s["to_call"]):
                s["turn"] = i
                return
        self._next_street(room, s)

    def _next_street(self, room, s):
        n = len(s["seats"])
        for i in range(n):
            s["bet"][i] = 0
            s["acted"][i] = False
        s["to_call"] = 0
        s["min_raise"] = s["big"]
        s["no_reraise"] = []
        s["turn"] = None
        idx = STREETS.index(s["street"])
        if idx == 3:
            self._showdown(room, s)
            return
        s["street"] = STREETS[idx + 1]
        s["deck"].pop()                                       # burn a card
        new = [s["deck"].pop() for _ in range(3 if s["street"] == "flop" else 1)]
        s["board"].extend(new)
        self._rec(s, {"t": "street", "street": s["street"], "cards": new})
        self._log(s, f"{s['street'].capitalize()}: {' '.join(pretty(c) for c in s['board'])}")
        can = [i for i in range(n) if self._can_act(s, i)]
        if len(can) <= 1:                                     # everyone's all-in: deal it out
            self._next_street(room, s)
            return
        self._set_turn(room, s, self._next_alive(s, s["dealer"]))

    def _pots(self, s, live=False):
        """Split everything put in this hand into a main pot and side pots. With live=True
        (mid-hand, for the display) only all-in players make a new side pot."""
        n = len(s["seats"])
        levels = sorted({s["put"][i] for i in range(n) if s["put"][i] > 0 and not s["folded"][i]
                         and (not live or s["allin"][i])})
        if live:
            top = max(s["put"])
            if not levels or levels[-1] < top:
                levels.append(top)
        pots, prev = [], 0
        for lvl in levels:
            amount = sum(max(0, min(s["put"][i], lvl) - prev) for i in range(n))
            eligible = [i for i in range(n) if not s["folded"][i] and s["put"][i] >= lvl]
            if amount:
                pots.append({"amount": amount, "eligible": eligible})
            prev = lvl
        # Points folded players put in above the top live level go to the last pot.
        extra = sum(max(0, s["put"][i] - prev) for i in range(n))
        if extra and pots:
            pots[-1]["amount"] += extra
        return pots

    def _award_uncontested(self, room, s, winner):
        total = sum(s["put"])
        s["chips"][winner] += total
        s["results"] = {"pots": [{"amount": total, "winners": [winner], "hand": None}], "showdown": False}
        self._note_win(s, [winner], total, False)
        self._log(s, f"{self.seat_name(room, s, winner)} wins {total:,} points (everyone else folded).", "win")
        self._end_hand(room, s)

    def _showdown(self, room, s):
        n = len(s["seats"])
        live = [i for i in range(n) if not s["folded"][i]]
        scores = {i: best_hand(s["hands"][i] + s["board"]) for i in live}
        for i in live:
            s["shown"][i] = True
        results = []
        for pot in self._pots(s):
            if len(pot["eligible"]) == 1:                 # nobody called this much: it goes back
                i = pot["eligible"][0]
                s["chips"][i] += pot["amount"]
                self._log(s, f"{self.seat_name(room, s, i)} gets back {pot['amount']:,} nobody called.")
                continue
            best = max(scores[i][0] for i in pot["eligible"])
            winners = [i for i in pot["eligible"] if scores[i][0] == best]
            share, odd = divmod(pot["amount"], len(winners))
            # Odd points go to the first winner left of the button.
            order = sorted(winners, key=lambda i: (i - s["dealer"] - 1) % n)
            for k, i in enumerate(order):
                s["chips"][i] += share + (1 if k < odd else 0)
            results.append({"amount": pot["amount"], "winners": winners, "hand": describe(best)})
        for w in {w for r in results for w in r["winners"]}:
            self._note_win(s, [w], sum(r["amount"] // len(r["winners"]) for r in results if w in r["winners"]), True)
        s["results"] = {"pots": results, "showdown": True,
                        "hands": {str(i): describe(scores[i][0]) for i in live},
                        "best": {str(i): scores[i][1] for i in live}}
        for k, r in enumerate(results):
            label = "the pot" if len(results) == 1 else ("the main pot" if k == 0 else f"side pot {k}")
            names = " and ".join(self.seat_name(room, s, i) for i in r["winners"])
            verb = "split" if len(r["winners"]) > 1 else "wins"
            self._log(s, f"{names} {verb} {label} ({r['amount']:,}) with {r['hand']}.", "win")
        self._end_hand(room, s)

    def _note_win(self, s, winners, amount, showdown):
        st = s.get("pstats")
        if not st:
            return
        for w in winners:
            st[w]["won"] += 1
            st[w]["biggest"] = max(st[w]["biggest"], amount)
            st[w]["showdowns"] += bool(showdown)

    def _end_hand(self, room, s):
        self._keep_replay(s)
        s["turn"] = None
        s["phase"] = "between"
        s["pots"] = []
        st = s.get("pstats")
        main = (s["results"] or {}).get("pots") or []
        for i in self._alive(s):
            if st:
                st[i]["peak"] = max(st[i]["peak"], s["chips"][i])
            if s["chips"][i] == 0:
                s["out"][i] = True
                by = [w for w in (main[0]["winners"] if main else []) if w != i]
                if st:
                    for w in by:
                        st[w]["ko"] += 1
                who = " and ".join(self.seat_name(room, s, w) for w in by)
                self._log(s, f"{self.seat_name(room, s, i)} is out of points" + (f", knocked out by {who}." if who else "."), "bad")
        alive = self._alive(s)
        if len(alive) == 1:
            s["next_at"] = 0
            self.finish(s, alive[0], f"{self.seat_name(room, s, alive[0])} wins the game with all {s['chips'][alive[0]]:,} points!")
            return
        s["next_at"] = time.time() + NEXT_HAND_SECONDS

    def tick(self, room, now):
        s = room.state
        if self.in_game(s) and s.get("phase") == "between" and s.get("next_at") and now >= s["next_at"]:
            self._deal(room, s)
            return True
        return super().tick(room, now)          # bots' turns

    # ---- Bots --------------------------------------------------------------------------------
    # Bots play by equity: they deal the rest of the hand out a few hundred times against the
    # players still in, and compare their chance of winning with the price of calling (pot odds).
    # Each bot has a style picked from its id (tight, loose or aggressive), and they bluff a little.
    STYLES = {
        "tight": {"call": 0.06, "value": 0.68, "bluff": 0.04, "size": 0.6},
        "loose": {"call": -0.04, "value": 0.72, "bluff": 0.08, "size": 0.55},
        "aggro": {"call": 0.0, "value": 0.6, "bluff": 0.14, "size": 0.8},
    }

    def _style(self, s, i):
        pid = s["seats"][i]
        return self.STYLES[("tight", "loose", "aggro")[sum(map(ord, pid)) % 3]]

    def _equity(self, hole, board, opponents, sims=220):
        """Chance these hole cards win (ties count half) against `opponents` random hands."""
        if opponents <= 0:
            return 1.0
        known = set(hole) | set(board)
        rest = [r + u for r in RANKS for u in SUITS if r + u not in known]
        need = 5 - len(board)
        win = 0.0
        for _ in range(sims):
            draw = random.sample(rest, need + 2 * opponents)
            full = board + draw[:need]
            mine = rank7(hole + full)
            best_opp = max(rank7(draw[need + 2 * k: need + 2 * k + 2] + full) for k in range(opponents))
            if mine > best_opp:
                win += 1
            elif mine == best_opp:
                win += 0.5
        return win / sims

    def stand_in_move(self, room, s, i):
        """Someone's away: check if that's free, otherwise fold (never bet their points for them)."""
        owe = max(0, s["to_call"] - s["bet"][i])
        return self.play(room, s, i, "check" if owe == 0 else "fold", {})

    def bot_move(self, room, s, i):
        owe = max(0, s["to_call"] - s["bet"][i])
        stack = s["chips"][i]
        pot = sum(s["put"])
        big = s["big"]
        style = self._style(s, i)
        opps = sum(1 for j in range(len(s["seats"])) if j != i and not s["folded"][j])
        eq = self._equity(s["hands"][i], s["board"], opps, sims=max(70, 440 // (opps + 1))) + random.uniform(-0.03, 0.03)
        # What a fair share would be against this many players: 1 / (players in the hand).
        fair = 1 / (opps + 1)
        blocked = bool(s.get("no_reraise")) and i in s["no_reraise"] and s["acted"][i]
        can_raise = stack > owe and not blocked
        r = random.random()

        def raise_by(frac):
            target = s["to_call"] + max(s["min_raise"], int(max(pot, big * 2) * frac))
            step = max(1, big // 2)
            target = -(-target // step) * step
            if target >= s["bet"][i] + stack:
                return self.play(room, s, i, "allin", {})
            return self.play(room, s, i, "raise", {"to": target})

        def passive():
            return self.play(room, s, i, "check" if owe == 0 else "call", {})

        # Strong: raise for value (mostly), sometimes slow-play.
        if eq >= max(style["value"], fair * 1.9) and can_raise and r < 0.8:
            return raise_by(style["size"] + (0.3 if eq > 0.85 else 0))
        price = owe / (pot + owe) if owe else 0
        if owe == 0:
            if can_raise and eq >= max(0.5, fair * 1.4) and r < 0.55:
                return raise_by(style["size"] * 0.75)
            if can_raise and s["street"] != "preflop" and r < style["bluff"]:
                return raise_by(0.5)                          # a bluff
            return passive()
        # Facing a bet: call when the chance of winning beats the price (with a style margin).
        # Huge bets relative to the stack want a bit more.
        margin = style["call"] + (0.08 if owe > stack * 0.5 else 0)
        if eq >= price + margin:
            if can_raise and eq >= max(0.55, fair * 1.6) and r < 0.35:
                return raise_by(style["size"])
            return passive()
        if s["street"] == "preflop" and owe <= big // 2 and eq > 0.25:
            return passive()                                  # complete the small blind with anything playable
        return self.play(room, s, i, "fold", {})

    # ---- Actions ---------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        if action == "show":
            # After a hand that nobody had to show, a player may show their cards anyway.
            if s["phase"] != "between" or s["hands"][seat] is None:
                return "You can show your cards once the hand is over."
            s["shown"][seat] = True
            self._log(s, f"{self.seat_name(room, s, seat)} shows {' '.join(pretty(c) for c in s['hands'][seat])}.")
            return None
        if action == "next_hand":
            if not room.is_host(s["seats"][seat]):
                return "Only the leader can deal the next hand early."
            if s["phase"] != "between":
                return "The hand isn't over yet."
            self._deal(room, s)
            return None
        if action not in ("fold", "check", "call", "raise", "allin"):
            return "Unknown action."
        if s["phase"] != "betting":
            return "Wait for the next hand."
        if seat != s["turn"]:
            return f"It's {self.seat_name(room, s, s['turn'])}'s turn."
        return self._act(room, s, seat, action, data)

    def _act(self, room, s, i, action, data):
        name = self.seat_name(room, s, i)
        owe = s["to_call"] - s["bet"][i]
        stack = s["chips"][i]
        if action == "fold":
            s["folded"][i] = True
            s["last_action"][i] = "Fold"
            self._log(s, f"{name} folds.")
        elif action == "check":
            if owe > 0:
                return f"You can't check: it's {owe:,} to call."
            s["last_action"][i] = "Check"
            self._log(s, f"{name} checks.")
        elif action == "call":
            if owe <= 0:
                return "There's nothing to call. Check instead."
            pay = min(owe, stack)
            self._post(s, i, pay)
            s["last_action"][i] = f"Call {pay:,}" + (" (all in)" if s["allin"][i] else "")
            self._log(s, f"{name} calls {pay:,}" + (" and is all in." if s["allin"][i] else "."))
        else:
            # raise / bet to a total for this street, or all-in
            if action == "allin":
                target = s["bet"][i] + stack
            else:
                try:
                    target = int(data.get("to"))
                except (TypeError, ValueError):
                    return "Enter how much to raise to."
            if target > s["bet"][i] + stack:
                return f"You only have {stack:,} points left."
            if target <= s["to_call"]:
                if action == "allin":
                    return self._act(room, s, i, "call", data) if owe > 0 else "Check instead."
                return f"A raise has to go above {s['to_call']:,}."
            raise_by = target - s["to_call"]
            full = raise_by >= s["min_raise"]
            if not full and target < s["bet"][i] + stack:
                return f"The smallest raise is to {s['to_call'] + s['min_raise']:,}."
            if s.get("no_reraise") and i in s["no_reraise"] and s["acted"][i]:
                return "You can only call or fold: the last raise was a short all-in."
            self._post(s, i, target - s["bet"][i])
            word = "bets" if s["to_call"] == 0 else "raises to"
            s["last_action"][i] = ("Bet " if s["to_call"] == 0 else "Raise to ") + f"{target:,}" + (" (all in)" if s["allin"][i] else "")
            self._log(s, f"{name} {word} {target:,}" + (" (all in)." if s["allin"][i] else "."), "go")
            if full:
                s["min_raise"] = raise_by
                s["no_reraise"] = []
                for j in range(len(s["seats"])):
                    if j != i:
                        s["acted"][j] = False
            else:
                # A short all-in: players who already acted may call or fold, but not raise again.
                s["no_reraise"] = [j for j in range(len(s["seats"])) if s["acted"][j] and j != i]
            s["to_call"] = target
        s["acted"][i] = True
        self._rec(s, {"t": "act", "seat": i, "text": s["last_action"][i], "fold": action == "fold",
                      "put": s["put"][i]})
        self._set_turn(room, s, (i + 1) % len(s["seats"]))
        return None

    # ---- Hand replays (watchers only) ----------------------------------------------------
    def _rec(self, s, step):
        rec = s.get("rec")
        if rec is not None:
            step["pot"] = sum(s["put"])
            rec["steps"].append(step)

    def _keep_replay(self, s):
        rec = s.pop("rec", None)
        if rec is None:
            return
        rec["board"] = list(s["board"])
        rec["results"] = s["results"]
        rec["end"] = list(s["chips"])
        rec["pot"] = sum(s["put"])
        s.setdefault("replays", []).append(rec)
        del s["replays"][:-REPLAYS_KEPT]

    def _frames(self, rec):
        """The hand as a list of moments (the deal, each move, each new card), each with the board
        so far, who's still in, the pot and everyone's chance of winning from there."""
        hole = {int(k): v for k, v in rec["hole"].items()}
        live, board = set(hole), []
        cache = {}

        def moment(step):
            key = (tuple(sorted(live)), len(board))
            if key not in cache:
                cache[key] = win_chances({i: hole[i] for i in key[0]}, list(board))
            eq = cache[key]
            return {"step": step, "board": list(board), "live": sorted(live),
                    "eq": {str(i): round(eq[i] * 100, 1) for i in eq}}

        frames = [dict(moment(None), pot=sum(rec["blinds"].values()))]
        for st in rec["steps"]:
            if st["t"] == "act" and st.get("fold"):
                live.discard(st["seat"])
            elif st["t"] == "street":
                board.extend(st["cards"])
            frames.append(dict(moment(st), pot=st["pot"]))
        return frames

    def spectator_view(self, room, view):
        """Watchers get the list of finished hands at this table (players never do)."""
        out = []
        for rec in reversed(room.state.get("replays") or []):
            res = rec.get("results") or {}
            pots = res.get("pots") or []
            winners = sorted({w for p in pots for w in p["winners"]})
            out.append({"no": rec["no"], "pot": rec.get("pot", 0), "showdown": bool(res.get("showdown")),
                        "winners": [rec["names"][w] for w in winners],
                        "hand": pots[0]["hand"] if pots and pots[0].get("hand") else None,
                        "players": len(rec["hole"])})
        view["replays"] = out
        return view

    def spectator_ask(self, room, pid, data):
        """A watcher opens one finished hand: every hole card, every move, and everyone's chance of
        winning at each moment. Win chances are worked out the first time and kept."""
        if data.get("what") != "replay":
            return "Unknown question."
        try:
            no = int(data.get("hand"))
        except (TypeError, ValueError):
            return "Pick a hand to replay."
        rec = next((r for r in room.state.get("replays") or [] if r["no"] == no), None)
        if rec is None:
            return "That hand isn't kept any more."
        if "frames" not in rec:
            rec["frames"] = self._frames(rec)
        return {"replay": {k: rec[k] for k in ("no", "names", "dealer", "sb", "bb", "big", "start", "end", "hole",
                                               "board", "results", "pot", "blinds", "frames")}}

    def skip(self, room, s):
        if s["phase"] == "between":
            self._deal(room, s)
            return None
        i = s["turn"]
        if i is None:
            return "Nobody's turn to skip."
        owe = s["to_call"] - s["bet"][i]
        return self._act(room, s, i, "check" if owe <= 0 else "fold", {})

    def skip_label(self, room, s):
        if s.get("phase") == "between":
            return "the wait for the next hand"
        return f"{self.seat_name(room, s, s.get('turn'))}'s turn (check or fold)"

    # ---- View ------------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        if not s["started"]:
            return {}
        n = len(s["seats"])
        live_pots = self._pots(s, live=True) if s["phase"] == "betting" else []
        players = []
        for i in range(n):
            visible = s["hands"][i] is not None and (i == seat or s["shown"][i])
            players.append({
                "chips": s["chips"][i], "bet": s["bet"][i], "put": s["put"][i], "folded": s["folded"][i],
                "allin": s["allin"][i], "out": s["out"][i], "action": s["last_action"][i],
                "cards": s["hands"][i] if visible else (None if s["hands"][i] is None or s["folded"][i] else ["??", "??"]),
            })
        me = {}
        if seat is not None and s["phase"] == "betting" and seat == s["turn"]:
            owe = s["to_call"] - s["bet"][seat]
            stack = s["chips"][seat]
            max_to = s["bet"][seat] + stack
            min_to = min(s["to_call"] + s["min_raise"], max_to)
            blocked = bool(s.get("no_reraise")) and seat in s["no_reraise"] and s["acted"][seat]
            me = {"owe": max(0, owe), "callAmount": min(max(0, owe), stack), "minTo": min_to, "maxTo": max_to,
                  "canRaise": max_to > s["to_call"] and not blocked, "canCheck": owe <= 0}
        return {
            "table": players, "board": s["board"], "dealer": s["dealer"], "turn": s["turn"],
            "sb": s.get("sb"), "bb": s.get("bb"), "street": s["street"], "phase": s["phase"],
            "pot": sum(s["put"]), "pots": [p["amount"] for p in live_pots], "toCall": s["to_call"],
            "big": s["big"], "handNo": s["hand"], "results": s["results"], "me": me,
            "pstats": s.get("pstats") if s["over"] else None,
            "nextIn": max(0, round(s["next_at"] - time.time(), 1)) if s["phase"] == "between" and s["next_at"] else None,
        }


def pretty(card):
    return card[0].replace("T", "10") + {"s": "♠", "h": "♥", "d": "♦", "c": "♣"}[card[1]]
