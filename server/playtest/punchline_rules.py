"""ACE Punchline rules check (no server, no network): run  python server/playtest/punchline_rules.py

Plays whole games against the rules in server/games/punchline.py with fake players and checks the Dec 29 parts:
- the hidden Last Laugh packs ([_three], [_letters]) are never offered as tickable packs, and no prompt is in twice;
- a prompt swap works once a game, only while nobody has answered it, and not in the Last Laugh;
- Three of a kind wants three answers (typed as a list or one line split by "/"), Initials checks the letters
  (filler words like "the" are allowed) and "Pick for me" fits both styles;
- the Last Laugh's gold/silver/bronze picks: never your own, tap again to take back, points 300/200/100;
- a finished game has every matchup in its history, awards, and views that the chest menus can still read.
Prints ALL OK, or stops on the first failed assert."""
import os, random, re, sys, tempfile, time
tmp = tempfile.mkdtemp()
os.environ["ACE_SHOWBOOK_DIR"] = tmp            # keep the real show records out of it
os.environ["ACE_PUNCHLINE_DIR"] = tmp
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from games import punchline as P
from games.punchline import Punchline, initials

g = Punchline()


class Room:
    def __init__(self, names, options):
        self.players = {p: {"name": p, "sids": ["x"], "role": "player"} for p in names}
        self.host = names[0]
        self.state = g.new_state(options)

    def is_host(self, pid):
        return pid == self.host


# ---- packs -------------------------------------------------------------------------------------
packs = P.load_packs()
assert "_three" in packs and "_letters" in packs, "hidden Last Laugh packs missing"
keys = [k for k, _ in g.options["pack"]]
assert not any(k.startswith("_") for k in keys), ("hidden pack offered", keys)
seen = {}
for k, p in packs.items():
    for t in p["prompts"]:
        n = re.sub(r"[^a-z0-9]", "", t.lower())
        assert n not in seen, ("prompt twice", t, k, seen.get(n))
        seen[n] = k
print("packs ok:", ", ".join(f"{k} {len(p['prompts'])}" for k, p in packs.items()))

# ---- initials ----------------------------------------------------------------------------------
assert "GPT" in initials("Goblins Pay Taxes") and "GPT" in initials("The Goblins of Party Town")
assert "GPT" not in initials("Goblins taxes")


CLOCK = [time.time()]


def later():
    """A fake clock that jumps past every phase's time limit (the game sets limits from the time it's given)."""
    CLOCK[0] += 1000
    return CLOCK[0]


def play_game(final, names="ABCD", rounds="1", check=True):
    r = Room(list(names), {"pack": "league,clan,everyday", "rounds": rounds, "time": "60", "final": final})
    s = r.state
    s["seats"] = list(names)
    s["started"] = True
    assert g.begin(r, s) is None
    g.tick(r, later())                                # ready -> round 1
    assert s["phase"] == "write", s["phase"]
    a = names[0]
    mine = g._my_matches(s, a)
    if check:
        # Swap: once a game, only while nobody has answered.
        before = mine[0]["prompt"]
        assert g.play(r, s, a, "swap", {"prompt": 0}) is None
        assert mine[0]["prompt"] != before or len(s["pool"]) < 3, "swap didn't change the prompt"
        assert g.play(r, s, a, "swap", {"prompt": 1}) is not None, "second swap allowed"
        other = [q for q in mine[1]["authors"] if q != a][0]
        g.play(r, s, other, "answer", {"prompt": [m for m in g._my_matches(s, other)].index(mine[1]), "text": "hello"})
        s["swaps"][a] = 0
        assert g.play(r, s, a, "swap", {"prompt": 1}) is not None, "swap after an answer allowed"
    for p in names:                                   # everyone answers both prompts (D presses Pick for me)
        for k, m in enumerate(g._my_matches(s, p)):
            if p == names[-1]:
                g.play(r, s, p, "pick_for_me", {"prompt": k})
            elif not m["ans"].get(p):
                assert g.play(r, s, p, "answer", {"prompt": k, "text": f"{p} joke {k} {random.random():.4f}"}) is None
    g.tick(r, time.time())                            # all written -> first vote
    while s["phase"] in ("vote", "reveal", "scores"):
        if s["phase"] == "vote":
            m = s["matches"][s["mi"]]
            for p in names:
                if p not in m["authors"]:
                    g.play(r, s, p, "vote", {"choice": 0})
        g.tick(r, later())
    assert s["phase"] == "final_write", s["phase"]
    f = s["final"]
    kind = f["kind"]
    if check:
        assert g.play(r, s, a, "swap", {"prompt": 0}) is not None, "swap allowed in the Last Laugh"
    for i, p in enumerate(names):
        if p == names[-1]:
            assert g.play(r, s, p, "pick_for_me", {"prompt": 0}) is None
            continue
        if kind == "three":
            if check and i == 0:
                assert g.play(r, s, p, "answer", {"prompt": 0, "parts": ["one", "two"]}) is not None, "two of three ok"
            data = {"prompt": 0, "parts": ["x", "y", f"z{i}"]} if i % 2 else {"prompt": 0, "text": f"cats / dogs / mice {i}"}
        elif kind == "letters":
            L = f["letters"]
            if check and i == 0:
                assert g.play(r, s, p, "answer", {"prompt": 0, "text": "Zz Zz Zz"}) is not None, "wrong letters ok"
            words = [c + "oo" for c in L]
            data = {"prompt": 0, "text": ("The " if i % 2 else "") + " ".join(words) + ("" if i % 2 else f" {L[-1]}x"[:0])}
        else:
            data = {"prompt": 0, "text": f"final {p}"}
        assert g.play(r, s, p, "answer", data) is None, (kind, data, g.play(r, s, p, "answer", data))
    if kind == "three":
        assert all(len(v.split("\n")) == 3 for v in f["ans"].values()), f["ans"]
    if kind == "letters":
        assert all(f["letters"] in initials(v) for v in f["ans"].values()), (f["letters"], f["ans"])
    g.tick(r, time.time())
    assert s["phase"] == "final_vote", s["phase"]
    # Medal picks: A taps 3 answers (never their own), taps the 2nd again to take it back, then re-adds.
    order = f["order"]
    others = [i for i, q in enumerate(order) if q != a]
    own = order.index(a)
    assert g.play(r, s, a, "vote", {"choice": own}) is not None, "own answer voted"
    for i in others:
        assert g.play(r, s, a, "vote", {"choice": i}) is None
    assert len(f["votes"][a]) == min(3, len(others))
    if check and len(others) >= 2:
        g.play(r, s, a, "vote", {"choice": others[1]})
        assert len(f["votes"][a]) == min(3, len(others)) - 1, "tap again didn't take it back"
        g.play(r, s, a, "vote", {"choice": others[1]})
    v = g.view(r, a)["final"]
    assert v["myVotes"] and v["myVote"] == v["myVotes"][0] and v["myPicks"] == min(3, len(others))
    for p in names[1:]:
        for i in [k for k, q in enumerate(order) if q != p][:3]:
            g.play(r, s, p, "vote", {"choice": i})
    g.tick(r, time.time())                            # everyone has handed out every medal -> reveal
    assert s["phase"] == "final_reveal", s["phase"]
    # Points: 300/200/100 per pick, halved for Pick for me.
    want = {q: 0 for q in order}
    for picks in f["votes"].values():
        for k, q in enumerate(picks):
            want[q] += P.MEDALS[k]
    for q in order:
        assert f["pts"][q] == (want[q] // 2 if q in f["safe"] else want[q]), (q, f["pts"], want)
    g.tick(r, later())
    assert s["over"], s["phase"]
    over = g.view(r, a)
    assert over["history"] and over["history"][-1]["final"], "no Last Laugh in the history"
    assert len(over["history"]) == len(names) * int(rounds) + 1, len(over["history"])
    assert isinstance(over["awards"], list)
    return r, s, over


for kind in ("classic", "three", "letters"):
    r, s, over = play_game(kind)
    print(f"{kind}: {s['result']} | awards: {[(x['title'], x['name']) for x in over['awards']]} | "
          f"night: {over['night'] and over['night']['text']!r}")

# 3 players: each Last Laugh voter can only pick 2 (never their own).
r, s, over = play_game("mix", names="ABC", check=False)
print("3 players ok:", s["final"]["kind"], {k: len(v) for k, v in s["final"]["votes"].items()})
assert all(len(v) == 2 for v in s["final"]["votes"].values())

# Longer game with bots doing the writing and voting.
r = Room(list("ABCDE"), {"pack": "skyblock,satisfactory,aussie,dnd,deadlock", "rounds": "2", "time": "60", "final": "mix"})
for p in "BCDE":
    r.players[p]["bot"] = True
s = r.state
s["seats"] = list("ABCDE")
s["started"] = True
assert g.begin(r, s) is None
import bridge_menus  # noqa: E402  (the chest-menu screens for Roblox/Minecraft)
t = time.time()
phases = set()
for _ in range(4000):
    if s["over"]:
        break
    t += 1
    g.tick(r, t)
    if s["phase"] not in phases:              # every phase's view must still build a chest menu
        phases.add(s["phase"])
        v = g.view(r, "A")
        v["game"] = "punchline"
        bridge_menus.build(v)
assert s["over"], ("bots stuck", s["phase"])
print("bots:", s["result"], "| matchups kept:", len(s["history"]))

v = g.view(r, "A")
v["game"] = "punchline"
bridge_menus.build(v)
print("chest menus ok for:", ", ".join(sorted(phases)))
print("ALL OK")
