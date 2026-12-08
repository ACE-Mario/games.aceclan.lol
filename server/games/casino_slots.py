"""ACE Casino slots: a bank of five-reel machines with one shared progressive jackpot.

Everyone in the slots room spins their own machine, but they all feed the same jackpot (JACKPOT_CUT of every spin)
and see each other's wins. 5 reels x 3 rows, 10 fixed paylines, pays left to right. The ACE logo is wild; gold
coins are scatters (3 anywhere pay 5x the bet, 4 pay 25x, 5 or more win the jackpot). Pays back roughly 93%.
"""
import random
import time

import wallet

from .casino_base import CasinoTable, money

WEIGHTS = {"J": 20, "Q": 19, "K": 17, "A": 15, "gem": 10, "bell": 8, "crown": 6, "seven": 4, "wild": 2.2, "coin": 2.6}
PAYS = {"J": (12, 35, 100), "Q": (12, 45, 125), "K": (18, 55, 150), "A": (22, 65, 200), "gem": (30, 100, 300),
        "bell": (40, 150, 500), "crown": (60, 250, 800), "seven": (100, 400, 1500), "wild": (200, 1000, 5000)}
LINES = [[1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
         [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [1, 0, 0, 0, 1], [1, 2, 2, 2, 1], [1, 0, 1, 2, 1]]
SCATTER = {3: 5, 4: 25}
BETS = (1, 2, 5, 10, 25, 50, 100, 250, 500, 1000)
JACKPOT_SEED = 2500
JACKPOT_CUT = 0.02
_SYMS = list(WEIGHTS)
_WTS = [WEIGHTS[k] for k in _SYMS]


def spin_grid():
    return [[random.choices(_SYMS, _WTS)[0] for _ in range(3)] for _ in range(5)]


def score(grid, bet):
    """-> (total paid, [line wins], coins). Each of the 10 lines plays a tenth of the bet."""
    wins, total = [], 0.0
    for n, line in enumerate(LINES):
        row = [grid[c][line[c]] for c in range(5)]
        best, sym, count = 0, None, 0
        k = 0
        while k < 5 and row[k] == "wild":
            k += 1
        if k >= 3:
            best, sym, count = PAYS["wild"][k - 3], "wild", k
        first = next((x for x in row if x != "wild"), None)
        if first and first != "coin":
            m = 0
            while m < 5 and row[m] in (first, "wild"):
                m += 1
            if m >= 3 and PAYS[first][m - 3] > best:
                best, sym, count = PAYS[first][m - 3], first, m
        if best:
            amount = best * bet / 10
            total += amount
            wins.append({"line": n, "sym": sym, "count": count, "amount": int(amount)})
    coins = sum(1 for col in grid for x in col if x == "coin")
    return int(total), wins, coins


class Slots(CasinoTable):
    id = "slots"
    name = "Slots"
    tables = {"casino-slots": "Slots"}

    def setup(self, s):
        s.update({"spins": {}, "recent": [], "n": 0})

    def act(self, room, s, pid, action, data):
        if action != "spin":
            return "Unknown move."
        try:
            bet = int(data.get("bet"))
        except (TypeError, ValueError):
            return "Pick a bet."
        if bet not in BETS:
            return "Pick a bet."
        last = s["spins"].get(pid)
        if last and time.time() - last["at"] < 1.2:
            return "The reels are still spinning."
        if not wallet.take(pid, bet, game=self.id):
            return f"You haven't got {money(bet)}. You have {money(wallet.balance(pid))}."
        wallet.jackpot_add(bet * JACKPOT_CUT, JACKPOT_SEED)
        grid = spin_grid()
        paid, wins, coins = score(grid, bet)
        jackpot = 0
        if coins >= 5:
            jackpot = wallet.jackpot_win(JACKPOT_SEED)
        elif coins in SCATTER:
            paid += SCATTER[coins] * bet
        total = paid + jackpot
        s["n"] += 1
        s["spins"][pid] = {"id": s["n"], "grid": grid, "bet": bet, "won": total, "wins": wins, "coins": coins,
                           "jackpot": jackpot, "at": time.time()}
        name = self.name_of(room, pid)
        if total:
            wallet.give(pid, total, bet, game=self.id)
        if jackpot:
            wallet.shout(pid, self.name, "hitting THE JACKPOT", jackpot)
            self._log(s, f"JACKPOT! {name} wins {money(jackpot)}!", "win")
        elif total >= bet * 20 and total - bet >= 100:
            self._log(s, f"{name} wins {money(total)} on a {money(bet)} spin.", "win")
            if total - bet >= 500:
                wallet.shout(pid, self.name, f"on a {money(bet)} spin", total - bet)
        if total > bet:
            s["recent"] = ([{"name": name, "won": total, "bet": bet, "at": time.time()}] + s["recent"])[:8]
        return None

    def table_view(self, room, s, pid):
        return {"spin": s["spins"].get(pid), "jackpot": wallet.jackpot(JACKPOT_SEED), "bets": BETS,
                "recent": s["recent"], "lines": LINES, "pays": PAYS, "scatter": SCATTER,
                "spinning": [{"name": self.name_of(room, q), "won": sp["won"]} for q, sp in s["spins"].items()
                             if q != pid and time.time() - sp["at"] < 30]}
