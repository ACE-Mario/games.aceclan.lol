"""Rules test for ACE Crown Quest (server/games/crown.py). Runs in a few seconds, no server or browser needed:

    python server/playtest/crown_rules.py

Checks:
  1. The question bank (cards-and-boards/crown/questions.js): every line reads, 4 answers each, no answer twice in
     one question, no question twice, and every category has enough "## hard" questions for Crown questions.
  2. Fast gems: a right answer on any coloured square wins its gem, but not on a category you picked yourself.
  3. The table picks the Crown question: the next player picks, nobody else can, and the clock falls back to the
     crowned player's weakest category.
  4. Question stats count real players only, and "x% of ACE got this right" shows once enough people answered.
  5. All-time records keep people (not bots), crown a king per category, and never send anyone's player id.
  6. End-of-game awards.
  7. Game length: hundreds of all-bot games per option; fast gems must be clearly shorter than classic.
Saved files go to a temporary folder, never server/saved/.
"""
import os
import random
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

TMP = tempfile.mkdtemp(prefix="crown-test-")
os.environ["ACE_CROWN_SEEN"] = os.path.join(TMP, "seen.json")
os.environ["ACE_CROWN_STATS"] = os.path.join(TMP, "stats.json")
os.environ["ACE_CROWN_RECORDS"] = os.path.join(TMP, "records.json")

from games import crown as cq                              # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room for the rules: players (some bots) and state."""
    def __init__(self, n, bots=()):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"} if i not in bots else set(), "bot": i in bots,
                                  "role": "player", "team": None} for i in range(n)}
        self.state = None
        self._standing_in = None


def new_game(n=3, bots=(), **opts):
    g = cq.Crown()
    room = Room(n, bots)
    s = room.state = g.new_state(opts)
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def land(g, room, s, seat, node):
    """Put `seat` on `node` as if they'd just moved there."""
    s["turn"] = seat
    s["pos"][seat] = node
    g._land(room, s, seat)


def main():
    print("1. Question bank")
    packs = cq.load_crown_packs()
    check(sorted(packs) == sorted(cq.KEYS), "one pack per category")
    seen = set()
    for key, pack in packs.items():
        qs = pack["questions"]
        bad = [q["q"][:50] for q in qs if len(q["wrong"]) != 3]
        check(not bad, f"{pack['name']}: all {len(qs)} questions have 4 answers" + (f" (not: {bad[:3]})" if bad else ""))
        dup = [q["q"][:50] for q in qs if len({a.lower() for a in [q["right"]] + q["wrong"]}) != 4]
        check(not dup, f"{pack['name']}: no answer appears twice in a question" + (f" ({dup[:3]})" if dup else ""))
        hard = sum(1 for q in qs if q.get("hard"))
        check(hard >= 20, f"{pack['name']}: {hard} hard questions for Crown questions (want 20+)")
        for q in qs:
            t = q["q"].lower()
            check(t not in seen, f"not asked twice: {q['q'][:60]}") if t in seen else None
            seen.add(t)
    check(len(seen) >= 900, f"{len(seen)} questions in all (want 900+)")

    print("2. Fast gems")
    g, room, s = new_game(gemrule="any")
    node = next(n for n in range(cq.RING) if n % 6 and cq.KIND[n] in cq.KEYS)
    land(g, room, s, 0, node)
    check(s["phase"] == "question" and s["q"]["gem"], "a plain coloured square can win its gem")
    g._answer(room, s, 0, s["q"]["right"])
    check(cq.KIND[node] not in s["gems"][0], "the gem waits out the locked-in hold (no spoiler on the board)")
    s["settle"]["at"] = time.time() - 1
    g.tick(room, time.time())
    check(s["result"] == "gem" and cq.KIND[node] in s["gems"][0], "and then a right answer wins it")
    g._after_reveal(room, s)
    wild = next(n for n in range(cq.RING) if cq.KIND[n] == cq.WILD)
    land(g, room, s, 0, wild)
    missing = next(k for k in cq.KEYS if k not in s["gems"][0])
    g.play(room, s, 0, "pick", {"cat": missing})
    check(not s["q"]["gem"], "a category you picked yourself can't win a gem")
    g, room, s = new_game()
    land(g, room, s, 0, node)
    check(not s["q"]["gem"], "classic rule: a plain square never wins a gem")
    g, room, s = new_game(gems="3")
    s["gems"][0] = [k for k in cq.KEYS if k != cq.VAULT[0]][:3]
    land(g, room, s, 0, 0)
    check(not s["q"]["gem"], "no gem past the number needed (3 of 3 already: the vault can't make it 4/3)")

    print("3. The table picks the Crown question")
    g, room, s = new_game(crown="table")
    s["gems"][0] = list(cq.KEYS)
    s["record"][0]["science"] = [0, 3]                     # science is their weakest
    land(g, room, s, 0, cq.THRONE)
    check(s["phase"] == "rivalpick" and s["picker"] == 1, "landing on the Throne with every gem: the next player picks")
    check(bool(g.play(room, s, 2, "rivalpick", {"cat": "geo"})), "nobody else can pick")
    check(bool(g.play(room, s, 0, "rivalpick", {"cat": "geo"})), "the crowned player can't pick their own")
    g.play(room, s, 1, "rivalpick", {"cat": "sport"})
    check(s["phase"] == "question" and s["q"]["cat"] == "sport" and s["final"], "the pick becomes the Crown question")
    g, room, s = new_game(crown="table")
    s["gems"][0] = list(cq.KEYS)
    s["record"][0]["science"] = [0, 3]
    land(g, room, s, 0, cq.THRONE)
    s["until"] = time.time() - 1
    g.tick(room, time.time())
    check(s["phase"] == "question" and s["q"]["cat"] == "science", "out of time: their weakest category")
    g, room, s = new_game(crown="table", bots=(1,))
    s["gems"][0] = list(cq.KEYS)
    land(g, room, s, 0, cq.THRONE)
    check(g.bot_seat(room, s) == 1, "a bot picker picks for itself")
    g.bot_move(room, s, 1)
    check(s["phase"] == "question" and s["final"], "and the Crown question follows")

    print("4. Question stats")
    g, room, s = new_game(3, bots=(2,))
    land(g, room, s, 0, node)
    text = s["q"]["q"]
    s["guesses"] = {"1": s["q"]["right"], "2": s["q"]["right"]}     # seat 2 is a bot
    g._answer(room, s, 0, (s["q"]["right"] + 1) % 4)
    asked, right = cq.load_stats().get(text, [0, 0])
    check((asked, right) == (2, 1), f"one wrong answer + one right play-along counted, the bot's guess not ({asked}, {right})")
    data = {"Q?": [4, 1]}
    check(cq.right_rate("Q?", data) == 0.25 and cq.right_rate("Q?", {"Q?": [2, 1]}) is None,
          f"the rate shows from {cq.STATS_MIN} answers")

    print("5. All-time records")
    g, room, s = new_game(3, bots=(2,))
    s["record"][0]["geo"] = [5, 1]
    s["record"][1]["geo"] = [9, 0]
    s["best_streak"] = [4, 2, 7]
    g.finish(s, 0, "P0 wins")
    g._record(room, s, 0)
    view = cq.records_view("p1")
    names = [r["name"] for r in view["top"]]
    check(names == ["P0", "P1"], f"people only, winner first ({names})")
    check(view["kings"].get("geo", {}).get("name") == "P1", "P1 is the Geography king (9 of 9)")
    check(view["me"]["rank"] == 2 and "pid" not in view["me"], "your own line, with no player ids sent")
    check(all("pid" not in r for r in view["top"]), "no player ids on the board")

    print("6. Awards")
    s["fastest"] = [3.2, 1.1, None]
    s["along"] = [0, 3, 1]
    s["cracked"] = [{"q": "Hard one?", "rate": 0.2}, None, None]
    awards = {a["title"]: a for a in g._awards(room, s)}
    check(awards.get("Hot streak", {}).get("who") == [2], "longest streak (7) is the bot's")
    check(awards.get("Quickest draw", {}).get("who") == [1], "fastest right answer")
    check(awards.get("Armchair expert", {}).get("who") == [1], "most play-along guesses right")
    check("20%" in awards.get("Toughest nut cracked", {}).get("what", ""), "toughest question cracked")

    print("7. Game length (all-bot games)")
    random.seed(7)

    def play(**opts):
        g, room, s = new_game(4, bots=(0, 1, 2, 3), **opts)
        questions = 0
        for _ in range(5000):
            if s["over"]:
                return questions, s["rolls"]
            if s["phase"] == "reveal":
                g._after_reveal(room, s)
                continue
            if s["phase"] == "question":
                s["asked"] -= 10                          # the bot "thinks" for a few seconds first
                questions += 1
            seat = s["picker"] if s["phase"] == "rivalpick" else s["turn"]
            err = g.bot_move(room, s, seat)
            if err:
                raise AssertionError(err)
        raise AssertionError("game never ended")

    def avg(n, **opts):
        runs = [play(**opts) for _ in range(n)]
        return sum(q for q, _ in runs) / n, sum(r for _, r in runs) / n

    # ~20 s a question (read, answer, reveal) + ~5 s a roll is close to a real game's pace
    mins = lambda q, r: (q * 20 + r * 5) / 60
    classic = avg(40)
    fast = avg(40, gemrule="any")
    table = avg(40, crown="table")
    quick3 = avg(40, gems="3", gemrule="any")
    for label, (q, r) in (("classic", classic), ("fast gems", fast), ("table picks", table), ("3 gems + fast", quick3)):
        print(f"        {label:14} {q:5.1f} questions, {r:5.1f} rolls, ~{mins(q, r):.0f} min")
    check(fast[0] < classic[0] * 0.7, "fast gems cuts a game by at least 30%")
    check(quick3[0] < fast[0], "3 gems + fast is quicker still")

    print()
    if FAILS:
        print(f"{len(FAILS)} check(s) failed.")
        sys.exit(1)
    print("All Crown Quest rules checks passed.")


if __name__ == "__main__":
    main()
