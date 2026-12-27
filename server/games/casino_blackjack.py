"""ACE Casino blackjack: five seats against the dealer, six-deck shoe.

Dealer stands on all 17s, blackjack pays 3 to 2, double on any first two cards (after a split too), split pairs
up to four hands (split aces get one card each and can't be split again), late surrender (give up half the bet on
your first two cards, once the dealer has checked for blackjack). The dealer checks for blackjack when showing an
ace or a ten; with an ace showing everyone is offered insurance first (half the bet, pays 2 to 1; on a blackjack
it's "even money", which comes to the same thing).

Round: sit down and put a bet in the circle -> a countdown starts (everyone pressing Deal starts it sooner) ->
[insurance, INSURE_SECONDS, when the dealer shows an ace] -> each hand plays in turn (TURN_SECONDS each; someone
who left stands) -> the dealer draws -> payouts -> next round.

Phases (s["phase"]): "open" (nobody has bet) -> "bets" (countdown in s["ends"]) -> ["insure"] -> "play" -> "dealer"
-> "done" (results up for DONE_SECONDS) -> "bets" again if anyone left a bet out, else "open".

State (casino_base.py adds table, label, log, v):
    seats, bets, last, ready    per seat (SEATS of them): who sits there, chips in the circle now, their last bet
                                (for Rebet); ready = player ids who pressed Deal
    hands       per seat, a list of hands (more than one after a split): {"cards", "bet", "done", "doubled", "split",
                "result": None|bust|blackjack|surrender|win|push|lose, "paid", "aces" (a split ace: one card only)}
    dealer, hole                the dealer's cards; hole = the second card is still face down
    turn                        (seat, hand index) whose go it is, or None
    ins                         per seat during an ace up: {"amount", "decided", "result"} or None
    shoe, round

Page -> server: sit, leave, bet ({amount}), rebet, clear, deal, insure / noinsure, hit, stand, double, split,
surrender. Money goes through wallet.py at once (take on bet, pay/refund later). The view hides the dealer's hole
card (sent as "??") until the dealer plays or shows a blackjack.
"""
import time

import wallet

from .casino_base import CasinoTable, amount_of, money, shoe

SEATS = 5
BET_SECONDS = 15
TURN_SECONDS = 25
SEAT_HOLD_SECONDS = 90    # someone who left an idle table keeps their seat this long (a reload, a dropped phone)
AWAY_SECONDS = 3           # a hand whose player has gone stands after this long
DEALER_STEP = 0.9         # seconds between the dealer's cards, so they come one at a time
DEALER_STANDS = 17        # the dealer draws below this (and stands on soft 17 too)
DECKS = 6
FRESH_SHOE = 75           # fewer cards than this left before a round: a fresh shoe goes in
EMPTY_SHOE = 20           # ...and mid-round, so a round never runs out of cards
DONE_SECONDS = 6
INSURE_SECONDS = 10
MAX_HANDS = 4              # splitting a pair again and again stops at four hands
PLAYING = ("insure", "play", "dealer")     # a hand is out on the table


def value(cards):
    """(total, soft) for a hand."""
    total, aces = 0, 0
    for c in cards:
        r = c[0]
        if r == "A":
            total, aces = total + 11, aces + 1
        elif r in "TJQK":
            total += 10
        else:
            total += int(r)
    while total > 21 and aces:
        total, aces = total - 10, aces - 1
    return total, aces > 0


def is_bj(cards):
    """A natural: 21 with the first two cards."""
    return len(cards) == 2 and value(cards)[0] == 21


def ten(c):
    """A ten-value card (cards are strings like "TH", "KS", "9D")."""
    return c[0] in "TJQK"


class Blackjack(CasinoTable):
    id = "blackjack"
    name = "Blackjack"
    tables = {"casino-blackjack-1": "Blackjack", "casino-blackjack-2": "Blackjack (second table)"}

    def setup(self, s):
        """A fresh empty table (see the top of the file for each key)."""
        s.update({"phase": "open", "ends": 0, "seats": [None] * SEATS, "bets": [0] * SEATS, "ready": [],
                  "hands": [[] for _ in range(SEATS)], "dealer": [], "hole": True, "turn": None,
                  "shoe": shoe(DECKS), "last": [0] * SEATS, "round": 0, "ins": [None] * SEATS})

    def _seat(self, s, pid):
        """This player's seat number, or None."""
        return s["seats"].index(pid) if pid in s["seats"] else None

    # ---- Moves -------------------------------------------------------------------------------
    def act(self, room, s, pid, action, data):
        """One move from a player (see the top of the file). Returns an error to show them, or None."""
        seat = self._seat(s, pid)
        if action == "sit":
            try:
                want = int(data.get("seat"))
            except (TypeError, ValueError):
                return "Pick a seat."
            if not 0 <= want < SEATS:
                return "Pick a seat."
            if seat is not None:
                if s["phase"] in PLAYING and s["hands"][seat]:
                    return "Finish this hand first."
                if s["bets"][seat]:
                    return "Take your bet back before you move."
            holder = s["seats"][want]
            if holder and holder != pid:
                if self.here(room, holder) or s["bets"][want] or s["hands"][want]:
                    return "Someone's sitting there."
                s["seats"][want] = None                      # they left: the seat's free
            last = 0
            if seat is not None:
                s["seats"][seat] = None
                last, s["last"][seat] = s["last"][seat], 0
            s["seats"][want] = pid
            s["last"][want] = last           # Rebet is your own last bet, not the last one made from this seat
            return None
        if action == "leave":
            if seat is None:
                return None
            if s["hands"][seat] and s["phase"] in PLAYING:
                return "Finish this hand first."
            wallet.refund(pid, s["bets"][seat], game=self.id)
            s["bets"][seat] = 0
            s["seats"][seat] = None
            s["last"][seat] = 0
            self._check_open(s)
            return None
        if seat is None:
            return "Take a seat first."
        if action in ("bet", "rebet", "clear", "deal"):
            if s["phase"] not in ("open", "bets", "done"):
                return "Wait for this hand to finish."
            if action == "clear":
                wallet.refund(pid, s["bets"][seat], game=self.id)
                s["bets"][seat] = 0
                self._check_open(s)
                return None
            if action == "deal":
                if not s["bets"][seat]:
                    return "Put a bet in your circle first."
                if pid not in s["ready"]:
                    s["ready"].append(pid)
                if s["phase"] == "bets" and self._all_ready(room, s):
                    self._deal(room, s)
                return None
            amount = s["last"][seat] if action == "rebet" else amount_of(data)
            if not amount:
                return "You didn't bet last hand." if action == "rebet" else "Pick a chip first."
            if not wallet.take(pid, amount, game=self.id):
                return f"You haven't got {money(amount)}. You have {money(wallet.balance(pid))}."
            s["bets"][seat] += amount
            if pid in s["ready"]:
                s["ready"].remove(pid)
            if s["phase"] == "open":
                s["phase"], s["ends"] = "bets", time.time() + BET_SECONDS
            return None
        if action in ("insure", "noinsure"):
            return self._insure(room, s, seat, action == "insure")
        if action in ("hit", "stand", "double", "split", "surrender"):
            if s["phase"] != "play" or not s["turn"] or s["turn"][0] != seat:
                return "It's not your turn."
            return self._play(room, s, seat, action)
        return "Unknown move."

    def _all_ready(self, room, s):
        """Everyone with a bet out has pressed Deal (people who've gone don't hold it up)."""
        betting = [s["seats"][i] for i in range(SEATS) if s["bets"][i] and s["seats"][i]]
        return bool(betting) and all(q in s["ready"] or not self.here(room, q) for q in betting)

    def _check_open(self, s):
        """Last bet taken back: stop the countdown."""
        if s["phase"] == "bets" and not any(s["bets"]):
            s["phase"], s["ends"] = "open", 0

    def _clear_round(self, s):
        """Sweep the cards off the table, ready for the next round."""
        s["hands"] = [[] for _ in range(SEATS)]
        s["ins"] = [None] * SEATS
        s["dealer"] = []
        s["turn"] = None
        s["phase"], s["ends"] = "open", 0

    # ---- The deal ----------------------------------------------------------------------------
    def _draw(self, s):
        """The next card from the shoe."""
        if len(s["shoe"]) < EMPTY_SHOE:
            s["shoe"] = shoe(DECKS)
        return s["shoe"].pop()

    def _deal(self, room, s):
        """Bets in: turn each bet into a hand, deal two cards each (and two to the dealer), then insurance or play."""
        if len(s["shoe"]) < FRESH_SHOE:
            s["shoe"] = shoe(DECKS)
            self._log(s, "A fresh shoe goes in.")
        s["round"] += 1
        s["ready"] = []
        s["hands"] = [[] for _ in range(SEATS)]
        for i in range(SEATS):
            if s["bets"][i] and s["seats"][i]:
                s["hands"][i] = [self._hand(s["bets"][i])]
                s["last"][i] = s["bets"][i]
            elif s["bets"][i]:                               # nobody in the seat any more
                s["bets"][i] = 0
        s["bets"] = [0] * SEATS
        s["dealer"] = []
        s["hole"] = True
        s["ins"] = [None] * SEATS
        for _ in range(2):                                   # one card each round the table, twice, like a real deal
            for i in range(SEATS):
                for h in s["hands"][i]:
                    h["cards"].append(self._draw(s))
            s["dealer"].append(self._draw(s))
        for i in range(SEATS):
            for h in s["hands"][i]:
                if is_bj(h["cards"]):
                    h["done"] = True
                    h["result"] = "blackjack"
        s["turn"] = None
        if s["dealer"][0][0] == "A":
            # Insurance first: everyone at the table with a hand says yes or no (or the clock says no for them).
            s["ins"] = [{"amount": 0, "decided": False, "result": None} if s["hands"][i] else None for i in range(SEATS)]
            s["phase"], s["ends"] = "insure", time.time() + INSURE_SECONDS
            self._log(s, "The dealer shows an ace. Insurance?", "go")
            self._insure_check(room, s)
            return
        self._peek(room, s)

    @staticmethod
    def _hand(bet, split=False, cards=None):
        """A new hand for a bet (see "hands" at the top)."""
        return {"cards": cards or [], "bet": bet, "done": False, "doubled": False, "split": split,
                "result": None, "paid": 0, "aces": False}

    def _insure(self, room, s, seat, yes):
        """Yes or no to insurance: costs half the first hand's bet."""
        if s["phase"] != "insure":
            return "Insurance is only offered when the dealer shows an ace."
        ins = s["ins"][seat]
        if not ins:
            return "You haven't got a hand this round."
        if ins["decided"]:
            return None
        pid = s["seats"][seat]
        if yes:
            cost = s["hands"][seat][0]["bet"] // 2
            if cost < 1:
                return "A $1 bet is too small to insure."
            if not wallet.take(pid, cost, game=self.id):
                return f"Insurance costs {money(cost)}. You have {money(wallet.balance(pid))}."
            ins["amount"] = cost
            even = is_bj(s["hands"][seat][0]["cards"])
            self._log(s, f"{self.name_of(room, pid)} takes {'even money' if even else 'insurance'}.")
        ins["decided"] = True
        self._insure_check(room, s)
        return None

    def _insure_check(self, room, s, force=False):
        """Everyone's answered (people who've gone count as no): the dealer checks the hole card."""
        for i, ins in enumerate(s["ins"]):
            if ins and not ins["decided"]:
                pid = s["seats"][i]
                if force or not (pid and self.here(room, pid)):
                    ins["decided"] = True
                else:
                    return
        self._peek(room, s)

    def _peek(self, room, s):
        """With an ace or a ten showing, the dealer looks for blackjack before anyone plays."""
        up = s["dealer"][0]
        d_bj = (up[0] == "A" or ten(up)) and is_bj(s["dealer"])
        for i, ins in enumerate(s["ins"]):
            if not ins or not ins["amount"]:
                continue
            pid = s["seats"][i]
            if d_bj:
                ins["result"] = "won"
                self.pay(room, s, pid, ins["amount"] * 3, ins["amount"], "on insurance")    # 2 to 1, stake back
                self._log(s, f"{self.name_of(room, pid)}'s insurance pays {money(ins['amount'] * 2)}.", "win")
            else:
                ins["result"] = "lost"
        if d_bj:
            s["hole"] = False
            self._log(s, "The dealer has blackjack.", "bad")
            self._finish(room, s)
            return
        if up[0] == "A" and any(ins and ins["amount"] for ins in s["ins"]):
            self._log(s, "No dealer blackjack: insurance loses.")
        s["phase"] = "play"
        s["turn"] = None
        self._next_turn(room, s)

    def _next_turn(self, room, s):
        """Hand the go to the next unfinished hand (seat by seat, then hand by hand); none left = the dealer plays."""
        start = s["turn"] or (0, 0)
        for i in range(start[0], SEATS):
            for k, h in enumerate(s["hands"][i]):
                if (i, k) < start:
                    continue
                if not h["done"]:
                    s["turn"] = (i, k)
                    s["ends"] = time.time() + TURN_SECONDS
                    return
        s["turn"] = None
        s["phase"] = "dealer"
        s["hole"] = False
        s["ends"] = time.time() + DEALER_STEP

    def _play(self, room, s, seat, action):
        """Hit, stand, double, split or surrender on the hand whose turn it is."""
        k = s["turn"][1]
        hands = s["hands"][seat]
        h = hands[k]
        pid = s["seats"][seat]
        if action == "hit":
            h["cards"].append(self._draw(s))
            total = value(h["cards"])[0]
            if total > 21:
                h["done"], h["result"] = True, "bust"
            elif total == 21:
                h["done"] = True
        elif action == "stand":
            h["done"] = True
        elif action == "surrender":
            if not self._can_surrender(hands, h):
                return "You can only surrender your first two cards, before you split."
            h["done"], h["result"] = True, "surrender"
            self._log(s, f"{self.name_of(room, pid)} surrenders half.")
        elif action == "double":
            if len(h["cards"]) != 2 or h["aces"]:
                return "You can only double on your first two cards."
            if not wallet.take(pid, h["bet"], game=self.id):
                return f"You need another {money(h['bet'])} to double."
            h["bet"] *= 2
            h["doubled"] = True
            h["cards"].append(self._draw(s))
            h["done"] = True
            if value(h["cards"])[0] > 21:
                h["result"] = "bust"
        elif action == "split":
            if not self._can_split(hands, h):
                return f"You can split a pair, up to {MAX_HANDS} hands (aces only once)."
            if not wallet.take(pid, h["bet"], game=self.id):
                return f"You need another {money(h['bet'])} to split."
            c = h["cards"]
            second = self._hand(h["bet"], split=True, cards=[c.pop()])
            h["split"] = True
            hands.insert(k + 1, second)
            for hand in (h, second):
                hand["cards"].append(self._draw(s))
                if hand["cards"][0][0] == "A":           # split aces: one card each
                    hand["aces"] = hand["done"] = True
                elif value(hand["cards"])[0] == 21:
                    hand["done"] = True
            self._log(s, f"{self.name_of(room, pid)} splits.")
        if h["done"]:
            self._next_turn(room, s)
        else:
            s["ends"] = time.time() + TURN_SECONDS
        return None

    @staticmethod
    def _can_split(hands, h):
        """A pair (any two tens count), fewer than MAX_HANDS hands, and not a split ace."""
        c = h["cards"]
        return (len(hands) < MAX_HANDS and len(c) == 2 and not h["aces"] and not h["doubled"]
                and (c[0][0] == c[1][0] or (ten(c[0]) and ten(c[1]))))

    @staticmethod
    def _can_surrender(hands, h):
        """Late surrender: only your first two cards, before any split or double."""
        return len(hands) == 1 and not h["split"] and len(h["cards"]) == 2 and not h["doubled"]

    def _finish(self, room, s):
        """Settle every hand against the dealer. `back` = what goes back to the wallet, stake included."""
        d_total = value(s["dealer"])[0]
        d_bj = is_bj(s["dealer"])
        for i in range(SEATS):
            pid = s["seats"][i]
            for h in s["hands"][i]:
                total = value(h["cards"])[0]
                bj = is_bj(h["cards"]) and not h["split"]       # 21 on a split hand is just 21
                if h["result"] == "bust":
                    back, res = 0, "bust"
                elif h["result"] == "surrender":
                    back, res = h["bet"] - h["bet"] // 2, "surrender"
                elif d_bj:
                    back, res = (h["bet"], "push") if bj else (0, "lose")
                elif bj:
                    back, res = h["bet"] + h["bet"] * 3 // 2, "blackjack"      # 3 to 2
                elif d_total > 21 or total > d_total:
                    back, res = h["bet"] * 2, "win"
                elif total == d_total:
                    back, res = h["bet"], "push"
                else:
                    back, res = 0, "lose"
                h["result"], h["paid"] = res, back
                if pid and back:
                    self.pay(room, s, pid, back, h["bet"], "with a blackjack" if res == "blackjack" else f"with {total}")
                name = self.name_of(room, pid)
                if res in ("win", "blackjack"):
                    self._log(s, f"{name} wins {money(back - h['bet'])}" + (" with blackjack!" if res == "blackjack" else "."), "win")
                elif res == "push":
                    self._log(s, f"{name} pushes.")
                elif res == "surrender":
                    pass                                          # already said when they gave it up
                else:
                    self._log(s, f"{name} {'busts' if res == 'bust' else 'loses'} ({money(h['bet'])}).", "bad")
        s["phase"], s["ends"] = "done", time.time() + DONE_SECONDS

    def tick(self, room, now):
        """Runs the table's clocks: free seats, start the deal, insurance timeout, stand for slow/away players,
        draw the dealer's cards one by one, and clear up after the results."""
        s = room.state
        ph = s["phase"]
        if ph == "open":                                      # an idle table: seats of people gone a while come free
            freed = False
            for i, pid in enumerate(s["seats"]):
                p = room.players.get(pid) if pid else None
                if pid and not s["bets"][i] and not self.here(room, pid) and now - (p or {}).get("left_at", 0) > SEAT_HOLD_SECONDS:
                    s["seats"][i], s["last"][i] = None, 0
                    freed = True
            if freed:
                return True
        if ph == "bets" and (now >= s["ends"] or self._all_ready(room, s)):
            if any(s["bets"]):
                self._deal(room, s)
            else:
                s["phase"], s["ends"] = "open", 0
            return True
        if ph == "insure":
            if now >= s["ends"]:
                self._insure_check(room, s, force=True)
                return True
            before = s["phase"]
            self._insure_check(room, s)                       # someone walked off mid-question
            return s["phase"] != before
        if ph == "play" and s["turn"]:
            seat = s["turn"][0]
            pid = s["seats"][seat]
            away = not (pid and self.here(room, pid))
            # s["ends"] - TURN_SECONDS is when this turn started: someone who's gone stands AWAY_SECONDS in.
            if now >= s["ends"] or (away and now >= s["ends"] - TURN_SECONDS + AWAY_SECONDS):
                self._play(room, s, seat, "stand")
                return True
            return False
        if ph == "dealer" and now >= s["ends"]:
            live = any(h["result"] not in ("bust", "blackjack", "surrender") for hs in s["hands"] for h in hs)
            total, soft = value(s["dealer"])
            if live and total < DEALER_STANDS:          # nobody left to beat: the dealer doesn't need to draw
                s["dealer"].append(self._draw(s))
                s["ends"] = now + DEALER_STEP
            else:
                self._finish(room, s)
            return True
        if ph == "done" and now >= s["ends"]:
            keep = list(s["bets"])
            self._clear_round(s)
            s["bets"] = keep
            for i, pid in enumerate(s["seats"]):              # people who walked off lose their seat
                if pid and not self.here(room, pid) and not s["bets"][i]:
                    s["seats"][i], s["last"][i] = None, 0
            if any(s["bets"]):
                s["phase"], s["ends"] = "bets", now + BET_SECONDS
            return True
        return False

    def on_table(self, s):
        """Money each player has out on the table right now (bets, unpaid hands, open insurance), by player id."""
        out = {}
        for i, pid in enumerate(s["seats"]):
            if not pid:
                continue
            amount = s["bets"][i]
            if s["phase"] in PLAYING:                             # hands not paid yet
                amount += sum(h["bet"] for h in s["hands"][i])
                ins = s["ins"][i]
                if ins and ins["amount"] and not ins["result"]:
                    amount += ins["amount"]
            if amount:
                out[pid] = out.get(pid, 0) + amount
        return out

    # ---- View --------------------------------------------------------------------------------
    def table_view(self, room, s, pid):
        """Everyone sees every hand; the dealer's hole card is "??" until it's turned. `can` / `insure` are only
        filled in for the player whose decision it is."""
        seats = []
        for i in range(SEATS):
            q = s["seats"][i]
            seats.append({
                "id": q, "name": self.name_of(room, q) if q else None, "away": bool(q) and not self.here(room, q),
                "bet": s["bets"][i], "ready": q in s["ready"] if q else False,
                "ins": s["ins"][i],
                "hands": [{**{k: h[k] for k in ("cards", "bet", "done", "doubled", "result", "paid")},
                           "total": value(h["cards"])[0], "soft": value(h["cards"])[1]} for h in s["hands"][i]],
            })
        dealer = s["dealer"]
        shown = dealer if not s["hole"] else (dealer[:1] + ["??"] if dealer else [])
        me = self._seat(s, pid)
        turn = s["turn"]
        can = {}
        if s["phase"] == "play" and turn and turn[0] == me:
            hands = s["hands"][me]
            h = hands[turn[1]]
            can = {"double": len(h["cards"]) == 2 and not h["aces"], "split": self._can_split(hands, h),
                   "surrender": self._can_surrender(hands, h)}
        insure = None
        if s["phase"] == "insure" and me is not None and s["ins"][me]:
            h0 = s["hands"][me][0]
            insure = {"decided": s["ins"][me]["decided"], "amount": s["ins"][me]["amount"], "cost": h0["bet"] // 2,
                      "evenMoney": is_bj(h0["cards"])}
        return {
            "phase": s["phase"], "left": max(0.0, round(s["ends"] - time.time(), 1)) if s["ends"] else None,
            "duration": BET_SECONDS if s["phase"] == "bets" else INSURE_SECONDS if s["phase"] == "insure" else TURN_SECONDS,
            "seats": seats, "mySeat": me, "turn": list(turn) if turn else None, "can": can, "insure": insure,
            "dealer": shown, "dealerTotal": value(dealer)[0] if dealer and not s["hole"] else (value(dealer[:1])[0] if dealer else None),
            "lastBet": s["last"][me] if me is not None else 0, "round": s["round"],
        }
