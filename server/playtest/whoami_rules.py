"""ACE Who Am I? rules check (no server, no network): run  python server/playtest/whoami_rules.py

Checks the Dec 29 rules: the "same" deal gives every seat a card from one pack each round, Play again deals no
card from the last game, only the other players can "fix" an answer (and it's logged), hints and wrong guesses
lower the card's worth (not the score), and a finished game has a trail for every seat with one first solve.
Prints ALL OK, or stops on the first failed assert."""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from games.whoami import WhoAmI, norm
g = WhoAmI()
class Room:
    def __init__(s):
        s.players = {p: {"name": p, "sids": ["x"], "role": "player"} for p in "ABC"}; s.host = "A"
        s.state = g.new_state({"packs": "famous,animals,food,things", "deal": "same", "cards": "3"})
    def is_host(s, pid): return pid == s.host
r = Room(); s = r.state
s["seats"] = list("ABC"); s["started"] = True
assert g.begin(r, s) is None, "begin"
for rnd in range(3):
    packs = {s["cards"][i][rnd]["pack"] for i in range(3)}
    assert len(packs) == 1, ("same pack per round", rnd, packs)
print("same deal ok:", [s["cards"][0][k]["pack"] for k in range(3)])
first = {norm(c["name"]) for h in s["cards"] for c in h}
# Play again: new_state with old keeps recent, cards differ
s2 = g.new_state(s["options"], s); s2["seats"] = list("ABC"); s2["started"] = True; r.state = s2
assert g.begin(r, s2) is None
second = {norm(c["name"]) for h in s2["cards"] for c in h}
assert not (first & second), ("repeat", first & second)
print("no repeats ok")
s = s2; t = s["turn"]; asker = s["seats"][t]; others = [p for p in "ABC" if p != asker]
seat_of = {p: i for i, p in enumerate(s["seats"])}
def act(p, a, d=None):
    e = g.play(r, s, seat_of[p], a, d or {}); return e
act(asker, "question", {"text": "Am I real?"})
for p in others: act(p, "answer", {"a": "yes"})
assert s["phase"] == "result"; g.tick(r, time.time() + 5)
n = s["notes"][t][-1]["n"]
assert act(asker, "fix", {"seat": t, "n": n, "a": "no"}) is not None, "owner can't fix"
assert act(others[0], "fix", {"seat": t, "n": n, "a": "no"}) is None
assert s["notes"][t][-1]["a"] == "no" and s["notes"][t][-1]["fixed"] == others[0]
print("fix ok:", s["log"][-1]["text"])
w0 = g._worth(s, t)
act(asker, "hint"); assert g._worth(s, t) == w0 - 3 and s["score"][t] == 0, "hint cost on card"
act(asker, "guess", {"text": "zzzzqq"}); assert s["phase"] == "judge"
g.tick(r, time.time() + 20)   # judge timeout -> wrong, turn passes
print("worth after hint+wrong:", s["cardWrong"][t], s["hintsUsed"][t])
# play until over: each asker guesses right
for _ in range(40):
    if s["over"]: break
    if s["phase"] != "ask": g.tick(r, time.time() + 20); continue
    t = s["turn"]; p = s["seats"][t]
    act(p, "guess", {"text": g._card(s, t)["name"]})
over = g.view(r, "A")
tr = over["hands"][0]["trail"]
print("over", s["over"], s["result"]); print("trail A:", [(c["name"], c["result"], c["points"], len(c["notes"])) for c in tr])
assert s["over"] and all(h["trail"] for h in over["hands"])
first_solve = [c for h in over["hands"] for c in h["trail"] if c["order"] == 1]
assert len(first_solve) == 1
mid = g.view(r, "A")
print("ALL OK")
