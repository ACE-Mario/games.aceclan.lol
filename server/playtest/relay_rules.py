"""Rules test for ACE Relay (server/games/relay.py). Runs in a second, no server or browser needed:

    python server/playtest/relay_rules.py

Checks:
  1. Every mode makes the right steps (Classic draw/guess, Flipbook frames, Copycat copies + a closing guess), for
     3 to 8 players and every chain length.
  2. Each player touches every chain once and never gets their own prompt back.
  3. Nobody is shown anything but their own task while drawing; Copycat's drawing to copy is only sent during the
     peek, and no pen strokes are taken while it's on screen.
  4. Whole games finish in every mode (with people who hand in, people who leave blanks, and one who walks out),
     and the playback can go back and forward in click pace.
  5. Reactions: only the allowed emoji, rate-limited, and dropped from the view after a few seconds.
  6. Awards: hearts, Eagle eye / Clearest drawer from spot-on guesses, the moment of the game.
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import relay as rl                              # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room for the rules: players, state, who leads."""
    def __init__(self, n):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"}, "role": "player", "team": None} for i in range(n)}
        self.state = None

    def is_host(self, pid):
        return pid == "p0"


def new_game(n=4, **opts):
    g = rl.Relay()
    room = Room(n)
    options = {"mode": "classic", "time": "80", "prompts": "own", "pace": "click", "length": "0", **opts}
    s = room.state = g.new_state(options)
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def do(g, room, seat, action, data=None):
    """A move by the player in `seat` through the real handle() (so base.py's checks run too)."""
    return g.handle(room, room.state["seats"][seat], action, data or {})


def doodle(g, room, seat, x=100):
    """A short pen line through the live messages, the way the page sends it."""
    pid = room.state["seats"][seat]
    g.relay(room, pid, {"k": "start", "c": "#000000", "w": 10, "x": x, "y": 100})
    g.relay(room, pid, {"k": "pts", "p": [x + 50, 150, x + 100, 120]})


def play_step(g, room, words=None):
    """Everyone hands in this step: text steps get `words(seat)`, drawing steps a doodle."""
    s = room.state
    kind = g._kind(s)
    for seat in range(s["n"]):
        if rl.is_drawing(kind):
            if kind == "copy":
                s["started_at"] -= rl.PEEK + 0.1          # skip past the peek
            doodle(g, room, seat, 100 + seat * 10)
            check_err = do(g, room, seat, "submit")
            assert check_err is None, check_err
        else:
            text = words(seat) if words else f"seat {seat} step {s['k']}"
            assert do(g, room, seat, "submit", {"text": text}) is None
    g.tick(room, time.time())


def main():
    print("1. Steps in every mode")
    expect = {
        ("classic", 4): ["write", "draw", "guess", "draw"],
        ("secret", 3): ["write", "draw", "guess"],
        ("animation", 5): ["write", "draw", "frame", "frame", "frame"],
        ("copycat", 5): ["write", "draw", "copy", "copy", "guess"],
        ("copycat", 3): ["write", "draw", "guess"],
    }
    for (mode, n), kinds in expect.items():
        got = [rl.kind_of(k, mode, n) for k in range(n)]
        check(got == kinds, f"{mode} with {n} steps: {got}")

    print("2. Every chain visited once, never your own prompt back")
    for n in range(3, 9):
        for length in ("0", "5"):
            g, room, s = new_game(n, length=length)
            ok = True
            for seat in range(n):
                chains = [g._chain(s, seat, k) for k in range(s["len"])]
                if len(set(chains)) != len(chains) or chains[0] != seat or seat in chains[1:]:
                    ok = False
            check(ok, f"{n} players, length {length}: each seat works on {s['len']} different chains")

    print("3. Secrets while drawing")
    g, room, s = new_game(4, mode="copycat")
    play_step(g, room)                                   # write
    view = g.game_view(room, s, 1)
    check(view["kind"] == "draw" and "prompt" in view["task"] and "strokes" not in view["task"],
          "drawing step: the drawer gets only the words")
    check(all("steps" not in g.game_view(room, s, i) for i in range(4)), "nobody gets any chain while playing")
    play_step(g, room)                                   # draw
    view = g.game_view(room, s, 2)
    check(view["kind"] == "copy" and view["task"]["strokes"] and view["task"]["peek"] > 0,
          "copy step: the drawing to copy is sent during the peek")
    before = len(s["drafts"][2]["strokes"])
    doodle(g, room, 2)
    check(len(s["drafts"][2]["strokes"]) == before, "copy step: no pen strokes taken while the drawing is showing")
    s["started_at"] -= rl.PEEK + 0.1
    view = g.game_view(room, s, 2)
    check(view["task"]["strokes"] == [] and view["task"]["peek"] == 0, "copy step: after the peek it's gone for good")
    doodle(g, room, 2)
    check(len(s["drafts"][2]["strokes"]) == 1, "copy step: drawing works once the peek is over")
    check(s["limit"] == max(rl.COPY_SECONDS_MIN, 60) + rl.PEEK, f"copy step clock: {s['limit']} s")

    print("4. Whole games in every mode")
    for mode in ("classic", "secret", "animation", "copycat"):
        for n in (3, 5, 7):
            g, room, s = new_game(n, mode=mode)
            guard = 0
            while s["phase"] == "play" and guard < 20:
                if s["k"] == 2 and n > 3:                # someone walks out with a blank
                    room.players["p1"]["sids"] = set()
                    room.players["p1"]["left_at"] = 0
                if g._kind(s) == "frame":
                    v = g.game_view(room, s, 0)
                    if "frame" not in v["task"] or not v["task"]["strokes"]:
                        check(False, f"{mode}: a flipbook frame comes with the frame before as onion skin")
                play_step(g, room)
                guard += 1
            check(s["phase"] == "show", f"{mode}, {n} players: reached the playback after {s['len']} steps")
            kinds = [st["kind"] for st in s["steps"][0]]
            check(kinds == [rl.kind_of(k, mode, s["len"]) for k in range(s["len"])], f"{mode}: chain 0 is {kinds}")
            # Back and forward in the playback
            do(g, room, 0, "next"); do(g, room, 0, "next")
            at = dict(s["show"])
            do(g, room, 0, "back")
            check(s["show"]["k"] == at["k"] - 1 or s["show"]["k"] < at["k"], f"{mode}: Back goes back a step")
            guard = 0
            while s["phase"] == "show" and guard < 200:
                do(g, room, 0, "next")
                guard += 1
            check(s["phase"] == "done" and s["over"], f"{mode}, {n} players: the playback reaches the end")
            v = g.game_view(room, s, 0)
            chains = v["summary"]["chains"]
            if mode == "animation":
                check(all(c["result"] == "" for c in chains), "flipbooks get no verdict")
            else:
                check(all(c["result"] in ("made", "close", "lost") for c in chains), f"{mode}: every chain has a verdict")

    print("5. Reactions")
    g, room, s = new_game(3)
    for _ in range(3):
        play_step(g, room)
    check(s["phase"] == "show", "in the playback")
    check(do(g, room, 1, "react", {"e": "😂"}) is None and len(s["reacts"]) == 1, "a reaction is kept")
    do(g, room, 1, "react", {"e": "🔥"})
    check(len(s["reacts"]) == 1, "the same player can't react again straight away")
    do(g, room, 2, "react", {"e": "<script>"})
    check(len(s["reacts"]) == 1, "junk emoji are dropped")
    v = g.game_view(room, s, 0)
    check([r["e"] for r in v["reacts"]] == ["😂"], "reactions are in everyone's view")
    for r in s["reacts"]:
        r["t"] -= rl.REACT_KEEP + 1
    check(g.game_view(room, s, 0)["reacts"] == [], "old reactions drop out of the view")

    print("6. Awards")
    g, room, s = new_game(3)
    play_step(g, room, lambda seat: ["A goose robbing a bank", "A cat on a bike", "A wizard in traffic"][seat])
    play_step(g, room)                                   # draw
    # Guesses: seat 2 gets chain 0's drawing (goose) and guesses it spot on
    guesses = {}
    for seat in range(3):
        c = g._chain(s, seat)
        guesses[seat] = s["steps"][c][0]["text"] if seat == 2 else "no idea at all"
    play_step(g, room, lambda seat: guesses[seat])
    do(g, room, 1, "heart", {"chain": 0, "step": 0})       # P1 hearts P0's prompt (on screen in the playback)
    for _ in range(200):
        if s["phase"] != "show":
            break
        do(g, room, 0, "next")
    v = g.game_view(room, s, 0)["summary"]
    keys = {a["key"]: a for a in v["awards"]}
    check("eye" in keys and keys["eye"]["seats"] == [2], f"Eagle eye goes to the spot-on guesser ({keys.get('eye')})")
    check("clear" in keys and keys["clear"]["seats"] == [1], f"Clearest drawer goes to who drew it ({keys.get('clear')})")
    check(v["best"] and v["best"]["seat"] == 0 and v["best"]["hearts"] == 1, f"moment of the game: {v['best']}")
    check(v["chains"][0]["result"] == "made", "chain 0 made it")

    print("\n" + (f"{len(FAILS)} FAILED" if FAILS else "all passed"))
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
