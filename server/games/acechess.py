"""ACE Hangout's Chess Room (hangout/rooms/chessroom.js): three chess tables, seats, clocks, bots and records.

One room, "hangout-chess", made the first time anyone walks into the Chess Room. Everyone in the room joins it, so
everyone can watch every table. A table:

  white / black   who sits there: {"kind": "human", "id", "name"} or {"kind": "bot", "bot", "name", "by", "local"}
  status          "idle" (setting up), "playing" or "over"
  fen0, moves     the start position and the moves played since (uci, "e2e4"); browsers work out the rest
  tc, left, since the time control [minutes, increment seconds] (None: no clocks), each side's time left (ms),
                  and when the side to move started thinking
  result, reason  "1-0" / "0-1" / "1/2-1/2", and why (checkmate, resigned, time, agreed, ...)
  draw, undo      "w"/"b": that side has offered a draw / asked for a takeback (None: nobody has)
  rematch         "w"/"b": after a game between two people, that side has offered a rematch (the other side's
                  Rematch starts it). Against a bot, or bot against bot, Rematch starts straight away.
  n, gid          game number at this table (bumped on every new game, so stale moves are refused) and the record id

Bots think in a browser, not here: the person who put the bot in the seat ("by") sends its moves. If they leave the
room, anyone still here can run a built-in bot (Stockfish or an ACE bot); a bot someone imported into their own
browser ("local") waits for them to come back. The server checks every move (chessrules.py) and runs the clocks.

Tables survive a restart (saved/chess/tables.json), and finished games go into a small record book
(saved/chess/records.json) for the room's scoreboard.

Game reviews: after a game, one browser in the room runs Stockfish over every position and sends the scores ("review",
chessreview.py turns them into accuracy, blunders and best moves). The review is kept with the game, and each human
player gets a line in their history (records players[id]["hist"]) so the room can show how they improve.

Room state: {"tables": [table, table, table], "records": {"players": {pid: {"name", "w", "l", "d", "bots", "hist"}},
"games": [the last 40 finished games], "next": next gid}}.

Page -> server (each with "t" = table index): sit / stand ({side}), bot ({side, bot, name, local}), clear (take a bot
out), tc ({base, inc}), start ({fen} optional), rematch (colours swap), reset, move ({uci, n, ply}), resign,
draw / nodraw, undo / noundo, norematch (turn a rematch offer down), claim ({kind: "win"/"draw"}: your opponent
left the room mid-game more than CLAIM_AFTER seconds ago); and review ({gid, evals}) for the record book. Chess has nothing to hide: everyone sees
every table in full.
"""
import json
import os
import re
import threading
import time

from .chessrules import START, Board
from .chessreview import clean_evals, review
from .util import write_json

ROOM = "hangout-chess"
TABLES = 3
BOT_ID = re.compile(r"^[a-z0-9-]{2,40}$")
UCI = re.compile(r"^[a-h][1-8][a-h][1-8][qrbn]?$")
TIME_CONTROLS = {(0, 0), (1, 0), (3, 0), (3, 2), (5, 0), (5, 3), (10, 0), (10, 5), (15, 10), (30, 0)}
SAVE_DIR = os.environ.get("ACE_CHESS_DIR") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "saved", "chess")
TABLES_FILE = os.path.join(SAVE_DIR, "tables.json")
RECORDS_FILE = os.path.join(SAVE_DIR, "records.json")
HISTORY = 200                          # games kept in each player's review history
REASONS = {"checkmate", "stalemate", "repetition", "fifty", "material", "resigned", "time", "agreed", "left", "leftdraw",
           "aborted"}
CLAIM_AFTER = 30                       # seconds a player must be gone before their opponent may claim the game
ABANDONED_AFTER = 3600                 # a game where every person at the table has been gone this long is aborted


def _side(v):
    """"w" or "b" from what the page sent (anything not black is white)."""
    return "b" if str(v) in ("b", "black") else "w"


def _other(c):
    """The other colour."""
    return "b" if c == "w" else "w"


def _idx(c):
    """Index into a table's "left" clock list: 0 = white, 1 = black."""
    return 0 if c == "w" else 1


def new_table():
    """An empty table (see the top of the file)."""
    return {"n": 0, "white": None, "black": None, "status": "idle", "fen0": START, "moves": [], "tc": None,
            "left": [0, 0], "since": None, "result": None, "reason": None, "draw": None, "undo": None,
            "started": None, "ended": None, "rematch": None}


class AceChess:
    id = "acechess"
    name = "Chess Room"

    def __init__(self):
        self._boards = {}                 # table index -> (game number, moves played, Board) so moves aren't replayed
        self._io = threading.Lock()
        self._prune_at = 0

    # ---- Saving ----------------------------------------------------------------------------------------------------
    def _read(self, path, default):
        """A saved JSON file, or `default` if it's missing or broken."""
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return default

    def _write(self, path, data):
        """Save JSON via a temp file. The lock covers the swap too, so two saves at once can't trip over one tmp file."""
        try:
            os.makedirs(SAVE_DIR, exist_ok=True)
            write_json(path, data, self._io, separators=(",", ":"))
        except OSError:
            pass

    def _save(self, s):
        """Save the tables (after every change, so a restart picks up where it was)."""
        self._write(TABLES_FILE, {"tables": s["tables"]})

    def new_state(self, options=None, old=None):
        """Three empty tables and the saved record book."""
        return {"tables": [new_table() for _ in range(TABLES)], "records": self._norm(self._read(RECORDS_FILE, {"players": {}, "games": []}))}

    @staticmethod
    def _norm(recs):
        """Give every saved game an id (games from before reviews have none), so any of them can be reviewed."""
        if not isinstance(recs, dict):
            recs = {}
        recs.setdefault("players", {})
        games = recs.setdefault("games", [])
        nxt = recs.get("next") if isinstance(recs.get("next"), int) else 1
        for g in games:
            if isinstance(g, dict) and not isinstance(g.get("gid"), int):
                g["gid"] = nxt
                nxt += 1
        recs["next"] = max([nxt] + [g["gid"] + 1 for g in games if isinstance(g, dict) and isinstance(g.get("gid"), int)])
        return recs

    def restore(self, code):
        """The Chess Room's room comes into being the first time anyone walks in, with the tables as they were left."""
        if code != ROOM:
            return None
        s = self.new_state()
        saved = self._read(TABLES_FILE, {}).get("tables")
        if isinstance(saved, list):
            for i, t in enumerate(saved[:TABLES]):
                core = {"n", "white", "black", "status", "fen0", "moves", "tc", "left", "since"}
                if isinstance(t, dict) and core <= set(t):
                    for k, v in new_table().items():    # tables saved before a key was added get its default
                        t.setdefault(k, v)
                    if t["status"] == "playing" and t["since"]:
                        t["since"] = time.time()      # the clock doesn't run while the server was off
                    s["tables"][i] = t
        return s

    def default_seat(self, room):
        """Nobody has a room-level seat: people sit at a table with "sit"."""
        return {"role": None, "team": None}

    def _log(self, s, text, kind=""):
        pass                                  # the Chess Room has no log (server.py may call this)

    def in_game(self, s):
        """A game is on at any table (server.py uses it, e.g. to hold a restart)."""
        return any(t["status"] == "playing" for t in s["tables"])

    # ---- Helpers ---------------------------------------------------------------------------------------------------
    def board(self, i, t):
        """The table's position, from the cache when it's up to date."""
        cached = self._boards.get(i)
        if cached and cached[0] == t["n"] and cached[1] == len(t["moves"]):
            return cached[2]
        bd = Board(t["fen0"])
        for u in t["moves"]:
            if not bd.push(u):
                break
        self._boards[i] = (t["n"], len(t["moves"]), bd)
        return bd

    def _seat_of(self, t, pid):
        """The colour this person plays at table t, or None."""
        for c, key in (("w", "white"), ("b", "black")):
            seat = t[key]
            if seat and seat["kind"] == "human" and seat["id"] == pid:
                return c
        return None

    @staticmethod
    def _key(c):
        """The table key for a colour: "white" or "black"."""
        return "white" if c == "w" else "black"

    def _online(self, room, pid):
        """Connected right now."""
        p = room.players.get(pid)
        return bool(p and p.get("sids"))

    def _can_move_for(self, room, t, c, pid):
        """May this person send colour c's move? The human in the chair; for a bot, whoever put it there, or anyone
        here if they've left (unless it's a bot only their own browser has)."""
        seat = t[self._key(c)]
        if not seat:
            return False
        if seat["kind"] == "human":
            return seat["id"] == pid
        if seat["by"] == pid:
            return True
        return not seat.get("local") and not self._online(room, seat["by"]) and room.players.get(pid, {}).get("sids")

    def _away(self, room, pid, now):
        """Seconds since this person left the room (0 while they're connected)."""
        p = room.players.get(pid)
        if not p:
            return ABANDONED_AFTER                    # forgotten by the room: gone a long time
        if p.get("sids"):
            return 0
        return max(0, now - p.get("left_at", now))

    def _charge_clock(self, t, now):
        """Take the thinking time off the side to move (called before the move changes sides)."""
        if not t["tc"] or not t["since"]:
            return
        k = _idx(self._turn(t))
        t["left"][k] = max(0, t["left"][k] - int((now - t["since"]) * 1000))
        t["since"] = now

    def _turn(self, t):
        """Whose move it is: from the start position's side to move and how many moves have been played."""
        black_first = t["fen0"].split()[1] == "b"
        return "b" if (len(t["moves"]) % 2 == 1) != black_first else "w"

    def _finish(self, room, i, t, result, reason):
        """The game at table i is over. Aborted games (fewer than 2 moves) don't go in the record book."""
        t["status"] = "over"
        t["result"], t["reason"] = result, reason
        t["draw"] = t["undo"] = None
        t["since"] = None
        t["ended"] = time.time()
        if reason != "aborted":
            self._record(room.state, t)

    def _record(self, s, t):
        """Add a finished game to the record book: each human's win/loss/draw (and their score against each bot),
        and the game itself (the last 40 are kept, for reviews and PGN downloads)."""
        recs = s["records"]
        players = recs.setdefault("players", {})
        names = {}
        for c in ("w", "b"):
            seat = t[self._key(c)]
            names[c] = seat["name"] if seat else "?"
        humans = {c: t[self._key(c)] for c in ("w", "b") if t[self._key(c)] and t[self._key(c)]["kind"] == "human"}
        for c, seat in humans.items():
            opp = t[self._key(_other(c))]
            rec = players.setdefault(seat["id"], {"name": seat["name"], "w": 0, "l": 0, "d": 0, "bots": {}})
            rec["name"] = seat["name"]
            won = (t["result"] == "1-0") == (c == "w") and t["result"] != "1/2-1/2"
            k = "d" if t["result"] == "1/2-1/2" else "w" if won else "l"
            rec[k] += 1
            if opp and opp["kind"] == "bot":
                b = rec["bots"].setdefault(opp["bot"], {"name": opp["name"], "w": 0, "l": 0, "d": 0})
                b[k] += 1
        games = recs.setdefault("games", [])
        gid = recs.get("next", 1)
        recs["next"] = gid + 1
        t["gid"] = gid
        games.append({"gid": gid, "white": names["w"], "black": names["b"], "result": t["result"], "reason": t["reason"],
                      "wid": humans["w"]["id"] if "w" in humans else None, "bid": humans["b"]["id"] if "b" in humans else None,
                      "moves": t["moves"][:600], "fen0": t["fen0"], "tc": t["tc"], "at": int(time.time()),
                      "wb": t["white"]["kind"] == "bot" if t["white"] else False,
                      "bb": t["black"]["kind"] == "bot" if t["black"] else False})
        del games[:-40]
        self._write(RECORDS_FILE, recs)

    def _start(self, t, now):
        """A new game at this table: fresh moves and full clocks."""
        t["n"] += 1
        t["status"] = "playing"
        t["moves"] = []
        t["result"] = t["reason"] = t["draw"] = t["undo"] = t["rematch"] = None
        t["started"], t["ended"] = now, None
        t["gid"] = None
        if t["tc"]:
            t["left"] = [t["tc"][0] * 60000, t["tc"][0] * 60000]
        t["since"] = now

    # ---- Actions ---------------------------------------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        """One message from the page: a review, or a move at table data["t"]. Any change is saved at once."""
        s = room.state
        me = room.players[pid]
        if action == "review":
            return self._review(room, me, data)
        try:
            i = int(data.get("t", 0))
        except (TypeError, ValueError):
            return "There's no table there."
        if not 0 <= i < TABLES:
            return "There's no table there."
        t = s["tables"][i]
        now = time.time()
        mine = self._seat_of(t, pid)
        err = self._act(room, i, t, pid, me, mine, action, data, now)
        if err is None:
            self._save(s)
        return err

    def _taken(self, room, t, key, pid):
        """An error if someone else (a person who's here) is in that chair."""
        seat = t[key]
        if seat and seat["kind"] == "human" and seat["id"] != pid and self._online(room, seat["id"]):
            return f"{seat['name']} is sitting there."
        return None

    def _act(self, room, i, t, pid, me, mine, action, data, now):
        """One action at table i. `mine` = the colour this person plays here (or None). Returns an error or None."""
        if action == "sit":
            c = _side(data.get("side"))
            key = self._key(c)
            if t["status"] == "playing":
                return "A game is on at this table. Watch, or take another table."
            taken = self._taken(room, t, key, pid)
            if taken:
                return taken
            for j, other in enumerate(room.state["tables"]):
                if j != i and other["status"] == "playing" and self._seat_of(other, pid):
                    return "You're playing at another table."
            if mine and mine != c:
                t[self._key(mine)] = None
            # Sitting here gets you up from any other table that isn't mid-game, so nobody leaves a ghost in a chair
            for j, other in enumerate(room.state["tables"]):
                was = self._seat_of(other, pid)
                if j != i and was and other["status"] != "playing":
                    other[self._key(was)] = None
                    other["rematch"] = None
            t[key] = {"kind": "human", "id": pid, "name": me["name"]}
            t["rematch"] = None
            if t["status"] == "over":
                t["status"] = "idle"
            return None
        if action == "stand":
            if not mine:
                return None
            if t["status"] == "playing":             # leaving mid-game loses it (or aborts it before both have moved)
                if len(t["moves"]) < 2:
                    self._finish(room, i, t, None, "aborted")
                else:
                    self._finish(room, i, t, "0-1" if mine == "w" else "1-0", "left")
            t[self._key(mine)] = None
            t["rematch"] = None
            return None
        if action == "bot":
            c = _side(data.get("side"))
            key = self._key(c)
            bot, name = str(data.get("bot", "")), re.sub(r"\s+", " ", str(data.get("name", ""))).strip()[:30]
            if t["status"] == "playing":
                return "Wait for this game to finish."
            if not BOT_ID.match(bot) or not name:
                return "That bot can't sit down."
            taken = self._taken(room, t, key, pid)
            if taken:
                return taken
            if mine == c:
                return "Stand up first, then put a bot in your chair."
            t[key] = {"kind": "bot", "bot": bot, "name": name, "by": pid, "local": bool(data.get("local"))}
            t["rematch"] = None
            if t["status"] == "over":
                t["status"] = "idle"
            return None
        if action == "clear":
            c = _side(data.get("side"))
            seat = t[self._key(c)]
            if t["status"] == "playing":
                return "Wait for this game to finish."
            if seat and seat["kind"] == "bot":
                t[self._key(c)] = None
                t["rematch"] = None
            return None
        if action == "tc":
            if t["status"] == "playing":
                return "Change the clock between games."
            try:
                tc = (int(data.get("base", 0)), int(data.get("inc", 0)))
            except (TypeError, ValueError):
                return "That's not a time control."
            if tc not in TIME_CONTROLS:
                return "That's not a time control."
            t["tc"] = list(tc) if tc[0] else None   # (0, 0) = no clocks
            return None
        if action == "start":
            if t["status"] == "playing":
                return "A game is already on."
            if not t["white"] or not t["black"]:
                return "Both chairs need a player or a bot."
            bots = t["white"]["kind"] == "bot" and t["black"]["kind"] == "bot"
            if not mine and not bots:
                return "Only the players at this table can start the game."
            busy = self._busy_elsewhere(room, i, t)
            if busy:
                return busy
            fen = str(data.get("fen") or START)
            if fen != START:
                try:
                    bd = Board(fen)
                    # Already over, or the side NOT to move is in check (an impossible position)
                    if bd.status()[0] or bd.in_check("b" if bd.turn == "w" else "w"):
                        return "That position is already over."
                    fen = bd.fen()
                except (ValueError, IndexError):
                    return "That position isn't a valid FEN."
            t["fen0"] = fen
            self._start(t, now)
            return None
        if action == "rematch":
            if t["status"] == "playing":
                return "A game is already on."
            if not t["white"] or not t["black"]:
                return "Both chairs need a player or a bot."
            if not mine and not (t["white"]["kind"] == "bot" and t["black"]["kind"] == "bot"):
                return "Only the players at this table can start a rematch."
            # Two people: Rematch is an offer, and the game only starts when the other player says yes too (so nobody
            # gets thrown into a timed game they didn't ask for). Against a bot it starts at once.
            both = t["white"]["kind"] == "human" and t["black"]["kind"] == "human"
            if both and t.get("rematch") != _other(mine):
                t["rematch"] = mine
                return None
            busy = self._busy_elsewhere(room, i, t)
            if busy:
                return busy
            t["white"], t["black"] = t["black"], t["white"]
            t["fen0"] = START
            self._start(t, now)
            return None
        if action == "norematch":
            if t.get("rematch") and mine and t["rematch"] != mine:
                t["rematch"] = None
            return None
        if action == "reset":
            if t["status"] == "playing":
                return "Resign or finish the game first."
            t["status"], t["moves"], t["result"], t["reason"], t["fen0"] = "idle", [], None, None, START
            t["rematch"] = None
            t["n"] += 1
            return None
        if action == "move":
            if t["status"] != "playing":
                return "The game isn't on."
            uci = str(data.get("uci", "")).lower()
            if not UCI.match(uci):
                return "That's not a move."
            c = self._turn(t)
            if not self._can_move_for(room, t, c, pid):
                return "It's not your move."
            # The page says which game (n) and position (ply) it moved in, so a late or doubled move can't land on a
            # newer position (e.g. a bot's move arriving after a takeback).
            if str(data.get("n", t["n"])) != str(t["n"]) or str(data.get("ply", len(t["moves"]))) != str(len(t["moves"])):
                return "That move was for an older position."
            bd = self.board(i, t)
            if not bd.push(uci):
                self._boards.pop(i, None)
                return "That move isn't legal."
            self._charge_clock(t, now)
            if t["tc"] and t["since"]:
                k = _idx(c)
                if t["left"][k] <= 0:                  # the move came in after the flag fell: it doesn't count
                    self._boards.pop(i, None)
                    self._flag(room, i, t, c)
                    return None
                t["left"][k] += t["tc"][1] * 1000      # the increment
            t["moves"].append(uci)
            self._boards[i] = (t["n"], len(t["moves"]), bd)
            t["since"] = now
            if t["draw"] and t["draw"] != c:
                t["draw"] = None                       # moving instead of answering turns the draw offer down
            t["undo"] = None
            result, reason = bd.status()
            if result:
                self._finish(room, i, t, result, reason)
            return None
        if action == "resign":
            if t["status"] != "playing" or not mine:
                return "You're not playing here."
            if len(t["moves"]) < 2:
                self._finish(room, i, t, None, "aborted")
            else:
                self._finish(room, i, t, "0-1" if mine == "w" else "1-0", "resigned")
            return None
        if action == "draw":
            if t["status"] != "playing" or not mine:
                return "You're not playing here."
            opp = t[self._key(_other(mine))]
            if opp["kind"] == "bot":
                return f"{opp['name']} is a bot. Bots play on."
            if t["draw"] == _other(mine):
                self._finish(room, i, t, "1/2-1/2", "agreed")
            else:
                t["draw"] = mine
            return None
        if action == "nodraw":
            if t["draw"] and mine and t["draw"] != mine:
                t["draw"] = None
            return None
        if action == "undo":
            if t["status"] != "playing" or not mine:
                return "You're not playing here."
            opp = t[self._key(_other(mine))]
            if opp["kind"] == "bot":
                if t["tc"]:
                    return "No takebacks with the clock on."
                # take back to your own move again: one ply if it's the bot's turn, two if it's yours
                back = 1 if self._turn(t) != mine else 2
                if len(t["moves"]) < back:
                    return "There's nothing to take back."
                del t["moves"][-back:]
                self._boards.pop(i, None)
                t["since"] = now
                return None
            if t["undo"] == _other(mine):
                asker = t["undo"]                       # back to the asker's move again: 1 ply, or 2 if it's their turn
                back = 1 if self._turn(t) != asker else 2
                del t["moves"][-min(back, len(t["moves"])):]
                self._boards.pop(i, None)
                t["undo"] = None
                t["since"] = now
                return None
            if len(t["moves"]) < (1 if self._turn(t) != mine else 2):
                return "There's nothing to take back."       # you haven't moved yet: nothing of yours to take back
            t["undo"] = mine
            return None
        if action == "claim":
            # Your opponent left the room mid-game: after CLAIM_AFTER seconds you may take the win (or call it a draw)
            # instead of waiting at the board for them forever.
            if t["status"] != "playing" or not mine:
                return "You're not playing here."
            opp = t[self._key(_other(mine))]
            if not opp or opp["kind"] != "human":
                return "Bots don't leave."
            gone = self._away(room, opp["id"], now)
            if not gone:
                return f"{opp['name']} is still here."
            if gone < CLAIM_AFTER:
                return f"Give {opp['name']} {int(CLAIM_AFTER - gone) + 1} more seconds to come back."
            if len(t["moves"]) < 2:
                self._finish(room, i, t, None, "aborted")
            elif data.get("kind") == "draw":
                self._finish(room, i, t, "1/2-1/2", "leftdraw")
            else:
                self._finish(room, i, t, "1-0" if mine == "w" else "0-1", "left")
            return None
        if action == "noundo":
            if t["undo"] and mine and t["undo"] != mine:
                t["undo"] = None
            return None
        return "Unknown action."

    # ---- Reviews -------------------------------------------------------------------------------------------------------
    def _game(self, s, gid):
        """A game in the record book by its id, or None."""
        for g in s["records"].get("games", []):
            if isinstance(g, dict) and g.get("gid") == gid:
                return g
        return None

    def _review(self, room, me, data):
        """A browser finished Stockfish's pass over a game: keep the review and add it to each player's history."""
        s = room.state
        try:
            gid = int(data.get("gid"))
        except (TypeError, ValueError):
            return "There's no game like that."
        g = self._game(s, gid)
        if not g:
            return "That game is too old: the record book only keeps the last 40."
        if g.get("rv"):
            return None                                # someone else's browser got there first: fine
        moves = g.get("moves") or []
        if not moves:
            return "There are no moves to review."
        evals = clean_evals(data.get("evals"), len(moves))
        if evals is None:
            return "Those scores don't fit the game."
        rv = review(moves, g.get("fen0"), evals)
        rv["first"] = evals[0][:2]
        rv["by"], rv["at"] = me.get("name", "?"), int(time.time())
        g["rv"] = rv
        players = s["records"].setdefault("players", {})
        for c, key in (("w", "wid"), ("b", "bid")):
            pid = g.get(key)
            rec = players.get(pid) if pid else None
            if rec is None:
                continue
            res = "d" if g["result"] == "1/2-1/2" else "w" if (g["result"] == "1-0") == (c == "w") else "l"
            hist = rec.setdefault("hist", [])
            hist.append({"gid": gid, "at": g.get("at"), "c": c, "res": res, "opp": g["black" if c == "w" else "white"],
                         "bot": bool(g["bb" if c == "w" else "wb"]), "acc": rv[c]["acc"], "n": rv[c]["n"],
                         "i": rv[c]["i"], "m": rv[c]["m"], "x": rv[c]["x"], "best": rv[c]["best"]})
            hist.sort(key=lambda h: h.get("at") or 0)
            del hist[:-HISTORY]
        self._write(RECORDS_FILE, s["records"])
        return None

    @staticmethod
    def _short(g):
        """A game for the lists: who, result, and the accuracies once it's reviewed."""
        out = {k: g.get(k) for k in ("gid", "white", "black", "result", "reason", "at", "tc")}
        rv = g.get("rv")
        out["acc"] = [rv["w"]["acc"], rv["b"]["acc"]] if rv else None
        out["n"] = len(g.get("moves") or [])
        return out

    def _busy_elsewhere(self, room, i, t):
        """An error if someone in this table's chairs is already playing at another table (one game at a time)."""
        for key in ("white", "black"):
            seat = t[key]
            if not seat or seat["kind"] != "human":
                continue
            for j, other in enumerate(room.state["tables"]):
                if j != i and other["status"] == "playing" and self._seat_of(other, seat["id"]):
                    return f"{seat['name']} is playing at another table."
        return None

    def _flag(self, room, i, t, c):
        """Side c ran out of time: they lose, unless the other side couldn't possibly mate (then it's a draw)."""
        bd = self.board(i, t)
        if not bd.can_mate(_other(c)):
            self._finish(room, i, t, "1/2-1/2", "time")
        else:
            self._finish(room, i, t, "0-1" if c == "w" else "1-0", "time")

    # ---- The clock -------------------------------------------------------------------------------------------------
    def tick(self, room, now):
        """Flag anyone whose clock has run out, and now and then forget people who left long ago."""
        changed = False
        for i, t in enumerate(room.state["tables"]):
            if t["status"] != "playing" or not t["tc"] or not t["since"]:
                continue
            c = self._turn(t)
            k = _idx(c)
            if t["left"][k] - (now - t["since"]) * 1000 <= 0:
                t["left"][k] = 0
                self._flag(room, i, t, c)
                changed = True
        for i, t in enumerate(room.state["tables"]):
            # A game where every person at the table has been gone an hour is aborted, so it doesn't hold the table
            # (or keep its players from starting a game anywhere else) for ever. Bot-only games are left alone.
            if t["status"] != "playing":
                continue
            humans = [seat["id"] for seat in (t["white"], t["black"]) if seat and seat["kind"] == "human"]
            if humans and all(self._away(room, q, now) >= ABANDONED_AFTER for q in humans):
                self._finish(room, i, t, None, "aborted")
                changed = True
        if now > self._prune_at:                       # forget people who left long ago, so the room never fills up
            self._prune_at = now + 60
            seated = {seat["id"] for t in room.state["tables"] for seat in (t["white"], t["black"])
                      if seat and seat["kind"] == "human"}
            for q, p in list(room.players.items()):
                if not p.get("sids") and q not in seated and now - p.get("left_at", now) > 600 and q != room.host:
                    del room.players[q]
        if changed:
            self._save(room.state)
        return changed

    # ---- What each person sees -------------------------------------------------------------------------------------
    def view(self, room, pid):
        """Every table (with who's online in each chair), the top 10 scoreboard, your own record and the recent games."""
        s = room.state
        now = time.time()
        tables = []
        for t in s["tables"]:
            v = dict(t)
            v["mine"] = self._seat_of(t, pid)
            v["gid"] = t.get("gid")
            g = self._game(s, t["gid"]) if t["status"] == "over" and t.get("gid") else None
            v["review"] = g.get("rv") if g else None
            if t["status"] == "playing" and t["tc"] and t["since"]:
                v["think"] = round((now - t["since"]) * 1000)     # how long the side to move has been thinking
            for key in ("white", "black"):
                seat = t[key]
                if seat:
                    seat = dict(seat)
                    who = seat["id"] if seat["kind"] == "human" else seat["by"]
                    seat["online"] = self._online(room, who)
                    if seat["kind"] == "human" and not seat["online"]:
                        seat["away"] = int(self._away(room, who, now))   # seconds gone (the claim button waits for 30)
                    v[key] = seat
            tables.append(v)
        recs = s["records"]
        top = sorted(({"id": q, "name": r["name"], "w": r["w"], "l": r["l"], "d": r["d"]}
                      for q, r in recs.get("players", {}).items()), key=lambda r: (-(r["w"] + r["d"] / 2), r["l"]))[:10]
        mine = recs.get("players", {}).get(pid)
        if mine:
            mine = {**mine, "hist": (mine.get("hist") or [])[-60:]}
        return {"tables": tables, "now": now, "top": top, "me": mine,
                "recent": [self._short(g) for g in recs.get("games", [])[-8:]][::-1],
                "people": {q: p["name"] for q, p in room.players.items() if p.get("sids")}}

    def lookup(self, kind, args=None):
        """/api/acechess/lookup/games: the last finished games with their moves and reviews (PGN download, review panel).
        /api/acechess/lookup/player?id=...: one player's record and review history (the progress panel)."""
        recs = self._norm(self._read(RECORDS_FILE, {}))
        if kind == "games":
            return {"games": [{k: v for k, v in g.items() if k not in ("wid", "bid")} for g in recs.get("games", []) if isinstance(g, dict)]}
        if kind == "player":
            pid = str((args or {}).get("id", ""))
            rec = recs.get("players", {}).get(pid)
            if not rec:
                return {"player": None}
            return {"player": {"id": pid, "name": rec.get("name"), "w": rec.get("w", 0), "l": rec.get("l", 0), "d": rec.get("d", 0),
                               "hist": rec.get("hist") or []}}
        return None
