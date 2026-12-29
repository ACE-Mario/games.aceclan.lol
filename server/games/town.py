"""Town of ACE: a social deduction game (Werewolf / Town of Salem style), run by the server.

Every player gets a secret role. At night the wolves pick someone to kill while the town's special
roles act (the Seer checks someone, the Healer protects someone, and so on). By day everyone talks,
accuses, and can put someone on trial: the accused gets a defence, then the living vote guilty or
innocent. The town wins when every wolf is dead; the wolves win once they match the rest in number.

The server is the only one who knows the roles. Each player's view holds their own role, what they
learned at night, and (for wolves) who the other wolves are; nothing else secret leaves the server
until the game ends. Everything is kept by seat number (see base.SeatedGame), so the leader can hand
an away player's seat, role and all, to a watcher or a bot.

Bots (base.SeatedGame bots) play from what they could really know (see "What the bots think"): their own night
results, claims in the town chat, revealed roles and past trial votes. Town bots say what they found; wolf bots
hunt the claimers and sometimes fake a Seer claim.

Phases: night -> dawn -> day (-> defence -> judgement -> verdict, up to 3 trials a day) -> night ...
with a "hunter" phase whenever a Hunter dies and gets their last shot.

State, besides base.py's (every list / dict is by seat number):
    roles, alive, deaths        role ids (a Cursed who's bitten becomes "wolf"), who's alive, [{"seat", "day", "how", "phase"}]
    will, notes                 each seat's last will, and its private notes (role, night results)
    chat                        [{"ch": town|wolves|dead, "text", "kind", "seat", "name", "day"}]
    day, phase, until, started_at   the day number, the phase and its clock
    acts, wolfPicks             tonight's night actions {seat: target} and the wolves' kill votes
    votes, judge, accused, trials, dayLeft   day votes {seat: target or "skip"}, trial votes {seat: guilty|innocent},
                                who's on trial, trials so far today and the day time left when the trial began
    healLast, selfHealed, bullets, guilt, turned, mayor, hunters, shot   per-role bookkeeping
    lastJudge, trialLog, lastNight   the last verdict, every trial's votes, last night's dead
    history                     the true story of the night, shown when the game ends
    finds, claims, talk, noise, checked   what the bots know and believe (see "What the bots think")
    bots_due                    {seat: when that bot moves this phase, or "done"}; shorted = the night was cut short

Page -> server: chat ({text, ch}), will ({text}), act ({target}), vote ({target}), judge ({vote}), reveal (Mayor),
hunt ({target}). game_view sends each seat only what its role may know: its own role, notes and target; the pack and
the wolves' chat to wolves; dead chat to the dead; other roles only once revealed (or to everyone at the end).
"""
import random
import re
import time

from .base import SeatedGame

DAWN_SECONDS = 8
DEFENCE_SECONDS = 20
JUDGE_SECONDS = 15
VERDICT_SECONDS = 7
HUNTER_SECONDS = 20
MAX_TRIALS = 3
MAYOR_VOTES = 3
WILL_LEN = 400
VIGILANTE_BULLETS = 2
NIGHT_MIN = 6              # a night can only be cut short after this many seconds (so it doesn't flash by)...
NIGHT_SHORT = 4            # ...and then ends this many seconds after the last night power is used
JUDGE_SHORT = 2            # everyone has judged: the trial vote ends this soon
BOT_THINK = (2, 7)         # a bot moves this many seconds into each phase
BOT_RETHINK = (2, 5)       # a new claim in the chat: bots who already voted think again this soon

ROLES = {
    "villager": {"name": "Villager", "team": "town", "act": None,
                 "about": "No night power, just your wits and your vote. Find the wolves and vote them out."},
    "seer": {"name": "Seer", "team": "town", "act": "check",
             "about": "Each night, pick a player to check. You learn whether they're on the wolves' side."},
    "healer": {"name": "Healer", "team": "town", "act": "heal",
               "about": "Each night, protect a player from being killed. Not the same person two nights running; "
                        "yourself only once."},
    "hunter": {"name": "Hunter", "team": "town", "act": None,
               "about": "No night power, but when you die (night or day) you get one last shot: take someone with you."},
    "lookout": {"name": "Lookout", "team": "town", "act": "watch",
                "about": "Each night, watch a player's house. You see everyone who visited them."},
    "stunner": {"name": "Stunner", "team": "town", "act": "stun",
                "about": "Each night, stun a player so their night power fails. A stunned wolf's kill vote doesn't count."},
    "mayor": {"name": "Mayor", "team": "town", "act": None,
              "about": f"By day you can reveal yourself as the Mayor. After that your vote counts {MAYOR_VOTES} times, "
                       "but everyone knows who you are."},
    "vigilante": {"name": "Vigilante", "team": "town", "act": "shoot",
                  "about": f"From night 2 you can shoot someone at night ({VIGILANTE_BULLETS} bullets). Shoot one of the town "
                           "and you die of guilt."},
    "bodyguard": {"name": "Bodyguard", "team": "town", "act": "guard",
                  "about": "Each night, guard a player. If the wolves attack them, you fight off the attacker: the wolf "
                           "dies, and so do you."},
    "tracker": {"name": "Tracker", "team": "town", "act": "track",
                "about": "Each night, follow a player. You learn whose house they went to (if anyone's)."},
    "cursed": {"name": "Cursed", "team": "town", "act": None,
               "about": "You're on the town's side, but if the wolves attack you, you don't die: you turn into a "
                        "Werewolf and join the pack. You look like a villager to the Seer until then."},
    "medium": {"name": "Medium", "team": "town", "act": None,
               "about": "At night you can talk with the dead in the Graveyard (they see you only as \"the Medium\"). "
                        "Ask them what they knew."},
    "wolf": {"name": "Werewolf", "team": "wolves", "act": "kill",
             "about": "Each night the wolves agree on one player to kill. By day, blend in and steer the votes."},
    "alpha": {"name": "Alpha Wolf", "team": "wolves", "act": "kill",
              "about": "A wolf who looks innocent: the Seer sees you as one of the town."},
    "framer": {"name": "Framer", "team": "wolves", "act": "frame",
               "about": "A wolf who doesn't kill. Each night, frame someone: if the Seer checks them tonight, they look "
                        "like a wolf. If you're the last wolf standing, you start killing."},
    "executioner": {"name": "Executioner", "team": "neutral", "act": None,
                    "about": "You're given one target from the town. Get them executed by day and you win, whoever wins the "
                             "game. If they die any other way, you become the Jester."},
    "jester": {"name": "Jester", "team": "neutral", "act": None,
               "about": "You win if the town votes to execute you. Act suspicious, but not too suspicious."},
}
ACT_WORDS = {"check": "Check", "heal": "Protect", "watch": "Watch", "stun": "Stun", "kill": "Kill",
             "shoot": "Shoot", "guard": "Guard", "track": "Follow",
             "frame": "Frame"}
EXTRAS = ["hunter", "jester", "lookout", "stunner", "mayor", "alpha", "vigilante", "bodyguard", "tracker", "cursed",
          "medium", "framer", "executioner"]
WOLF_EXTRAS = ("alpha", "framer")      # extras that turn one of the dealt wolves into something else
# How much each role helps the town (+) or the wolves (-), in the spirit of the point values Werewolf moderators use
# to balance a deal. Only used for the lobby's "balance" meter: a rough guide, not a promise. 0 is an even game.
WEIGHTS = {"villager": 1, "seer": 7, "healer": 4, "hunter": 3, "lookout": 4, "stunner": 3, "mayor": 2,
           "vigilante": 4, "bodyguard": 3, "tracker": 4, "cursed": -2, "medium": 2,
           "wolf": -6, "alpha": -8, "framer": -7, "jester": -2, "executioner": -2}
WHISPER_LEN = 200
GOALS = {"town": "Find and execute every wolf.",
         "wolves": "Kill until the wolves match the rest of the town in number.",
         "neutral": "Get yourself executed by the town."}
NEUTRAL_GOALS = {"jester": "Get yourself executed by the town.",
                 "executioner": "Get your target executed by the town."}


def wolf_count(n):
    """Wolves for n players when the option is "auto": about 1 in 3.5, between 1 and 5."""
    return max(1, min(5, round(n / 3.5)))


def deal(n, wolves, extras):
    """Roles for n players: the wolves, a Seer and a Healer, then the extras ticked (as many as fit
    while keeping some plain villagers), and villagers for the rest."""
    roles = deal_unshuffled(n, wolves, extras)
    random.shuffle(roles)
    return roles


def deal_unshuffled(n, wolves, extras):
    """deal() before the final shuffle (the lobby's preview uses it too). When more extras are ticked than there's
    room for, which ones make it in is random."""
    w = wolf_count(n) if wolves == "auto" else max(1, min(int(wolves), (n - 1) // 2))
    roles = ["wolf"] * w
    # Wolf extras replace plain wolves, but there's always at least one wolf left who can kill (the Alpha kills too).
    k = 0
    for e in WOLF_EXTRAS:
        if e in extras and w >= 2 and k < w:
            roles[k] = e
            k += 1
    town = n - w
    specials = ["seer"] + (["healer"] if n >= 5 else [])
    room = max(0, town - max(1, town // 3) - len(specials))         # keep about a third plain villagers
    picks = [e for e in EXTRAS if e in extras and e not in WOLF_EXTRAS]
    random.shuffle(picks)
    specials += picks[:room]
    roles += specials[:town]
    roles += ["villager"] * (n - len(roles))
    return roles


def preview(n, wolves, extras):
    """What the lobby shows before the deal: the roles that are sure to be in (wolves, Seer, Healer, wolf extras),
    how many of the ticked town/neutral extras fit, and a balance score (sum of WEIGHTS, extras averaged)."""
    if n < Town.min_players:
        return None
    w = wolf_count(n) if wolves == "auto" else max(1, min(int(wolves), (n - 1) // 2))
    fixed = [r for r in deal_unshuffled(n, wolves, []) if r != "villager"]
    k = 0
    for e in WOLF_EXTRAS:                                # same swap as deal_unshuffled, without the random picks
        if e in extras and w >= 2 and k < w:
            fixed[fixed.index("wolf")] = e
            k += 1
    town = n - w
    specials = 1 + (1 if n >= 5 else 0)
    room = max(0, town - max(1, town // 3) - specials)
    ticked = [e for e in EXTRAS if e in extras and e not in WOLF_EXTRAS]
    fit = min(room, len(ticked))
    villagers = n - len(fixed) - fit
    score = sum(WEIGHTS[r] for r in fixed) + villagers * WEIGHTS["villager"]
    if ticked:
        score += fit * sum(WEIGHTS[e] for e in ticked) / len(ticked)
    return {"fixed": fixed, "extrasFit": fit, "extrasTicked": len(ticked), "villagers": villagers,
            "score": round(score, 1), "wolves": w}


class Town(SeatedGame):
    id = "town"
    name = "Town of ACE"
    min_players = 4
    max_players = 16
    bots = True
    bot_fill = 6
    multi = ("extras",)
    lobby_text = "Take a seat. Everyone gets a secret role when the leader starts."
    options = {
        "extras": [("hunter", "Hunter"), ("jester", "Jester"), ("lookout", "Lookout"), ("stunner", "Stunner"),
                   ("mayor", "Mayor"), ("alpha", "Alpha Wolf"), ("vigilante", "Vigilante"), ("bodyguard", "Bodyguard"),
                   ("tracker", "Tracker"), ("cursed", "Cursed"), ("medium", "Medium"), ("framer", "Framer"),
                   ("executioner", "Executioner")],
        "wolves": [("auto", "Wolves: auto (1 for every 3 or 4 players)"), ("1", "1 wolf"), ("2", "2 wolves"), ("3", "3 wolves"), ("4", "4 wolves")],
        "day": [("120", "2 minute days"), ("90", "90 second days"), ("180", "3 minute days"), ("300", "5 minute days"),
                ("60", "1 minute days")],
        "night": [("40", "40 second nights"), ("30", "30 second nights"), ("60", "1 minute nights")],
        "reveal": [("yes", "Show roles when people die"), ("no", "Keep roles hidden until the end")],
        "deadsee": [("no", "The dead see nothing extra"), ("yes", "The dead see everyone's role")],
        "firstkill": [("yes", "Wolves kill on night 1"), ("no", "No kill on night 1")],
    }

    # ---- Helpers -------------------------------------------------------------------------
    def _name(self, room, s, seat):
        """Short name for seat_name."""
        return self.seat_name(room, s, seat)

    def _role(self, s, seat):
        """The ROLES entry of this seat's (current) role."""
        return ROLES[s["roles"][seat]]

    def _team(self, s, seat):
        """town, wolves or neutral."""
        return self._role(s, seat)["team"]

    def _living(self, s):
        """Seats still alive."""
        return [i for i, a in enumerate(s["alive"]) if a]

    def _wolves(self, s, alive=True):
        """Wolf seats (only the living ones unless alive=False)."""
        return [i for i in range(len(s["roles"])) if self._team(s, i) == "wolves" and (s["alive"][i] or not alive)]

    def _note(self, s, seat, text, kind=""):
        """A private note for one seat (their role, night results ...); the last 40 are kept."""
        s["notes"][seat].append({"text": text, "kind": kind, "day": s["day"]})
        del s["notes"][seat][:-40]

    def _hist(self, s, text, kind=""):
        """The post-game story: what really happened, night by night (shown to everyone when the game ends)."""
        s.setdefault("history", []).append({"day": s["day"], "phase": s.get("phase", ""), "text": text, "kind": kind})
        del s["history"][:-300]

    def _who(self, room, s, seat):
        """ "Name (Role)", for the post-game story only."""
        return f"{self._name(room, s, seat)} ({self._role(s, seat)['name']})"

    def _say(self, s, ch, text, kind="sys", seat=None, name="", to=None):
        """A chat line on channel `ch` (town, wolves, dead or whisper); the last 250 are kept. `ph` is the phase it was
        said in (the Medium only hears what the dead say at night); `to` is a whisper's listener."""
        s["chat"].append({"ch": ch, "text": text, "kind": kind, "seat": seat, "name": name, "day": s["day"],
                          "ph": s.get("phase", ""), "to": to})
        del s["chat"][:-250]

    def _goal(self, s, seat):
        """This seat's goal line (neutral roles each have their own)."""
        role = s["roles"][seat]
        return NEUTRAL_GOALS.get(role) or GOALS[ROLES[role]["team"]]

    def _weight(self, s, seat):
        """How many votes this seat's vote is worth (a revealed Mayor's counts MAYOR_VOTES)."""
        return MAYOR_VOTES if s["mayor"] == seat else 1

    def _tally(self, s):
        """Today's trial votes by target, weighted, living voters only."""
        out = {}
        for v, t in s["votes"].items():
            if s["alive"][v]:
                out[t] = out.get(t, 0) + self._weight(s, v)
        return out

    def _voters(self, room, s):
        """Living players who can vote now: someone who has left (past the reload grace) doesn't hold the day up."""
        living = self._living(s)
        if room is None:
            return living
        here = [i for i in living if self.present(room, s["seats"][i])]
        return here or living

    def _majority(self, s, room=None):
        """Votes needed to put someone on trial (or skip the day): over half the weighted votes of those here."""
        total = sum(self._weight(s, i) for i in self._voters(room, s))
        return total // 2 + 1

    def _set(self, s, phase, seconds, now):
        """Start a phase that lasts `seconds`; bots get to move once in it."""
        s["phase"] = phase
        s["until"] = now + seconds
        s["started_at"] = now
        s["bots_due"] = {}
        s["shorted"] = False

    # ---- Game flow -----------------------------------------------------------------------
    def begin(self, room, s):
        """Deal the roles, tell each player theirs (and wolves their pack), then the first night falls."""
        n = len(s["seats"])
        extras = s["options"]["extras"].split(",")
        s.update({
            "roles": deal(n, s["options"]["wolves"], extras), "alive": [True] * n, "deaths": [],
            "will": [""] * n, "notes": [[] for _ in range(n)], "chat": [], "day": 1,
            "acts": {}, "wolfPicks": {}, "votes": {}, "judge": {}, "lastJudge": None,
            "healLast": {}, "selfHealed": [], "finds": {}, "claims": [], "trialLog": [], "talk": {},
            "noise": {}, "turned": [], "mayor": None, "hunters": [], "shot": [],
            "trials": 0, "accused": None, "dayLeft": 0, "after": "day", "lastNight": [],
            "phase": "", "until": 0, "started_at": 0, "bots_due": {}, "shorted": False,
            "dayLen": int(s["options"]["day"]), "nightLen": int(s["options"]["night"]),
            "bullets": {}, "history": [], "guilt": [], "exeTarget": {}, "alsoWon": [],
            "gameId": "%08x" % random.getrandbits(32),       # the page keys its private player marks by this
        })
        # Each Executioner is given a town target (never the Mayor: a revealed Mayor can't be framed into a trial).
        for seat in range(n):
            if s["roles"][seat] == "executioner":
                pool = [i for i in range(n) if self._team(s, i) == "town" and s["roles"][i] != "mayor"]
                if pool:
                    s["exeTarget"][str(seat)] = random.choice(pool)
                else:
                    s["roles"][seat] = "jester"              # no one to hunt (tiny town): play as a Jester
        for seat in range(n):
            role = self._role(s, seat)
            self._note(s, seat, f"You are the {role['name']}. {self._goal(s, seat)}", "role")
            if str(seat) in s["exeTarget"]:
                tgt = s["exeTarget"][str(seat)]
                self._note(s, seat, f"Your target is {self._name(room, s, tgt)}. Get them executed by the town.", "wolf")
                self._hist(s, f"{self._name(room, s, seat)} the Executioner was given {self._who(room, s, tgt)} as their target.", "")
            if role["team"] == "wolves":
                mates = [self._name(room, s, w) for w in self._wolves(s) if w != seat]
                if mates:
                    self._note(s, seat, "Your pack: " + ", ".join(mates) + ".", "wolf")
        counts = {}
        for r in s["roles"]:
            counts[ROLES[r]["name"]] = counts.get(ROLES[r]["name"], 0) + 1
        s["setup"] = sorted(counts.items(), key=lambda kv: (kv[0] not in ("Werewolf", "Alpha Wolf"), kv[0]))
        self._log(s, f"Town of ACE: {n} players. In town tonight: " +
                  ", ".join(nm if c == 1 else f"{c} x {nm}" for nm, c in s["setup"]) + ".", "go")
        self._night(room, s, time.time())
        return None

    def _night(self, room, s, now):
        """Night falls: clear the day's votes and last night's actions. If only Framers are left in the pack, they
        become Werewolves (somebody has to do the killing)."""
        s["acts"], s["wolfPicks"], s["votes"], s["judge"], s["accused"] = {}, {}, {}, {}, None
        pack = self._wolves(s)
        if pack and all(s["roles"][w] == "framer" for w in pack):
            for w in pack:
                s["roles"][w] = "wolf"
                self._note(s, w, "You're the last of the pack. No more framing: from tonight you kill.", "wolf")
                self._hist(s, f"{self._name(room, s, w)} the Framer was the last wolf left and took up the kill.", "wolf")
        self._set(s, "night", s["nightLen"], now)
        self._log(s, f"Night {s['day']} falls. Everyone close your eyes...", "night")
        self._say(s, "town", f"Night {s['day']} falls.", "night")

    def _actors(self, s):
        """Living seats that have a night action tonight."""
        out = []
        for i in self._living(s):
            act = self._role(s, i)["act"]
            if not act:
                continue
            if act == "kill" and s["day"] == 1 and s["options"]["firstkill"] == "no":
                continue
            if act == "shoot" and (s["day"] == 1 or s["bullets"].get(i, VIGILANTE_BULLETS) <= 0):
                continue
            out.append(i)
        return out

    def _valid_target(self, s, seat, target):
        """None if `seat` may use their night power on `target`, else the reason why not."""
        role = s["roles"][seat]
        act = ROLES[role]["act"]
        if not isinstance(target, int) or not 0 <= target < len(s["roles"]) or not s["alive"][target]:
            return "Pick a living player."
        if act == "kill":
            if s["day"] == 1 and s["options"]["firstkill"] == "no":
                return "No kills on the first night."
            if self._team(s, target) == "wolves":
                return "That's one of your pack."
        elif act == "frame":
            if self._team(s, target) == "wolves":
                return "Frame someone outside the pack."
        elif act == "heal":
            if s["healLast"].get(seat) == target:
                return "You protected them last night. Pick someone else."
            if target == seat and seat in s["selfHealed"]:
                return "You've already protected yourself once."
        elif act == "shoot" and s["day"] == 1:
            return "You can't shoot on the first night."
        elif act == "shoot" and s["bullets"].get(seat, VIGILANTE_BULLETS) <= 0:
            return "You're out of bullets."
        elif target == seat:
            return "Pick someone else."
        return None

    def _resolve_night(self, room, s, now):
        """Dawn: work out the night in order. Stuns first (a stunned power does nothing), then the wolves' kill
        (healed = saved, guarded = the Bodyguard and the attacker die, Cursed = turns), the Vigilante's shots,
        everyone's results (Seer, Lookout, Tracker...), guilt deaths, and the dawn news."""
        acts, picks = dict(s["acts"]), dict(s["wolfPicks"])
        stunned = set()
        for seat, t in acts.items():
            if s["roles"][seat] == "stunner" and s["alive"][seat]:
                stunned.add(t)
        for t in stunned:
            if self._role(s, t)["act"]:
                self._note(s, t, "You were stunned last night, so your power failed.", "bad")
        # Who went where (for the Lookout). Wolves "visit" the one they voted for.
        visits = {}
        for seat, t in acts.items():
            if seat not in stunned:
                visits.setdefault(t, []).append(seat)
        went = {seat: t for seat, t in acts.items() if seat not in stunned}      # for the Tracker
        framed = set()
        for seat, t in acts.items():
            if s["roles"][seat] == "framer" and seat not in stunned:
                framed.add(t)
                self._note(s, seat, f"You framed {self._name(room, s, t)}. Tonight they'd look like a wolf to the Seer.", "wolf")
                self._hist(s, f"{self._who(room, s, seat)} framed {self._who(room, s, t)}.", "wolf")
        for seat, t in acts.items():
            if seat in stunned:
                self._hist(s, f"{self._who(room, s, seat)} was stunned and couldn't use their power.", "bad")
        # The kill: the wolves' most-picked target (a stunned wolf's vote doesn't count).
        tally = {}
        for seat, t in picks.items():
            if seat in stunned or not s["alive"][seat]:
                continue
            tally[t] = tally.get(t, 0) + 1
        victim = None
        if tally:
            top = max(tally.values())
            victim = random.choice([t for t, c in tally.items() if c == top])
            killer = random.choice([w for w, t in picks.items() if t == victim and w not in stunned])
            visits.setdefault(victim, []).append(killer)
            went[killer] = victim
            self._hist(s, f"The wolves went for {self._who(room, s, victim)}; {self._name(room, s, killer)} made the attack.", "wolf")
        elif picks:
            self._hist(s, "The wolves couldn't agree on a kill (or were stunned).", "")
        elif s["day"] > 1 or s["options"]["firstkill"] != "no":
            self._hist(s, "The wolves didn't pick anyone.", "")
        heals = {}
        for seat, t in acts.items():
            if s["roles"][seat] == "healer" and seat not in stunned:
                heals.setdefault(t, []).append(seat)
                s["healLast"][seat] = t
                if t == seat and seat not in s["selfHealed"]:
                    s["selfHealed"].append(seat)
        for seat in list(s["healLast"]):
            if seat not in acts or seat in stunned:
                s["healLast"].pop(seat, None)
        guards = {}
        for seat, t in acts.items():
            if s["roles"][seat] == "bodyguard" and seat not in stunned:
                guards.setdefault(t, []).append(seat)
        dead = []
        how = {}
        if victim is not None:
            if victim in heals:
                self._hist(s, f"{', '.join(self._who(room, s, h) for h in heals[victim])} protected "
                              f"{self._name(room, s, victim)} and saved them.", "good")
                self._note(s, victim, "The wolves attacked you last night, but someone nursed you back to health!", "good")
                for h in heals[victim]:
                    self._note(s, h, f"You saved {self._name(room, s, victim)} from an attack!", "good")
                for w in self._wolves(s):
                    self._note(s, w, f"Your attack on {self._name(room, s, victim)} failed. Someone protected them.", "bad")
            elif victim in guards:
                bg = guards[victim][0]
                dead += [bg, killer]
                how[bg] = "killed guarding " + self._name(room, s, victim)
                how[killer] = f"killed by {self._name(room, s, bg)} the Bodyguard"
                self._note(s, victim, "The wolves came for you last night, but a Bodyguard fought them off!", "good")
                self._hist(s, f"{self._who(room, s, bg)} was guarding {self._name(room, s, victim)}: they fought off "
                              f"{self._name(room, s, killer)} and both died.", "bad")
            elif s["roles"][victim] == "cursed":
                s["roles"][victim] = "wolf"
                s["turned"].append(victim)
                self._note(s, victim, "The wolves attacked you, and the curse took hold: you are now a WEREWOLF. "
                                      "Kill with the pack from tonight.", "wolf")
                mates = [self._name(room, s, w) for w in self._wolves(s) if w != victim]
                if mates:
                    self._note(s, victim, "Your pack: " + ", ".join(mates) + ".", "wolf")
                for w in self._wolves(s):
                    if w != victim:
                        self._note(s, w, f"{self._name(room, s, victim)} was Cursed: they didn't die, they joined the pack!", "wolf")
                self._hist(s, f"{self._name(room, s, victim)} was Cursed: the attack turned them into a Werewolf.", "wolf")
            else:
                dead.append(victim)
                self._hist(s, f"{self._who(room, s, victim)} was killed by the wolves.", "bad")
        # The Vigilante's shots (a Healer's protection works on these too).
        saved = set(h for h in heals.get(victim, [])) if victim is not None else set()
        for seat, t in acts.items():
            if s["roles"][seat] != "vigilante" or seat in stunned:
                continue
            s["bullets"][seat] = s["bullets"].get(seat, VIGILANTE_BULLETS) - 1
            if t in heals:
                self._note(s, seat, f"You shot {self._name(room, s, t)}, but someone patched them up.", "")
                self._note(s, t, "Someone shot you last night, but you were protected!", "good")
                for h in heals[t]:
                    saved.add(h)
                    self._note(s, h, f"You saved {self._name(room, s, t)} from an attack!", "good")
                self._hist(s, f"{self._who(room, s, seat)} shot {self._who(room, s, t)}, but a Healer saved them.", "")
                continue
            if t not in dead:
                dead.append(t)
                how[t] = "shot by the Vigilante"
            self._hist(s, f"{self._who(room, s, seat)} shot {self._who(room, s, t)}.", "bad")
            if self._team(s, t) == "town":
                s["guilt"].append(seat)
                self._note(s, seat, f"{self._name(room, s, t)} was one of the town. The guilt is too much to bear.", "bad")
        for seat, t in acts.items():
            if seat in stunned:
                continue
            role = s["roles"][seat]
            tn = self._name(room, s, t)
            if role == "seer":
                # An Alpha looks innocent, and so does a Cursed until bitten; a framed player looks like a wolf tonight.
                bad = s["roles"][t] in ("wolf", "framer") or t in framed
                self._find(s, seat, {"kind": "seer", "target": t, "wolf": bad})
                self._note(s, seat, f"{tn} is {'a WEREWOLF!' if bad else 'not a wolf.'}", "bad" if bad else "good")
            elif role == "lookout":
                who = [self._name(room, s, v) for v in visits.get(t, []) if v != seat]
                self._note(s, seat, f"Visitors to {tn}: " + (", ".join(who) if who else "nobody") + ".", "")
            elif role == "healer" and seat not in saved:
                self._note(s, seat, f"You protected {tn}. Nobody attacked them.", "")
            elif role == "stunner":
                self._note(s, seat, f"You stunned {tn}.", "")
            elif role == "bodyguard" and t != victim:
                self._note(s, seat, f"You guarded {tn}. It was a quiet night.", "")
            elif role == "bodyguard" and victim in heals:
                self._note(s, seat, f"The wolves came for {tn}, but someone else protected them before you had to fight.", "good")
            elif role == "tracker":
                dest = went.get(t)
                self._note(s, seat, f"You followed {tn}: they " +
                           (f"went to {self._name(room, s, dest)}'s house." if dest is not None else "stayed home.") , "")
                self._find(s, seat, {"kind": "tracker", "target": t, "dest": dest, "died": dest is not None and dest in dead})
            if role == "lookout":
                self._find(s, seat, {"kind": "lookout", "target": t, "died": t in dead,
                                     "visitors": [v for v in visits.get(t, []) if v != seat]})
            if role == "seer":
                self._hist(s, f"{self._who(room, s, seat)} checked {self._who(room, s, t)}: "
                              f"{'a wolf' if bad else 'not a wolf'}.", "")
                s.setdefault("checked", {}).setdefault(str(seat), []).append(t)
            elif role == "lookout":
                who = [self._name(room, s, v) for v in visits.get(t, []) if v != seat]
                self._hist(s, f"{self._who(room, s, seat)} watched {self._who(room, s, t)}'s house: "
                              f"{', '.join(who) if who else 'nobody'} came.", "")
            elif role == "tracker":
                dest = went.get(t)
                self._hist(s, f"{self._who(room, s, seat)} followed {self._who(room, s, t)}: " +
                           (f"went to {self._name(room, s, dest)}." if dest is not None else "stayed home."), "")
            elif role == "stunner":
                self._hist(s, f"{self._who(room, s, seat)} stunned {self._who(room, s, t)}.", "")
        for g in s["guilt"]:
            if s["alive"][g] and g not in dead:
                dead.append(g)
                how[g] = "died of guilt"
        s["guilt"] = []
        s["lastNight"] = []
        for v in dead:
            self._kill(room, s, v, how.get(v, "the wolves"), now)
            s["lastNight"].append(v)
        self._exe_check(room, s)
        s["acts"], s["wolfPicks"] = {}, {}
        if dead:
            for v in dead:
                why = how.get(v, "") if s["options"]["reveal"] == "yes" else ""     # "guilt" would give the Vigilante away
                what = "died of guilt" if why == "died of guilt" else "was killed in the night"
                self._log(s, f"Dawn: {self._name(room, s, v)} {what}{self._reveal_text(s, v)}.", "bad")
                self._say(s, "town", f"{self._name(room, s, v)} " + ("was found dead, a gun in their hand"
                          if why == "died of guilt" else "was found dead") + f"{self._reveal_text(s, v)}.", "death")
        else:
            self._log(s, "Dawn: nobody died last night.", "good")
            self._say(s, "town", "Nobody died last night.", "good")
        self._set(s, "dawn", DAWN_SECONDS, now)

    def _reveal_text(self, s, seat):
        """ ". They were the X" after a death, if roles are shown when people die."""
        return f". They were the {self._role(s, seat)['name']}" if s["options"]["reveal"] == "yes" else ""

    def _public_how(self, s, death):
        """How someone died, as the living see it. With roles hidden, a night death is just a night death: "killed by
        X the Bodyguard" or "died of guilt" would tell everyone who the Bodyguard, the wolf or the Vigilante was."""
        if s["over"] or s["options"]["reveal"] == "yes" or death["phase"] != "night":
            return death["how"]
        return "killed in the night"

    def _kill(self, room, s, seat, how, now):
        """A seat dies: their will is read (a bot writes one), a Hunter gets a shot, and their votes and picks go."""
        if not s["alive"][seat]:
            return
        s["alive"][seat] = False
        s["deaths"].append({"seat": seat, "day": s["day"], "how": how, "phase": s["phase"]})
        if self.is_bot(room, s["seats"][seat]):
            self._bot_will(room, s, seat)
        elif s["will"][seat]:
            self._listen(room, s, seat, s["will"][seat], now)     # a will is read out to everyone
        self._note(s, seat, f"You died ({how}). You can still chat with the other dead.", "bad")
        if s["roles"][seat] == "hunter" and seat not in s["shot"]:
            s["hunters"].append(seat)
        if s["mayor"] == seat:
            s["mayor"] = None
        s["votes"].pop(seat, None)
        s["votes"] = {k: v for k, v in s["votes"].items() if v != seat}
        s["acts"].pop(seat, None)
        s["wolfPicks"].pop(seat, None)
        if how == "executed by the town":
            for exe, tgt in s.get("exeTarget", {}).items():
                exe = int(exe)
                if tgt == seat and s["alive"][exe] and s["roles"][exe] == "executioner" and exe not in s["alsoWon"]:
                    s["alsoWon"].append(exe)
                    self._note(s, exe, f"{self._name(room, s, seat)} was executed. You've won! Stick around and "
                                       "enjoy the rest of the show.", "good")
                    self._hist(s, f"{self._name(room, s, exe)} the Executioner got their target executed and won.", "good")

    def _exe_check(self, room, s):
        """An Executioner whose target died some other way (at night, or shot) becomes a Jester. Run after every
        batch of deaths that isn't an execution."""
        for exe, tgt in s.get("exeTarget", {}).items():
            exe = int(exe)
            if s["roles"][exe] != "executioner" or s["alive"][tgt] or exe in s["alsoWon"]:
                continue
            s["roles"][exe] = "jester"
            if s["alive"][exe]:
                self._note(s, exe, f"Your target {self._name(room, s, tgt)} died before the town could execute them. "
                                   "You're the Jester now: get YOURSELF executed.", "bad")
            self._hist(s, f"{self._name(room, s, exe)}'s target died, so the Executioner became a Jester.", "")

    def _winner(self, s):
        """ "town" (no wolves left), "wolves" (as many wolves as everyone else) or None (play on)."""
        wolves = len(self._wolves(s))
        others = len(self._living(s)) - wolves
        if wolves == 0:
            return "town"
        if wolves >= others:
            return "wolves"
        return None

    def _end(self, room, s, who, why=""):
        """Game over: say who won and show everyone's role."""
        s["phase"] = "done"
        if who == "town":
            text = "The town wins! Every wolf is dead."
        elif who == "wolves":
            text = "The wolves win! They've taken over the town."
        else:
            text = f"{why} The Jester wins!"
        roles = "; ".join(f"{self._name(room, s, i)}: {self._role(s, i)['name']}" for i in range(len(s["roles"])))
        if s.get("alsoWon"):
            text += " " + " ".join(f"{self._name(room, s, e)} the Executioner won too." for e in s["alsoWon"])
        self.finish(s, who, text)
        self._log(s, "Roles: " + roles + ".", "")
        self._say(s, "town", text, "win")

    def _after_deaths(self, room, s, nxt, now):
        """Someone died: let a Hunter shoot, check for a winner, then go on to `nxt` (day or night)."""
        if s["hunters"]:
            h = s["hunters"][0]
            s["after"] = nxt
            self._set(s, "hunter", HUNTER_SECONDS, now)
            self._say(s, "town", f"{self._name(room, s, h)} was the Hunter, and raises their bow for one last shot...", "death")
            return
        win = self._winner(s)
        if win:
            self._end(room, s, win)
            return
        if nxt == "day":
            self._day(room, s, now)
        else:
            s["day"] += 1
            self._night(room, s, now)

    def _day(self, room, s, now):
        """A new day: fresh votes and trials."""
        s["votes"], s["trials"], s["accused"] = {}, 0, None
        s["dayLeft"] = s["dayLen"]
        self._set(s, "day", s["dayLen"], now)
        self._log(s, f"Day {s['day']}. Talk it out, and vote to put someone on trial.", "day")
        self._say(s, "town", f"Day {s['day']} begins. {self._majority(s, room)} votes put someone on trial.", "day")

    def _resume_day(self, room, s, now):
        """Back to the day after someone was spared, with the time that was left (or night, if trials or time ran out)."""
        s["votes"], s["accused"] = {}, None
        if s["trials"] >= MAX_TRIALS or s["dayLeft"] <= 1:
            self._say(s, "town", "The sun sets." + (" That's enough trials for one day." if s["trials"] >= MAX_TRIALS else ""), "night")
            s["day"] += 1
            self._night(room, s, now)
            return
        self._set(s, "day", s["dayLeft"], now)

    def _count_votes(self, room, s, now):
        """Day votes: a majority on one player puts them on trial; a majority to skip ends the day."""
        need = self._majority(s, room)
        voters = set(self._voters(room, s))
        tally = {}
        for seat, t in s["votes"].items():
            if seat in voters:
                tally[t] = tally.get(t, 0) + self._weight(s, seat)
        for t, c in tally.items():
            if c >= need:
                if t == "skip":
                    self._log(s, "The town voted to skip the day.", "")
                    self._say(s, "town", "The town decided not to vote anyone out today.", "night")
                    s["day"] += 1
                    self._night(room, s, now)
                else:
                    s["dayLeft"] = max(0, s["until"] - now)
                    s["accused"] = t
                    s["trials"] += 1
                    s["judge"] = {}
                    self._set(s, "defence", DEFENCE_SECONDS, now)
                    self._log(s, f"{self._name(room, s, t)} is on trial.", "")
                    self._say(s, "town", f"{self._name(room, s, t)} is on trial! What do you have to say for yourself?", "trial")
                return True
        return False

    def _verdict(self, room, s, now):
        """Count the trial: more guilty than innocent (weighted, living voters) = executed. A Jester executed wins."""
        t = s["accused"]
        g = sum(self._weight(s, v) for v, j in s["judge"].items() if j == "guilty" and s["alive"][v])
        i = sum(self._weight(s, v) for v, j in s["judge"].items() if j == "innocent" and s["alive"][v])
        names = lambda k: [self._name(room, s, v) for v, j in s["judge"].items() if j == k]
        s["lastJudge"] = {"seat": t, "guilty": g, "innocent": i, "g": names("guilty"), "i": names("innocent"),
                          "dead": g > i}
        s.setdefault("trialLog", []).append({"seat": t, "day": s["day"], "dead": g > i,
                                             "guilty": [v for v, j in s["judge"].items() if j == "guilty"],
                                             "innocent": [v for v, j in s["judge"].items() if j == "innocent"]})
        tn = self._name(room, s, t)
        self._hist(s, f"Day {s['day']}: {self._who(room, s, t)} was put on trial and " +
                   (f"executed, {g} to {i}." if g > i else f"spared, {i} to {g}."), "bad" if g > i else "good")
        if g > i:
            self._kill(room, s, t, "executed by the town", now)
            self._log(s, f"{tn} was executed, {g} to {i}{self._reveal_text(s, t)}.", "bad")
            self._say(s, "town", f"{tn} was executed ({g} guilty, {i} innocent){self._reveal_text(s, t)}.", "death")
            if s["roles"][t] == "jester":
                self._set(s, "verdict", VERDICT_SECONDS, now)
                self._end(room, s, "jester", f"{tn} was the Jester, and the town fell for it.")
                return
        else:
            self._log(s, f"{tn} was found innocent, {i} to {g}.", "good")
            self._say(s, "town", f"{tn} was spared ({g} guilty, {i} innocent).", "good")
        self._set(s, "verdict", VERDICT_SECONDS, now)

    def _end_phase(self, room, s, now):
        """A phase's clock ran out (or the leader skipped): on to the next one."""
        ph = s["phase"]
        if ph == "night":
            self._resolve_night(room, s, now)
        elif ph == "dawn":
            self._after_deaths(room, s, "day", now)
        elif ph == "day":
            self._say(s, "town", "The sun sets. No one was put on trial.", "night")
            s["day"] += 1
            self._night(room, s, now)
        elif ph == "defence":
            self._set(s, "judgement", JUDGE_SECONDS, now)
            self._say(s, "town", f"Vote now: is {self._name(room, s, s['accused'])} guilty or innocent?", "trial")
        elif ph == "judgement":
            self._verdict(room, s, now)
        elif ph == "verdict":
            if s["lastJudge"] and s["lastJudge"]["dead"]:
                s["accused"] = None
                self._after_deaths(room, s, "night", now)
            else:
                self._resume_day(room, s, now)
        elif ph == "hunter":
            h = s["hunters"].pop(0)
            s["shot"].append(h)
            self._say(s, "town", f"{self._name(room, s, h)} lowered their bow without firing.", "")
            self._after_deaths(room, s, s["after"], now)

    def _shoot(self, room, s, h, t, now):
        """The dead Hunter h takes t with them."""
        s["hunters"].remove(h)
        s["shot"].append(h)
        hn, tn = self._name(room, s, h), self._name(room, s, t)
        self._kill(room, s, t, f"shot by {hn}", now)
        self._exe_check(room, s)
        self._hist(s, f"{hn} the Hunter took {self._who(room, s, t)} down with them.", "bad")
        self._log(s, f"{hn} the Hunter shot {tn}{self._reveal_text(s, t)}.", "bad")
        self._say(s, "town", f"{hn} fired their last arrow at {tn}{self._reveal_text(s, t)}!", "death")
        self._after_deaths(room, s, s["after"], now)

    # ---- Clock and bots --------------------------------------------------------------------
    def tick(self, room, now):
        """The clock: ends phases, cuts a night or a trial vote short once everyone has acted, and runs the bots."""
        s = room.state
        if not self.in_game(s) or s.get("phase") in ("", "done"):
            return False
        changed = False
        if now >= s["until"]:
            self._end_phase(room, s, now)
            return True
        # Everyone who acts at night has picked: don't make them wait out the clock.
        if s["phase"] == "night" and not s["shorted"] and now - s["started_at"] > NIGHT_MIN:
            actors = self._actors(s)
            done = all((i in s["wolfPicks"]) if self._role(s, i)["act"] == "kill" else (i in s["acts"]) for i in actors)
            if done and any(not self.is_bot(room, s["seats"][i]) for i in self._living(s)):    # all-bot games keep the pace
                s["until"] = min(s["until"], now + NIGHT_SHORT)
                s["shorted"] = True
                changed = True
        if s["phase"] == "day" and s["votes"] and self._count_votes(room, s, now):
            return True                         # someone left and the votes already cast are now a majority
        if s["phase"] == "judgement":
            voters = [i for i in self._voters(room, s) if i != s["accused"]]
            if voters and all(v in s["judge"] for v in voters) and s["until"] - now > JUDGE_SHORT:
                s["until"] = now + JUDGE_SHORT
                changed = True
        changed = self._bots(room, s, now) or changed
        return changed

    def _bots(self, room, s, now):
        """Each bot moves once a phase, a few seconds in (a new claim can wake it again, see _claim)."""
        changed = False
        for seat in range(len(s["seats"])):
            if not self.is_bot(room, s["seats"][seat]):
                continue
            due = s["bots_due"].get(seat)
            if due == "done":
                continue
            if due is None:
                s["bots_due"][seat] = now + random.uniform(*BOT_THINK)
                continue
            if now < due:
                continue
            s["bots_due"][seat] = "done"                  # one move a phase
            changed = self._bot_move(room, s, seat, now) or changed
        return changed

    # ---- What the bots think ---------------------------------------------------------------
    # Bots only use what they could really know: their own night results, what's said in the town chat (other
    # bots' claims, people's "X is a wolf" talk), roles revealed at death, the Mayor, and how everyone voted at
    # past trials. A town bot with a result says so in the chat, so people playing with bots get to hear it too.
    # Wolves go after the loudest claims at night, vote together and sometimes lie about being the Seer.

    def _find(self, s, seat, find):
        """A night result for this seat, kept for its bot brain (and its will)."""
        find["day"] = s["day"]
        find["said"] = False
        s.setdefault("finds", {}).setdefault(str(seat), []).append(find)

    def _known_role(self, s, i):
        """A role everyone can see: revealed at death, or the revealed Mayor."""
        if not s["alive"][i] and s["options"]["reveal"] == "yes":
            return s["roles"][i]
        if s["mayor"] == i:
            return "mayor"
        return None

    def _liar(self, s, by):
        """Has this player been caught out? A claim the revealed roles prove wrong, or a role they claimed that
        their revealed role isn't."""
        for c in s.get("claims", []):
            if c["by"] != by:
                continue
            k = self._known_role(s, by)
            if k is not None and k != c["role"] and c["role"] in ROLES:
                return True
            if c["role"] != "seer" or c["target"] is None:
                continue
            kt = self._known_role(s, c["target"])
            if kt is None:
                continue
            wolfy = kt == "wolf" and c["target"] not in s.get("turned", [])
            if c["wolf"] and ROLES[kt]["team"] != "wolves":
                return True
            if not c["wolf"] and wolfy:
                return True
        return False

    def _trust(self, s, c):
        """How far a claim can be believed (0 to 1), going only on what's public."""
        by = c["by"]
        k = self._known_role(s, by)
        if k is not None:
            return 1.0 if k == c["role"] else 0.0
        if self._liar(s, by):
            return 0.0
        if c["role"] == "seer" and c["wolf"] and c["target"] is not None:
            kt = self._known_role(s, c["target"])
            if kt is not None and ROLES[kt]["team"] == "wolves":
                return 1.0
        rivals = {d["by"] for d in s.get("claims", []) if d["role"] == c["role"] and d["by"] != by
                  and not self._liar(s, d["by"])}
        if rivals:
            # The wolves kill the real one: a rival who was killed in the night was probably telling the truth.
            night_dead = {d["seat"] for d in s["deaths"] if d["phase"] == "night"}
            if any(r in night_dead for r in rivals):
                return 0.15
            if by in night_dead:
                return 1.0
            first = min(s["claims"], key=lambda d: (d["role"] != c["role"], d["day"], s["claims"].index(d)))
            return 0.6 if first["by"] == by else 0.4
        return 0.75

    def _suspicion(self, room, s, seat):
        """{living seat: how wolf-like they look} to a town-side bot in `seat` (higher is worse)."""
        noise = s.setdefault("noise", {}).setdefault(str(seat), {})
        mine = s.get("finds", {}).get(str(seat), [])
        bad = {f["target"] for f in mine if f["kind"] == "seer" and f["wolf"]}
        good = {f["target"] for f in mine if f["kind"] == "seer" and not f["wolf"]}
        sus = {}
        for i in self._living(s):
            if i == seat:
                continue
            v = noise.setdefault(str(i), random.uniform(0, 1.2))
            k = self._known_role(s, i)
            if k:
                v += 12 if ROLES[k]["team"] == "wolves" else -6
            if i in bad:
                v += 20
            if i in good:
                v -= 6
            v += max(-3, min(3, s.get("talk", {}).get(str(i), 0))) * 0.5
            sus[i] = v
        for f in mine:
            if f["kind"] == "lookout" and f["died"] and f["visitors"]:
                for v in f["visitors"]:
                    if v in sus:
                        sus[v] += 9 / len(f["visitors"])
            elif f["kind"] == "tracker" and f["died"] and f["target"] in sus:
                sus[f["target"]] += 9
        for c in s.get("claims", []):
            if c["by"] == seat:
                continue
            tr = 0.0 if c["by"] in bad else max(self._trust(s, c), 0.9 if c["by"] in good else 0)
            if c["target"] in sus:
                sus[c["target"]] += (6 if c["wolf"] else -3) * tr * c.get("weight", 1)
            if c["by"] in sus:
                sus[c["by"]] += 8 if self._liar(s, c["by"]) else (-1.5 * tr if tr >= 0.5 else 2 * (0.5 - tr))
        for t in s.get("trialLog", []):
            k = self._known_role(s, t["seat"])
            if not k or ROLES[k]["team"] == "neutral":
                continue
            if ROLES[k]["team"] == "wolves":
                for v in t["innocent"]:
                    if v in sus:
                        sus[v] += 1.5
                for v in t["guilty"]:
                    if v in sus:
                        sus[v] -= 0.4
            elif t["dead"]:
                for v in t["guilty"]:
                    if v in sus:
                        sus[v] += 0.8
        return sus

    def _precious(self, s, seat):
        """Living town players the wolves most want dead (believable claimers, the Mayor), best first."""
        score = {}
        for c in s.get("claims", []):
            b = c["by"]
            if b == seat or not s["alive"][b] or c["role"] not in ("seer", "lookout", "tracker"):
                continue
            tr = self._trust(s, c)
            if tr >= 0.5:
                score[b] = max(score.get(b, 0), (10 if c["role"] == "seer" else 6) * tr)
        if s["mayor"] is not None and s["alive"][s["mayor"]] and s["mayor"] != seat:
            score[s["mayor"]] = max(score.get(s["mayor"], 0), 4)
        return [i for i, _ in sorted(score.items(), key=lambda kv: -kv[1])]

    def _threat(self, s, i):
        """How dangerous a town player looks to the wolves: claims that named a wolf, or any believable claim."""
        v = random.uniform(0, 1.5)
        for c in s.get("claims", []):
            if c["by"] != i:
                continue
            v += 3
            if c["wolf"] and c["target"] is not None and self._team(s, c["target"]) == "wolves":
                v += 6
        if s["mayor"] == i:
            v += 3
        return v

    def _say_bot(self, room, s, seat, text):
        """A bot says something in the town chat."""
        self._say(s, "town", text, "chat", seat, self._name(room, s, seat))

    def _claim(self, room, s, seat, role, target, wolf, now, text="", weight=1):
        """Someone says (in the chat) they're `role` and that `target` is a wolf (wolf=True) or not. Bots weigh it up
        with _trust; `weight` splits a Lookout's claim between everyone they saw."""
        s.setdefault("claims", []).append({"by": seat, "role": role, "target": target, "wolf": wolf,
                                           "day": s["day"], "weight": weight})
        if text:
            self._say_bot(room, s, seat, text)
        if s["phase"] == "day":                          # new information: the other bots think their vote over
            for b in range(len(s["seats"])):
                if b != seat and s["bots_due"].get(b) == "done" and self.is_bot(room, s["seats"][b]):
                    s["bots_due"][b] = now + random.uniform(*BOT_RETHINK)

    def _bot_speak(self, room, s, seat, now):
        """A town bot with something to tell says it, once."""
        role = s["roles"][seat]
        nm = lambda i: self._name(room, s, i)
        mine = s.get("finds", {}).get(str(seat), [])
        new = [f for f in mine if not f["said"]]
        if role == "seer":
            wolves = [f for f in new if f["wolf"] and s["alive"][f["target"]]]
            outed = any(c["by"] == seat for c in s.get("claims", []))
            clears = [f for f in new if not f["wolf"] and s["alive"][f["target"]]]
            if wolves or (clears and (outed or len(clears) >= 2 or s["day"] >= 3)):
                lines = []
                for f in wolves + clears:
                    f["said"] = True
                    self._claim(room, s, seat, "seer", f["target"], f["wolf"], now)
                    lines.append(f"{nm(f['target'])} is {'a WEREWOLF' if f['wolf'] else 'not a wolf'}")
                for f in new:
                    f["said"] = True
                head = random.choice(["I'm the Seer.", "Okay, I'm the Seer.", "Seer here."]) if not outed else "Seer again."
                self._say_bot(room, s, seat, f"{head} {'; '.join(lines)}." +
                              (" Vote them out!" if wolves else ""))
                return True
        elif role == "lookout":
            for f in new:
                f["said"] = True
                vis = [v for v in f["visitors"] if s["alive"][v]]
                if f["died"] and vis:
                    for v in vis:
                        self._claim(room, s, seat, "lookout", v, True, now, weight=1 / len(vis))
                    self._say_bot(room, s, seat, f"I'm the Lookout. I watched {nm(f['target'])}'s house last night and saw "
                                                 f"{' and '.join(nm(v) for v in vis)} go in.")
                    return True
        elif role == "tracker":
            for f in new:
                f["said"] = True
                if f["died"] and s["alive"][f["target"]]:
                    self._claim(room, s, seat, "tracker", f["target"], True, now)
                    self._say_bot(room, s, seat, f"I'm the Tracker. I followed {nm(f['target'])} last night: they went "
                                                 f"to {nm(f['dest'])}'s house.")
                    return True
        return False

    def _wolf_lie(self, room, s, seat, now):
        """Now and then a wolf bot claims to be the Seer: to frame whoever named a wolf, or to muddy the water."""
        if s.get("fakeDay") == s["day"] or s.get("fakes", 0) >= 2:
            return False
        nm = lambda i: self._name(room, s, i)
        town = [i for i in self._living(s) if self._team(s, i) != "wolves"]
        named = [c for c in s.get("claims", []) if c["role"] == "seer" and c["wolf"] and c["day"] == s["day"]
                 and c["target"] is not None and self._team(s, c["target"]) == "wolves" and s["alive"][c["by"]]
                 and self._team(s, c["by"]) != "wolves"]
        if named and random.random() < 0.6:
            accuser = named[-1]["by"]
            if any(c["by"] == accuser for c in s["claims"] if c["role"] == "seer" and self._known_role(s, accuser)):
                return False
            s["fakeDay"], s["fakes"] = s["day"], s.get("fakes", 0) + 1
            self._claim(room, s, seat, "seer", accuser, True, now,
                        f"No way. I'M the Seer, and I checked {nm(accuser)} last night: WEREWOLF. They're lying to save themselves.")
            return True
        seers = [c for c in s.get("claims", []) if c["role"] == "seer"]
        if not seers and s["day"] >= 2 and town and random.random() < 0.15:
            t = random.choice(town)
            s["fakeDay"], s["fakes"] = s["day"], s.get("fakes", 0) + 1
            self._claim(room, s, seat, "seer", t, True, now, f"I'm the Seer. I checked {nm(t)} last night: WEREWOLF.")
            return True
        return False

    def _bot_will(self, room, s, seat):
        """A bot with night results leaves them in its will, like a person would."""
        mine = s.get("finds", {}).get(str(seat), [])
        if not mine:
            return
        nm = lambda i: self._name(room, s, i)
        lines = [ROLES[s["roles"][seat]]["name"] + "."]
        for f in mine[-6:]:
            if f["kind"] == "seer":
                lines.append(f"N{f['day']}: {nm(f['target'])} {'WOLF' if f['wolf'] else 'not a wolf'}.")
            elif f["kind"] == "lookout":
                lines.append(f"N{f['day']}: watched {nm(f['target'])}, saw " +
                             (", ".join(nm(v) for v in f["visitors"]) or "nobody") + ".")
            elif f["kind"] == "tracker":
                lines.append(f"N{f['day']}: {nm(f['target'])} " +
                             (f"went to {nm(f['dest'])}." if f["dest"] is not None else "stayed home."))
        s["will"][seat] = " ".join(lines)[:WILL_LEN]
        # the will is read out: what it says is now public
        for f in mine:
            if f["said"]:
                continue
            f["said"] = True
            if f["kind"] == "seer":
                s["claims"].append({"by": seat, "role": "seer", "target": f["target"], "wolf": f["wolf"], "day": s["day"], "weight": 1})
            elif f["kind"] == "lookout" and f["died"] and f["visitors"]:
                for v in f["visitors"]:
                    s["claims"].append({"by": seat, "role": "lookout", "target": v, "wolf": True, "day": s["day"],
                                        "weight": 1 / len(f["visitors"])})
            elif f["kind"] == "tracker" and f["died"]:
                s["claims"].append({"by": seat, "role": "tracker", "target": f["target"], "wolf": True, "day": s["day"], "weight": 1})

    WOLFY = re.compile(r"\b(wolf|wolves|werewolf|sus|suss|sussy|suspicious|lying|liar|lies|guilty|evil|shady|killer|vote)\b", re.I)
    CLEAR = re.compile(r"\b(not (a |the )?(wolf|werewolf)|clear|cleared|innocent|trust|is town|safe|good guy)\b", re.I)
    ROLE_SAID = re.compile(r"\bi\s*'?\s*a?m\s+(the\s+|a\s+)?(seer|lookout|tracker)\b", re.I)

    def _listen(self, room, s, seat, text, now):
        """What a person says in the town chat (or leaves in a will) moves the bots a little: "Bot 2 is sus",
        "Ann is cleared", "I'm the Seer, Bo is a wolf"."""
        if self.is_bot(room, s["seats"][seat]):
            return
        named = []
        low = text.lower()
        for i in range(len(s["roles"])):
            if i == seat or not s["alive"][i]:
                continue
            n = self._name(room, s, i).lower()
            if n and re.search(r"(?<!\w)" + re.escape(n) + r"(?!\w)", low):
                named.append(i)
        if not named:
            return
        mood = -1 if self.CLEAR.search(text) else 1 if self.WOLFY.search(text) else 0
        if not mood:
            return
        talk = s.setdefault("talk", {})
        for i in named:
            talk[str(i)] = max(-3, min(3, talk.get(str(i), 0) + mood))
        role = self.ROLE_SAID.search(text)
        if role and len(named) == 1:
            self._claim(room, s, seat, role.group(2).lower(), named[0], mood > 0, now)

    def _bot_move(self, room, s, seat, now):
        """A bot's one move this phase: the Hunter's shot, a night power, the Mayor's reveal, day talk and a vote,
        or a trial verdict. Returns True if anything changed."""
        ph = s["phase"]
        alive = s["alive"][seat]
        team = self._team(s, seat)
        wolf = team == "wolves"
        role = s["roles"][seat]
        others = [i for i in self._living(s) if i != seat]
        top = lambda d: max(d, key=d.get) if d else None
        if ph == "hunter" and s["hunters"] and s["hunters"][0] == seat:
            pick = top(self._suspicion(room, s, seat)) if others else None
            if pick is not None:
                self._shoot(room, s, seat, pick, now)
                return True
        if not alive:
            return False
        sus = self._suspicion(room, s, seat) if not wolf else {}
        if ph == "night":
            act = self._role(s, seat)["act"]
            if not act or seat not in self._actors(s):
                return False
            pool = [i for i in self._living(s) if self._valid_target(s, seat, i) is None]
            if not pool:
                return True
            if act == "kill":                               # go with the pack's pick, else the biggest threat
                mates = [s["wolfPicks"][w] for w in self._wolves(s) if w in s["wolfPicks"] and w != seat]
                if mates and mates[0] in pool:
                    s["wolfPicks"][seat] = mates[0]
                    return True
                want = [i for i in self._precious(s, seat) if i in pool]
                s["wolfPicks"][seat] = want[0] if want and random.random() < 0.85 else max(pool, key=lambda i: self._threat(s, i))
                return True
            pick = None
            if act == "check":                              # check the most suspicious person not checked yet
                done = {f["target"] for f in s.get("finds", {}).get(str(seat), [])}
                fresh = [i for i in pool if i not in done] or pool
                pick = max(fresh, key=lambda i: sus.get(i, 0) + random.uniform(0, 1.5))
            elif act in ("heal", "guard", "watch"):         # look after whoever the wolves will want dead
                want = [i for i in self._precious(s, -1) if i in pool and i != seat]
                if want and random.random() < 0.65:
                    pick = want[0]
                elif act == "heal" and seat in pool and random.random() < 0.2:
                    pick = seat
                else:
                    calm = [i for i in pool if i != seat] or pool
                    pick = min(calm, key=lambda i: sus.get(i, 0) + random.uniform(0, 2))
            elif act in ("track", "stun"):
                pick = max(pool, key=lambda i: sus.get(i, 0) + random.uniform(0, 1))
            elif act == "frame":                            # frame a loud town player, so a Seer check backfires
                pick = max(pool, key=lambda i: self._threat(s, i))
            elif act == "shoot":                            # only fire with good reason
                best = max(pool, key=lambda i: sus.get(i, -99))
                if sus.get(best, 0) >= 5:
                    pick = best
            if pick is not None:
                s["acts"][seat] = pick
            return True
        if ph in ("day", "defence", "judgement") and role == "mayor" and s["mayor"] != seat and s["day"] >= 2 \
                and random.random() < 0.5:
            self._reveal_mayor(s, seat, self._name(room, s, seat))
        if ph == "day":
            if not wolf and team == "town" and self._bot_speak(room, s, seat, now):
                pass
            elif wolf and self._wolf_lie(room, s, seat, now):
                pass
            elif role == "jester" and not s.get("jesterLied") and others and random.random() < 0.2:
                s["jesterLied"] = True
                t = random.choice(others)
                self._claim(room, s, seat, "seer", t, True, now, f"I'm the Seer, and {self._name(room, s, t)} is a WEREWOLF. Trust me.")
            pick = self._bot_vote(room, s, seat, sus, others, now)
            if pick is None:
                return True
            if s["votes"].get(seat) != pick:
                s["votes"][seat] = pick
                if pick != "skip":
                    self._say(s, "town", f"{self._name(room, s, seat)} voted to put {self._name(room, s, pick)} on trial.", "vote")
                else:
                    self._say(s, "town", f"{self._name(room, s, seat)} voted to skip the day.", "vote")
            self._count_votes(room, s, now)
            return True
        if ph == "judgement" and seat != s["accused"]:
            acc = s["accused"]
            if wolf:
                guilty = random.random() < (0.15 if self._team(s, acc) == "wolves" else 0.9)
            elif role == "executioner":
                guilty = acc == s["exeTarget"].get(str(seat)) or random.random() < 0.5
            elif team == "neutral":
                guilty = random.random() < 0.6
            else:
                # Guilty if they look much worse than the middle of the town, innocent if they look clean.
                vals = sorted(sus.values())
                mid = vals[len(vals) // 2] if vals else 0
                z = sus.get(acc, mid)
                p = 0.9 if z >= 4 else 0.1 if z <= -2 else max(0.15, min(0.85, 0.55 + 0.15 * (z - mid)))
                guilty = random.random() < p
            s["judge"][seat] = "guilty" if guilty else "innocent"
            return True
        return False

    def _bot_vote(self, room, s, seat, sus, others, now):
        """Who a bot votes to put on trial today (a seat, "skip", or None to stay out of it)."""
        wolf = self._team(s, seat) == "wolves"
        led = sorted(((c, t) for t, c in self._tally(s).items() if t != "skip" and t in others), reverse=True)
        if wolf:
            pool = [i for i in others if self._team(s, i) != "wolves"]
            if not pool:
                return None
            if led and led[0][1] in pool and random.random() < 0.6:
                return led[0][1]
            return max(pool, key=lambda i: self._threat(s, i))
        if s["roles"][seat] == "executioner":                 # always pile on the target
            tgt = s["exeTarget"].get(str(seat))
            if tgt in others:
                return tgt
        if self._team(s, seat) == "neutral":
            return random.choice(others) if others else None
        if not sus:
            return None
        vals = sorted(sus.values())
        mid = vals[len(vals) // 2]
        best = max(sus, key=sus.get)
        if sus[best] >= 3 or sus[best] - mid >= 2:
            return best
        if led and sus.get(led[0][1], 0) > -1.5 and random.random() < 0.55:
            return led[0][1]                                 # no real lead: go along with the town
        if s["day"] == 1 and random.random() < 0.25:
            return "skip"
        return best

    # ---- Actions ---------------------------------------------------------------------------
    def _reveal_mayor(self, s, seat, name):
        """The Mayor shows themselves: their vote counts MAYOR_VOTES times from now on."""
        s["mayor"] = seat
        self._log(s, f"{name} revealed themselves as the Mayor!", "good")
        self._say(s, "town", f"{name} has revealed themselves as the Mayor! Their vote now counts {MAYOR_VOTES} times.", "good")

    def play(self, room, s, seat, action, data):
        """A seated player's move (see the top of the file). The dead can still chat (with the dead)."""
        now = time.time()
        ph = s["phase"]
        alive = s["alive"][seat]
        name = self._name(room, s, seat)

        if action == "chat":
            text = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:300]
            if not text:
                return None
            ch = data.get("ch")
            if not alive:
                self._say(s, "dead", text, "chat", seat, name)
            elif ch == "dead":
                # The living Medium talks to the dead at night; the dead see "the Medium", never who it is.
                if s["roles"][seat] != "medium":
                    return "Only the dead (and the Medium) talk there."
                if ph != "night":
                    return "The Medium can only reach the dead at night."
                self._say(s, "dead", text, "medium", seat, "The Medium")
            elif ch == "wolves":
                if self._team(s, seat) != "wolves":
                    return "Only wolves can talk there."
                if ph != "night":
                    return "The pack only talks at night."
                self._say(s, "wolves", text, "chat", seat, name)
            elif ph == "night":
                return "It's night. The town is asleep (wolves can use their own chat)."
            else:
                self._say(s, "town", text, "chat", seat, name)
                self._listen(room, s, seat, text, now)
            return None

        if action == "whisper":
            # A private word with one living player by day. Everyone sees THAT you whispered (and to whom), not what.
            if not alive:
                return "The dead can't whisper."
            if ph in ("night", "done", ""):
                return "Whispers are for the daytime."
            to = data.get("to")
            if not isinstance(to, int) or not 0 <= to < len(s["roles"]) or not s["alive"][to] or to == seat:
                return "Whisper to another living player."
            text = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:WHISPER_LEN]
            if not text:
                return None
            self._say(s, "whisper", text, "whisper", seat, name, to=to)
            self._say(s, "town", f"{name} whispers to {self._name(room, s, to)}.", "whisper")
            return None

        if action == "will":
            if not alive:                                   # a late save (the page waits a moment) can't rewrite a read will
                return "Your will has already been read."
            s["will"][seat] = str(data.get("text", ""))[:WILL_LEN]
            return None

        if action == "hunt":
            if ph != "hunter" or not s["hunters"] or s["hunters"][0] != seat:
                return "It's not your shot."
            t = data.get("target")
            if not isinstance(t, int) or not 0 <= t < len(s["roles"]) or not s["alive"][t]:
                return "Pick a living player."
            self._shoot(room, s, seat, t, now)
            return None

        if not alive:
            return "You're dead. You can still chat with the other dead."

        if action == "act":
            if ph != "night":
                return "Night powers only work at night."
            act = self._role(s, seat)["act"]
            if not act:
                return "Your role has no night power. Sit tight."
            t = data.get("target")
            if t is None:
                (s["wolfPicks"] if act == "kill" else s["acts"]).pop(seat, None)
                return None
            err = self._valid_target(s, seat, t)
            if err:
                return err
            if act == "kill":
                s["wolfPicks"][seat] = t
                self._say(s, "wolves", f"{name} wants to kill {self._name(room, s, t)}.", "sys")
            else:
                s["acts"][seat] = t
            return None

        if action == "vote":
            if ph != "day":
                return "Voting happens during the day."
            t = data.get("target")
            if t is None:
                s["votes"].pop(seat, None)
                return None
            if t != "skip" and (not isinstance(t, int) or not 0 <= t < len(s["roles"]) or not s["alive"][t]):
                return "Pick a living player."
            if t == seat:
                return "You can't vote for yourself."
            old = s["votes"].get(seat)
            s["votes"][seat] = t
            if old != t:
                what = "to skip the day" if t == "skip" else f"to put {self._name(room, s, t)} on trial"
                self._say(s, "town", f"{name} voted {what}.", "vote")
            self._count_votes(room, s, now)
            return None

        if action == "judge":
            if ph != "judgement":
                return "There's no vote on right now."
            if seat == s["accused"]:
                return "You're the one on trial."
            j = data.get("vote")
            if j not in ("guilty", "innocent", None):
                return "Vote guilty or innocent."
            if j is None:
                s["judge"].pop(seat, None)
            else:
                s["judge"][seat] = j
            return None

        if action == "reveal":
            if s["roles"][seat] != "mayor":
                return "Only the Mayor can do that."
            if s["mayor"] == seat:
                return "You've already revealed."
            if ph not in ("day", "defence", "judgement"):
                return "Reveal yourself during the day."
            self._reveal_mayor(s, seat, name)
            if ph == "day":
                self._count_votes(room, s, now)
            return None

        return "Unknown action."

    def skip(self, room, s):
        """Leader's Skip: end this phase at the next tick."""
        s["until"] = time.time()
        return None

    def skip_label(self, room, s):
        return {"night": "the rest of the night", "dawn": "the dawn news", "day": "the rest of the day",
                "defence": "the defence", "judgement": "the vote", "verdict": "the verdict",
                "hunter": "the Hunter's shot"}.get(s.get("phase"), "ahead")

    # ---- View ------------------------------------------------------------------------------
    def spectator_view(self, room, out):
        """Spectators (the Watch buttons) don't get the dead players' chat while the game is on: dead players may
        know roles, and a spectator sitting with the living could pass it on."""
        if not out.get("over") and isinstance(out.get("chat"), list):
            out["chat"] = [m for m in out["chat"] if m.get("ch") != "dead"]
            out["chans"] = [c for c in out.get("chans", []) if c != "dead"]
        return out

    def game_view(self, room, s, seat):
        """What this seat may know (see the top of the file). role_of below is the one place roles are let out."""
        if not s["started"] or "roles" not in s:
            # The lobby: a preview of the deal for the seats filled so far (and the balance meter).
            o = s["options"]
            return {"phase": "", "preview": preview(len(self.playing(room)), o["wolves"], o["extras"].split(",")),
                    "roleNames": {k: v["name"] for k, v in ROLES.items()},
                    "roleTeams": {k: v["team"] for k, v in ROLES.items()},
                    "roleAbout": {k: v["about"] for k, v in ROLES.items()}}
        now = time.time()
        over = s["over"]
        me = seat if seat is not None and seat < len(s["roles"]) else None
        my_role = s["roles"][me] if me is not None else None
        my_team = ROLES[my_role]["team"] if my_role else None
        dead_me = me is not None and not s["alive"][me]
        see_all = over or (dead_me and s["options"]["deadsee"] == "yes")
        wolf_me = my_team == "wolves"
        reveal = s["options"]["reveal"] == "yes"
        ph = s["phase"]

        def role_of(i):
            if see_all or i == me or (wolf_me and self._team(s, i) == "wolves"):
                return s["roles"][i]
            if not s["alive"][i] and reveal:
                return s["roles"][i]
            if s["mayor"] == i:
                return "mayor"
            return None

        # The same count _count_votes uses: living voters who are here (someone who left doesn't count).
        voters = set(self._voters(room, s))
        tally = {}
        for v, t in s["votes"].items():
            if v in voters:
                tally[t] = tally.get(t, 0) + self._weight(s, v)
        players = []
        for i in range(len(s["roles"])):
            pid = s["seats"][i]
            p = room.players.get(pid, {})
            death = next((d for d in s["deaths"] if d["seat"] == i), None)
            players.append({
                "seat": i, "id": pid, "name": p.get("name", "Someone"),
                "online": bool(p.get("sids")) or bool(p.get("bot")), "bot": bool(p.get("bot")),
                "alive": s["alive"][i], "role": role_of(i), "mayor": s["mayor"] == i,
                "votes": tally.get(i, 0), "voteFor": s["votes"].get(i) if ph == "day" else None,
                "death": death and {"day": death["day"], "how": self._public_how(s, death)},
                "will": s["will"][i] if (not s["alive"][i] or over) else "",
            })
        act = ROLES[my_role]["act"] if my_role else None
        can_act = (ph == "night" and me is not None and not dead_me and me in self._actors(s))
        targets = []
        if can_act:
            targets = [i for i in self._living(s) if self._valid_target(s, me, i) is None]
        my_target = None
        if me is not None:
            my_target = s["wolfPicks"].get(me) if act == "kill" else s["acts"].get(me)
        pack = []
        if wolf_me and not over:
            pack = [{"seat": w, "pick": s["wolfPicks"].get(w)} for w in self._wolves(s, alive=False)]
        chans = ["town"]
        if wolf_me or see_all:
            chans.append("wolves")
        medium_me = my_role == "medium" and not dead_me and not over
        if dead_me or me is None or over or (medium_me and ph == "night"):
            chans.append("dead")

        def can_see(m):
            ch = m["ch"]
            if ch == "whisper":                               # only the two of them (and, after the game, everyone)
                return see_all or me in (m.get("seat"), m.get("to"))
            if ch not in chans:
                return False
            if ch == "dead" and medium_me and not dead_me:     # the Medium hears only what's said at night
                return m.get("ph") == "night"
            return True

        def shown(m):
            out = {k: m.get(k) for k in ("ch", "text", "kind", "seat", "name")}
            if m["ch"] == "whisper":
                out["to"] = m.get("to")
                out["toName"] = self._name(room, s, m.get("to"))
            if m.get("kind") == "medium" and not (see_all or me == m.get("seat")):
                out["seat"] = None                            # the dead never learn who the Medium is
            return out
        chat = [shown(m) for m in s["chat"] if can_see(m)][-150:]
        role_info = None
        if my_role:
            r = ROLES[my_role]
            role_info = {"id": my_role, "name": r["name"], "team": r["team"], "about": r["about"],
                         "goal": self._goal(s, me), "act": act, "verb": ACT_WORDS.get(act)}
            tgt = s.get("exeTarget", {}).get(str(me))
            if my_role == "executioner" and tgt is not None:
                role_info["target"] = tgt
            if me in s.get("alsoWon", []):
                role_info["won"] = True
        hunter = s["hunters"][0] if ph == "hunter" and s["hunters"] else None
        return {
            "phase": ph, "day": s["day"], "remaining": max(0.0, round(s["until"] - now, 2)) if not over else 0,
            "people": players, "role": role_info, "alive": bool(me is not None and not dead_me),
            "canAct": can_act, "targets": targets, "myTarget": my_target, "pack": pack,
            "myVote": s["votes"].get(me) if me is not None and ph == "day" else None,
            "myJudge": s["judge"].get(me) if me is not None else None,
            "judged": len(s["judge"]) if ph == "judgement" else 0,
            "need": self._majority(s, room), "skipVotes": tally.get("skip", 0),
            "accused": s["accused"], "lastJudge": s["lastJudge"] if ph == "verdict" else None,
            "trials": s["trials"], "maxTrials": MAX_TRIALS, "hunter": hunter,
            "notes": s["notes"][me] if me is not None else [], "will": s["will"][me] if me is not None else "",
            "chat": chat, "chans": chans, "setup": s.get("setup", []),
            "roleNames": {k: v["name"] for k, v in ROLES.items()},
            "roleTeams": {k: v["team"] for k, v in ROLES.items()},
            "myTeam": my_team, "mayorSeat": s["mayor"], "nightKill": not (s["day"] == 1 and s["options"]["firstkill"] == "no"),
            "lastNight": s["lastNight"] if ph == "dawn" else [],
            "bullets": s["bullets"].get(me, VIGILANTE_BULLETS) if my_role == "vigilante" else None,
            "history": s.get("history", []) if over else [],
            "roleAbout": {k: v["about"] for k, v in ROLES.items()},
            "alsoWon": s.get("alsoWon", []) if over else ([me] if me in s.get("alsoWon", []) else []),
            # Every trial so far, with who voted which way (the votes are public once each verdict is in).
            "trialLog": [{"day": x["day"], "seat": x["seat"], "dead": x["dead"],
                          "guilty": x["guilty"], "innocent": x["innocent"]}
                         for x in s.get("trialLog", [])],
            "canWhisper": bool(me is not None and not dead_me and not over and ph not in ("night", "")),
            "medium": medium_me, "gameId": s.get("gameId", ""),
        }
