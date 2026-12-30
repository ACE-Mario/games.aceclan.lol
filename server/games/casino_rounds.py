"""ACE Casino: the shared "everyone bets on one result" tables: roulette, the money wheel and baccarat.
See casino_base.RoundTable for the round itself."""
import random

import wallet

from .casino_base import RoundTable, amount_of, money, shoe

# ---- Roulette (European: one zero) ----------------------------------------------------------------
WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22,
         18, 29, 7, 28, 12, 35, 3, 26]
REDS = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}


def _inside_bets():
    """Every legal inside bet, as a sorted tuple of numbers: straights, splits, streets, corners, lines, 0's bets."""
    out = {(n,) for n in range(37)}
    for n in range(1, 37):
        if n % 3:
            out.add((n, n + 1))                                    # split across
        if n <= 33:
            out.add((n, n + 3))                                    # split along
        if n % 3 and n <= 32:
            out.add((n, n + 1, n + 3, n + 4))                      # corner
    for k in range(12):
        out.add((3 * k + 1, 3 * k + 2, 3 * k + 3))                 # street
        if k < 11:
            out.add(tuple(range(3 * k + 1, 3 * k + 7)))            # six line
    out |= {(0, 1), (0, 2), (0, 3), (0, 1, 2), (0, 2, 3), (0, 1, 2, 3)}
    return out


INSIDE = _inside_bets()
OUTSIDE = {
    "red": lambda n: n in REDS, "black": lambda n: n and n not in REDS,
    "odd": lambda n: n and n % 2 == 1, "even": lambda n: n and n % 2 == 0,
    "low": lambda n: 1 <= n <= 18, "high": lambda n: 19 <= n <= 36,
    "dozen1": lambda n: 1 <= n <= 12, "dozen2": lambda n: 13 <= n <= 24, "dozen3": lambda n: 25 <= n <= 36,
    "col1": lambda n: n and n % 3 == 1, "col2": lambda n: n and n % 3 == 2, "col3": lambda n: n and n % 3 == 0,
}


def _nums(key):
    if not key.startswith("n:"):
        return None
    try:
        nums = tuple(sorted(int(x) for x in key[2:].split("-")))
    except ValueError:
        return None
    return nums if nums in INSIDE else None


def _k(*nums):
    return "n:" + "-".join(str(n) for n in sorted(nums))


# The racetrack's called bets (French roulette), as (bet, chips) lists: one chip = the amount picked.
ANNOUNCED = {
    "voisins": [(_k(0, 2, 3), 2), (_k(4, 7), 1), (_k(12, 15), 1), (_k(18, 21), 1), (_k(19, 22), 1), (_k(32, 35), 1),
                (_k(25, 26, 28, 29), 2)],
    "tiers": [(_k(5, 8), 1), (_k(10, 11), 1), (_k(13, 16), 1), (_k(23, 24), 1), (_k(27, 30), 1), (_k(33, 36), 1)],
    "orphelins": [(_k(1), 1), (_k(6, 9), 1), (_k(14, 17), 1), (_k(17, 20), 1), (_k(31, 34), 1)],
    "zero": [(_k(0, 3), 1), (_k(12, 15), 1), (_k(26), 1), (_k(32, 35), 1)],
}
ANNOUNCED_NAME = {"voisins": "Voisins du zéro", "tiers": "Tiers du cylindre", "orphelins": "Orphelins", "zero": "Jeu zéro"}
SPIN_MEMORY = 200          # spins kept for the hot/cold numbers board


def neighbours(n, each=2):
    """A number and the `each` pockets either side of it on the wheel."""
    i = WHEEL.index(n)
    return [WHEEL[(i + d) % len(WHEEL)] for d in range(-each, each + 1)]


class Roulette(RoundTable):
    id = "roulette"
    name = "Roulette"
    tables = {"casino-roulette-1": "Roulette"}
    spin_seconds = 9

    def act(self, room, s, pid, action, data):
        if action != "announce":
            return super().act(room, s, pid, action, data)
        # A called bet: every chip of it goes down, or none (not enough money, betting closed).
        what = str(data.get("bet", ""))
        unit = amount_of(data)
        if what.startswith("nb:"):
            try:
                n = int(what[3:])
            except ValueError:
                return "You can't bet on that."
            if not 0 <= n <= 36:
                return "You can't bet on that."
            chips = [(_k(m), 1) for m in neighbours(n)]
        elif what in ANNOUNCED:
            chips = ANNOUNCED[what]
        else:
            return "You can't bet on that."
        if not unit:
            return "Pick a chip first."
        if s["phase"] not in ("open", "bets"):
            return "No more bets: wait for the next round."
        need = unit * sum(c for _, c in chips)
        if wallet.balance(pid) < need:
            return f"That needs {money(need)} ({sum(c for _, c in chips)} chips). You have {money(wallet.balance(pid))}."
        return self._place_all(room, s, pid, [(key, unit * c) for key, c in chips])   # one Undo takes it all back

    def _settle(self, room, s):
        super()._settle(room, s)
        s["spins"] = (s.get("spins") or [])[-(SPIN_MEMORY - 1):] + [s["outcome"]["n"]]

    def table_view(self, room, s, pid):
        return {**super().table_view(room, s, pid), "spins": s.get("spins") or []}

    def valid(self, key):
        return key in OUTSIDE or _nums(key) is not None

    def draw(self, s):
        n = random.choice(WHEEL)
        return {"n": n, "colour": "green" if n == 0 else "red" if n in REDS else "black", "pocket": WHEEL.index(n)}

    def pays(self, key, o):
        n = o["n"]
        if key in OUTSIDE:
            return (3 if key.startswith(("dozen", "col")) else 2) if OUTSIDE[key](n) else 0
        nums = _nums(key)
        return 36 // len(nums) if nums and n in nums else 0

    def describe(self, o):
        return f"The ball lands on {o['n']} {o['colour']}."

    def describe_short(self, o):
        return f"on {o['n']} {o['colour']}"

    def history_item(self, o):
        return {"n": o["n"], "colour": o["colour"]}


# ---- Money wheel ------------------------------------------------------------------------------------
# 54 segments. A bet on a number pays that many to one; the two specials pay 40 to one.
WHEEL_PAYS = {"1": 2, "2": 3, "5": 6, "10": 11, "20": 21, "ace": 41, "crown": 41}


def _wheel_segments():
    counts = {"1": 24, "2": 15, "5": 7, "10": 4, "20": 2, "ace": 1, "crown": 1}
    # Spread each symbol evenly round the wheel (rarest placed first), like a real one.
    slots = [None] * 54
    for sym in ["ace", "crown", "20", "10", "5", "2", "1"]:
        n = counts[sym]
        free = [i for i, v in enumerate(slots) if v is None]
        offset = {"ace": 0, "crown": 27, "20": 13, "10": 6, "5": 3, "2": 1, "1": 0}[sym]
        for k in range(n):
            want = (offset + round(k * 54 / n)) % 54
            pick = min(free, key=lambda i: min((i - want) % 54, (want - i) % 54))
            slots[pick] = sym
            free.remove(pick)
    return slots


SEGMENTS = _wheel_segments()


class MoneyWheel(RoundTable):
    id = "wheel"
    name = "Money Wheel"
    tables = {"casino-wheel-1": "Money Wheel"}
    spin_seconds = 8

    def valid(self, key):
        return key in WHEEL_PAYS

    def draw(self, s):
        i = random.randrange(54)
        return {"i": i, "sym": SEGMENTS[i]}

    def pays(self, key, o):
        return WHEEL_PAYS[key] if key == o["sym"] else 0

    def describe_short(self, o):
        sym = o["sym"]
        return "on the ACE" if sym == "ace" else "on the Crown" if sym == "crown" else "on $" + sym

    def describe(self, o):
        sym = o["sym"]
        return f"The wheel stops on {'the ACE' if sym == 'ace' else 'the Crown' if sym == 'crown' else '$' + sym}."

    def history_item(self, o):
        return o["sym"]

    def table_view(self, room, s, pid):
        return {**super().table_view(room, s, pid), "segments": SEGMENTS}


# ---- Baccarat (punto banco) --------------------------------------------------------------------------
def _val(card):
    r = card[0]
    return 1 if r == "A" else 0 if r in "TJQK" else int(r)


def _total(cards):
    return sum(_val(c) for c in cards) % 10


BACCARAT_PAYS = {"player": 2, "banker": 1.95, "tie": 9, "ppair": 12, "bpair": 12}


class Baccarat(RoundTable):
    id = "baccarat"
    name = "Baccarat"
    tables = {"casino-baccarat-1": "Baccarat"}
    spin_seconds = 8
    history_len = 90           # the scoreboards (bead plate, big road) show the shoe so far, like a real table

    def valid(self, key):
        return key in BACCARAT_PAYS

    def draw(self, s):
        if len(s.get("shoe") or []) < 30:
            s["shoe"] = shoe(8)
        deck = s["shoe"]
        p = [deck.pop(), deck.pop()]
        b = [deck.pop(), deck.pop()]
        order = [("p", p[0]), ("b", b[0]), ("p", p[1]), ("b", b[1])]
        pt, bt = _total(p), _total(b)
        if pt < 8 and bt < 8:                       # no natural: the drawing rules
            third = None
            if pt <= 5:
                third = deck.pop()
                p.append(third)
                order.append(("p", third))
            if third is None:
                draw_b = bt <= 5
            else:
                v = _val(third)
                draw_b = (bt <= 2 or (bt == 3 and v != 8) or (bt == 4 and 2 <= v <= 7)
                          or (bt == 5 and 4 <= v <= 7) or (bt == 6 and v in (6, 7)))
            if draw_b:
                c = deck.pop()
                b.append(c)
                order.append(("b", c))
        pt, bt = _total(p), _total(b)
        winner = "player" if pt > bt else "banker" if bt > pt else "tie"
        return {"player": p, "banker": b, "pt": pt, "bt": bt, "winner": winner, "order": order,
                "ppair": p[0][0] == p[1][0], "bpair": b[0][0] == b[1][0]}

    def pays(self, key, o):
        if key in ("player", "banker"):
            if o["winner"] == "tie":
                return 1                            # a tie hands Player and Banker bets back
            return BACCARAT_PAYS[key] if o["winner"] == key else 0
        if key == "tie":
            return 9 if o["winner"] == "tie" else 0
        return 12 if o[key] else 0

    def paid_back(self, s, pid, key, amount, o):
        """A Banker win pays 95 cents on the dollar. Whole dollars only, so the cents that don't make a dollar are kept
        for you (s["carry"], in cents) and added to your next Banker win: over a night it comes to exactly 5%, and a
        $1 Banker bet isn't a free loss any more (it used to pay $1.95 rounded down = just the stake back)."""
        if key != "banker" or o["winner"] != "banker":
            return super().paid_back(s, pid, key, amount, o)
        carry = s.setdefault("carry", {})
        cents = amount * 195 + carry.get(pid, 0)
        carry[pid] = cents % 100
        return cents // 100

    def table_view(self, room, s, pid):
        return {**super().table_view(room, s, pid), "carry": (s.get("carry") or {}).get(pid, 0)}

    def describe_short(self, o):
        w = o["winner"]
        return "on a tie" if w == "tie" else f"on {w.capitalize()} ({o['pt']} to {o['bt']})"

    def describe(self, o):
        w = o["winner"]
        head = "It's a tie" if w == "tie" else f"{w.capitalize()} wins"
        return f"{head}: Player {o['pt']}, Banker {o['bt']}."

    def history_item(self, o):
        return {"w": o["winner"][0], "pt": o["pt"], "bt": o["bt"], "pp": o["ppair"], "bp": o["bpair"]}
