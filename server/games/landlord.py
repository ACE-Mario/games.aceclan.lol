"""ACE Landlord: ACE's own Monopoly-style property trading board game for live rooms.

Plays by the classic property-trading rules (the person asked for Monopoly; the board, names, prices,
rents, cards and art here are all ACE's own): roll two dice round a 40-space board, buy what you land
on, charge rent, build houses then hotels on whole colour sets, trade, mortgage, and send everyone else
broke.

Board (clockwise from Payday, top-left corner): 22 properties in 8 colour sets, 4 Servers, 2 Utilities,
6 card spaces (Loot Box, Patch Notes), 2 taxes and 4 corners (Payday, Jail, Chill Zone, Reported!).
Squares are 0-39. The server rolls every die and checks every move. level[sq] is 0-4 houses, 5 = hotel.

State notes:
- owner/level/mort are lists over the 40 squares (None / 0 / False on squares nobody can own).
- Only the player whose turn it is can owe money (rent, tax, cards). If they can't pay, phase
  "debt": they sell houses / mortgage until they can, or go bankrupt.
- Trades can be offered by anyone seated, to anyone, at any time except during an auction. Whoever takes
  over a mortgaged place (in a trade or a bankruptcy) pays the bank 10% interest on it.
- Building, selling houses and (un)mortgaging work any time, also between turns (classic rules), so a player
  can raise money for a bid or a deal; a top auction bid stays covered (spare()).
- Auctions run on a clock in tick(); every seat (not just the one who landed) can bid. A player who goes
  broke to the bank has their places auctioned one by one (s["sale"], _bank_sale) before the next turn.
"""
import math
import random
import time

from .base import SeatedGame

PAYDAY, TIMEOUT, JACKPOT, REPORTED = 0, 10, 20, 30
PAYDAY_CASH = 200
TIMEOUT_FEE = 50
HOUSES, HOTELS = 32, 12  # the bank's supply: when it runs out, nobody can build until some come back
AUCTION_OPEN = 12        # seconds an auction runs before the first bid
AUCTION_BID = 7          # every bid leaves at least this long for someone to beat it
TRADE_SECONDS = 120      # an unanswered trade offer lapses after this
LAST_STANDING_CAP = 150  # "Last one standing" still ends here (richest wins), so a game can't run for ever

# Colour sets: name, colour, house cost. Cheapest first.
DISTRICTS = {
    "spawn": ("Spawn Point", "#8d9aa8", 50),
    "arcade": ("Arcade Row", "#2fb5a5", 50),
    "casino": ("Casino Strip", "#d94f8a", 100),
    "cinema": ("Cinema Quarter", "#f08a24", 100),
    "stage": ("Showtime Lane", "#e5484d", 150),
    "club": ("Clubhouse Heights", "#e9c43a", 150),
    "garden": ("Rooftop Gardens", "#3fae5a", 200),
    "throne": ("Throne District", "#8b7bff", 200),
}


def _rents(price):
    """Rent with no houses, 1-4 houses and a hotel: our own curve (about 5x, 14x, 36x, 48x, 60x the base)."""
    base = max(3, round(price * 0.085))
    return [base] + [int(round(base * m / 5) * 5) for m in (5, 14, 36, 48, 60)]


def _p(name, group, price):
    return {"kind": "prop", "name": name, "group": group, "price": price, "rent": _rents(price)}


# Every square, clockwise from Payday (top-left). kind: prop / server / util / loot / patch / tax / corner.
SPACES = [
    {"kind": "corner", "name": "Payday", "note": f"Collect ${PAYDAY_CASH} every time you pass"},
    _p("Starter Shack", "spawn", 60),
    _p("Tutorial Hut", "spawn", 80),
    {"kind": "loot", "name": "Loot Box"},
    {"kind": "server", "name": "OCE Server", "price": 200},
    _p("Pixel Parlour", "arcade", 100),
    {"kind": "tax", "name": "Tilt Tax", "amount": 150, "note": "Pay $150"},
    _p("Claw Machine Corner", "arcade", 110),
    {"kind": "patch", "name": "Patch Notes"},
    _p("Retro Rec Room", "arcade", 120),
    {"kind": "corner", "name": "Jail", "note": "Just passing, unless you got Reported"},
    _p("Lucky Lounge", "casino", 140),
    {"kind": "util", "name": "Power Supply", "price": 150},
    _p("Chip Exchange", "casino", 150),
    {"kind": "loot", "name": "Loot Box"},
    _p("High Rollers' Room", "casino", 170),
    {"kind": "server", "name": "EUW Server", "price": 200},
    _p("Popcorn Plaza", "cinema", 180),
    _p("Front Row", "cinema", 190),
    _p("Director's Cut", "cinema", 210),
    {"kind": "corner", "name": "Chill Zone", "note": "Take a breather. With the Jackpot rule on, land here to win the Jackpot"},
    _p("Dub Booth", "stage", 220),
    {"kind": "patch", "name": "Patch Notes"},
    _p("Studio Floor", "stage", 230),
    _p("Spotlight Stage", "stage", 250),
    {"kind": "server", "name": "NA Server", "price": 200},
    _p("Trophy Hall", "club", 260),
    _p("Fireplace Den", "club", 270),
    {"kind": "util", "name": "Fibre Line", "price": 150},
    _p("History Hall", "club", 290),
    {"kind": "corner", "name": "Reported!", "note": "Go straight to Jail. No Payday."},
    _p("Rooftop Terrace", "garden", 300),
    _p("Chess Pavilion", "garden", 310),
    {"kind": "patch", "name": "Patch Notes"},
    _p("Map Room", "garden", 330),
    {"kind": "server", "name": "KR Server", "price": 200},
    {"kind": "loot", "name": "Loot Box"},
    _p("ACE Tower", "throne", 360),
    {"kind": "tax", "name": "Skin Shop Splurge", "amount": 90, "note": "Pay $90"},
    _p("The Crown Vault", "throne", 400),
]
N = len(SPACES)
OWNABLE = [i for i, sp in enumerate(SPACES) if sp["kind"] in ("prop", "server", "util")]
GROUPS = {}
for _i, _sp in enumerate(SPACES):
    if _sp["kind"] == "prop":
        GROUPS.setdefault(_sp["group"], []).append(_i)
    elif _sp["kind"] in ("server", "util"):
        GROUPS.setdefault(_sp["kind"], []).append(_i)


def group_of(sq):
    sp = SPACES[sq]
    return sp["group"] if sp["kind"] == "prop" else sp["kind"]


def level_cost(sq):
    return DISTRICTS[SPACES[sq]["group"]][2]


def mortgage_value(sq):
    return SPACES[sq]["price"] // 2


def unmortgage_cost(sq):
    return int(math.ceil(mortgage_value(sq) * 1.1))


def interest(sq):
    """The 10% the bank charges whoever takes over a mortgaged place (in a trade or a bankruptcy)."""
    return int(math.ceil(mortgage_value(sq) * 0.1))


# Cards. kind: cash (+/-), move (to a square), back (steps), timeout, token, each (pay each player),
# repairs (per level / per Crown), server (nearest server, double rent), perprop (per property owned).
LOOT = [
    {"text": "Rare drop! You sell the skin for $150.", "kind": "cash", "amount": 150},
    {"text": "Daily login bonus. Collect $50.", "kind": "cash", "amount": 50},
    {"text": "Your clip went viral. Collect $100.", "kind": "cash", "amount": 100},
    {"text": "Shop refund came through. Collect $20.", "kind": "cash", "amount": 20},
    {"text": "Respawn Token: keep this card to walk out of Jail for free.", "kind": "token"},
    {"text": "Fast travel to Payday. Collect $200.", "kind": "move", "to": PAYDAY},
    {"text": "Fast travel to Director's Cut. If you pass Payday, collect $200.", "kind": "move", "to": 19},
    {"text": "Fast travel to Pixel Parlour. If you pass Payday, collect $200.", "kind": "move", "to": 5},
    {"text": "Ping spike: warp to the nearest Server. If someone owns it, pay them double rent.", "kind": "server"},
    {"text": "Tournament prize money. Collect $120.", "kind": "cash", "amount": 120},
    {"text": "Clan bank pays out interest. Collect $60.", "kind": "cash", "amount": 60},
    {"text": "You rage-quit and lose a deposit. Pay $40.", "kind": "cash", "amount": -40},
    {"text": "Fast travel to ACE Tower. If you pass Payday, collect $200.", "kind": "move", "to": 37},
    {"text": "Ping spike: warp to the nearest Server. If someone owns it, pay them double rent.", "kind": "server"},
    {"text": "You won a giveaway. Collect $10.", "kind": "cash", "amount": 10},
    {"text": "A skin trade went wrong. Pay $15.", "kind": "cash", "amount": -15},
]
PATCH = [
    {"text": "Your main got nerfed. Pay $50 to learn a new one.", "kind": "cash", "amount": -50},
    {"text": "Reported for flaming in chat. Go to Jail. Do not pass Payday.", "kind": "timeout"},
    {"text": "Server maintenance: pay $40 for every house and $115 for every hotel you own.", "kind": "repairs",
     "per": 40, "crown": 115},
    {"text": "Hotfix compensation for everyone. Collect $75.", "kind": "cash", "amount": 75},
    {"text": "You're buying snacks for the squad: pay each player $20.", "kind": "each", "amount": 20},
    {"text": "Respawn Token: keep this card to walk out of Jail for free.", "kind": "token"},
    {"text": "Lag spike! Rubber-band back 3 spaces.", "kind": "back", "steps": 3},
    {"text": "Bug bounty paid out. Collect $100.", "kind": "cash", "amount": 100},
    {"text": "Season reset fees: pay $10 for every property, Server and Utility you own.", "kind": "perprop", "amount": 10},
    {"text": "Speed patch: advance to Rooftop Terrace. If you pass Payday, collect $200.", "kind": "move", "to": 31},
    {"text": "New hardware. Pay $100.", "kind": "cash", "amount": -100},
    {"text": "Ranked rewards arrive. Collect $40.", "kind": "cash", "amount": 40},
    {"text": "Hotfix: respawn at Payday. Collect $200.", "kind": "move", "to": PAYDAY},
    {"text": "Your duo carried you. Collect $100.", "kind": "cash", "amount": 100},
    {"text": "Lag spike! Rubber-band back 3 spaces.", "kind": "back", "steps": 3},
    {"text": "Fast travel to Spotlight Stage. If you pass Payday, collect $200.", "kind": "move", "to": 24},
]
DECKS = {"loot": LOOT, "patch": PATCH}


class Landlord(SeatedGame):
    id = "landlord"
    name = "ACE Landlord"
    min_players = 2
    max_players = 6
    bots = True
    stand_in = True       # the house plays an away player's turn ("away" option, base.py)
    lobby_text = "Take a seat (2 to 6 players), then the leader starts the game."
    options = {
        "cash": [("1500", "$1,500 each"), ("2000", "$2,000 each (longer)"), ("1000", "$1,000 each (cut-throat)")],
        "length": [("last", "Last one standing"), ("30", "30 rounds, richest wins"), ("15", "15 rounds, richest wins")],
        "auction": [("on", "Auction what nobody buys"), ("off", "No auctions")],
        "jackpot": [("off", "Classic: Chill Zone is a free rest"), ("on", "House rule: taxes and fees fill a Jackpot on Chill Zone")],
    }

    # ---- Set up ------------------------------------------------------------------------
    def begin(self, room, s):
        n = len(s["seats"])
        cash = int(s["options"].get("cash", "1500"))
        decks = {k: random.sample(range(len(v)), len(v)) for k, v in DECKS.items()}
        s.update({
            "cash": [cash] * n, "pos": [0] * n, "out": [False] * n, "jail": [0] * n, "tokens": [[] for _ in range(n)],
            "owner": [None] * N, "level": [0] * N, "mort": [False] * N,
            "turn": 0, "phase": "roll", "doubles": 0, "again": False, "round": 1,
            "pot": 0, "debt": None, "auction": None, "trade": None, "trade_n": 0,
            "last": None, "rolls": 0, "card": None, "cards": 0, "decks": decks,
            "bot_asked": {}, "bot_traded": -1,
            "stats": [{"rent_paid": 0, "rent_got": 0, "paydays": 0, "timeouts": 0, "bought": 0, "trades": 0,
                       "biggest_rent": 0, "jackpots": 0} for _ in range(n)],
            "history": [],
        })
        self._note_worth(s)
        self._log(s, f"ACE Landlord is on! Everyone starts with ${cash}. {self.seat_name(room, s, 0)} rolls first.", "go")

    # ---- Small helpers -----------------------------------------------------------------
    def alive(self, s):
        return [i for i in range(len(s["seats"])) if not s["out"][i]]

    def owns_all(self, s, seat, group):
        return all(s["owner"][q] == seat for q in GROUPS[group])

    def rent(self, s, sq, dice_total):
        sp, by = SPACES[sq], s["owner"][sq]
        if by is None or s["mort"][sq]:
            return 0
        if sp["kind"] == "prop":
            lv = s["level"][sq]
            if lv:
                return sp["rent"][lv]
            return sp["rent"][0] * (2 if self.owns_all(s, by, sp["group"]) else 1)
        if sp["kind"] == "server":
            count = sum(1 for q in GROUPS["server"] if s["owner"][q] == by)
            return 25 * 2 ** (count - 1)
        count = sum(1 for q in GROUPS["util"] if s["owner"][q] == by)
        return dice_total * (10 if count == 2 else 4)

    def worth(self, s, seat):
        """Net worth: cash, properties (half if mortgaged) and what the levels cost."""
        total = s["cash"][seat]
        for q in OWNABLE:
            if s["owner"][q] == seat:
                total += mortgage_value(q) if s["mort"][q] else SPACES[q]["price"]
                if SPACES[q]["kind"] == "prop":
                    total += s["level"][q] * level_cost(q)
        return total

    def to_pot(self, s, amount):
        if s["options"].get("jackpot") == "on":
            s["pot"] += amount

    # ---- Moving ------------------------------------------------------------------------
    def _advance(self, room, s, seat, to, pass_pay=True):
        """Move a counter forward to square `to`, paying Payday if it goes past (or lands on) it."""
        start = s["pos"][seat]
        if pass_pay and to <= start:
            s["cash"][seat] += PAYDAY_CASH
            s["stats"][seat]["paydays"] += 1
            self._log(s, f"{self.seat_name(room, s, seat)} passed Payday and collected ${PAYDAY_CASH}.", "good")
        s["pos"][seat] = to

    def _to_timeout(self, room, s, seat, why):
        s["pos"][seat] = TIMEOUT
        s["jail"][seat] = 1
        s["again"] = False
        s["doubles"] = 0
        s["stats"][seat]["timeouts"] += 1
        self._log(s, f"{self.seat_name(room, s, seat)} {why} and goes to Jail.", "bad")

    def _land(self, room, s, seat, dice_total, double_rent=False):
        sq = s["pos"][seat]
        sp = SPACES[sq]
        name = self.seat_name(room, s, seat)
        if sp["kind"] in ("prop", "server", "util"):
            by = s["owner"][sq]
            if by is None:
                s["phase"] = "buy"
                return
            if by == seat:
                return
            if s["mort"][sq]:
                self._log(s, f"{name} landed on {sp['name']}. It's mortgaged, so no rent.")
                return
            if s["out"][by]:
                return
            amount = self.rent(s, sq, dice_total) * (2 if double_rent else 1)
            if amount <= 0:
                return
            owner_name = self.seat_name(room, s, by)
            self._log(s, f"{name} landed on {owner_name}'s {sp['name']} and owes ${amount} rent.", "bad")
            self._charge(room, s, seat, amount, by, "rent")
        elif sp["kind"] == "tax":
            self._log(s, f"{name} landed on {sp['name']}: ${sp['amount']}.", "bad")
            self._charge(room, s, seat, sp["amount"], None, "tax")
        elif sp["kind"] in ("loot", "patch"):
            self._draw(room, s, seat, sp["kind"], dice_total)
        elif sq == JACKPOT:
            if s["pot"] > 0:
                won = s["pot"]
                s["cash"][seat] += won
                s["pot"] = 0
                s["stats"][seat]["jackpots"] += won
                self._log(s, f"{name} hit the Jackpot and won ${won}!", "good")
            else:
                self._log(s, f"{name} landed on the Jackpot. It's empty right now.")
        elif sq == REPORTED:
            self._to_timeout(room, s, seat, "got Reported!")

    def _draw(self, room, s, seat, deck, dice_total):
        name = self.seat_name(room, s, seat)
        pile = s["decks"][deck]
        if not pile:                                  # everything is held as Respawn Tokens: refill
            pile.extend(random.sample(range(len(DECKS[deck])), len(DECKS[deck])))
        idx = pile.pop(0)
        card = DECKS[deck][idx]
        s["cards"] += 1
        s["card"] = {"deck": deck, "text": card["text"], "n": s["cards"], "seat": seat}
        label = "Loot Box" if deck == "loot" else "Patch Notes"
        self._log(s, f"{name} opened {label}: {card['text']}", "card")
        k = card["kind"]
        if k != "token":
            pile.append(idx)
        if k == "cash":
            if card["amount"] >= 0:
                s["cash"][seat] += card["amount"]
            else:
                self._charge(room, s, seat, -card["amount"], None, "card")
        elif k == "token":
            s["tokens"][seat].append([deck, idx])
        elif k == "move":
            self._advance(room, s, seat, card["to"])
            self._land(room, s, seat, dice_total)
        elif k == "back":
            s["pos"][seat] = (s["pos"][seat] - card["steps"]) % N
            self._land(room, s, seat, dice_total)
        elif k == "timeout":
            self._to_timeout(room, s, seat, "got Reported")
        elif k == "server":
            p = s["pos"][seat]
            to = next(q for q in sorted(GROUPS["server"], key=lambda q: (q - p) % N) if q != p)
            self._advance(room, s, seat, to)
            self._land(room, s, seat, dice_total, double_rent=True)
        elif k == "each":
            others = [i for i in self.alive(s) if i != seat]
            if others:
                self._charge(room, s, seat, card["amount"] * len(others), "each", "card", each=card["amount"])
        elif k == "repairs":
            lv = sum(s["level"][q] for q in OWNABLE if s["owner"][q] == seat and s["level"][q] < 5)
            crowns = sum(1 for q in OWNABLE if s["owner"][q] == seat and s["level"][q] == 5)
            amount = lv * card["per"] + crowns * card["crown"]
            if amount:
                self._charge(room, s, seat, amount, None, "card")
            else:
                self._log(s, f"{name} has no houses or hotels, so it's free.")
        elif k == "perprop":
            amount = card["amount"] * sum(1 for q in OWNABLE if s["owner"][q] == seat)
            if amount:
                self._charge(room, s, seat, amount, None, "card")

    # ---- Money -------------------------------------------------------------------------
    def _charge(self, room, s, seat, amount, to, why, each=0):
        """The player whose turn it is owes `amount` to seat `to` (None: the bank, "each": every other player)."""
        if s["cash"][seat] >= amount:
            self._pay(room, s, seat, amount, to, why, each)
            return
        s["debt"] = {"amount": amount, "to": to, "why": why, "each": each}
        self._log(s, f"{self.seat_name(room, s, seat)} is ${amount - s['cash'][seat]} short and has to raise money.", "bad")

    def _pay(self, room, s, seat, amount, to, why, each=0):
        s["cash"][seat] -= amount
        if to == "each":
            for i in self.alive(s):
                if i != seat:
                    s["cash"][i] += each
        elif to is None:
            self.to_pot(s, amount)
        else:
            s["cash"][to] += amount
            if why == "rent":
                s["stats"][seat]["rent_paid"] += amount
                s["stats"][to]["rent_got"] += amount
                s["stats"][to]["biggest_rent"] = max(s["stats"][to]["biggest_rent"], amount)

    def _settle(self, s):
        """After a move is sorted out: owe money, roll again (doubles) or finish the turn."""
        if s["debt"]:
            s["phase"] = "debt"
        elif s["phase"] in ("buy", "auction"):
            pass
        else:
            s["phase"] = "roll" if s["again"] else "done"

    def _bankrupt(self, room, s, seat):
        debt = s["debt"] or {}
        to = debt.get("to")
        name = self.seat_name(room, s, seat)
        creditor = to if isinstance(to, int) and not s["out"][to] else None
        refund = 0
        taken = []
        for q in OWNABLE:
            if s["owner"][q] != seat:
                continue
            taken.append(q)
            if SPACES[q]["kind"] == "prop":
                refund += s["level"][q] * level_cost(q) // 2
            s["level"][q] = 0
            if creditor is None:
                s["owner"][q], s["mort"][q] = None, False
            else:
                s["owner"][q] = creditor
        cash = s["cash"][seat] + refund
        if creditor is not None:
            s["cash"][creditor] += cash
            for deck, idx in s["tokens"][seat]:
                s["tokens"][creditor].append([deck, idx])
            self._log(s, f"{name} is bankrupt! {self.seat_name(room, s, creditor)} takes everything they had.", "bad")
            due = min(s["cash"][creditor], sum(interest(q) for q in OWNABLE if s["owner"][q] == creditor and s["mort"][q]
                                               and q in taken))
            if due:
                s["cash"][creditor] -= due
                self.to_pot(s, due)
                self._log(s, f"{self.seat_name(room, s, creditor)} paid ${due} interest on the mortgaged places they took over.")
        else:
            self.to_pot(s, cash)
            for deck, idx in s["tokens"][seat]:
                s["decks"][deck].append(idx)
            auction = s["options"].get("auction") == "on" and taken
            self._log(s, f"{name} is bankrupt! " + ("The bank auctions off their places." if auction else
                                                     "Their properties go back on the market."), "bad")
            if auction:
                s["sale"] = list(taken)
        s["tokens"][seat] = []
        s["cash"][seat] = 0
        s["out"][seat] = True
        s["jail"][seat] = 0
        s["debt"] = None
        t = s.get("trade")
        if t and seat in (t["from"], t["to"]):
            s["trade"] = None
        left = self.alive(s)
        if len(left) == 1:
            w = left[0]
            s["sale"] = []
            self.finish(s, w, f"{self.seat_name(room, s, w)} is the last landlord standing and wins!")
            return
        if s["turn"] == seat:
            self._next(room, s)
        if s.get("sale") and not s["over"]:
            self._bank_sale(room, s)

    # ---- Turns -------------------------------------------------------------------------
    def _next(self, room, s):
        n = len(s["seats"])
        t = s["turn"]
        for _ in range(n):
            t = (t + 1) % n
            if not s["out"][t]:
                break
        if t <= s["turn"]:
            limit = s["options"].get("length", "last")
            if s["round"] >= (int(limit) if limit != "last" else LAST_STANDING_CAP):
                self._end_by_worth(room, s)
                return
            s["round"] += 1
            self._note_worth(s)
        s["turn"] = t
        s["phase"] = "roll"
        s["doubles"] = 0
        s["again"] = False
        s["debt"] = None

    def _note_worth(self, s):
        """Everyone's net worth at the start of each round (and at the end), for the after-game chart."""
        s.setdefault("history", []).append([0 if s["out"][i] else self.worth(s, i) for i in range(len(s["seats"]))])

    def finish(self, s, winner, result, kind="win"):
        if "cash" in s:
            self._note_worth(s)
        super().finish(s, winner, result, kind)

    def _end_by_worth(self, room, s):
        # Richest wins; a tie on worth goes to whoever has more cash in hand.
        best = max(self.alive(s), key=lambda i: (self.worth(s, i), s["cash"][i]))
        tied = [i for i in self.alive(s) if i != best and self.worth(s, i) == self.worth(s, best)]
        why = f" (level with {self.seat_name(room, s, tied[0])} on worth, but more cash in hand)" if tied else ""
        self.finish(s, best, f"Time's up! {self.seat_name(room, s, best)} is the richest landlord with "
                             f"${self.worth(s, best)}{why} and wins.")

    def _roll(self, room, s, seat):
        a, b = random.randint(1, 6), random.randint(1, 6)
        name = self.seat_name(room, s, seat)
        s["rolls"] += 1
        start = s["pos"][seat]
        s["card"] = None
        double = a == b
        if s["jail"][seat]:
            if double:
                s["jail"][seat] = 0
                self._log(s, f"{name} rolled double {a}s and walks out of Jail.", "good")
                s["again"] = False
            else:
                s["jail"][seat] += 1
                if s["jail"][seat] > 3:
                    s["jail"][seat] = 0
                    self._log(s, f"{name} rolled {a} and {b}, no doubles after three tries: pays ${TIMEOUT_FEE} and moves.", "bad")
                    s["last"] = {"seat": seat, "dice": [a, b], "from": start, "to": start, "n": s["rolls"]}
                    s["again"] = False
                    if s["cash"][seat] >= TIMEOUT_FEE:
                        self._pay(room, s, seat, TIMEOUT_FEE, None, "fee")
                    else:
                        s["debt"] = {"amount": TIMEOUT_FEE, "to": None, "why": "fee", "each": 0}
                        s["after_debt"] = a + b
                        s["phase"] = "debt"
                        return None
                else:
                    self._log(s, f"{name} rolled {a} and {b}, no doubles. Still in Jail.")
                    s["last"] = {"seat": seat, "dice": [a, b], "from": start, "to": start, "n": s["rolls"]}
                    s["again"] = False
                    s["phase"] = "done"
                    return None
        else:
            if double:
                s["doubles"] += 1
                if s["doubles"] >= 3:
                    s["last"] = {"seat": seat, "dice": [a, b], "from": start, "to": TIMEOUT, "n": s["rolls"], "jump": True}
                    self._to_timeout(room, s, seat, "rolled three doubles in a row (sus)")
                    s["phase"] = "done"
                    return None
                s["again"] = True
            else:
                s["again"] = False
        self._move(room, s, seat, a, b)
        return None

    def _move(self, room, s, seat, a, b):
        start = s["pos"][seat]
        to = (start + a + b) % N
        name = self.seat_name(room, s, seat)
        self._log(s, f"{name} rolled {a} and {b}" + (" (doubles!)" if a == b else "") + f" to {SPACES[to]['name']}.")
        self._advance(room, s, seat, to)
        s["phase"] = "moved"
        self._land(room, s, seat, a + b)
        s["last"] = {"seat": seat, "dice": [a, b], "from": start, "to": to, "end": s["pos"][seat], "n": s["rolls"]}
        if s["phase"] == "moved":
            s["phase"] = "roll"
        self._settle(s)

    def end_turn(self, room, s, seat):
        if s["phase"] != "done":
            return "Finish your turn first."
        self._next(room, s)
        if not s["over"]:
            self._log(s, f"{self.seat_name(room, s, s['turn'])}'s turn.")
        return None

    # ---- Buying and auctions -----------------------------------------------------------
    def buy(self, room, s, seat):
        sq = s["pos"][seat]
        price = SPACES[sq]["price"]
        if s["cash"][seat] < price:
            return f"You need ${price} and you've got ${s['cash'][seat]}. Raise money first, or auction it."
        s["cash"][seat] -= price
        s["owner"][sq] = seat
        s["stats"][seat]["bought"] += 1
        self._log(s, f"{self.seat_name(room, s, seat)} bought {SPACES[sq]['name']} for ${price}.", "good")
        s["phase"] = "moved"
        self._settle_after_buy(s)
        return None

    def _settle_after_buy(self, s):
        s["phase"] = "roll" if s["again"] else "done"

    def decline(self, room, s, seat, now=None):
        sq = s["pos"][seat]
        name = self.seat_name(room, s, seat)
        if s["options"].get("auction") == "on" and len(self.alive(s)) > 1:
            self._open_auction(s, sq, now)
            self._log(s, f"{name} passed on {SPACES[sq]['name']}. It's up for auction!", "go")
        else:
            self._log(s, f"{name} passed on {SPACES[sq]['name']}.")
            self._settle_after_buy(s)
        return None

    def _open_auction(self, s, sq, now=None, bank=False):
        now = now or time.time()
        s["auction_n"] = s.get("auction_n", 0) + 1
        s["auction"] = {"sq": sq, "bid": 0, "by": None, "until": now + AUCTION_OPEN, "bot_at": now + 2.5,
                        "n": s["auction_n"], "bank": bank}
        s["phase"] = "auction"

    def _bank_sale(self, room, s, now=None):
        """Classic rule: a player who goes broke to the bank has their places auctioned off, one by one,
        before the next turn starts. Returns True while a sale auction is on."""
        sale = s.get("sale") or []
        while sale:
            sq = sale.pop(0)
            if s["owner"][sq] is None:
                self._open_auction(s, sq, now, bank=True)
                self._log(s, f"The bank auctions {SPACES[sq]['name']} ({len(sale)} more after this).", "go")
                return True
        s["sale"] = []
        return False

    def bid(self, room, s, seat, amount, now):
        a = s.get("auction")
        if s["phase"] != "auction" or not a:
            return "There's no auction on."
        if s["out"][seat]:
            return "You're out of this game."
        try:
            amount = int(amount)
        except (TypeError, ValueError):
            return "Bid a number."
        if amount <= a["bid"]:
            return f"Bid more than ${a['bid']}."
        if amount < 10:
            return "The lowest bid is $10."
        if amount > s["cash"][seat]:
            return f"You've only got ${s['cash'][seat]}."
        a["bid"], a["by"] = amount, seat
        a["until"] = max(a["until"], now + AUCTION_BID)
        a["bot_at"] = now + random.uniform(1.2, 2.6)
        self._log(s, f"{self.seat_name(room, s, seat)} bids ${amount}.")
        return None

    def _close_auction(self, room, s):
        a = s["auction"]
        s["auction"] = None
        bank = a.get("bank")
        sp = SPACES[a["sq"]]
        if a["by"] is not None and s["cash"][a["by"]] >= a["bid"] and not s["out"][a["by"]]:
            s["cash"][a["by"]] -= a["bid"]
            s["owner"][a["sq"]] = a["by"]
            s["stats"][a["by"]]["bought"] += 1
            self._log(s, f"Sold! {self.seat_name(room, s, a['by'])} won {sp['name']} for ${a['bid']}.", "good")
        else:
            self._log(s, f"Nobody bid on {sp['name']}. It stays on the market.")
        if bank:                                   # the bank's sale: next place, or the next turn can start
            if not self._bank_sale(room, s):
                s["phase"] = "roll"
            return
        self._settle_after_buy(s)

    def _bot_value(self, s, seat, sq):
        """What a bot would pay for a square: more if it finishes (or blocks) a set."""
        sp = SPACES[sq]
        g = group_of(sq)
        mine = sum(1 for q in GROUPS[g] if s["owner"][q] == seat)
        theirs = {s["owner"][q] for q in GROUPS[g] if s["owner"][q] not in (None, seat)}
        v = sp["price"]
        if mine == len(GROUPS[g]) - 1:
            v *= 1.8
        elif mine:
            v *= 1.3
        if len(theirs) == 1 and sum(1 for q in GROUPS[g] if s["owner"][q] in theirs) == len(GROUPS[g]) - 1:
            v *= 1.5                                # stop someone else finishing a set
        return int(v)

    def _auction_tick(self, room, s, now):
        a = s["auction"]
        if now >= a["until"]:
            self._close_auction(room, s)
            return True
        if now < a.get("bot_at", 0):
            return False
        seats = [i for i in self.alive(s) if self.is_bot(room, s["seats"][i]) and a["by"] != i]
        random.shuffle(seats)
        for i in seats:
            reserve = 60 if s["round"] < 5 else 120
            cap = min(self._bot_value(s, i, a["sq"]), s["cash"][i] - reserve)
            step = random.choice([10, 10, 20, 25, 50]) if a["bid"] >= 40 else random.choice([10, 20, 30])
            want = max(10, a["bid"] + step)
            if want <= cap:
                self.bid(room, s, i, want, now)
                return True
        a["bot_at"] = now + 1.0
        return False

    # ---- Levels and mortgages ----------------------------------------------------------
    def can_manage(self, s, seat):
        """Build, sell, mortgage and unmortgage: any time you're in the game, on your turn or between turns
        (classic rules), so you can raise money for an auction bid or a trade. Building and unmortgaging still
        wait while you owe money (level_up / unmortgage check that)."""
        return not s["out"][seat]

    def spare(self, s, seat):
        """Cash a player can spend on building or unmortgaging: what they hold, less a top auction bid."""
        a = s.get("auction")
        return s["cash"][seat] - (a["bid"] if a and a.get("by") == seat else 0)

    def supply(self, s):
        """Houses and hotels the bank still has (a hotel holds no houses)."""
        houses = sum(lv for lv in s["level"] if lv < 5)
        hotels = sum(1 for lv in s["level"] if lv == 5)
        return HOUSES - houses, HOTELS - hotels

    def level_up(self, room, s, seat, sq):
        if not (0 <= sq < N) or SPACES[sq]["kind"] != "prop" or s["owner"][sq] != seat:
            return "That's not one of your properties."
        g = SPACES[sq]["group"]
        if not self.owns_all(s, seat, g):
            return f"Own the whole {DISTRICTS[g][0]} set first."
        if any(s["mort"][q] for q in GROUPS[g]):
            return f"Unmortgage everything in {DISTRICTS[g][0]} first."
        if s["level"][sq] >= 5:
            return "That already has a hotel."
        if s["level"][sq] > min(s["level"][q] for q in GROUPS[g]):
            return "Build evenly: the others in the set need a house first."
        houses, hotels = self.supply(s)
        if s["level"][sq] == 4 and hotels <= 0:
            return "The bank is out of hotels."
        if s["level"][sq] < 4 and houses <= 0:
            return "The bank is out of houses."
        cost = level_cost(sq)
        if s["cash"][seat] < cost:
            return f"Building costs ${cost}."
        if self.spare(s, seat) < cost:
            return f"You've bid ${s['auction']['bid']} in the auction: keep that much to pay for it."
        if s["debt"] and s["turn"] == seat:
            return "Pay what you owe first."
        s["cash"][seat] -= cost
        s["level"][sq] += 1
        what = "a hotel" if s["level"][sq] == 5 else "a house"
        self._log(s, f"{self.seat_name(room, s, seat)} built {what} on {SPACES[sq]['name']} (${cost}).", "good")
        return None

    def level_down(self, room, s, seat, sq, quiet=False):
        if not (0 <= sq < N) or SPACES[sq]["kind"] != "prop" or s["owner"][sq] != seat:
            return "That's not one of your properties."
        if s["level"][sq] <= 0:
            return "There's nothing built there."
        g = SPACES[sq]["group"]
        if s["level"][sq] < max(s["level"][q] for q in GROUPS[g]):
            return "Sell evenly: start with the one that has the most."
        back = level_cost(sq) // 2
        if s["level"][sq] == 5 and self.supply(s)[0] < 4:
            # The bank can't swap the hotel back for 4 houses: sell the whole hotel and its houses at once.
            s["level"][sq] = 0
            s["cash"][seat] += back * 5
            self._log(s, f"{self.seat_name(room, s, seat)} sold the hotel on {SPACES[sq]['name']} (the bank was out "
                         f"of houses, so all of it went) for ${back * 5}.")
            return None
        what = "the hotel" if s["level"][sq] == 5 else "a house"
        s["level"][sq] -= 1
        s["cash"][seat] += back
        self._log(s, f"{self.seat_name(room, s, seat)} sold {what} on {SPACES[sq]['name']} for ${back}.")
        return None

    def mortgage(self, room, s, seat, sq):
        if not (0 <= sq < N) or s["owner"][sq] != seat:
            return "That's not yours."
        if s["mort"][sq]:
            return "It's already mortgaged."
        g = group_of(sq)
        if SPACES[sq]["kind"] == "prop" and any(s["level"][q] for q in GROUPS[g]):
            return f"Sell the houses in {DISTRICTS[g][0]} first."
        s["mort"][sq] = True
        s["cash"][seat] += mortgage_value(sq)
        self._log(s, f"{self.seat_name(room, s, seat)} mortgaged {SPACES[sq]['name']} for ${mortgage_value(sq)}.")
        return None

    def unmortgage(self, room, s, seat, sq):
        if not (0 <= sq < N) or s["owner"][sq] != seat:
            return "That's not yours."
        if not s["mort"][sq]:
            return "It isn't mortgaged."
        cost = unmortgage_cost(sq)
        if s["cash"][seat] < cost:
            return f"Unmortgaging costs ${cost}."
        if self.spare(s, seat) < cost:
            return f"You've bid ${s['auction']['bid']} in the auction: keep that much to pay for it."
        if s["debt"] and s["turn"] == seat:
            return "Pay what you owe first."
        s["cash"][seat] -= cost
        s["mort"][sq] = False
        self._log(s, f"{self.seat_name(room, s, seat)} unmortgaged {SPACES[sq]['name']} (${cost}).")
        return None

    def pay_debt(self, room, s, seat):
        d = s["debt"]
        if s["phase"] != "debt" or not d:
            return "You don't owe anything."
        if s["cash"][seat] < d["amount"]:
            return f"You still need ${d['amount'] - s['cash'][seat]} more. Sell houses or mortgage something."
        s["debt"] = None
        self._pay(room, s, seat, d["amount"], d["to"], d["why"], d.get("each", 0))
        self._log(s, f"{self.seat_name(room, s, seat)} paid the ${d['amount']}.")
        steps = s.pop("after_debt", None)
        if steps:                                    # paid the Jail fee: now move
            last = s.get("last") or {}
            a, b = (last.get("dice") or [1, 1])
            s["again"] = False
            s["rolls"] += 1                          # a new move for the page to animate
            self._move(room, s, seat, a, b)
            return None
        s["phase"] = "roll" if s["again"] else "done"
        return None

    # ---- Trades ------------------------------------------------------------------------
    def _clean_side(self, side):
        side = side if isinstance(side, dict) else {}
        sqs = []
        for q in side.get("sq") or []:
            try:
                q = int(q)
            except (TypeError, ValueError):
                continue
            if q in OWNABLE and q not in sqs:
                sqs.append(q)
        try:
            cash = max(0, int(side.get("cash") or 0))
        except (TypeError, ValueError):
            cash = 0
        try:
            tokens = max(0, min(2, int(side.get("tokens") or 0)))
        except (TypeError, ValueError):
            tokens = 0
        return {"sq": sqs, "cash": cash, "tokens": tokens}

    def _check_side(self, s, seat, side, who):
        for q in side["sq"]:
            if s["owner"][q] != seat:
                return f"{who} {'don' if who == 'You' else 'doesn'}'t own {SPACES[q]['name']} any more."
            if SPACES[q]["kind"] == "prop" and any(s["level"][x] for x in GROUPS[SPACES[q]["group"]]):
                return f"Sell the houses in {DISTRICTS[SPACES[q]['group']][0]} before trading it."
        has = "haven't" if who == "You" else "hasn't"
        if side["cash"] > s["cash"][seat]:
            return f"{who} {has} got ${side['cash']}."
        if side["tokens"] > len(s["tokens"][seat]):
            return f"{who} {has} got that many Respawn Tokens."
        return None

    def _interest_err(self, room, s, a, b, give, get):
        """Taking over a mortgaged place costs 10% interest to the bank, paid out of what you hold after the deal."""
        for who, gets, pays in ((a, get, give), (b, give, get)):
            due = sum(interest(q) for q in gets["sq"] if s["mort"][q])
            if due and s["cash"][who] - pays["cash"] + gets["cash"] < due:
                return f"{self.seat_name(room, s, who)} can't cover the ${due} interest on the mortgaged places."
        return None

    def offer(self, room, s, seat, data, now):
        if s["phase"] == "auction":
            return "Wait for the auction to finish."
        if s.get("trade"):
            return "There's already a trade on the table."
        if s["out"][seat]:
            return "You're out of this game."
        try:
            to = int(data.get("to"))
        except (TypeError, ValueError):
            return "Pick who to trade with."
        if not (0 <= to < len(s["seats"])) or to == seat or s["out"][to]:
            return "Pick who to trade with."
        give, get = self._clean_side(data.get("give")), self._clean_side(data.get("get"))
        if not (give["sq"] or give["cash"] or give["tokens"] or get["sq"] or get["cash"] or get["tokens"]):
            return "Put something in the trade."
        err = (self._check_side(s, seat, give, "You") or self._check_side(s, to, get, self.seat_name(room, s, to))
               or self._interest_err(room, s, seat, to, give, get))
        if err:
            return err
        s["trade_n"] += 1
        s["trade"] = {"from": seat, "to": to, "give": give, "get": get, "until": now + TRADE_SECONDS, "n": s["trade_n"]}
        self._log(s, f"{self.seat_name(room, s, seat)} offered {self.seat_name(room, s, to)} a trade: "
                     f"{self._side_text(give)} for {self._side_text(get)}.", "go")
        return None

    def _side_text(self, side):
        parts = [SPACES[q]["name"] for q in side["sq"]]
        if side["cash"]:
            parts.append(f"${side['cash']}")
        if side["tokens"]:
            parts.append(f"{side['tokens']} Respawn Token" + ("s" if side["tokens"] > 1 else ""))
        return ", ".join(parts) if parts else "nothing"

    def respond(self, room, s, seat, yes):
        t = s.get("trade")
        if not t:
            return "There's no trade on the table."
        if seat == t["from"] and not yes:
            s["trade"] = None
            self._log(s, f"{self.seat_name(room, s, seat)} took their trade offer back.")
            return None
        if seat != t["to"]:
            return "That offer isn't for you."
        if not yes:
            s["trade"] = None
            self._log(s, f"{self.seat_name(room, s, seat)} turned the trade down.", "bad")
            return None
        a, b = t["from"], t["to"]
        err = self._check_side(s, a, t["give"], self.seat_name(room, s, a)) or self._check_side(s, b, t["get"], "You")
        err = err or self._interest_err(room, s, a, b, t["give"], t["get"])
        if err:
            s["trade"] = None
            self._log(s, f"The trade fell through: {err}", "bad")
            return None
        fees = []
        for src, dst, side in ((a, b, t["give"]), (b, a, t["get"])):
            for q in side["sq"]:
                s["owner"][q] = dst
            s["cash"][src] -= side["cash"]
            s["cash"][dst] += side["cash"]
            for _ in range(side["tokens"]):
                s["tokens"][dst].append(s["tokens"][src].pop())
        for src, dst, side in ((a, b, t["give"]), (b, a, t["get"])):
            due = sum(interest(q) for q in side["sq"] if s["mort"][q])
            if due:
                s["cash"][dst] -= due
                self.to_pot(s, due)
                fees.append(f"{self.seat_name(room, s, dst)} paid ${due} interest on the mortgaged places")
        s["stats"][a]["trades"] += 1
        s["stats"][b]["trades"] += 1
        s["trade"] = None
        self._log(s, f"Deal! {self.seat_name(room, s, a)} and {self.seat_name(room, s, b)} traded "
                     f"{self._side_text(t['give'])} for {self._side_text(t['get'])}.", "good")
        if fees:
            self._log(s, "; ".join(fees) + ".")
        return None

    # ---- Actions -----------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        now = time.time()
        if seat is None or s["out"][seat]:
            return "You're out of this game. You can still watch."
        sq = data.get("sq")
        try:
            sq = int(sq) if sq is not None else -1
        except (TypeError, ValueError):
            sq = -1
        if action == "bid":
            return self.bid(room, s, seat, data.get("amount"), now)
        if action == "offer":
            return self.offer(room, s, seat, data, now)
        if action in ("accept", "reject"):
            return self.respond(room, s, seat, action == "accept")
        if action in ("level_up", "level_down", "mortgage", "unmortgage"):
            if not self.can_manage(s, seat):
                return "You're out of this game."
            if action == "level_up":
                return self.level_up(room, s, seat, sq)
            if action == "level_down":
                return self.level_down(room, s, seat, sq)
            if action == "mortgage":
                return self.mortgage(room, s, seat, sq)
            return self.unmortgage(room, s, seat, sq)
        if seat != s["turn"]:
            return f"It's {self.seat_name(room, s, s['turn'])}'s turn."
        ph = s["phase"]
        if action == "roll":
            if ph != "roll":
                return "You can't roll right now."
            return self._roll(room, s, seat)
        if action in ("pay_out", "use_token"):
            if ph != "roll" or not s["jail"][seat]:
                return "You're not in Jail."
            if action == "use_token":
                if not s["tokens"][seat]:
                    return "You haven't got a Respawn Token."
                deck, idx = s["tokens"][seat].pop()
                s["decks"][deck].append(idx)
                self._log(s, f"{self.seat_name(room, s, seat)} used a Respawn Token to leave Jail.", "good")
            else:
                if s["cash"][seat] < TIMEOUT_FEE:
                    return f"Leaving Jail costs ${TIMEOUT_FEE}."
                self._pay(room, s, seat, TIMEOUT_FEE, None, "fee")
                self._log(s, f"{self.seat_name(room, s, seat)} paid ${TIMEOUT_FEE} to leave Jail.")
            s["jail"][seat] = 0
            return None
        if action == "buy":
            if ph != "buy":
                return "There's nothing to buy."
            return self.buy(room, s, seat)
        if action == "decline":
            if ph != "buy":
                return "There's nothing to pass on."
            return self.decline(room, s, seat, now)
        if action == "pay":
            return self.pay_debt(room, s, seat)
        if action == "bankrupt":
            if ph != "debt" or not s["debt"]:
                return "You only go bankrupt when you can't pay."
            if s["cash"][seat] >= s["debt"]["amount"]:
                return "You've got enough cash to pay this. Press Pay."
            self._bankrupt(room, s, seat)
            return None
        if action == "end":
            return self.end_turn(room, s, seat)
        return "Unknown action."

    # ---- Clock: auctions, lapsed trades, bots --------------------------------------------
    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        changed = False
        t = s.get("trade")
        if t and now >= t.get("until", 0):
            s["trade"] = None
            self._log(s, f"{self.seat_name(room, s, t['to'])} didn't answer, so the trade offer lapsed.")
            changed = True
        if s["phase"] == "auction" and s.get("auction"):
            return self._auction_tick(room, s, now) or changed
        return super().tick(room, now) or changed

    def bot_seat(self, room, s):
        t = s.get("trade")
        if t and self.is_bot(room, s["seats"][t["to"]]):
            return t["to"]
        if s["phase"] == "auction":
            return None
        return super().bot_seat(room, s)

    def stand_in_move(self, room, s, seat):
        """Someone's away: roll and end their turn, but never spend their money on places or houses. A debt
        is paid the way a bot would (mortgages first), since it holds everyone up."""
        ph = s["phase"]
        if ph == "roll":
            if s["jail"][seat] and s["tokens"][seat]:
                return self.play(room, s, seat, "use_token", {})
            return self.play(room, s, seat, "roll", {})
        if ph == "buy":
            return self.decline(room, s, seat)
        if ph == "done":
            return self.end_turn(room, s, seat)
        if ph == "debt":            # owing money holds everyone up: raise it the sensible way, as a bot would
            return self.bot_move(room, s, seat)
        return "Nothing to do for them."

    def bot_move(self, room, s, seat):
        t = s.get("trade")
        if t and t["to"] == seat:
            return self.respond(room, s, seat, self._bot_likes(s, seat, t))
        ph = s["phase"]
        if ph == "debt":
            self._raise(room, s, seat, s["debt"]["amount"])
            if s["cash"][seat] >= s["debt"]["amount"]:
                return self.pay_debt(room, s, seat)
            self._bankrupt(room, s, seat)
            return None
        if ph == "buy":
            sq = s["pos"][seat]
            price = SPACES[sq]["price"]
            value = self._bot_value(s, seat, sq)
            reserve = 50 if s["round"] < 6 else 150
            if s["cash"][seat] >= price and (s["cash"][seat] - price >= reserve or value > price * 1.5):
                return self.buy(room, s, seat)
            if value >= price * 1.8 and s["cash"][seat] < price:
                # This finishes a set: mortgage odd places to afford it, if that's enough.
                if s["cash"][seat] + sum(mortgage_value(q) for q in self._loose(s, seat)) >= price:
                    self._raise(room, s, seat, price, soft=True)
                    if s["cash"][seat] >= price:
                        return self.buy(room, s, seat)
            return self.decline(room, s, seat)
        if ph == "roll":
            if s["jail"][seat]:
                if s["tokens"][seat]:
                    return self.play(room, s, seat, "use_token", {})
                unowned = sum(1 for q in OWNABLE if s["owner"][q] is None)
                if s["cash"][seat] >= TIMEOUT_FEE + 150 and unowned >= 6:
                    return self.play(room, s, seat, "pay_out", {})
            self._bot_manage(room, s, seat)
            return self.play(room, s, seat, "roll", {})
        if ph == "done":
            self._bot_manage(room, s, seat)
            self._bot_offer(room, s, seat)
            return self.end_turn(room, s, seat)
        return "Nothing to do."

    def _loose(self, s, seat):
        """Places a bot can mortgage without hurting its rent much: not part of a whole set, nothing built."""
        return sorted((q for q in OWNABLE if s["owner"][q] == seat and not s["mort"][q]
                       and not self.owns_all(s, seat, group_of(q))), key=lambda q: SPACES[q]["price"])

    def _raise(self, room, s, seat, need, soft=False):
        """Find `need` cash the way a sensible player would: mortgage the odd places first, then sell houses
        (they earn the most rent), then mortgage whole sets. soft=True stops after the odd places."""
        while s["cash"][seat] < need:
            loose = self._loose(s, seat)
            if loose:
                short = need - s["cash"][seat]
                # the cheapest one that covers it, or else the biggest (fewest mortgages)
                q = next((q for q in loose if mortgage_value(q) >= short), loose[-1])
                if self.mortgage(room, s, seat, q):
                    break
                continue
            if soft:
                break
            built = [q for q in OWNABLE if s["owner"][q] == seat and s["level"][q] > 0]
            if built:
                g_max = max(built, key=lambda q: (s["level"][q], -SPACES[q]["price"]))
                if self.level_down(room, s, seat, g_max):
                    break
                continue
            free = [q for q in OWNABLE if s["owner"][q] == seat and not s["mort"][q]]
            if not free:
                break
            free.sort(key=lambda q: SPACES[q]["price"])
            if self.mortgage(room, s, seat, free[0]):
                break

    def _bot_manage(self, room, s, seat):
        reserve = 150 if s["round"] < 8 else 250
        # Unmortgage whole sets first, then anything.
        for q in sorted((q for q in OWNABLE if s["owner"][q] == seat and s["mort"][q]),
                        key=lambda q: (not self.owns_all(s, seat, group_of(q)), SPACES[q]["price"])):
            if s["cash"][seat] - unmortgage_cost(q) >= reserve + 100:
                self.unmortgage(room, s, seat, q)
        # Level up full districts, evenly, most expensive district first.
        for _ in range(30):
            options = []
            for g, sqs in GROUPS.items():
                if g in ("server", "util") or not self.owns_all(s, seat, g) or any(s["mort"][q] for q in sqs):
                    continue
                low = min(s["level"][q] for q in sqs)
                if low >= 5:
                    continue
                q = next(q for q in sqs if s["level"][q] == low)
                options.append((-DISTRICTS[g][2], q))
            options.sort()
            done = False
            for _, q in options:
                if s["cash"][seat] - level_cost(q) >= reserve:
                    if not self.level_up(room, s, seat, q):
                        done = True
                        break
            if not done:
                break

    def _bot_likes(self, s, seat, t):
        """Should the bot (seat = t["to"]) take this trade? It gets t["give"] and hands over t["get"]."""
        other = t["from"]

        def val(side, holder):
            v = side["cash"] + 50 * side["tokens"]
            for q in side["sq"]:
                v += mortgage_value(q) - (interest(q) if holder != seat else 0) if s["mort"][q] else SPACES[q]["price"]
            return v

        gain, loss = val(t["give"], other), val(t["get"], seat)
        owner = list(s["owner"])
        for q in t["give"]["sq"]:
            owner[q] = seat
        for q in t["get"]["sq"]:
            owner[q] = other
        for g, sqs in GROUPS.items():
            total = sum(SPACES[q]["price"] for q in sqs)
            before_me = all(s["owner"][q] == seat for q in sqs)
            after_me = all(owner[q] == seat for q in sqs)
            before_them = all(s["owner"][q] == other for q in sqs)
            after_them = all(owner[q] == other for q in sqs)
            if after_me and not before_me:
                gain += total * (1.2 if g not in ("server", "util") else 0.4)
            if after_them and not before_them:
                loss += total * (0.6 if g not in ("server", "util") else 0.3)
            if before_me and not after_me:
                loss += total
        if s["cash"][seat] - t["get"]["cash"] < 50 and t["get"]["cash"]:
            return False
        keen = 1.1 if s["round"] < 30 else 1.0 if s["round"] < 60 else 0.85     # long games: bots get keener to deal
        return gain >= loss * keen + 20

    def _bot_offer(self, room, s, seat):
        """Once in a while, go after the one square that would finish a district: a swap for a square the
        other player needs (with cash to even it up), or a straight cash offer."""
        if s.get("trade") or s["bot_traded"] == s["rolls"]:
            return
        for g, sqs in GROUPS.items():
            if g in ("server", "util"):
                continue
            missing = [q for q in sqs if s["owner"][q] != seat]
            if len(missing) != 1:
                continue
            q = missing[0]
            holder = s["owner"][q]
            if holder is None or s["out"][holder] or any(s["level"][x] for x in sqs):
                continue
            key = f"{seat}:{q}"
            if s["round"] - s["bot_asked"].get(key, -99) < 4:
                continue
            total = sum(SPACES[x]["price"] for x in sqs)
            swap = self._swap_for(s, seat, holder)
            if swap is not None:
                theirs = sum(SPACES[x]["price"] for x in GROUPS[SPACES[swap]["group"]])
                diff = SPACES[q]["price"] - SPACES[swap]["price"] + max(0, total - theirs) * .7
                give = {"sq": [swap], "cash": int(max(0, diff)) // 10 * 10}
                get = {"sq": [q], "cash": int(max(0, -diff)) // 10 * 10}
                if give["cash"] > s["cash"][seat] - 50:
                    continue
            else:
                offer = int((SPACES[q]["price"] * 1.3 + total * random.uniform(.6, .8)) // 10 * 10)
                if s["cash"][seat] - offer < 80:
                    continue
                give, get = {"cash": offer}, {"sq": [q]}
            s["bot_asked"][key] = s["round"]
            s["bot_traded"] = s["rolls"]
            self.offer(room, s, seat, {"to": holder, "give": give, "get": get}, time.time())
            return

    def _swap_for(self, s, seat, holder):
        """A square of ours that would finish one of `holder`'s districts (so a swap helps both), if any."""
        for g, sqs in GROUPS.items():
            if g in ("server", "util") or any(s["level"][x] for x in sqs):
                continue
            missing = [x for x in sqs if s["owner"][x] != holder]
            if len(missing) == 1 and s["owner"][missing[0]] == seat:
                return missing[0]
        return None

    # ---- Leader's Skip turn ----------------------------------------------------------------
    def skip(self, room, s):
        seat = s["turn"]
        if s["phase"] == "auction" and s.get("auction") and s["auction"].get("bank"):
            s["sale"] = []                     # skip the rest of the bank's sale: those places stay on the market
            self._close_auction(room, s)
            return None
        if s["phase"] == "auction" and s.get("auction"):
            self._close_auction(room, s)
        if s["phase"] == "buy":
            self._log(s, f"{self.seat_name(room, s, seat)} didn't buy {SPACES[s['pos'][seat]]['name']}.")
        if s["phase"] == "debt" and s.get("debt"):
            self._raise(room, s, seat, s["debt"]["amount"])
            if s["cash"][seat] >= s["debt"]["amount"]:
                s.pop("after_debt", None)
                self.pay_debt(room, s, seat)
            else:
                self._bankrupt(room, s, seat)
                return None
        if s["over"]:
            return None
        self._next(room, s)
        if not s["over"]:
            self._log(s, f"It's {self.seat_name(room, s, s['turn'])}'s turn.")
        return None

    # ---- View ------------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        out = {"spaces": SPACES, "districts": {k: list(v) for k, v in DISTRICTS.items()},
               "groups": GROUPS, "payday": PAYDAY_CASH, "timeoutFee": TIMEOUT_FEE}
        if not s.get("started") or "cash" not in s:
            return out
        a = s.get("auction")
        t = s.get("trade")
        now = time.time()
        out.update({
            "cash": s["cash"], "pos": s["pos"], "out": s["out"], "jail": s["jail"],
            "tokens": [len(x) for x in s["tokens"]],
            "owner": s["owner"], "level": s["level"], "mort": s["mort"],
            "turn": s["turn"], "phase": s["phase"], "again": s["again"], "round": s["round"],
            "pot": s["pot"], "debt": s["debt"], "last": s["last"], "card": s["card"],
            "auction": dict({k: a.get(k) for k in ("sq", "bid", "by", "n", "bank")}, left=max(0, round(a["until"] - now, 1))) if a else None,
            "trade": dict({k: t[k] for k in ("from", "to", "give", "get", "n")}, left=max(0, int(t["until"] - now))) if t else None,
            "worth": [self.worth(s, i) for i in range(len(s["seats"]))],
            "rents": [self.rent(s, q, 7) if s["owner"][q] is not None else 0 for q in range(N)],
            "history": s.get("history") if s["over"] else None,
            "stats": s["stats"], "supply": list(self.supply(s)),
        })
        return out
