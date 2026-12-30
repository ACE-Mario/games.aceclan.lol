"""ACE Senseless level test: checks a level file, then three bots play it through the real room rules
(server/games/senseless_works.py, the old walk-around mode) using the level's `walkthrough` (party/senseless/SPEC.md section 2).

    python -I server/playtest/senseless_bots.py --level l1-sorting      # one level
    python -I server/playtest/senseless_bots.py --all                   # every level in levels/index.json
    python -I server/playtest/senseless_bots.py --all --senses           # also check what each role is sent

The bots walk cell by cell along the shortest floor path (closed doors, walls, pits without a bridge and live
beams are in the way), sending the same "mv" messages a page sends, and press things with the same actions.
A step that can't happen within 60 seconds of game time fails the level. Exit code 0 = every level passed.
"""
import argparse
import json
import os
import sys
import time
from collections import deque

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))


class Clock:
    def __init__(self):
        self.now = 1_000_000.0

    def __call__(self):
        return self.now


CLOCK = Clock()
time.time = CLOCK

from games import senseless_works as S  # noqa: E402  (the old walk-around levels, kept unregistered)

STEP_TIMEOUT = 60.0
MOVE_SECS = 0.45                     # game time per cell walked


class FakeRoom:
    def __init__(self, game):
        self.game = game
        self.code = "TEST"
        self.players = {}
        self.host = None
        self.state = game.new_state({"mode": "team"})

    def is_host(self, pid):
        return pid == self.host


class Fail(Exception):
    pass


class Run:
    def __init__(self, level_id, verbose=False):
        self.game = S.SenselessWorks()
        self.room = FakeRoom(self.game)
        self.v = verbose
        self.pids = {}
        for role in S.ROLES:
            pid = "bot_" + role
            self.room.players[pid] = {"name": role.title() + " bot", "sids": {"x"}, "role": "player", "team": None}
            self.room.state["picks"][pid] = role
            self.pids[role] = pid
        self.room.host = self.pids["blind"]
        self.level_id = level_id

    @property
    def s(self):
        return self.room.state

    def start(self):
        order = S.level_order()
        idx = order.index(self.level_id) if self.level_id in order else None
        g, room = self.game, self.room
        err = g.handle(room, room.host, "start", {})
        if err:
            raise Fail(f"start: {err}")
        if idx is None:                                  # not in the index yet: load it straight
            order.append(self.level_id)
            S.level_order = lambda: order
            idx = len(order) - 1
        if self.s["level_i"] != idx:
            before = {k: v["n"] for k, v in self.s["tp"].items()}
            err = g.load(self.s, idx)
            if err:
                raise Fail(err)
            # a page only moves when the teleport number changes, so a new level must never reuse one
            for k, n in before.items():
                if self.s["tp"][k]["n"] <= n:
                    raise Fail(f"teleport number didn't go up on level change ({n} -> {self.s['tp'][k]['n']})")

    def seat(self, role):
        return self.s["roles"] and next(int(k) for k, r in self.s["roles"].items() if r == role)

    def cell(self, role):
        p = self.s["pos"][str(self.seat(role))]
        return S.cell_of(p[0], p[2])

    def tick(self, secs=0.25):
        CLOCK.now += secs
        self.game.tick(self.room, CLOCK.now)

    # ---- walking ----
    def passable(self, c, r):
        s, g = self.s, self.game
        if not g.walkable(s, c, r) or g.is_pit(s, c, r):
            return False
        if any(v == [c, r] for v in s["crates"].values()):
            return False
        for tid, t in s["_lv"]["_things"].items():
            if t["type"] == "beam" and t["_cell"] == (c, r) and s["things"].get(tid):
                return False
        return True

    def path(self, start, goal):
        if start == goal:
            return [start]
        prev = {start: None}
        q = deque([start])
        while q:
            cur = q.popleft()
            for dc, dr in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (cur[0] + dc, cur[1] + dr)
                if n in prev or not (n == goal and self.game.walkable(self.s, *n) or self.passable(*n)):
                    continue
                prev[n] = cur
                if n == goal:
                    out = [n]
                    while prev[out[-1]] is not None:
                        out.append(prev[out[-1]])
                    return out[::-1]
                q.append(n)
        return None

    def put(self, role, c, r):
        k = str(self.seat(role))
        x, z = S.centre(c, r)
        n = (self.s["tp"].get(k) or {}).get("n")
        self.game.relay(self.room, self.pids[role], {"t": "mv", "p": [x, z, 0], "n": n, "m": 1})

    def walk_gen(self, role, goal):
        """A generator: one cell per yield, re-planning when the way is blocked."""
        goal = tuple(goal)
        waited = 0.0
        while self.cell(role) != goal:
            if self.s["phase"] != "play":
                return
            p = self.path(self.cell(role), goal)
            if not p or len(p) < 2:
                waited += MOVE_SECS
                if waited > STEP_TIMEOUT:
                    raise Fail(f"{role} can't find a way from {self.cell(role)} to {list(goal)}")
                yield
                continue
            waited = 0.0
            self.put(role, *p[1])
            yield

    def near_cell(self, t):
        """The floor cell to stand on to use a thing: its own cell, or the best walkable neighbour."""
        c, r = t["_cell"]
        if self.passable(c, r):
            return (c, r)
        for dc, dr in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            if self.passable(c + dc, r + dr):
                return (c + dc, r + dr)
        return (c, r)

    # ---- steps as generators ----
    def step_gen(self, step):
        s, g = self.s, self.game
        if "together" in step:
            gens = [self.step_gen(x) for x in step["together"]]
            while gens:
                for gen in list(gens):
                    try:
                        next(gen)
                    except StopIteration:
                        gens.remove(gen)
                yield
            return
        if "wait" in step:
            t0 = CLOCK.now
            while not s["things"].get(step["wait"]):
                if CLOCK.now - t0 > STEP_TIMEOUT:
                    raise Fail(f"waited 60 s for {step['wait']} to turn on")
                yield
            return
        if step.get("all") == "exit":
            exits = [(c, r) for r, row in enumerate(s["_lv"]["map"]) for c, ch in enumerate(row) if ch == "E"]
            exits += [t["_cell"] for t in s["_lv"]["_things"].values() if t["type"] == "exit"]
            if not exits:
                raise Fail("the level has no exit")
            gens = [self.walk_gen(role, exits[i % len(exits)]) for i, role in enumerate(S.ROLES)]
            while gens:
                for gen in list(gens):
                    try:
                        next(gen)
                    except StopIteration:
                        gens.remove(gen)
                yield
            return
        role = step.get("who")
        if role not in S.ROLES:
            raise Fail(f"step without a who: {step}")
        if "go" in step:
            yield from self.walk_gen(role, step["go"])
            return
        verb = next((v for v in ("press", "lever", "code", "set", "push") if v in step), None)
        if not verb:
            raise Fail(f"don't know this step: {step}")
        tid = step[verb]
        t = s["_lv"]["_things"].get(tid)
        if not t:
            raise Fail(f"{verb}: no thing called {tid}")
        pid = self.pids[role]
        if verb == "push":
            yield from self.push_gen(role, tid, tuple(step["to"]))
            return
        yield from self.walk_gen(role, self.near_cell(t))
        if verb in ("press", "lever"):
            self.use(pid, {"id": tid})
        elif verb == "code":
            for sym in list(s["codes"][tid]):
                self.use(pid, {"id": tid, "sym": sym})
                yield
            if not s["things"].get(tid):
                raise Fail(f"{tid}: the right code didn't open it")
        elif verb == "set":
            for _ in range(t["positions"] + 1):
                if s["things"].get(tid):
                    break
                self.use(pid, {"id": tid, "dir": 1})
                yield
            if not s["things"].get(tid):
                raise Fail(f"{tid}: turned all the way round and never hit the target")
        yield

    def push_gen(self, role, tid, to):
        s = self.s
        t0 = CLOCK.now
        while tuple(s["crates"][tid]) != to:
            if CLOCK.now - t0 > STEP_TIMEOUT:
                raise Fail(f"couldn't push {tid} to {list(to)}")
            c, r = s["crates"][tid]
            dc = (to[0] > c) - (to[0] < c)
            dr = (to[1] > r) - (to[1] < r) if dc == 0 else 0
            d = {(1, 0): "e", (-1, 0): "w", (0, 1): "s", (0, -1): "n"}[(dc, dr)]
            yield from self.walk_gen(role, (c - dc, r - dr))
            err = self.game.handle(self.room, self.pids[role], "push", {"id": tid, "dir": d})
            if err:
                raise Fail(f"push {tid} {d}: {err}")
            yield

    def use(self, pid, data):
        err = self.game.handle(self.room, pid, "use", data)
        if err:
            raise Fail(f"use {data}: {err}")

    def play(self):
        self.start()
        lv = self.s["_lv"]
        steps = lv.get("walkthrough") or []
        if not steps:
            raise Fail("no walkthrough in the level file")
        level_i = self.s["level_i"]
        for i, step in enumerate(steps):
            if self.v:
                print("   step", i + 1, json.dumps(step))
            for _ in self.step_gen(step):
                self.tick(MOVE_SECS)
            self.tick(0.3)
        for _ in range(4):
            self.tick()
        if not (self.s["phase"] in ("done", "won") or self.s["level_i"] != level_i or self.s["over"]):
            raise Fail("walkthrough finished but the level isn't cleared (is everyone on the exit?)")
        return {"secs": round(CLOCK.now), "falls": dict(self.s["falls"])}


def check_senses(level_id):
    """What each role is sent: no sign text / lights for the blind, no speaker tunes for the deaf."""
    run = Run(level_id)
    run.start()
    g, room, s = run.game, run.room, run.s
    problems = []
    for role in S.ROLES:
        v = g.view(room, run.pids[role])
        things = v["level"]["things"]
        if role == "blind":
            if any(t.get("type") in ("sign", "light") for t in things):
                problems.append("blind is sent a sign or light")
            if any("show" in t and t["show"] for t in things):
                problems.append("blind is sent a shown code")
        if role == "deaf":
            if any(t.get("play") or t.get("sound") for t in things):
                problems.append("deaf is sent a speaker tune")
    return problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--level", action="append", default=[])
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--senses", action="store_true")
    ap.add_argument("-v", "--verbose", action="store_true")
    a = ap.parse_args()
    ids = list(a.level)
    if a.all:
        ids += [i for i in S.level_order() if i not in ids]
    if not ids:
        ap.error("give --level ID or --all")
    bad = 0
    for lid in ids:
        try:
            S.load_level(lid)
        except (OSError, ValueError) as e:
            print(f"FAIL {lid}: level file: {e}")
            bad += 1
            continue
        try:
            res = Run(lid, a.verbose).play()
            extra = ""
            if a.senses:
                probs = check_senses(lid)
                if probs:
                    raise Fail("; ".join(probs))
                extra = ", senses OK"
            print(f"ok   {lid}: solved by bots, falls {res['falls']}{extra}")
        except Fail as e:
            print(f"FAIL {lid}: {e}")
            bad += 1
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
