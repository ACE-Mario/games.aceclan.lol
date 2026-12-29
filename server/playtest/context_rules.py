"""Rules test for ACE Out of Context (server/games/context.py). Runs in a few seconds, no server or browser needed:

    python server/playtest/context_rules.py

Checks:
  1. prompts.txt reads, has plenty of prompts per kind of round and no prompt twice.
  2. Room prompts: add / refuse duplicates / only the writer or leader removes / kept for the next game; they're
     dealt first, never back to whoever wrote them, and the results say whose prompt it was.
  3. Secrets: while twisting you see the quote, never the prompt; the show and the vote never say who twisted what.
  4. Laughs: not at your own twist, tap again takes it back, only pairings already shown; a tie on votes goes to the
     one with more laughs.
  5. Clean sweep: every vote (3+) on one pairing earns SWEEP_BONUS x the round number on top.
  6. No repeats: two games in a row deal different built-in prompts (showbook remembers what was played).
  7. A whole game of bots plus "people" finishes, with awards and the highlights reel.
preflight.py also plays whole bot games through the real server; this file checks the rules those can't prove.
"""
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs
os.environ["ACE_SHOWBOOK_DIR"] = tempfile.mkdtemp(prefix="ace-context-test-")    # never touch the real saves

from games import context as oc                            # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room: players (some bots), state, who leads."""
    def __init__(self, n, bots=()):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"} if i not in bots else set(), "bot": i in bots,
                                  "role": "player", "team": None} for i in range(n)}
        self.state = None

    def is_host(self, pid):
        return pid == "p0"


def start(g, room, **opts):
    """Start a game in this room with these options (the old state's room prompts carry over)."""
    old = room.state
    s = room.state = g.new_state({"rounds": "3", "picture": "off", **opts}, old=old)
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    g._advance(room, s, 0)                   # ready -> round 1 answer
    return s


def answer_all(g, room, s):
    for pid in s["entries"]:
        g.play(room, s, pid, "answer", {"text": f"answer from {pid}"})
    g._advance(room, s, 0)                   # -> twist


def twist_all(g, room, s):
    for p in s["pairs"]:
        g.play(room, s, p["twister"], "twist", {"text": f"twist by {p['twister']}"})
    g._advance(room, s, 0)                   # -> show


def show_all(g, room, s):
    while s["phase"] == "show":
        g._advance(room, s, 0)


def other_of(s):
    """Someone who didn't twist the second pairing (so only "not shown yet" can refuse their laugh)."""
    return next(p for p in s["seats"] if p != s["pairs"][1]["twister"])


def main():
    print("1. Prompt bank")
    bank = oc.load_prompts()
    for k in oc.ORDER + ["picture"]:
        n = len(bank.get(k, []))
        check(n >= 30, f"[{k}] has {n} prompts")
        check(len({x.lower() for x in bank[k]}) == n, f"[{k}] has no prompt twice")

    print("2. Room prompts")
    g = oc.OutOfContext()
    room = Room(4)
    room.state = g.new_state({})
    check(g.handle(room, "p1", "add_prompt", {"text": "What did {player} bring to the picnic?", "frame": "question"}) is None,
          "a player adds a prompt")
    check(g.handle(room, "p1", "add_prompt", {"text": "What did {PLAYER} bring to the picnic", "frame": "question"}) is not None,
          "the same prompt again is refused")
    check(g.handle(room, "p2", "add_prompt", {"text": "Pick a nice thing to say", "frame": "nope"}) is not None,
          "a bad round kind is refused")
    g.handle(room, "p1", "add_prompt", {"text": "What's on your shopping list?", "frame": "question"})
    g.handle(room, "p2", "add_prompt", {"text": "Something you'd say to a puppy", "frame": "occasion"})
    cid = room.state["custom"][0]["id"]
    check(g.handle(room, "p3", "remove_prompt", {"id": cid}) is not None, "someone else can't remove your prompt")
    view = g.view(room, "p1")
    check(len(view["custom"]) == 3 and view["custom"][0]["mine"], "the lobby view lists them, marking your own")
    s = start(g, room)
    got = {pid: e["pby"] for pid, e in s["entries"].items()}      # who wrote each dealt prompt (None = built-in)
    check(got["p1"] is None, "the writer isn't dealt their own prompt")
    dealt = sum(1 for by in got.values() if by == "p1")
    check(dealt == 2, f"both room question prompts were dealt first ({dealt} of 2)")
    answer_all(g, room, s)
    tv = g.view(room, "p0")["mine"]
    check("prompt" not in tv and tv["quote"], "while twisting you get the quote but not the prompt")
    twist_all(g, room, s)
    sv = g.view(room, "p0")
    check(all("twister" not in p and "prompt" not in p for p in sv["pairs"]), "the show hides who twisted it and the prompt")
    show_all(g, room, s)
    vv = g.view(room, "p0")
    check(s["phase"] == "vote" and all("twister" not in p for p in vv["pairs"]), "the vote hides who twisted what")
    g._advance(room, s, 0)
    rv = g.view(room, "p0")
    by = [p["pby"] for p in rv["pairs"] if p["pby"]]
    check(sorted(by) == ["P1", "P1"], f"the results say whose prompt it was ({by})")
    room.state["over"] = True
    s2 = room.state = g.new_state({}, old=room.state)
    check(len(s2["custom"]) == 3, "room prompts are kept for the next game")

    print("3. Laughs and the tie-break")
    room = Room(4)
    s = start(g, room)
    answer_all(g, room, s)
    twist_all(g, room, s)
    first = s["pairs"][0]
    check(g.play(room, s, first["twister"], "laugh", {"choice": 0}) is not None, "no laughing at your own twist")
    check(s["si"] == 0 and g.play(room, s, other_of(s), "laugh", {"choice": 1}) is not None, "can't laugh at a pairing not shown yet")
    other = next(p for p in room.players if p != first["twister"])
    g.play(room, s, other, "laugh", {"choice": 0})
    g.play(room, s, other, "laugh", {"choice": 0})
    check(not s["pairs"][0]["laughs"], "tapping again takes the laugh back")
    show_all(g, room, s)
    # Make a 2-2 tie between pairings 0 and 1, with more laughs on pairing 1.
    p0, p1 = s["pairs"][0], s["pairs"][1]
    voters = [v for v in room.players if v not in (p0["twister"], p1["twister"])]
    for v in voters:
        s["pairs"][0]["votes"][v] = 1
    s["pairs"][1]["votes"][p0["twister"]] = 1
    s["pairs"][1]["votes"]["px"] = 1          # a watcher
    for v in voters:
        g.play(room, s, v, "laugh", {"choice": 1})
    g._advance(room, s, 0)
    check(s["pairs"][1]["top"] and not s["pairs"][0]["top"], "a tie on votes goes to the pairing with more laughs")
    check(s["laughs_got"].get(p1["twister"]) == len(voters), "laughs are counted for Crowd favourite")

    print("4. Clean sweep")
    room = Room(5)
    s = start(g, room)
    answer_all(g, room, s)
    twist_all(g, room, s)
    show_all(g, room, s)
    target = s["pairs"][0]
    for v in room.players:
        if v != target["twister"]:
            g.play(room, s, v, "vote", {"choice": 0})
    before = s["scores"][target["twister"]]
    g._advance(room, s, 0)
    want = oc.TWIST_POINTS * 1 * 4 + oc.TOP_BONUS + oc.SWEEP_BONUS
    check(target["sweep"] and s["scores"][target["twister"]] - before == want,
          f"4 of 4 votes is a clean sweep worth {want} (got {s['scores'][target['twister']] - before})")

    print("5. No repeats across games")
    room = Room(6)
    a = start(g, room)
    first_game = {e["prompt"] for e in a["entries"].values()}
    room.state["over"] = True
    b = start(g, room)
    second_game = {e["prompt"] for e in b["entries"].values()}
    check(not (first_game & second_game), "the next game's first round deals different prompts")

    print("6. A whole game with bots")
    room = Room(5, bots=(2, 3, 4))
    s = start(g, room, rounds="2", picture="on")
    t = 0.0
    for _ in range(4000):
        if s["over"]:
            break
        t += 1.0
        for pid in ("p0", "p1"):               # the two "people" do their bit when it's their turn
            if s["phase"] == "answer" and pid in s["entries"] and not s["entries"][pid]["text"]:
                g.play(room, s, pid, "pick_for_me" if s["frame"] == "picture" else "answer",
                       {} if s["frame"] == "picture" else {"text": "a lovely day"})
            elif s["phase"] == "twist" and g._my_pair(s, pid) and not g._my_pair(s, pid)["twist"]:
                g.play(room, s, pid, "twist", {"text": "at a funeral"})
            elif s["phase"] in ("show", "vote") and s["pairs"]:
                g.play(room, s, pid, "laugh", {"choice": 0})
                if s["phase"] == "vote":
                    opts = g._options(s, pid)
                    g.play(room, s, pid, "vote", {"choice": opts[0]})
        g.tick(room, t + 10 ** 6 if s["phase"] in ("ready", "show", "results") else t)
    check(s["over"], "the game finished")
    fv = g.view(room, "p0")
    check(fv["reel"], "the end screen has the highlights reel")
    check(isinstance(fv["awards"], list) and any(a["key"] == "damage" for a in fv["awards"]), f"awards: {[a['title'] for a in fv['awards']]}")

    print()
    print("FAILED: " + "; ".join(FAILS) if FAILS else "All Out of Context rules checks passed.")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
