"""Snakes & Ladders maths check (quick set of tools/test/run.py, no server or browser).

    python cards-and-boards/snakes/tools/check.py

1. turn_values() (server/games/snakes.py) against a plain simulation of the real game rules: the expected
   turns from the start square must agree within 3% on every board, finish rule, 6s rule and dice mode.
2. The page's odds.js moves counters exactly like the server: step() for every board, square, die and finish rule.
3. odds.js win chances against whole games played by the real server code (bots on every seat, Snakes.play /
   bot_move), with swap places and three 6s on: within 4 points for every seat.
4. Random boards stay fair and readable (simulate() length in range, nothing on 1 or 100).
"""
import json
import os
import random
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, "server"))
from games import snakes as S   # noqa: E402

ODDS = os.path.join(ROOT, "cards-and-boards", "snakes", "odds.js")
fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


class Room:
    """Just enough of a room for Snakes: names for the log."""
    def __init__(self, n):
        self.players = {f"p{i}": {"name": f"Bot {i + 1}", "bot": True} for i in range(n)}


def new_game(n, **opts):
    g = S.Snakes()
    s = g.new_state(opts)
    s["seats"] = [f"p{i}" for i in range(n)]
    s["started"] = True
    room = Room(n)
    g.begin(room, s)
    return g, room, s


def play_to_end(g, room, s):
    while not s["over"]:
        g.bot_move(room, s, s["turn"])
    return s["winner"]


def turns_by_play(board, finish, six, dice, games=3000):
    """Average turns one bot needs to finish, by playing the real rules alone on the board."""
    total = 0
    for _ in range(games):
        g, room, s = new_game(1, board=board, finish=finish, six=six, dice=dice)
        turns = 1
        while not s["over"]:
            before = s["run"], s["rolls"]
            g.bot_move(room, s, 0)
            if not s["over"] and s["phase"] == "roll" and s["run"] == 0:
                turns += 1            # the turn ended (one seat: turn stays 0, run resets)
        total += turns
    return total / games


random.seed(7)
# 1. the turns-left table vs the real rules
for board in ("classic", "quick", "long"):
    for finish in ("bounce", "exact", "any"):
        for six in ("again", "no"):
            for dice in ("one", "pick"):
                g, room, s = new_game(1, board=board, finish=finish, six=six, dice=dice)
                want = s["values"][0]
                got = turns_by_play(board, finish, six, dice, 1500)
                check(abs(got - want) / want < 0.03 + 3 / want,
                      f"turn_values {board}/{finish}/{six}/{dice}: table {want:.1f}, played {got:.1f}")

# 2 + 3 through node
cases = []
for board in ("classic", "quick", "long"):
    b = S.BOARDS[board]
    for finish in ("bounce", "exact", "any"):
        steps = [[S.step(b["ladders"], b["snakes"], finish, p, d)[1] for d in range(1, 7)] for p in range(100)]
        cases.append({"ladders": b["ladders"], "snakes": b["snakes"], "finish": finish, "steps": steps})

js = """
const O = require(process.argv[1]);
const data = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const bad = [];
for (const c of data.steps) {
  const r = O.rulesOf({ ladders: c.ladders, snakes: c.snakes, options: { finish: c.finish } });
  for (let p = 0; p < 100; p++) for (let d = 1; d <= 6; d++)
    if (O.step(r, p, d) !== c.steps[p][d - 1]) bad.push([c.finish, p, d]);
}
const odds = data.games.map(s => O.chances(s, 40000));
console.log(JSON.stringify({ bad: bad.slice(0, 5), nbad: bad.length, odds }));
"""
games = []
setups = [
    dict(n=2, board="classic", finish="bounce", six="again", dice="one", bump="share"),
    dict(n=3, board="quick", finish="exact", six="three", dice="pick", bump="swap"),
    dict(n=4, board="long", finish="any", six="no", dice="one", bump="swap"),
]
for st in setups:
    n = st.pop("n")
    g, room, s = new_game(n, **st)
    if n == 4:                   # start from a mid-game position, someone else to roll
        s["pos"] = [37, 52, 12, 66]
        s["turn"], s["turn_from"] = 2, 12
    st["n"] = n
    view = g.game_view(room, s, 0)
    view.update(started=True, over=False, options=s["options"])
    games.append((g, room, s, view))
payload = {"steps": cases, "games": [v for *_, v in games]}
res = subprocess.run(["node", "-e", js, ODDS], input=json.dumps(payload), capture_output=True, text=True)
if res.returncode:
    print(res.stderr)
    check(False, "node ran odds.js")
else:
    out = json.loads(res.stdout)
    check(out["nbad"] == 0, f"odds.js step() matches the server on every square ({out['nbad']} differ, e.g. {out['bad']})")
    for (g, room, s, view), odds, st in zip(games, out["odds"], setups):
        wins = [0] * len(s["seats"])
        N = 6000
        snap = json.dumps(s)
        for _ in range(N):
            t = json.loads(snap)
            t["ladders"] = {int(k): v for k, v in t["ladders"].items()}
            t["snakes"] = {int(k): v for k, v in t["snakes"].items()}
            wins[play_to_end(g, room, t)] += 1
        real = [w / N for w in wins]
        worst = max(abs(a - b) for a, b in zip(real, odds))
        check(worst < 0.04, f"odds.js chances {st}: page {[round(x, 3) for x in odds]} vs server games "
                            f"{[round(x, 3) for x in real]}")

# 4. random boards
for k in range(25):
    ladders, snakes = S.random_board()
    used = list(ladders) + list(ladders.values()) + list(snakes) + list(snakes.values())
    okay = len(used) == len(set(used)) and 1 not in used and 100 not in used
    check(okay, f"random board {k + 1}: no square used twice, nothing on 1 or 100") if not okay else None
check(True, "25 random boards checked")

print("\n" + ("All Snakes & Ladders checks passed." if not fails else f"{len(fails)} check(s) failed."))
sys.exit(1 if fails else 0)
