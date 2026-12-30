"""ACE Forgery: a drawing + bluffing party game. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

The idea: the gallery is hanging a new show, and every artist has been told its title ("a toaster"). One player,
the FORGER, only knows the theme ("In the kitchen"). Everyone draws at the same time on their own phone, so the
forger has to fake a picture that fits a title they've never seen.

A round goes:

  draw    everyone draws (the clock is a room option). Halfway through, if "Forger's peek" is on, each forger is
          shown one artist's drawing as it is so far. So artists who draw the title too plainly, too early, hand
          the forger the answer.
  vote    the whole gallery goes up. Each player picks who they think the forger is, and can star one favourite
          drawing (not their own).
  guess   the forger is unmasked. Caught or not, each forger then tries to name the real title from six titles of
          the theme. That's the artists' problem: draw clearly enough to prove you know the title, but not so
          clearly that the forger can read it off your picture.
  reveal  the title, who guessed what, and the points. Then the next round, or the end.

Extras (Dec 29):
  plaques  each picture can carry a short gallery plaque its artist writes ("Study in blue"). An artist's plaque can't
           give the title away (it's refused if it does); the forger's plaque is a second chance to bluff.
  peek     at the unmasking everyone sees whose drawing each forger peeked at.
  awards   the end screen names the Master Forger, the Sharpest Eye and the Gallery Favourite.
  themes   a room doesn't get the same themes again until it has been through the rest of prompts.txt.

Points (also in game.json's rules):
  artist  +1 for voting for a forger
  forger  +3 for getting away with it (more votes on an artist than on you), +2 for naming the title
  anyone  +1 for every star their drawing gets

Titles are in party/forgery/prompts.txt ("Theme | title; title; ..."), read again whenever the file changes.
"""
import math
import random
import re

from .kit import KitGame, move, shuffled

# ---- Drawing limits ---------------------------------------------------------------------------------------------
# A drawing is a list of strokes, the same shape party/relay/pad.js draws: {"c": "#rrggbb", "w": width,
# "p": [x, y, x, y, ...]} on a 1000 x 750 sheet. The page sends the whole list, so these limits keep one player
# from sending something huge (every number counts, so 16000 = 8000 points, plenty for a 90 second doodle).
# A paint-bucket fill is {"c": "#rrggbb", "fill": True, "p": [x, y]} (pad.js floods the area around that point).
# Fills are slow to draw on a phone, so a picture keeps at most MAX_FILLS of them.
PAD_W, PAD_H = 1000, 750
MAX_STROKES = 400
MAX_NUMBERS = 16000
MAX_FILLS = 40
COLOUR = re.compile(r"^#[0-9a-fA-F]{6}$")

TITLE_CHOICES = 6          # the real title + 5 others from the same theme, when the forger guesses
VOTE_SECONDS = 50
GUESS_SECONDS = 25
REVEAL_SECONDS = 10


def clean_strokes(raw):
    """What the page sent, as a safe list of strokes, or None if it isn't a drawing at all.
    Bad strokes inside a good list are dropped rather than failing the whole picture."""
    if not isinstance(raw, list):
        return None
    out, numbers, fills = [], 0, 0
    for st in raw[:MAX_STROKES]:
        if not isinstance(st, dict):
            continue
        c, w, p = st.get("c"), st.get("w"), st.get("p")
        if not isinstance(c, str) or not COLOUR.match(c) or not isinstance(p, list) or len(p) < 2 or len(p) % 2:
            continue
        if st.get("fill") is True:
            # A paint-bucket fill: one point, no width. Past the fill limit the rest are dropped.
            if fills >= MAX_FILLS:
                continue
            try:
                x, y = max(0, min(PAD_W - 1, int(p[0]))), max(0, min(PAD_H - 1, int(p[1])))
            except (TypeError, ValueError, OverflowError):
                continue
            fills += 1
            numbers += 2
            out.append({"c": c.lower(), "fill": True, "p": [x, y]})
            continue
        try:
            w = max(2, min(60, int(w)))
            # Clamp every point onto the sheet: x numbers are at even places, y numbers at odd places.
            pts = [max(0, min(PAD_W if i % 2 == 0 else PAD_H, int(v))) for i, v in enumerate(p)]
        except (TypeError, ValueError, OverflowError):
            continue
        if numbers + len(pts) > MAX_NUMBERS:
            break                            # past the size limit: keep what fits
        numbers += len(pts)
        out.append({"c": c.lower(), "w": w, "p": pts})
    return out


PLAQUE_LIMIT = 40          # characters on a gallery plaque


def words(text):
    """Text as lower-case words, punctuation dropped ("T. rex!" -> ["t", "rex"])."""
    return re.findall(r"[a-z0-9]+", text.lower().replace("'", ""))


def gives_away(plaque, title):
    """True when an artist's plaque would give the title away: it holds the whole title, or any word of the
    title that's 4+ letters long ("Toast on a plate" for "toast"; "a pan" is fine for "frying pan" but "frying"
    isn't). Plurals and -ing endings of those words count too. Short words (a, of, egg...) are left alone unless the
    title is one short word."""
    plaque_words = words(plaque)
    title_words = words(title)
    if not title_words:
        return False
    joined = " " + " ".join(plaque_words) + " "
    if " " + " ".join(title_words) + " " in joined or "".join(title_words) in "".join(plaque_words):
        return True
    for tw in title_words:
        if len(tw) < 4 and len(title_words) > 1:
            continue
        for pw in plaque_words:
            if pw == tw or (pw.startswith(tw) and len(pw) - len(tw) <= 3) or (tw.startswith(pw) and len(pw) >= 4):
                return True
    return False


# Plaques the bots hang under their doodles (they can't really draw, so they lean on the bluff).
BOT_PLAQUES = ["Untitled", "Study No. 4", "From memory", "Self portrait", "Done in a hurry", "My best work",
               "It's obvious", "Don't look too closely", "Inspired by real events", "A quiet morning"]


class Forgery(KitGame):
    id = "forgery"            # the folder name; never change it once people have played (rejoin links use it)
    spectate = True           # watchers (the "shared screen" on a TV) see the gallery and the reveals, never a title

    # ---- Titles ------------------------------------------------------------------------------------------------
    def themes(self):
        """prompts.txt as [(theme, [titles])], keeping only themes with enough titles to guess from."""
        out = []
        for line in self.lines("prompts.txt"):
            theme, _, rest = line.partition("|")
            titles = [t.strip() for t in rest.split(";") if t.strip()]
            if theme.strip() and len(titles) >= TITLE_CHOICES:
                out.append((theme.strip(), titles))
        return out

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        themes = self.themes()
        n = len(s["seats"])
        # One forger, or two in a big room (7+) when the leader leaves it on "auto".
        s["forgers_each"] = 2 if (self.option(s, "forgers") == "auto" and n >= 7) else 1
        # "lap" = just enough rounds for everyone to forge once (fairest); otherwise a fixed number.
        pick = self.option(s, "rounds")
        rounds = -(-n // s["forgers_each"]) if pick == "lap" else int(pick)
        if len(themes) < rounds:
            return f"There are only {len(themes)} themes in prompts.txt. Add more, or pick fewer rounds."
        s["deck"] = self.deal_themes(room, themes, rounds)   # kept off s["pub"], so nobody can read ahead
        # Who forges when: go round a shuffled order of seats, so everyone gets a go before anyone gets a second.
        s["forge_order"] = shuffled(range(n))
        s["forge_next"] = 0
        s["history"] = []                            # every round's gallery, for the end screen (sent only then)
        # Running totals for the end-of-show awards: right votes, stars won, points scored while forging.
        s["stats"] = {"eye": [0] * n, "stars": [0] * n, "forge": [0] * n}
        s["pub"].update(rounds=rounds, forgers_each=s["forgers_each"], peek=self.option(s, "peek") == "on",
                        plaques=self.option(s, "plaques") != "off", awards=None)
        self.start_round(room, s)

    def deal_themes(self, room, themes, rounds):
        """`rounds` themes, fresh ones first: the room remembers the themes it has played (room.forgery_seen), so a
        second game in the same room doesn't deal the same kitchen again until every other theme has had a turn."""
        seen = getattr(room, "forgery_seen", None)
        if not isinstance(seen, list):
            seen = []
        fresh = [t for t in themes if t[0] not in seen]
        if len(fresh) < rounds:                      # been through (nearly) all of them: start the cycle again
            seen = []
            fresh = list(themes)
        deck = shuffled(fresh)[:rounds]
        try:
            room.forgery_seen = seen + [t[0] for t in deck]
        except AttributeError:                       # a room that can't take attributes: just no memory
            pass
        return deck

    def pick_forgers(self, s):
        """The next forger(s) from the rotation (never the same seat twice in one round)."""
        order, picked = s["forge_order"], []
        while len(picked) < s["forgers_each"]:
            seat = order[s["forge_next"] % len(order)]
            s["forge_next"] += 1
            if seat not in picked:
                picked.append(seat)
        return picked

    def start_round(self, room, s):
        """Deal the round: a theme, its secret title, the forger(s), then everyone draws."""
        theme, titles = s["deck"][s["round"] - 1]
        title = random.choice(titles)
        s["title"] = title
        s["others"] = [t for t in titles if t != title]   # the wrong answers the forger can pick from
        s["forgers"] = self.pick_forgers(s)
        s["drafts"] = {}                                  # {seat: strokes so far}, sent by the page every few seconds
        s["plaques"] = {}                                 # {seat: plaque text}, hung with the picture
        s["peeked"] = False
        s["gain"] = [0] * len(s["seats"])                 # points this round, for the reveal
        for seat in range(len(s["seats"])):
            if seat in s["forgers"]:
                s["hidden"][seat] = {"role": "forger", "peek": None}
            else:
                s["hidden"][seat] = {"role": "artist", "title": title}
        s["pub"].update(theme=theme, gallery=None, unmask=None, titles=None, reveal=None)
        self.phase(s, "draw", seconds=int(self.option(s, "clock")), everyone=True)

    # ---- Drawing ---------------------------------------------------------------------------------------------
    @move("draft", phase="draw")
    def draft(self, room, s, seat, data):
        """The page sends the drawing so far every few seconds. Not an answer: it's what the forger's peek shows,
        and what gets hung if the clock runs out before you press Done."""
        strokes = clean_strokes(data.get("strokes"))
        if strokes is None:
            return "That drawing didn't come through."
        s["drafts"][str(seat)] = strokes
        return None

    @move("done", phase="draw")
    def done(self, room, s, seat, data):
        """Hang it: the finished drawing. Pressing Done again (after more drawing) replaces it."""
        strokes = clean_strokes(data.get("strokes"))
        if not strokes:
            return "Draw something first."
        s["drafts"][str(seat)] = strokes
        return self.answer(s, seat, strokes)

    @move("plaque", phase="draw")
    def plaque(self, room, s, seat, data):
        """The little plaque under your picture (optional, PLAQUE_LIMIT characters, empty = none). Artists can't put
        the title on it. The forger never gets that check (they don't know the title, and a refusal would tell
        them they'd guessed it)."""
        if not s["pub"].get("plaques"):
            return "Plaques are switched off for this game."
        text = self.text(data, "text", PLAQUE_LIMIT) or ""
        if text and seat not in s["forgers"] and gives_away(text, s["title"]):
            return "That plaque gives the title away. Try something less obvious."
        if text:
            s["plaques"][str(seat)] = text
        else:
            s["plaques"].pop(str(seat), None)
        s["hidden"][seat]["plaque"] = text or None     # so your own page can show what's on your plaque
        return None

    def tick(self, room, now):
        """The kit's tick (clocks, bots) plus the forger's peek halfway through the drawing."""
        s = room.state
        changed = False
        if (self.in_game(s) and s.get("phase") == "draw" and s["pub"].get("peek") and not s.get("peeked")
                and s.get("until") and now >= (s["phase_at"] + s["until"]) / 2):
            s["peeked"] = True
            self.give_peeks(s)
            changed = True
        return super().tick(room, now) or changed

    def give_peeks(self, s):
        """Each forger sees one artist's drawing as it is right now. Artists who've drawn the most are picked
        first (a blank peek is no use), and two forgers never get the same artist."""
        artists = [i for i in self.in_seats(s) if i not in s["forgers"]]

        def size(seat):
            return sum(len(st["p"]) for st in s["drafts"].get(str(seat), []))
        ranked = sorted(shuffled(artists), key=size, reverse=True)
        for forger, artist in zip(s["forgers"], ranked):
            s["hidden"][forger]["peek"] = {"seat": artist, "strokes": s["drafts"].get(str(artist), [])}

    def end_draw(self, room, s):
        """Hang the gallery: everyone's finished drawing (or what they had when the clock ran out)."""
        got = self.answers(s)
        gallery = []
        for seat in self.in_seats(s):
            strokes = got.get(seat) or s["drafts"].get(str(seat)) or []
            entry = {"seat": seat, "strokes": strokes}
            if s["plaques"].get(str(seat)):
                entry["plaque"] = s["plaques"][str(seat)]
            gallery.append(entry)
        random.shuffle(gallery)                  # hung in a random order, so seat order gives nothing away
        s["pub"]["gallery"] = gallery
        self.say(s, f"The gallery is open: {len(gallery)} pictures for \"{s['pub']['theme']}\".")
        self.phase(s, "vote", seconds=VOTE_SECONDS, everyone=True)

    # ---- Voting ----------------------------------------------------------------------------------------------
    @move("vote", phase="vote")
    def vote(self, room, s, seat, data):
        """{suspect: seat, star: seat or null}. You can't accuse or star yourself."""
        others = [g["seat"] for g in s["pub"]["gallery"] if g["seat"] != seat]
        suspect = self.pick_of(data, "suspect", others)
        if suspect is None:
            return "Pick who you think the forger is."
        star = data.get("star")
        if star is not None and (isinstance(star, bool) or star not in others):
            return "You can star anyone's drawing but your own."
        return self.answer(s, seat, {"suspect": suspect, "star": star})

    def end_vote(self, room, s):
        """Count the votes, unmask the forger(s), hand out the vote and star points, then the forgers guess."""
        votes = self.answers(s)
        n = len(s["seats"])
        accused = [0] * n
        stars = [0] * n
        for voter, v in votes.items():
            accused[v["suspect"]] += 1
            if v.get("star") is not None:
                stars[v["star"]] += 1
                s["stats"]["stars"][v["star"]] += 1
                self.give(s, v["star"], 1)
            if v["suspect"] in s["forgers"] and voter not in s["forgers"]:
                self.give(s, voter, 1)          # an artist who spotted a forger
                s["stats"]["eye"][voter] += 1
        # A forger is caught when they got more votes than any artist did. A tie with an artist = they got away.
        most_on_artist = max([accused[i] for i in range(n) if i not in s["forgers"]] or [0])
        caught = [f for f in s["forgers"] if accused[f] > most_on_artist]
        for f in s["forgers"]:
            if f not in caught:
                self.give(s, f, 3)
                s["stats"]["forge"][f] += 3
        s["caught"] = caught
        # Whose drawing each forger peeked at (None = no peek this round), shown at the unmasking.
        peeked = [{"forger": f, "seat": (s["hidden"][f].get("peek") or {}).get("seat")} for f in s["forgers"]]
        s["pub"]["unmask"] = {
            "forgers": s["forgers"], "caught": caught, "accused": accused, "stars": stars,
            "votes": [{"voter": voter, "suspect": v["suspect"], "star": v.get("star")} for voter, v in votes.items()],
            "peeked": peeked if s["pub"].get("peek") else [],
        }
        names = " and ".join(self.who(room, s, f) for f in s["forgers"])
        if caught:
            self.say(s, f"Caught! {names} {'was' if len(s['forgers']) == 1 else 'were'} the forger.", "good")
        else:
            self.say(s, f"{names} got away with it.", "bad")
        # Every forger now names the title from six of the theme's titles.
        choices = shuffled([s["title"]] + random.sample(s["others"], min(TITLE_CHOICES - 1, len(s["others"]))))
        s["pub"]["titles"] = choices
        self.phase(s, "guess", seconds=GUESS_SECONDS, everyone=True)
        # Only forgers answer in this phase: mark everyone else as done, so the phase ends when the forgers pick.
        for seat in self.in_seats(s):
            if seat not in s["forgers"]:
                s["answers"][str(seat)] = "-"

    def give(self, s, seat, n):
        """Points that also show in this round's reveal."""
        self.points(s, seat, n)
        s["gain"][seat] += n

    # ---- The forger names the title ------------------------------------------------------------------------
    @move("name", phase="guess")
    def name_title(self, room, s, seat, data):     # (not "name": that's the game's own name in SeatedGame)
        if seat not in s["forgers"]:
            return "Only the forger guesses the title."
        pick = self.pick_of(data, "title", s["pub"]["titles"])
        if pick is None:
            return "Pick one of the titles."
        return self.answer(s, seat, pick, change=False)

    def end_guess(self, room, s):
        """Show the real title and score the forgers' guesses."""
        got = self.answers(s)
        picks = []
        for f in s["forgers"]:
            pick = got.get(f)
            right = pick == s["title"]
            if right:
                self.give(s, f, 2)
                s["stats"]["forge"][f] += 2
            picks.append({"seat": f, "pick": pick if pick != "-" else None, "right": right})
        s["pub"]["reveal"] = {"title": s["title"], "picks": picks, "gain": s["gain"]}
        self.say(s, f"The title was \"{s['title']}\".")
        s["history"].append({
            "round": s["round"], "theme": s["pub"]["theme"], "title": s["title"], "forgers": s["forgers"],
            "caught": s["caught"], "picks": picks, "gallery": s["pub"]["gallery"], "stars": s["pub"]["unmask"]["stars"],
            "peeked": s["pub"]["unmask"].get("peeked", []),
        })
        self.phase(s, "reveal", seconds=REVEAL_SECONDS)

    def end_reveal(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            s["pub"]["awards"] = self.awards(s)
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.start_round(room, s)

    def awards(self, s):
        """The end-of-show awards: [{key, title, seats, value, what}]. An award only goes out if someone earned it
        (a show where every forger was caught and guessed wrong has no Master Forger). Ties share it."""
        out = []
        for key, title, what in (("forge", "Master Forger", "points while forging"),
                                 ("eye", "Sharpest Eye", "forgers spotted"),
                                 ("stars", "Gallery Favourite", "stars")):
            vals = s["stats"][key]
            best = max(vals or [0])
            if best > 0:
                out.append({"key": key, "title": title, "what": what, "value": best,
                            "seats": [i for i, v in enumerate(vals) if v == best]})
        return out

    # ---- What else a page gets ------------------------------------------------------------------------------
    def extra_view(self, room, s, seat):
        """The whole game's gallery, but only once it's over (it's big, and nobody needs it before)."""
        if s.get("over") and s.get("history"):
            return {"history": s["history"]}
        return {}

    # ---- Bots --------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        """Bots fill seats so a small group can play. They can't really draw or read drawings, so they doodle
        and vote at random; they never know more than a person in their seat would."""
        ph = s["phase"]
        if ph == "draw":
            # A plaque first now and then (bots' plaques never name a title, they don't read it).
            if s["pub"].get("plaques") and str(seat) not in s["plaques"] and random.random() < .5:
                s["plaques"][str(seat)] = random.choice(BOT_PLAQUES)
            return "done", {"strokes": doodle()}
        if ph == "vote":
            others = [g["seat"] for g in s["pub"]["gallery"] if g["seat"] != seat]
            if not others:
                return None
            return "vote", {"suspect": random.choice(others),
                            "star": random.choice(others) if random.random() < .7 else None}
        if ph == "guess" and seat in s["forgers"]:
            return "name", {"title": random.choice(s["pub"]["titles"])}
        return None


def doodle(rng=random):
    """A bot's drawing: a few wobbly loops and lines in two or three colours. Looks like someone tried."""
    colours = rng.sample(["#1b1b24", "#e5484d", "#3e63dd", "#30a46c", "#f5a524", "#8e4ec6"], 3)
    strokes = []
    for _ in range(rng.randint(3, 7)):
        c, w = rng.choice(colours), rng.choice([6, 10, 16])
        cx, cy = rng.randint(200, 800), rng.randint(150, 600)
        pts = []
        if rng.random() < .5:                      # a loop
            r = rng.randint(40, 160)
            for k in range(25):
                a = k / 24 * 6.283
                wob = r * rng.uniform(.9, 1.1)
                pts += [cx + wob * math.cos(a), cy + wob * .8 * math.sin(a)]
        else:                                      # a wiggly line
            x, y = cx, cy
            for _ in range(12):
                x += rng.randint(-50, 50)
                y += rng.randint(-40, 40)
                pts += [x, y]
        strokes.append({"c": c, "w": w, "p": [int(v) for v in pts]})
    return clean_strokes(strokes)
