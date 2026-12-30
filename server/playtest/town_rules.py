"""Rules + secrets test for Town of ACE (server/games/town.py). No server, no browser: runs the rules directly.

    python server/playtest/town_rules.py

What it checks:
  1. Secrets: a villager's view never names another player's hidden role; whispers reach only the two players;
     the dead never learn who the Medium is; the Medium only hears what the dead said at night.
  2. Framer: a framed player looks like a wolf to the Seer that night; a Framer left alone in the pack starts killing.
  3. Executioner: their target executed = they win too (and the game goes on); target killed at night = they
     become the Jester.
  4. The lobby preview (roles that are sure to be in, extras that fit, balance score) matches the real deal.
  5. The day vote count shown to players is the one the server uses (someone who left doesn't count).
  6. Whole games with bots only, at every player count and with every extra role ticked, always finish.
It prints one line per check and exits 1 if any failed.
"""
import json
import os
import random
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                 # server/ on the path, like server.py runs it

# A pretend clock, so 2 minute days take no real time.
NOW = [1_000_000.0]
time.time = lambda: NOW[0]

from games import town as T  # noqa: E402  (after the clock swap on purpose)

FAILS = []
GAME = T.Town()
ALL_EXTRAS = ",".join(T.EXTRAS)


def check(ok, what):
    print(("ok    " if ok else "FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room: players (bots, or people the test plays by hand)."""
    def __init__(self, n, bots=False):
        self.players = {f"p{i}": {"name": f"P{i + 1}", "sids": {"x"}, "bot": bots, "role": "player", "team": None}
                        for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "p0"


def new_game(n, roles=None, bots=False, **options):
    """A started game. `roles` forces the deal (a list of role ids by seat) so a check can set up its scene."""
    room = Room(n, bots)
    opts = {"extras": "", "firstkill": "yes", "reveal": "yes", "deadsee": "no"}
    opts.update(options)
    s = room.state = GAME.new_state({k: str(v) for k, v in opts.items()})
    s["seats"] = list(room.players)
    s["started"] = True
    if roles:
        real = T.deal
        T.deal = lambda *a: list(roles)
        GAME.begin(room, s)
        T.deal = real
    else:
        GAME.begin(room, s)
    return room, s


def view(room, s, seat):
    return GAME.game_view(room, s, seat)


def end_phase(room, s):
    """Run the clock out on this phase."""
    NOW[0] = s["until"] + 0.01
    GAME.tick(room, NOW[0])


def to_phase(room, s, phase):
    for _ in range(40):
        if s["phase"] == phase:
            return
        end_phase(room, s)
    raise AssertionError("never reached " + phase)


# ---- 1. Secrets ------------------------------------------------------------------------------------------------
room, s = new_game(6, ["villager", "seer", "medium", "wolf", "villager", "healer"])
v = view(room, s, 0)
check(all(p["role"] is None for p in v["people"] if p["seat"] != 0), "a villager sees no one else's role")
to_phase(room, s, "day")
GAME.play(room, s, 1, "whisper", {"to": 2, "text": "I checked P4 secretword"})
seen = {i: "secretword" in json.dumps(view(room, s, i)) for i in range(6)}
check(seen[1] and seen[2] and not any(seen[i] for i in (0, 3, 4, 5)), "a whisper reaches only the two of them")
check("whispers to P3" in json.dumps(view(room, s, 4)), "everyone sees that P2 whispered to P3")
check("secretword" not in json.dumps(view(room, s, None)), "watchers don't see the whisper either")
check(GAME.play(room, s, 0, "whisper", {"to": 0, "text": "hi"}) is not None, "can't whisper to yourself")
# Kill P1 (a villager) so they're in the Graveyard; the dead talk by day and by night.
GAME._kill(room, s, 0, "executed by the town", NOW[0])
GAME.play(room, s, 0, "chat", {"text": "daytalk from the grave", "ch": "dead"})
to_phase(room, s, "night")
GAME.play(room, s, 0, "chat", {"text": "nighttalk from the grave", "ch": "dead"})
err = GAME.play(room, s, 2, "chat", {"text": "medium here hello", "ch": "dead"})
check(err is None, "the Medium can talk to the dead at night")
mv = json.dumps(view(room, s, 2))
check("nighttalk" in mv and "daytalk" not in mv, "the Medium hears only what the dead said at night")
dv = view(room, s, 0)
med = [m for m in dv["chat"] if m["kind"] == "medium"]
check(med and med[0]["seat"] is None and med[0]["name"] == "The Medium", "the dead don't learn who the Medium is")
check(GAME.play(room, s, 4, "chat", {"text": "x", "ch": "dead"}) is not None, "a living villager can't talk to the dead")
check("medium here" not in json.dumps(view(room, s, 4)), "the living don't hear the Medium's seance")

# ---- 2. Framer -------------------------------------------------------------------------------------------------
room, s = new_game(7, ["seer", "framer", "wolf", "villager", "villager", "villager", "healer"])
GAME.play(room, s, 1, "act", {"target": 3})          # frame P4
GAME.play(room, s, 0, "act", {"target": 3})          # the Seer checks P4
GAME.play(room, s, 2, "act", {"target": 5})          # the wolf kills P6
end_phase(room, s)
note = s["notes"][0][-1]["text"]
check("P4 is a WEREWOLF" in note, "a framed villager looks like a wolf to the Seer")
GAME._kill(room, s, 2, "executed by the town", NOW[0])          # the only killer is gone
to_phase(room, s, "night")
check(s["roles"][1] == "wolf", "a Framer left alone in the pack becomes a Werewolf")
room, s = new_game(7, ["seer", "framer", "wolf", "villager", "villager", "villager", "healer"])
check(GAME.play(room, s, 1, "act", {"target": 2}) is not None, "the Framer can't frame the pack")
GAME.play(room, s, 0, "act", {"target": 1})
end_phase(room, s)
check("P2 is a WEREWOLF" in s["notes"][0][-1]["text"], "the Framer looks like a wolf to the Seer")

# ---- 3. Executioner --------------------------------------------------------------------------------------------
room, s = new_game(6, ["executioner", "wolf", "villager", "villager", "seer", "healer"])
tgt = s["exeTarget"]["0"]
check(T.ROLES[s["roles"][tgt]]["team"] == "town", "the Executioner's target is one of the town")
check(view(room, s, 0)["role"].get("target") == tgt, "the Executioner is shown their target")
to_phase(room, s, "day")
for i in range(6):
    if i != tgt:
        GAME.play(room, s, i, "vote", {"target": tgt})
check(s["phase"] == "defence" and s["accused"] == tgt, "the target goes on trial")
to_phase(room, s, "judgement")
for i in range(6):
    if i != tgt:
        GAME.play(room, s, i, "judge", {"vote": "guilty"})
end_phase(room, s)
check(0 in s["alsoWon"] and not s["over"], "target executed: the Executioner wins and the game goes on")
room, s = new_game(6, ["executioner", "wolf", "villager", "villager", "seer", "healer"])
tgt = s["exeTarget"]["0"]
GAME.play(room, s, 1, "act", {"target": tgt})
end_phase(room, s)
check(s["roles"][0] == "jester", "target killed at night: the Executioner becomes the Jester")

# ---- 4. Lobby preview ------------------------------------------------------------------------------------------
for n in range(4, 17):
    for extras in ([], ["alpha", "framer"], T.EXTRAS):
        pv = T.preview(n, "auto", extras)
        dealt = T.deal(n, "auto", extras)
        wolves = sum(1 for r in dealt if T.ROLES[r]["team"] == "wolves")
        ok = pv["wolves"] == wolves and all(dealt.count(r) >= pv["fixed"].count(r) for r in set(pv["fixed"]))
        ok = ok and (len(dealt) - len(pv["fixed"]) - pv["villagers"] == pv["extrasFit"] or not extras)
        if not ok:
            check(False, f"preview matches the deal ({n} players, extras {extras})")
            break
    else:
        continue
    break
else:
    check(True, "the lobby preview matches the real deal at 4-16 players")
check(T.preview(3, "auto", []) is None, "no preview below 4 players")
check(-6 <= T.preview(8, "auto", [])["score"] <= 6, "a plain 8 player town scores near even")

# ---- 5. Vote count -------------------------------------------------------------------------------------------
room, s = new_game(6, ["villager", "villager", "villager", "wolf", "seer", "healer"])
to_phase(room, s, "day")
GAME.play(room, s, 0, "vote", {"target": 3})
room.players["p0"]["sids"] = set()
room.players["p0"]["left_at"] = NOW[0] - 999
v = view(room, s, 1)
check(v["people"][3]["votes"] == 0, "a vote from someone who left isn't shown as counting")

# ---- 6. Bot games ----------------------------------------------------------------------------------------------
random.seed(7)
bad, wins = [], {}
for n in range(4, 17):
    for extras in ("", ALL_EXTRAS):
        for _ in range(4):
            room, s = new_game(n, bots=True, extras=extras)
            for _step in range(20000):
                if s["over"]:
                    break
                NOW[0] += 0.5
                GAME.tick(room, NOW[0])
            if not s["over"]:
                bad.append((n, extras))
            wins[s["winner"]] = wins.get(s["winner"], 0) + 1
            for i in range(n):                       # every view must still serialise
                json.dumps(view(room, s, i))
check(not bad, f"every bot game finished ({sum(wins.values())} games; wins {wins})" + (f" stuck: {bad[:3]}" if bad else ""))

print()
print("All good." if not FAILS else f"{len(FAILS)} check(s) failed.")
sys.exit(1 if FAILS else 0)
