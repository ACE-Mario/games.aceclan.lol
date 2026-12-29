"""Shared room rules for the seated games (poker, trivia, canasta, snakes & ladders, the game shows, the party games...).

Each player in a room is either playing (role "player") or watching (role None). In the lobby
anyone can take a seat or step out; the leader presses Start, which fixes the seat order for
the game. Game state refers to players by seat number (0, 1, 2 ...) and `s["seats"]` maps seat
numbers to player ids, so the leader can hand an away player's seat to a watcher mid-game
without the game losing track of anything.

A game subclasses SeatedGame and fills in:
    options         {key: [(value, label), ...]} the leader can pick from (first is the default)
    multi           option keys that allow several choices at once (sent as "a,b,c"; ticked boxes)
    begin(room, s)  deal / set up when the leader presses Start
    play(room, s, seat, action, data)   one move by the player in `seat`; return an error or None
    game_view(room, s, seat)            what that seat may see (seat is None for watchers)
    skip(room, s)   optional: the leader's "Skip turn" for someone who has gone away
    stand_in = True optional: turn-based games with bots. Adds the "away" option: when the player whose turn it is
                    does nothing for that long (or has left the room), the house plays their turn for them with the
                    bot's move (or stand_in_move, for games where the bot's move would spend their money).

Flow: lobby (started False) -> Start (begin) -> moves (play, tick) -> finish() sets over -> Start again deals a new
game with the same options, or New game goes back to the lobby with new ones.

State every game shares (the game adds its own keys next to these):
    started, over   bools: lobby / game on / game finished
    winner, result  set by finish(): winning seat (or None) and the line shown at the end
    options         the leader's picks, cleaned by clean_options (always strings, multi options "a,b,c")
    seats           [player id, ...] in seat order, fixed at Start
    log             [{"text", "kind"}], the last 120 lines ("kind" colours it: "go", "win", "bad", "admin"...)
    stand-in games also keep acted_at, away_key / away_at (the countdown) and away_for (whose turn the house is playing)

Seats kept warm (`s["covering"]`, {seat number as text: player id}): when a bot takes the seat of someone who has
gone (the "keepseat" option, or the leader's "Bot takes over" for someone who dropped out), the seat is still theirs.
server.py calls came_back() when they join again and they're straight back in it; the bot leaves.

Messages handled here for every game: seat, add_bot, fill_bots, start, new_game and the Leader tools (admin_seat,
admin_give_seat, admin_skip, admin_end). Anything else goes to the game's play(). view() sends everyone the shared
part (seats, log, options) and adds game_view() for that seat, which is where a game hides cards / answers.
"""
import random
import string
import time

BOT_DELAY = 1.2           # seconds a bot waits before each move, so people can follow along
DROP_GRACE = 20           # seconds someone who dropped out (a reload, Discord reopening) still counts as here
AWAY_GONE = 15            # stand-in games: seconds after DROP_GRACE before the house plays for someone who left
AWAY_CHOICES = [("120", "Away? The house plays after 2 min"), ("60", "After 1 minute"), ("300", "After 5 minutes"),
                ("off", "Always wait for everyone")]
# Games with bots whose turns aren't one-at-a-time (quiz shows, party games): when someone has been gone this long, a
# bot sits in for them so rounds don't stall, and they get the seat straight back when they return (keep_seat_tick).
KEEP_SEAT_CHOICES = [("60", "Someone leaves: a bot keeps their seat after 1 min"), ("180", "After 3 minutes"),
                     ("off", "Leave their seat empty")]


class SeatedGame:
    id = ""
    name = ""
    min_players = 2
    max_players = 6
    teams = None          # e.g. {"A": "Team A", "B": "Team B"} for partnership games
    late_join = False     # True: people can take a seat while a game is running (trivia)
    spectate = True       # people can watch a game live without a seat (server.py seat_player); they see what someone without a seat sees
    bots = False          # True: the leader can add computer players (the game writes bot_move)
    bot_fill = 4          # "Fill with bots" tops the seats up to this many (at least min_players)
    stand_in = False      # True: the house plays an away player's turn (adds the "away" option; see the top)
    options = {}
    multi = ()
    lobby_text = "Take a seat, then the leader starts the game."

    # ---- Log ---------------------------------------------------------------------------
    def _log(self, s, text, kind=""):
        """Add a line to the room log; only the last 120 are kept."""
        s["log"].append({"text": text, "kind": kind})
        del s["log"][:-120]

    # ---- State -------------------------------------------------------------------------
    def clean_options(self, options, old=None):
        """Every option key set to an allowed value: the one asked for, else the old game's, else the first choice."""
        options = options if isinstance(options, dict) else {}       # a page (or a bad client) sent something odd
        old = old if isinstance(old, dict) else None
        out = {}
        for key, choices in self.all_options().items():
            allowed = [str(v) for v, _ in choices]
            if key in self.multi:
                out[key] = self._clean_multi(allowed, (options or {}).get(key), (old or {}).get(key))
                continue
            want = str((options or {}).get(key, ""))
            if want in allowed:
                out[key] = want
            elif old and str(old.get(key)) in allowed:
                out[key] = str(old[key])
            else:
                out[key] = allowed[0]
        return out

    def all_options(self):
        """The game's own options, plus "away" for stand-in games or "keepseat" for other games with bots."""
        if self.stand_in:
            return {**self.options, "away": AWAY_CHOICES}
        if self.keeps_seats():
            return {**self.options, "keepseat": KEEP_SEAT_CHOICES}
        return self.options

    def keeps_seats(self):
        """Does this game get the "keepseat" option? Games with bots, except stand-in games (the house already plays
        an away player's turns there) and late-join games (trivia keeps scores by player id, so a bot couldn't carry
        on with someone's score)."""
        return self.bots and not self.stand_in and not self.late_join and "keepseat" not in self.options

    @staticmethod
    def _clean_multi(allowed, want, old):
        """A tick-box option: the allowed values asked for (in the game's own order); else the old ones; else the first."""
        for pick in (want, old):
            vals = pick if isinstance(pick, list) else str(pick or "").split(",")
            keep = [v for v in allowed if v in {str(x).strip() for x in vals}]
            if keep:
                return ",".join(keep)
        return allowed[0]

    def new_state(self, options=None, old=None):
        """A fresh lobby. `old` is the last game's state, so its options carry over."""
        return {
            "started": False, "over": False, "winner": None, "result": "",
            "options": self.clean_options(options, old.get("options") if old else None),
            "seats": [], "log": [{"text": self.lobby_text, "kind": ""}],
        }

    def in_game(self, s):
        return s["started"] and not s["over"]

    def seat_of(self, s, pid):
        """This player's seat number, or None if they're watching."""
        return s["seats"].index(pid) if pid in s["seats"] else None

    def seat_name(self, room, s, seat):
        """The name of whoever sits in `seat` ("Someone" if it's empty or they've gone)."""
        pid = s["seats"][seat] if seat is not None and 0 <= seat < len(s["seats"]) else None
        return room.players.get(pid, {}).get("name", "Someone")

    def present(self, room, pid):
        """Is this player here: connected, a bot, or dropped out only a moment ago (they're likely on their way
        back, so timed games wait for them a little instead of skipping their go)."""
        p = room.players.get(pid) or {}
        return bool(p.get("sids")) or bool(p.get("bot")) or time.time() - p.get("left_at", 0) < DROP_GRACE

    def playing(self, room):
        """Player ids of everyone who has taken a seat (in the lobby that's who will play)."""
        return [pid for pid, p in room.players.items() if p.get("role") == "player"]

    # ---- Seats -------------------------------------------------------------------------
    def default_seat(self, room):
        """New players sit down if there's room. Mid-game they watch until the leader gives
        them a seat (except in late-join games like trivia)."""
        s = room.state
        if self.in_game(s) and not self.late_join:
            return {"role": None, "team": None}
        if len(self.playing(room)) >= self.max_players and not self.bump_bot(room, s):
            return {"role": None, "team": None}
        return {"role": "player", "team": self.pick_team(room) if self.teams else None}

    def bump_bot(self, room, s, name=None):
        """The lobby is full but a bot has a seat: the newest bot leaves so a person can sit down instead (people
        always come before bots). Returns True if a seat was freed. Never during a game (bots there hold real seats)."""
        if self.in_game(s):
            return False
        bots = [pid for pid, p in room.players.items() if p.get("bot") and p.get("role") == "player"]
        if not bots:
            return False
        gone = room.players.pop(bots[-1])                   # dicts keep insertion order: the last one added
        self._log(s, f"{gone['name']} left to make room for {name or 'a new player'}.")
        return True

    def queue_for_next(self, room, pid):
        """Someone without a seat asked to play while a game is on: they're seated when the next game starts
        (seat_queued). Returns None (no error), like any move that worked."""
        me = room.players[pid]
        if me.get("next"):
            return None
        me["next"] = True
        self._log(room.state, f"{me['name']} will play in the next game.")
        return None

    def seat_queued(self, room):
        """Seat everyone who asked to play while the last game was on (queue_for_next), while there's room; bots
        make room for them like they do for anyone in the lobby."""
        s = room.state
        for pid, p in list(room.players.items()):
            if not p.get("next"):
                continue
            p.pop("next", None)
            if p.get("role") == "player" or p.get("kicked") or p.get("spectator") or not p.get("sids"):
                continue
            if len(self.playing(room)) >= self.max_players and not self.bump_bot(room, s, p["name"]):
                continue
            p["role"] = "player"
            p["team"] = self.pick_team(room, pid) if self.teams else None

    def pick_team(self, room, exclude=None):
        """The team with the fewest seated players (ties broken at random). `exclude` = don't count this player."""
        counts = {t: sum(1 for q, p in room.players.items()
                         if q != exclude and p.get("role") == "player" and p.get("team") == t)
                  for t in self.teams}
        return min(self.teams, key=lambda t: (counts[t], random.random()))

    def seat_order(self, room, pids):
        """Seat order for a new game: random, but with teams alternating round the table."""
        random.shuffle(pids)
        if not self.teams:
            return pids
        groups = [[q for q in pids if room.players[q].get("team") == t] for t in self.teams]
        order = []
        for i in range(max(len(g) for g in groups)):
            for g in groups:
                if i < len(g):
                    order.append(g[i])
        return order

    def check_start(self, room, pids):
        """Return an error if these players can't start a game."""
        if len(pids) < self.min_players:
            return f"{self.name} needs at least {self.min_players} players with a seat."
        if len(pids) > self.max_players:
            return f"{self.name} has room for {self.max_players} players. Ask someone to watch."
        return None

    # ---- Actions -----------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        """One message from a player. The lobby and Leader tools are handled here; game moves go to play().
        Returns an error string for the page to show, None, or a dict sent back to just that player."""
        s = room.state
        me = room.players[pid]
        name = me["name"]
        leader = room.is_host(pid)

        if self.stand_in and action not in ("seat", "start", "new_game") and pid in s.get("seats", ()):
            s["acted_at"] = time.time()            # someone at the table did something: they're not away

        if action == "seat":
            play = bool(data.get("play"))
            if self.in_game(s) and not self.late_join:
                if pid in s["seats"]:
                    return "You're playing in this game. Ask the leader if you want to swap seats."
                if not play:                               # "Not next game after all"
                    me.pop("next", None)
                    return None
                return self.queue_for_next(room, pid)      # play in the next game (seated when it starts)
            if play and me.get("role") != "player" and len(self.playing(room)) >= self.max_players \
                    and not self.bump_bot(room, s, name):
                return f"All {self.max_players} seats are taken."
            me["role"] = "player" if play else None
            if self.teams:
                team = str(data.get("team") or "")
                me["team"] = team if team in self.teams else (me.get("team") if me.get("team") in self.teams
                                                               else self.pick_team(room, pid))
                if not play:
                    me["team"] = None
            if self.late_join and play:
                self.joined(room, s, pid)
            return None

        if action == "add_bot":
            if not leader:
                return "Only the leader can add bots."
            return self.add_bot(room, s, name, data)

        if action == "fill_bots":
            if not leader:
                return "Only the leader can add bots."
            return self.fill_bots(room, s, name)

        if action in ("admin_seat", "admin_give_seat", "admin_skip", "admin_end"):
            if not leader:
                return "Only the leader can use Leader tools."

        if action == "admin_seat":
            target = room.players.get(str(data.get("player", "")))
            if not target:
                return "That player isn't in this room any more."
            if self.in_game(s) and not self.late_join:
                return "The game is on. Use Give seat in Leader tools to swap someone in for a player."
            play = bool(data.get("play"))
            if target.get("bot") and not play:              # a bot sent to watch just leaves
                del room.players[str(data.get("player"))]
                self._log(s, f"[Admin] {name} removed {target['name']}.", "admin")
                return None
            if play and target.get("role") != "player" and len(self.playing(room)) >= self.max_players:
                return f"All {self.max_players} seats are taken."
            target["role"] = "player" if play else None
            if self.teams:
                team = str(data.get("team") or "")
                target["team"] = (team if team in self.teams else self.pick_team(room, str(data.get("player")))) if play else None
            where = "watching"
            if play:
                where = f"{self.teams[target['team']]}" if self.teams else "a seat"
            self._log(s, f"[Admin] {name} moved {target['name']} to {where}.", "admin")
            if self.late_join and play:
                self.joined(room, s, str(data.get("player")))
            return None

        if action == "admin_give_seat":
            if not self.in_game(s):
                return "Give seat is for swapping players during a game."
            tid = str(data.get("player", ""))
            target = room.players.get(tid)
            if not target:
                return "That player isn't in this room any more."
            try:
                seat = int(data.get("seat"))
            except (TypeError, ValueError):
                return "Pick a seat."
            if not 0 <= seat < len(s["seats"]):
                return "Pick a seat."
            if target.get("kicked"):
                return f"{target['name']} was removed from the room."
            if tid in s["seats"]:                          # someone already playing: the two swap seats
                mine = s["seats"].index(tid)
                if mine == seat:
                    return f"{target['name']} is already in that seat."
                other = s["seats"][seat]
                other_name = self.seat_name(room, s, seat)
                s["seats"][seat], s["seats"][mine] = tid, other
                cov = s.get("covering") or {}
                a, b = cov.pop(str(seat), None), cov.pop(str(mine), None)   # a kept seat's mark moves with its bot
                if a:
                    cov[str(mine)] = a
                if b:
                    cov[str(seat)] = b
                op = room.players.get(other)
                if op is not None and self.teams:
                    target["team"], op["team"] = op.get("team"), target.get("team")
                self._log(s, f"[Admin] {name} swapped {target['name']} and {other_name}: {target['name']} "
                             f"is in seat {seat + 1} now, {other_name} in seat {mine + 1}.", "admin")
                return None
            old_pid = s["seats"][seat]
            old = room.players.get(old_pid)
            old_name = self.seat_name(room, s, seat)
            s["seats"][seat] = tid
            s.get("covering", {}).pop(str(seat), None)     # someone real has it now: it isn't kept for anyone
            target["role"] = "player"
            target.pop("next", None)
            if old:
                target["team"] = old.get("team")
                old["role"], old["team"] = None, None
                if old.get("bot"):                         # a bot that loses its seat just leaves
                    room.players.pop(old_pid, None)
            self._log(s, f"[Admin] {name} gave {old_name}'s seat to {target['name']}.", "admin")
            return None

        if action == "admin_skip":
            if not self.in_game(s):
                return "There's no game on."
            what = self.skip_label(room, s)
            mark = len(s["log"])
            err = self.skip(room, s)
            if not err:                       # put the admin line before whatever the skip logged
                s["log"].insert(min(mark, len(s["log"])), {"text": f"[Admin] {name} skipped {what}.", "kind": "admin"})
            return err

        if action == "admin_end":
            if not self.in_game(s):
                return "There's no game on."
            s["over"] = True
            s["result"] = "The leader ended the game."
            self._log(s, f"[Admin] {name} ended the game.", "admin")
            return None

        if action == "new_game":
            if not leader:
                return "Only the leader can set up a new game."
            if self.in_game(s) and not data.get("confirm"):
                return "A game is still on. End it from Leader tools first."
            room.state = self.new_state(data.get("options"), old=s)
            self.seat_queued(room)
            return None

        if action == "start":
            if not leader:
                return "Only the leader can start the game."
            if self.in_game(s):
                return "The game has already started."
            self.seat_queued(room)
            pids = self.playing(room)
            err = self.check_start(room, pids)
            if err:
                return err
            if s["started"]:                      # a finished game: deal a fresh one, same options
                room.state = s = self.new_state(data.get("options"), old=s)
            elif data.get("options"):
                s["options"] = self.clean_options(data.get("options"), s["options"])
            s["seats"] = self.seat_order(room, pids)
            s["started"] = True
            err = self.begin(room, s)
            if err:
                s["started"] = False
                s["seats"] = []
                return err
            return None

        if not s["started"]:
            return "The game hasn't started yet. Waiting for the leader."
        if s["over"]:
            return "This game is over. The leader can start a new one."
        seat = self.seat_of(s, pid)
        if seat is None and not self.late_join:
            return "You're watching this game."
        # Late-join games (trivia) keep scores by player id, the others by seat number.
        return self.play(room, s, pid if self.late_join else seat, action, data)

    # ---- Bots ----------------------------------------------------------------------------
    def is_bot(self, room, pid):
        """A computer player, or a person whose turn the house is playing right now (see _stand_in_tick)."""
        return bool(room.players.get(pid, {}).get("bot")) or (pid is not None and pid == getattr(room, "_standing_in", None))

    def fill_target(self, room):
        """How many seats "Fill with bots" fills up to."""
        return max(self.min_players, min(self.max_players, self.bot_fill))

    def fill_bots(self, room, s, leader_name):
        """Top the lobby up with bots so a couple of people can still play a full game."""
        if not self.bots:
            return f"{self.name} doesn't have bots."
        if self.in_game(s):
            return "Add bots before the game starts (or use Give it to a bot for an away player)."
        want = self.fill_target(room) - len(self.playing(room))
        if want <= 0:
            return "The seats are already full enough. Use Add bot for one more."
        added = []
        for _ in range(want):
            if self._room_full(room) or len(self.playing(room)) >= self.max_players:
                break
            pid, bot = self._new_bot(room)
            bot["role"] = "player"
            bot["team"] = self.pick_team(room) if self.teams else None
            room.players[pid] = bot
            added.append(bot["name"])
        if not added:
            return "There's no room for more bots."
        self._log(s, f"{leader_name} filled the empty seats with {len(added)} bot{'s' if len(added) > 1 else ''}.")
        return None

    @staticmethod
    def _room_full(room):
        """30 players and bots at most (people only watching don't count, see server.py members)."""
        return sum(1 for p in room.players.values() if not p.get("spectator")) >= 30

    def _new_bot(self, room):
        """A new bot player (not added to the room yet): the first free "Bot N" name and a random id."""
        taken = {p["name"] for p in room.players.values()}
        n = 1
        while f"Bot {n}" in taken:
            n += 1
        pid = "bot" + "".join(random.choice(string.ascii_letters) for _ in range(12))
        return pid, {"name": f"Bot {n}", "sids": set(), "bot": True, "role": None, "team": None}

    def add_bot(self, room, s, leader_name, data):
        """Add a computer player: to a free seat in the lobby, or mid-game into seat `seat`
        (taking over from someone who has gone away). Late-join games (trivia) can also just
        take one more bot mid-game with no seat picked."""
        if not self.bots:
            return f"{self.name} doesn't have bots."
        if self._room_full(room):
            return "This room is full."
        pid, bot = self._new_bot(room)
        if self.in_game(s) and self.late_join and data.get("seat") in (None, ""):
            if len(self.playing(room)) >= self.max_players:
                return f"All {self.max_players} seats are taken."
            bot["role"] = "player"
            room.players[pid] = bot
            self.joined(room, s, pid)
            return None
        if self.in_game(s):
            try:
                seat = int(data.get("seat"))
            except (TypeError, ValueError):
                return "Pick the seat the bot should take over."
            if not 0 <= seat < len(s["seats"]):
                return "Pick the seat the bot should take over."
            old_name = self.seat_name(room, s, seat)
            self._bot_into_seat(room, s, seat, pid, bot)
            self._log(s, f"[Admin] {leader_name} gave {old_name}'s seat to {bot['name']}."
                         + (" It's theirs again if they come back." if s.get("covering", {}).get(str(seat)) else ""),
                      "admin")
            return None
        if len(self.playing(room)) >= self.max_players:
            return f"All {self.max_players} seats are taken."
        bot["role"] = "player"
        team = str(data.get("team") or "")
        bot["team"] = (team if team in self.teams else self.pick_team(room)) if self.teams else None
        room.players[pid] = bot
        where = f" to {self.teams[bot['team']]}" if self.teams else ""
        self._log(s, f"{leader_name} added {bot['name']}{where}.")
        return None

    def _bot_into_seat(self, room, s, seat, pid, bot):
        """Put a new bot into `seat` mid-game. If the person it replaces has gone (not kicked, not just benched by
        the leader while they're here), the seat is kept for them: s["covering"] remembers whose it is."""
        old_pid = s["seats"][seat]
        old = room.players.get(old_pid)
        bot["role"] = "player"
        room.players[pid] = bot
        s["seats"][seat] = pid
        cov = s.setdefault("covering", {})
        keep = cov.pop(str(seat), None)                   # a bot replacing a bot keeps the same person's mark
        if old and not old.get("bot") and not old.get("kicked") and not old.get("sids"):
            keep = old_pid
        if keep:
            cov[str(seat)] = keep
        if old:
            bot["team"] = old.get("team")
            old["role"], old["team"] = None, None
            if old.get("bot"):
                del room.players[old_pid]

    def keep_seat_tick(self, room, now):
        """The "keepseat" option: a seated person who has been gone for the chosen time gets a bot in their seat, so
        the game carries on, and the seat is kept for them (came_back). Called by server.py's tick loop for every
        room, so it works in games that have their own tick(). Returns True when the page needs an update."""
        s = room.state
        if not self.keeps_seats() or not isinstance(s, dict) or not self.in_game(s):
            return False
        limit = str(s.get("options", {}).get("keepseat", "off"))
        if limit == "off":
            return False
        changed = False
        for seat, pid in enumerate(list(s["seats"])):
            p = room.players.get(pid)
            if not p or p.get("bot") or p.get("sids") or p.get("kicked"):
                continue
            if now - p.get("left_at", now) < int(limit):
                continue
            if self._room_full(room):
                break
            bid, bot = self._new_bot(room)
            self._bot_into_seat(room, s, seat, bid, bot)
            self._log(s, f"{p['name']} left, so {bot['name']} is keeping their seat warm. "
                         f"It's theirs again when they come back.", "bad")
            changed = True
        return changed

    def came_back(self, room, pid):
        """Someone whose seat a bot was keeping (s["covering"]) joined the room again: they're back in their seat and
        the bot leaves. If the leader gave the seat to someone else meanwhile, they come back watching. Also works on
        the end screen of that game, so they're seated for Play again. Returns True if they got a seat back."""
        s = room.state
        if not isinstance(s, dict) or not s.get("started"):
            return False
        cov = s.get("covering") or {}
        for key, whose in list(cov.items()):
            if whose != pid:
                continue
            cov.pop(key, None)
            seat = int(key)
            bid = s["seats"][seat] if seat < len(s["seats"]) else None
            bot = room.players.get(bid)
            me = room.players.get(pid)
            if not bot or not bot.get("bot") or not me or me.get("kicked") or me.get("spectator"):
                return False
            s["seats"][seat] = pid
            me["role"], me["team"] = "player", bot.get("team")
            me.pop("next", None)
            del room.players[bid]
            s.pop("bot_key", None)                      # a bot move that was about to happen isn't theirs any more
            self._log(s, f"{me['name']} is back and takes their seat from {bot['name']}.", "go")
            return True
        return False

    def bot_seat(self, room, s):
        """The seat a bot should move for now, or None. Games with simultaneous turns override it."""
        turn = s.get("turn")
        if isinstance(turn, int) and 0 <= turn < len(s["seats"]) and self.is_bot(room, s["seats"][turn]):
            return turn
        return None

    def tick(self, room, now):
        """Play bots' turns, one move every BOT_DELAY seconds."""
        s = room.state
        if not self.bots or not self.in_game(s):
            return False
        seat = self.bot_seat(room, s)
        if seat is None:
            s.pop("bot_key", None)
            return self._stand_in_tick(room, s, now)
        # The bot waits BOT_DELAY after anything changes. "Something changed" = a new seat, phase or log line, which
        # every game logs after a move, so a bot that just moved waits again before its next move.
        key = [seat, s.get("phase"), len(s["log"]), s["log"][-1]["text"] if s["log"] else ""]
        if s.get("bot_key") != key:
            s["bot_key"] = key
            s["bot_due"] = now + BOT_DELAY
            return False
        if now < s.get("bot_due", 0):
            return False
        s.pop("bot_key", None)
        err = self.bot_move(room, s, seat)
        if err:                                   # a bot should never get stuck: skip it instead
            self._log(s, f"{self.seat_name(room, s, seat)} is stuck ({err}) and skips.", "bad")
            self.skip(room, s)
        return True

    def bot_move(self, room, s, seat):
        """One move for the bot in `seat`. Return an error if it can't move (it's then skipped). Games override it."""
        return "This game has no bots."

    # ---- Away players (stand_in games) ---------------------------------------------------------
    def stand_in_move(self, room, s, seat):
        """The house's move for an away player: the bot's move unless a game says otherwise."""
        return self.bot_move(room, s, seat)

    def _away_seat(self, room, s):
        """The seat of the person (not a bot) a bot would be moving for now, if it were a bot: their turn."""
        turn = s.get("turn")
        if not isinstance(turn, int) or not 0 <= turn < len(s["seats"]):
            return None
        pid = s["seats"][turn]
        if not pid or self.is_bot(room, pid) or pid not in room.players:
            return None
        # Ask the game's own bot_seat while pretending this person is a bot: that's the game's answer to "would a
        # bot move now?" (a game may be waiting on someone else even though it's this seat's turn).
        room._standing_in = pid
        try:
            seat = self.bot_seat(room, s)
        finally:
            room._standing_in = None
        return seat if seat == turn else None

    def _stand_in_tick(self, room, s, now):
        """Stand-in games: count down the away timer for the player whose turn it is, and when it runs out play their
        turn with stand_in_move. Returns True when the page needs an update (countdown started or a move made)."""
        limit = str(s["options"].get("away", "off")) if self.stand_in else "off"
        seat = self._away_seat(room, s) if limit != "off" else None
        if seat is None:
            s.pop("away_key", None)
            s.pop("away_at", None)
            return False
        pid = s["seats"][seat]
        key = [seat, s.get("phase"), len(s["log"]), s["log"][-1]["text"] if s["log"] else "", s.get("acted_at")]
        sub = s.get("away_for")                      # the house is already playing this turn for them
        if sub and (sub[0] != seat or sub[1] != s.get("acted_at")):
            s.pop("away_for", None)                  # someone else's go now, or they came back and did something
            sub = None
        if s.get("away_key") != key:                 # their go just started, or they did something: start counting
            s["away_key"] = key
            s["away_at"] = now + (BOT_DELAY if sub else int(limit))   # standing in already: finish the turn
            return True                              # so the page gets the countdown
        gone = not self.present(room, pid)
        p = room.players.get(pid) or {}
        due = s["away_at"]
        if gone:                                     # they've left the room: don't make everyone wait minutes
            due = min(due, p.get("left_at", now) + DROP_GRACE + AWAY_GONE)
        if now < due:
            return False
        name = self.seat_name(room, s, seat)
        room._standing_in = pid
        try:
            err = self.stand_in_move(room, s, seat)
        finally:
            room._standing_in = None
        s.pop("away_key", None)
        s.pop("away_at", None)
        if err:                                      # nothing sensible to do for them: keep waiting
            s["away_key"] = key
            s["away_at"] = now + int(limit)
            return False
        if not sub:
            self._log(s, f"{name} {'has left' if gone else 'is away'}, so the house is playing their turn.", "bad")
        s["away_for"] = [seat, s.get("acted_at")]
        return True

    # ---- Hooks (games override these) ----------------------------------------------------
    def begin(self, room, s):
        return None

    def play(self, room, s, seat, action, data):
        return "Unknown action."

    def skip(self, room, s):
        return "This game has no turns to skip."

    def skip_label(self, room, s):
        """What the leader's Skip skips, for the log line ("[Admin] X skipped ...")."""
        turn = s.get("turn")
        return f"{self.seat_name(room, s, turn)}'s turn" if isinstance(turn, int) else "a turn"

    def joined(self, room, s, pid):
        """Late-join games: someone took a seat mid-game (set up their score etc.)."""
        pass

    def game_view(self, room, s, seat):
        return {}

    def finish(self, s, winner, result, kind="win"):
        """End the game: who won (a seat or None) and the result line, which is logged too."""
        s["over"] = True
        s["winner"] = winner
        s["result"] = result
        self._log(s, result, kind)

    # ---- View ----------------------------------------------------------------------------
    def view(self, room, pid):
        """What this player's page gets: the shared table (seats, log, options, away countdown) + game_view()."""
        s = room.state
        seat = self.seat_of(s, pid)
        out = {
            "started": s["started"], "over": s["over"], "winner": s["winner"], "result": s["result"],
            "options": s["options"],
            "choices": {k: [[str(v), label] for v, label in c] for k, c in self.all_options().items()},
            "multi": list(self.multi),
            # the house plays this seat's turn in awayIn seconds (stand_in games; the page shows a countdown)
            "awayIn": round(max(0, s["away_at"] - time.time()), 1) if self.stand_in and s.get("away_key") else None,
            "awaySeat": s["away_key"][0] if self.stand_in and s.get("away_key") else None,
            "seats": [{"id": q, "name": room.players.get(q, {}).get("name", "Someone"),
                       "online": bool(room.players.get(q, {}).get("sids")) or self.is_bot(room, q),
                       "bot": self.is_bot(room, q),
                       "team": room.players.get(q, {}).get("team"),
                       # a bot keeping this seat warm for someone who left (they get it back when they return)
                       "keptFor": room.players.get((s.get("covering") or {}).get(str(i)), {}).get("name")}
                      for i, q in enumerate(s["seats"])],
            "playNext": bool(room.players.get(pid, {}).get("next")),   # you'll be seated when the next game starts
            "mySeat": seat, "log": s["log"][-80:],
            "minPlayers": self.min_players, "maxPlayers": self.max_players,
            "teams": self.teams, "lateJoin": self.late_join, "botsAllowed": self.bots,
            "botFill": self.fill_target(room) if self.bots else 0,
        }
        out.update(self.game_view(room, s, pid if self.late_join else seat))
        return out
