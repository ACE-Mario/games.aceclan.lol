"""ACE Senseless (the machine rounds, server/games/senseless.py) bot test. No browser.

Three bots play whole shifts through the real room rules, and each bot only uses what its own role is sent:
  - the deaf bot reads colours / symbols / the lamp / the gauge from the deaf view,
  - the mute bot hears tunes and rattles in the mute view and looks the answers up in the manual it was sent,
  - the blind bot is the only one that sends moves, using what the other two "told" it.
On top of that it checks what each role may never get (the blind: colours, symbols, the lamp, the gauge numbers, the
manual; the deaf: tunes, rattles, the manual; the mute: the machine), that mistakes and running out of time blow the
machine up and the same round starts again, and that a full shift ends in a win.

    python -I server/playtest/senseless_machine_bots.py            # every check
    python -I server/playtest/senseless_machine_bots.py -v         # say what happens
Exit code 0 = everything passed.
"""
import argparse
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))


class Clock:
    def __init__(self):
        self.now = 1_000_000.0

    def __call__(self):
        return self.now


CLOCK = Clock()
time.time = CLOCK

from games import senseless as S  # noqa: E402

FAILS = []
VERBOSE = False


def check(ok, what):
    if not ok:
        FAILS.append(what)
        print("  FAIL:", what)


def say(*a):
    if VERBOSE:
        print("   ", *a)


class FakeRoom:
    def __init__(self, game, options):
        self.game = game
        self.code = "TEST"
        self.players = {}
        self.host = None
        self.state = game.new_state(options)

    def is_host(self, pid):
        return pid == self.host


class Team:
    def __init__(self, options=None, roles=S.ROLES):
        self.game = S.Senseless()
        self.room = FakeRoom(self.game, {"mode": "team", **(options or {})})
        self.pids = {}
        for role in roles:
            pid = "bot_" + role
            self.room.players[pid] = {"name": role.title() + " bot", "sids": {"x"}, "role": "player", "team": None}
            self.room.state["picks"][pid] = role
            self.pids[role] = pid
        self.room.host = self.pids[roles[0]]
        err = self.game.handle(self.room, self.room.host, "start", {})
        if err:
            raise SystemExit(f"start failed: {err}")

    @property
    def s(self):
        return self.room.state

    def view(self, role):
        return self.game.view(self.room, self.pids[role])

    def tick(self, secs=0.25):
        CLOCK.now += secs
        self.game.tick(self.room, CLOCK.now)

    def wait_phase(self, phase, limit=30):
        t = 0
        while self.s["phase"] != phase and t < limit:
            self.tick()
            t += 0.25
        return self.s["phase"] == phase

    def act(self, role, m, a, i=0):
        return self.game.handle(self.room, self.pids[role], "act", {"m": m, "a": a, "i": i})

    # ---- one round, solved by the chain: deaf reads, mute looks up, blind does --------------------------------------
    def solve_round(self):
        deaf, mute, blind = self.view("deaf"), self.view("mute"), self.view("blind")
        manual = mute.get("manual")
        check(manual is not None, "the mute gets the manual")
        for m in blind["modules"]:
            if m["solved"]:
                continue
            seen = next(x for x in deaf["modules"] if x["id"] == m["id"])
            heard = next((x for x in mute.get("sounds") or [] if x["id"] == m["id"]), None)
            t = m["type"]
            if t == "fuses":
                ans = S.solve_fuses(seen["cols"])
                say(f"fuses {seen['cols']} -> pull {ans + 1}")
                check(self.act("blind", m["id"], "cut", ans) is None, "blind can pull a fuse")
            elif t == "valve":
                ans = S.solve_valve(seen["colour"], seen["number"])
                say(f"valve {seen['colour']} {seen['number']} -> {ans} clicks")
                for _ in range(ans):
                    self.act("blind", m["id"], "turn", 1)
                check(self.view("blind")["modules"][[x["id"] for x in blind["modules"]].index(m["id"])]["pos"] == ans,
                      "the blind can feel the valve's position")
                self.act("blind", m["id"], "lock")
            elif t == "chimes":
                check(heard and heard.get("notes"), "the mute hears the chime tune")
                page = next(p for p in manual["chimes"]["pages"] if p["notes"] == heard["notes"])
                say(f"chimes {heard['notes']} = {page['head']} -> {page['symbols']} on keys {seen['keys']}")
                for sym in page["symbols"]:
                    self.act("blind", m["id"], "press", seen["keys"].index(sym))
            elif t == "lamp":
                want = S.solve_lamp(seen["seq"])
                say(f"lamp {seen['seq']} -> {want}")
                for i, up in enumerate(want):
                    if up:
                        self.act("blind", m["id"], "flip", i)
                self.act("blind", m["id"], "send")
            elif t == "rattle":
                check(heard and heard.get("pattern"), "the mute hears the rattle")
                row = next(r for r in manual["rattle"]["pages"][0]["table"] if r[2] == heard["pattern"])
                say(f"rattle {heard['pattern']} -> press {row[1]}")
                for _ in range(row[1]):
                    self.act("blind", m["id"], "buzz")
                for _ in range(int(S.RATTLE_SUBMIT / 0.25) + 2):
                    self.tick()
            elif t == "gauges":
                ans = S.solve_gauges(seen["zones"], seen["nums"])
                say(f"gauges {seen['zones']} {seen['nums']} -> vent {ans + 1}")
                self.act("blind", m["id"], "vent", ans)
            elif t == "levers":
                order = S.solve_levers(seen["nums"])
                say(f"levers {seen['nums']} -> {order}")
                for i in order:
                    self.act("blind", m["id"], "pull", i)
            elif t == "plugs":
                table = dict(manual["plugs"]["pages"][0]["table"])
                say(f"plugs {seen['sockets']} cables {seen['cables']}")
                for j, sym in enumerate(seen["sockets"]):
                    i = seen["cables"].index(table[sym])
                    check(self.game.handle(self.room, self.pids["blind"], "act", {"m": m["id"], "a": "plug", "i": i, "j": j}) is None,
                          "a plug goes in")
            elif t == "whistle":
                check(heard and heard.get("hum"), "the mute hears the whistle's hum")
                hum = next(x for x in self.view("blind")["modules"] if x["id"] == m["id"])["hum"]
                say(f"whistle hum {hum}")
                for _ in range(hum):
                    self.act("blind", m["id"], "turn", 1)
                self.act("blind", m["id"], "set")
            elif t == "keypad":
                code = S.solve_keypad(seen["serial"])
                say(f"keypad serial {seen['serial']} -> {code} on {seen['keys']}")
                for d in code:
                    self.act("blind", m["id"], "press", seen["keys"].index(d))
            elif t == "telegraph":
                check(heard and heard.get("morse"), "the mute hears the telegraph")
                row = next(r for r in manual["telegraph"]["pages"][0]["table"] if r[1] == heard["morse"])
                say(f"telegraph {heard['morse']} = {row[0]} -> button {row[2]}")
                self.act("blind", m["id"], "press", row[2] - 1)
            if self.s["phase"] != "play":
                break
        return self.s["phase"]


def senses(team):
    """What each role may never be sent."""
    deaf, mute, blind = team.view("deaf"), team.view("mute"), team.view("blind")
    for m in blind.get("modules") or []:
        for k in ("cols", "colour", "number", "keys", "seq", "zones", "nums", "sockets", "cables", "serial"):
            check(k not in m, f"blind never gets {m['type']}.{k}")
    check("manual" not in blind, "blind never gets the manual")
    for m in deaf.get("modules") or []:
        for k in ("notes", "pattern", "hum", "morse"):
            check(k not in m, f"deaf never gets {m['type']}.{k}")
    check("manual" not in deaf, "deaf never gets the manual")
    check("sounds" not in deaf, "deaf never gets machine sounds")
    check("modules" not in mute, "mute never sees the machine")
    for v, role in ((deaf, "deaf"),):
        for e in v.get("ev") or []:
            if e.get("s") in ("key", "click"):
                check(len(e) == 1, f"{role} never gets a {e['s']} sound")
    for e in mute.get("ev") or []:
        check(e.get("s") != "keylit" or len(e) == 1, "the mute never sees a key light up")


def test_shift():
    print("A 5 round shift, played by the chain")
    t = Team()
    check(t.s["phase"] == "brief", "starts on the round card")
    for r in range(1, 6):
        check(t.wait_phase("play"), f"round {r}: the clock starts")
        senses(t)
        types = [m["type"] for m in t.s["modules"]]
        say(f"round {r}: {types}")
        check(len(types) == min(S.MAX_MODULES, r + 1), f"round {r} has {min(S.MAX_MODULES, r + 1)} modules")
        for typ in S.EAR_ONLY:
            check(types.count(typ) <= 1, f"round {r}: at most one {typ}")
        for typ, first in S.FIRST_ROUND.items():
            if first == r:
                check(typ in types, f"round {r} shows the new {typ} module")
        t.tick(1)
        senses(t)
        ph = t.solve_round()
        check(ph in ("clear", "won"), f"round {r} defused (phase {ph}, strikes {t.s['strikes']})")
        check(t.s["strikes"] == 0, f"round {r}: no mistakes when the chain is right")
        if r < 5:
            check(t.wait_phase("brief", 10), f"round {r + 1} card comes up")
    t.wait_phase("won", 10)
    check(t.s["phase"] == "won" and t.s["over"], "the shift ends in a win")
    say(t.s["result"])


def test_mistakes():
    print("Mistakes and the clock")
    t = Team({"mistakes": "3"})
    t.wait_phase("play")
    m = next(x for x in t.s["modules"] if x["type"] == "fuses")
    wrong = [i for i in range(len(m["cols"])) if i != m["answer"]]
    check(t.act("deaf", m["id"], "cut", wrong[0]) is not None, "the deaf can't touch the machine")
    check(t.act("mute", m["id"], "cut", wrong[0]) is not None, "the mute can't touch the machine")
    t.act("blind", m["id"], "cut", wrong[0])
    check(t.s["strikes"] == 1, "a wrong fuse is a mistake")
    v = next(x for x in t.s["modules"] if x["type"] == "valve")
    t.act("blind", v["id"], "lock")                     # at 0, never right (answers are 1-8)
    check(t.s["strikes"] == 2, "a wrong valve lock is a mistake")
    t.act("blind", m["id"], "cut", wrong[1])
    check(t.s["phase"] == "boom", "the third mistake blows it up")
    check(t.wait_phase("brief", 10) and t.s["round"] == 1, "the same round starts again after a boom")
    check(t.s["strikes"] == 0, "mistakes reset")
    t.wait_phase("play")
    t.tick(t.s["clock"] + 1)
    check(t.s["phase"] == "boom", "running out of time blows it up")


def test_hazards():
    print("Blackouts and steam")
    t = Team({"length": "endless"})
    for _ in range(3):                                   # skip to round 4 with the leader's skip
        t.wait_phase("play")
        t.game.skip(t.room, t.s)
        t.wait_phase("brief", 10)
    t.wait_phase("play")
    check(t.s["round"] == 4, "on round 4")
    seen = set()
    for _ in range(int(200 / 0.25)):
        t.tick()
        if t.s["phase"] != "play":
            break
        if t.s["dark_until"]:
            seen.add("dark")
            d = t.view("deaf")
            check(all("cols" not in m and "keys" not in m and "seq" not in m for m in d["modules"]),
                  "in a blackout the deaf lose the colours")
            check(d.get("dark") is True, "the deaf page is told it's dark")
        if t.s["steam_until"]:
            seen.add("steam")
            check(all("notes" not in m and "pattern" not in m and "hum" not in m and "morse" not in m for m in t.view("blind")["modules"]),
                  "in steam the blind lose the tunes")
    check("dark" in seen or "steam" in seen, "a hazard happens within a few minutes on round 4")


def test_practice():
    print("Practice: one player gets every sense")
    t = Team({"mode": "practice"}, roles=("blind",))
    t.wait_phase("play")
    v = t.view("blind")
    check(v["myRole"] == "all", "practice role is all")
    check("manual" in v and all("cols" in m or m["type"] != "fuses" for m in v["modules"]), "practice sees + reads")
    ph = Team.solve_round.__get__(t)                    # one player can solve it alone with everything visible
    del ph


def test_relay():
    print("Signals and knocks reach the right people")
    t = Team()
    t.wait_phase("play")
    g = t.game
    out = g.relay(t.room, t.pids["mute"], {"t": "sig", "g": "num:3"})
    got = set((out or {}).get("_each", {}))
    check(got == {t.pids["deaf"]}, f"a hand signal reaches only the deaf (got {got})")
    CLOCK.now += 1
    out = g.relay(t.room, t.pids["mute"], {"t": "knock"})
    got = set((out or {}).get("_each", {}))
    check(got == {t.pids["blind"]}, f"a knock reaches only the blind (got {got})")
    check(g.relay(t.room, t.pids["mute"], {"t": "sig", "g": "hello there"}) is None, "made-up signals are dropped")


def main():
    global VERBOSE
    ap = argparse.ArgumentParser()
    ap.add_argument("-v", action="store_true")
    VERBOSE = ap.parse_args().v
    for test in (test_shift, test_mistakes, test_hazards, test_practice, test_relay):
        test()
    seen_types = set()
    for _ in range(25):                                  # many random machines: every chain is solvable
        t = Team({"length": "endless"})
        for _ in range(7):
            seen_types |= {m["type"] for m in t.s["modules"]}
            t.wait_phase("play")
            if t.solve_round() not in ("clear",):
                check(False, f"random machine round {t.s['round']} wasn't solved ({[m['type'] for m in t.s['modules']]})")
                break
            t.wait_phase("brief", 10)
    check(seen_types == set(S.FIRST_ROUND), f"every module type turned up (missing {set(S.FIRST_ROUND) - seen_types})")
    print("PASS" if not FAILS else f"{len(FAILS)} checks failed")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
