"""Sketch & Guess rules for live rooms.

Players take turns to draw. The drawer picks one of three words and draws it; everyone else types
guesses. The server keeps the word secret (guessers see blanks, with a letter shown now and then),
scores right guesses by how quickly they came, and gives the drawer points for each person who got it.

Drawing is relayed live through the server's "live" event (see relay below), not the full room
update, so lines appear for everyone as they are drawn. The finished strokes are also kept in the
state, so anyone who joins or reconnects mid-drawing sees the whole picture.

Words come from the packs below plus the champion and agent lists in acedle/, so those stay in one place.

Phases (s["phase"]), one drawing at a time: "choose" (the drawer picks 1 of 3 words) -> "draw" -> "reveal" -> the next
drawer's "choose" ... Each round everyone still here draws once; after the last round, "done".

State, besides base.py's (players kept by player id: it's late-join):
    pool, used          the shuffled words and how far through them we are
    round, rounds, turn, drawn   round now / in all, the drawer's seat, who has drawn this round
    choices, word       the drawer's three words, then the word being drawn
    guessed             {pid: points} for everyone who got it this drawing; drawerGain = the drawer's points
    strokes, ink        the drawing so far, and a counter bumped on every change (pages spot missed messages)
    shown               letter positions of the word given away as hints
    chat                [{"name", "text", "kind", "to": None (everyone) or [pids]}]
    liked, gi           who liked this drawing, and its place in the gallery
    gallery, best, scores, winners, custom (the leader's own words, kept between games)

Page -> server: choose ({choice}), guess ({text}: a guess, or chat once you know the word), like, custom (the
leader's words), gallery (after the game). Live "relay" messages carry the drawing. The view hides the word from
everyone who hasn't guessed it (they get a mask), and chat between people who know the word goes only to them.
"""
import os
import random
import re
import time

from .base import SeatedGame
from .paths import game_dir

CHOOSE_SECONDS = 15
REVEAL_SECONDS = 6
MAX_POINTS = 40000            # numbers kept per drawing (x and y each count; a huge scribble stops adding after this)
MAX_GALLERY = 48              # drawings kept for the end-of-game gallery
MAX_CUSTOM = 300              # the leader's own words
LIKE_POINTS = 25              # a like on your drawing
SHAPES = ("line", "rect", "ellipse", "frect", "fellipse")
MAX_STROKES = 600
COLOURS = re.compile(r"^#[0-9a-f]{6}$")
CANVAS = 1000                 # drawings use a 0..1000 square; the page scales it
MAX_WIDTH = 60                # thickest pen
MAX_BATCH = 400               # numbers in one "pts" message (200 points)
CHOICES = 3                   # words the drawer picks from
GUESS_POINTS = 100            # a right guess: 100, plus up to SPEED_POINTS more the sooner it came...
SPEED_POINTS = 400
FIRST_BONUS = 50              # ...plus this for the first one to get it
DRAWER_POINTS = 40            # the drawer, if anyone got it: 40 + 60 for each person who did
DRAWER_PER_GUESS = 60

PACKS = {
    "everyday": ("Everyday things", """
        apple banana pizza burger sandwich cookie cake donut ice-cream popcorn carrot cheese egg
        house castle bridge tower lighthouse tent window door ladder fence chair table bed lamp clock
        sofa bathtub toilet umbrella glasses hat crown shoe sock backpack wallet key lock phone laptop
        camera television radio guitar drum piano trumpet microphone headphones book pencil scissors
        envelope gift balloon candle rocket airplane helicopter boat submarine bicycle car bus train
        tractor skateboard snowman sun moon star cloud rainbow lightning tornado volcano mountain island
        beach river waterfall tree flower cactus mushroom leaf dog cat fish shark whale octopus crab snail
        spider butterfly bee ant snake frog turtle penguin owl eagle duck chicken pig cow horse sheep
        rabbit mouse giraffe elephant lion monkey kangaroo dinosaur dragon unicorn ghost robot alien
        vampire pirate ninja wizard knight king princess mermaid zombie skeleton angel
        football basketball trophy medal kite bowling swing slide sandcastle campfire fireworks
        toothbrush hammer saw shovel bucket magnet battery lightbulb anchor compass map treasure
        """),
    "gaming": ("Gaming things", """
        controller keyboard mouse headset monitor joystick arcade dice chess cards poker-chips
        sword shield bow arrow axe spear dagger potion scroll wand armour helmet bomb grenade
        sniper pistol shotgun knife spike trap turret tower minion jungle dragon baron
        treasure-chest health-bar level-up respawn checkpoint boss loot coin gem crystal portal
        teleport jetpack parachute zombie creeper laser shield-bubble smoke flashbang
        trophy leaderboard crown victory defeat lag rage-quit afk noob
        """),
    "actions": ("Actions", """
        sleeping sneezing swimming dancing juggling fishing skiing surfing climbing running jumping
        crying laughing yawning singing shouting whispering cooking baking painting reading writing
        texting gaming sweeping hugging waving clapping bowing kneeling falling slipping tripping
        flying diving digging building fighting boxing kicking throwing catching hiding sneaking
        driving parking camping hiking snoring brushing-teeth taking-a-selfie walking-the-dog
        blowing-bubbles skipping-rope rowing meditating lifting-weights shaving knitting ironing
        """),
    "places": ("Places", """
        airport hospital school library museum zoo farm beach desert jungle cave castle prison
        stadium cinema theatre restaurant kitchen bathroom bedroom garage attic basement office
        supermarket bakery pharmacy bank church graveyard playground swimming-pool park bus-stop
        train-station harbour lighthouse space-station moon-base volcano iceberg waterfall
        campsite fairground circus haunted-house treehouse igloo pyramid windmill skyscraper
        """),
    "league": ("League things", """
        Baron-Nashor Rift-Herald dragon-pit ward control-ward minion super-minion cannon-minion
        nexus inhibitor turret blue-buff red-buff scuttle-crab jungle-camp river bush recall
        flash ignite teleport smite shop gold Boots Infinity-Edge Zhonya's-Hourglass health-potion
        pentakill ace first-blood surrender baron-buff elder-dragon minimap ping ban pick lane
        """),
    "food": ("Food and drink", """
        spaghetti noodles sushi taco burrito hot-dog pancake waffle croissant pretzel bagel muffin cupcake
        pie toast bacon sausage meat-pie sausage-roll chips fries nachos popcorn lollipop chocolate jelly
        milkshake smoothie coffee teapot lemonade juice-box soup salad watermelon pineapple coconut cherry
        grapes strawberry lemon avocado corn broccoli potato onion garlic chilli mushroom peas
        birthday-cake gingerbread-man candy-cane fairy-bread lamington pavlova vegemite-toast fish-and-chips
        barbecue frying-pan rolling-pin whisk toaster blender microwave lunchbox picnic food-truck
        """),
    "animals": ("Animals", """
        platypus wombat koala kangaroo emu kookaburra echidna possum dingo crocodile goanna cockatoo
        magpie ibis seagull pelican flamingo peacock parrot ostrich bat hedgehog squirrel beaver otter
        raccoon skunk fox wolf bear panda polar-bear camel llama zebra hippo rhino gorilla sloth
        jellyfish starfish seahorse stingray lobster squid dolphin seal walrus pufferfish
        caterpillar ladybug worm scorpion grasshopper dragonfly mosquito chameleon tortoise goldfish
        hamster guinea-pig puppy kitten goat donkey rooster swan
        """),
    "minecraft": ("Minecraft things", """
        creeper enderman zombie-villager skeleton-archer spider-jockey wither ender-dragon ghast blaze
        slime piglin villager iron-golem snow-golem axolotl bee-nest llama parrot wolf cat
        diamond emerald redstone netherite gold-ingot coal iron-ore obsidian bedrock lava water-bucket
        pickaxe sword shield bow trident elytra fishing-rod flint-and-steel compass clock map
        crafting-table furnace chest bed door torch ladder minecart rail TNT anvil enchanting-table
        nether-portal end-portal beacon cake bread golden-apple potion spawner village
        """),
    "aussie": ("Aussie things", """
        thongs esky ute sausage-sizzle bin-chicken drop-bear meat-pie pavlova vegemite lamington
        Tim-Tam barbie budgie-smugglers sunscreen hat-with-corks boomerang didgeridoo surf-lifesaver
        Bunnings servo footy cricket bat-and-ball backyard-cricket clothes-line Hills-hoist
        kangaroo-crossing road-train outback Uluru Sydney-Opera-House Harbour-Bridge Great-Barrier-Reef
        redback huntsman magpie-swooping blue-bottle snake-in-the-loo sheep-station shearing
        flat-white servo-pie shrimp-on-the-barbie Christmas-at-the-beach bushfire cyclone
        """),
    "hard": ("Hard mode", """
        jealousy freedom gravity democracy nostalgia evolution friendship time-travel deja-vu
        procrastination karma luck echo shadow reflection silence balance chaos trust memory
        inflation photosynthesis hibernation migration erosion electricity wifi password
        hangover homesick insomnia stage-fright brain-freeze butterflies-in-stomach cold-shoulder
        """),
}


def read_names(file):
    """First column of an acedle/*.txt list (one name per line, # for notes)."""
    try:
        with open(os.path.join(game_dir("acedle"), file), encoding="utf-8") as f:
            return [line.split("|")[0].strip() for line in f
                    if line.strip() and not line.lstrip().startswith("#") and line.split("|")[0].strip()]
    except OSError:
        return []


def word_pool(keys):
    """Every word in the ticked packs (a list in `keys` = the leader's own words), no repeats, "-" read as a space."""
    pool = []
    for k in keys:
        if isinstance(k, list):                           # the leader's own words
            pool += k
        elif k in PACKS:
            pool += [w.replace("-", " ") for w in PACKS[k][1].split()]
        elif k == "champions":
            pool += read_names("champions.txt")
        elif k == "agents":
            pool += read_names("agents.txt")
    return list(dict.fromkeys(pool))


def norm(text):
    """Letters and digits only, lower case: how guesses are compared."""
    return re.sub(r"[^a-z0-9]", "", str(text).lower())


def same_word(guess, word):
    """Is this guess the word? Also takes "a cat", "the cat" and "cats" for "cat"."""
    g, w = norm(guess), norm(word)
    if not g or not w:
        return False
    bare = norm(re.sub(r"^\s*(a|an|the)\s+", "", str(guess).lower()))
    return w in (g, bare) or (len(w) > 2 and w + "s" in (g, bare)) or (len(w) > 2 and w + "es" in (g, bare))


def has_word(text, word):
    """Is the word in this message as a whole word or words ("is it a cat?" but not "catapult")?"""
    spaced = lambda x: " " + " ".join(re.findall(r"[a-z0-9]+", str(x).lower())) + " "
    w = spaced(word).strip()
    return bool(w) and len(w.replace(" ", "")) >= 3 and re.search(r" " + re.escape(w) + r"(s|es)? ", spaced(text)) is not None


def one_off(a, b):
    """True if a and b differ by one letter (changed, added or missing): 'so close'."""
    if abs(len(a) - len(b)) > 1 or a == b:
        return False
    if len(a) == len(b):
        return sum(x != y for x, y in zip(a, b)) == 1
    if len(a) > len(b):
        a, b = b, a
    return any(a == b[:i] + b[i + 1:] for i in range(len(b)))


def _coords(values):
    """Numbers from the page as whole canvas coordinates, clamped to 0..CANVAS (raises on junk)."""
    return [max(0, min(CANVAS, int(v))) for v in values]


def _width(data):
    """The pen width from a drawing message, 1..MAX_WIDTH (default 6)."""
    return max(1, min(MAX_WIDTH, int(data.get("w", 6))))


class Sketch(SeatedGame):
    id = "sketch"
    name = "Sketch & Guess"
    min_players = 2
    max_players = 16
    late_join = True
    multi = ("words",)
    lobby_text = "Take a seat to play. Everyone takes turns to draw; the others guess."
    options = {
        "words": [("everyday", "Everyday things"), ("gaming", "Gaming things"), ("actions", "Actions"),
                  ("places", "Places"), ("food", "Food and drink"), ("animals", "Animals"),
                  ("minecraft", "Minecraft things"), ("aussie", "Aussie things"), ("league", "League things"), ("champions", "League champions"),
                  ("agents", "VALORANT agents"), ("hard", "Hard mode"), ("custom", "Your own words")],
        "rounds": [("2", "2 rounds"), ("1", "1 round"), ("3", "3 rounds"), ("4", "4 rounds")],
        "time": [("80", "80 seconds to draw"), ("60", "60 seconds"), ("100", "100 seconds"), ("120", "120 seconds")],
    }

    # ---- State ------------------------------------------------------------------------------
    def new_state(self, options=None, old=None):
        """base.py's lobby, keeping the leader's own words from the last game."""
        s = super().new_state(options, old)
        s["custom"] = list((old or {}).get("custom") or [])
        return s

    def handle(self, room, pid, action, data):
        """The lobby's own-words list and the end-of-game gallery; everything else goes through base.py."""
        s = room.state
        if action == "custom":
            if not room.is_host(pid):
                return "Only the leader can change your own words."
            if self.in_game(s):
                return "Change the words between games."
            words, seen = [], set()
            for bit in re.split(r"[\n,;]+", str(data.get("text", ""))[:12000]):
                bit = re.sub(r"\s+", " ", bit).strip()[:30]
                if bit and norm(bit) and norm(bit) not in seen:
                    seen.add(norm(bit))
                    words.append(bit)
            s["custom"] = words[:MAX_CUSTOM]
            return None
        if action == "gallery":                         # every drawing from the game (asked for once, not in every update)
            if not s.get("started") or not s.get("gallery"):
                return {"gallery": []}
            if self.in_game(s):
                return "The gallery opens when the game ends."
            return {"gallery": [{k: g[k] for k in ("word", "name", "strokes", "got", "likes")}
                                for g in s["gallery"]]}
        return super().handle(room, pid, action, data)

    # ---- Game flow -------------------------------------------------------------------------
    def begin(self, room, s):
        """Build the word pool and hand the pen to the first drawer."""
        keys = s["options"]["words"].split(",")
        if "custom" in keys:
            if not s.get("custom"):
                return "Your own words is ticked but the list is empty. Type some words in the lobby first."
            keys = [k for k in keys if k != "custom"] + [s["custom"]]
        pool = word_pool(keys)
        if len(pool) < 3:
            return "There aren't enough words in those packs (you need at least 3)."
        random.shuffle(pool)
        s.update({
            "pool": pool, "used": 0, "round": 1, "rounds": int(s["options"]["rounds"]),
            "limit": int(s["options"]["time"]), "turn": -1, "drawn": [],
            "scores": {pid: 0 for pid in s["seats"]}, "chat": [], "phase": "", "word": "",
            "choices": [], "guessed": {}, "strokes": [], "ink": 0, "until": 0, "shown": [],
            "gallery": [], "likes": {}, "best": None,
        })
        self._log(s, f"Sketch & Guess: {s['rounds']} round{'s' if s['rounds'] > 1 else ''}, "
                     f"{s['limit']} seconds a drawing. Get your pens ready!", "go")
        self._next_turn(room, s, time.time())
        return None

    def joined(self, room, s, pid):
        """Someone sat down mid-game: they start on 0 and get a turn to draw this round if there's time."""
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            s["scores"].setdefault(pid, 0)
            self._say(s, f"{room.players[pid]['name']} joined the game.")

    def _say(self, s, text, kind="sys", name="", to=None):
        """A chat line; `to` = only these player ids see it. The last 80 are kept."""
        s["chat"].append({"name": name, "text": text, "kind": kind, "to": to})
        del s["chat"][:-80]

    def _drawer(self, s):
        """The drawer's player id, or None."""
        return s["seats"][s["turn"]] if 0 <= s["turn"] < len(s["seats"]) else None

    def _here(self, room, pid):
        """Seated and here (or only just dropped out)."""
        p = room.players.get(pid, {})
        return p.get("role") == "player" and self.present(room, pid)

    def _next_turn(self, room, s, now):
        """Hand the pen to the next player still here who hasn't drawn this round."""
        while True:
            nxt = next((i for i, pid in enumerate(s["seats"]) if pid not in s["drawn"] and self._here(room, pid)), None)
            if nxt is not None:
                break
            if s["round"] >= s["rounds"] or sum(1 for p in s["seats"] if self._here(room, p)) < 2:
                self._end(room, s)
                return
            s["round"] += 1
            s["drawn"] = []
            self._say(s, f"Round {s['round']} of {s['rounds']}!", "go")
        s["turn"] = nxt
        pid = s["seats"][nxt]
        s["drawn"].append(pid)
        if s["used"] + CHOICES > len(s["pool"]):            # used every word: shuffle and go round again
            random.shuffle(s["pool"])
            s["used"] = 0
        s["choices"] = s["pool"][s["used"]:s["used"] + CHOICES]
        s["used"] += CHOICES
        s.update({"phase": "choose", "until": now + CHOOSE_SECONDS, "word": "", "guessed": {},
                  "strokes": [], "shown": [], "liked": [], "gi": None})
        s["ink"] += 1
        self._say(s, f"{room.players[pid]['name']} is choosing a word.")

    def _choose(self, room, s, i, now):
        """The drawer took word i (or the clock picked for them): start drawing."""
        s["word"] = s["choices"][i]
        s["choices"] = []
        s.update({"phase": "draw", "asked": now, "until": now + s["limit"]})
        self._say(s, f"{room.players[self._drawer(s)]['name']} is drawing!", "go")

    def _reveal(self, room, s, now):
        """The drawing's over: show the word, score the drawer and keep the picture for the gallery."""
        drawer = self._drawer(s)
        n = len(s["guessed"])
        if n and drawer:
            gain = DRAWER_POINTS + DRAWER_PER_GUESS * n
            s["scores"][drawer] = s["scores"].get(drawer, 0) + gain
            s["drawerGain"] = gain
        else:
            s["drawerGain"] = 0
        s.update({"phase": "reveal", "until": now + REVEAL_SECONDS})
        if s["strokes"] and drawer:                      # keep it for the gallery at the end
            s["gallery"].append({"word": s["word"], "drawer": drawer,
                                 "name": room.players.get(drawer, {}).get("name", "?"),
                                 "strokes": [dict(st, p=list(st["p"])) for st in s["strokes"]],
                                 "got": n, "likes": len(s["liked"])})
            del s["gallery"][:-MAX_GALLERY]
            s["gi"] = len(s["gallery"]) - 1         # likes during the reveal go on this one, not an older drawing
        self._say(s, f"The word was {s['word']}." + (f" {n} got it." if n else " Nobody got it."), "word")
        self._log(s, f"{room.players.get(drawer, {}).get('name', '?')} drew \"{s['word']}\": "
                     f"{n} guessed it.", "good" if n else "")

    def _end(self, room, s):
        """Game over: name the best-liked drawing and the winner(s)."""
        s["phase"] = "done"
        liked = [g for g in s.get("gallery", []) if g["likes"]]
        if liked:
            top = max(liked, key=lambda g: (g["likes"], g["got"]))
            s["best"] = {"name": top["name"], "word": top["word"], "likes": top["likes"],
                         "index": s["gallery"].index(top)}
            self._say(s, f"Best drawing: {top['name']}'s \"{top['word']}\" ({top['likes']} like"
                         f"{'s' if top['likes'] != 1 else ''}).", "word")
        ranked = sorted(s["seats"], key=lambda p: -s["scores"].get(p, 0))
        top = s["scores"].get(ranked[0], 0) if ranked else 0
        winners = [p for p in ranked if s["scores"].get(p, 0) == top] if top > 0 else []
        s["winners"] = winners
        names = " and ".join(room.players.get(p, {}).get("name", "?") for p in winners)
        self.finish(s, winners[0] if winners else None,
                    f"{names} {'win' if len(winners) > 1 else 'wins'} with {top} points!" if winners and top
                    else "Game over.")

    def _hint_letters(self, s, now):
        """Show a letter at half time and another at three-quarters (never the whole word)."""
        if s["phase"] != "draw":
            return False
        gone = (now - s["asked"]) / s["limit"]
        want = (gone >= 0.5) + (gone >= 0.75)
        letters = [i for i, c in enumerate(s["word"]) if c.isalnum() and i not in s["shown"]]
        if len(s["shown"]) < want and len(letters) > 2:
            s["shown"].append(random.choice(letters))
            return True
        return False

    def tick(self, room, now):
        """Seats newcomers, skips a drawer who left, runs the clocks and gives the letter hints."""
        s = room.state
        if not self.in_game(s):
            return False
        changed = False
        for pid, p in room.players.items():          # people who sat down since the last tick
            if p.get("role") == "player" and pid not in s["seats"]:
                self.joined(room, s, pid)
                changed = True
        drawer = self._drawer(s)
        if s["phase"] in ("choose", "draw") and drawer and not self._here(room, drawer):
            self._say(s, f"{room.players.get(drawer, {}).get('name', 'The drawer')} left, so that turn is skipped.")
            if s["phase"] == "draw":
                self._reveal(room, s, now)
            else:
                self._next_turn(room, s, now)
            return True
        if s["phase"] == "choose" and now >= s["until"]:
            self._choose(room, s, random.randrange(len(s["choices"])), now)
            return True
        if s["phase"] == "draw":
            guessers = [p for p in s["seats"] if p != drawer and self._here(room, p)]
            if now >= s["until"] or (guessers and all(p in s["guessed"] for p in guessers)):
                self._reveal(room, s, now)
                return True
            changed = self._hint_letters(s, now) or changed
        if s["phase"] == "reveal" and now >= s["until"]:
            self._next_turn(room, s, now)
            return True
        return changed

    # ---- Actions ---------------------------------------------------------------------------
    def play(self, room, s, pid, action, data):
        """Picking a word, guessing / chatting, and liking the drawing."""
        if room.players[pid].get("role") != "player":
            return "Take a seat to play."
        if pid not in s["seats"]:
            self.joined(room, s, pid)
        drawer = self._drawer(s)
        name = room.players[pid]["name"]
        now = time.time()

        if action == "choose":
            if pid != drawer or s["phase"] != "choose":
                return "It's not your turn to pick a word."
            try:
                i = int(data.get("choice"))
            except (TypeError, ValueError):
                return "Pick a word."
            if not 0 <= i < len(s["choices"]):
                return "Pick a word."
            self._choose(room, s, i, now)
            return None

        if action == "like":                             # a heart for the drawing on the board now
            if pid == drawer:
                return "You can't like your own drawing."
            if s["phase"] == "reveal" or (s["phase"] == "draw" and pid in s["guessed"]):
                if pid in s["liked"]:
                    return None
                s["liked"].append(pid)
                gi = s.get("gi")
                if s["phase"] == "reveal" and gi is not None and 0 <= gi < len(s["gallery"]):
                    s["gallery"][gi]["likes"] = len(s["liked"])
                if drawer:
                    s["scores"][drawer] = s["scores"].get(drawer, 0) + LIKE_POINTS
                return None
            return "Guess the word first, then you can like the drawing."

        if action == "guess":
            text = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:80]
            if not text:
                return None
            insiders = [drawer] + list(s["guessed"])          # people who know the word
            if s["phase"] != "draw" or pid == drawer or pid in s["guessed"]:
                # Chat. While someone is drawing, the drawer and those who've guessed only talk among themselves.
                secret = s["phase"] == "draw" and pid in insiders
                if secret and norm(s["word"]) in norm(text):
                    return "No giving the word away!"
                self._say(s, text, "chat", name, to=insiders if secret else None)
                return None
            if same_word(text, s["word"]):
                left = max(0.0, s["until"] - now)
                pts = GUESS_POINTS + round(SPEED_POINTS * left / s["limit"]) + (FIRST_BONUS if not s["guessed"] else 0)
                s["guessed"][pid] = pts
                s["scores"][pid] = s["scores"].get(pid, 0) + pts
                self._say(s, f"{name} guessed the word!", "right")
                return None
            if has_word(text, s["word"]):
                # The word is in there ("is it a cat?"), so don't show it to everyone: only the guesser sees it.
                self._say(s, text, "chat", name, to=[pid])
                self._say(s, f"\"{text}\" has the word in it. Type just the word!", "close", to=[pid])
                return None
            self._say(s, text, "chat", name)
            if len(norm(s["word"])) > 3 and one_off(norm(text), norm(s["word"])):
                self._say(s, f"\"{text}\" is really close!", "close", to=[pid])
            return None

        return "Unknown action."

    def relay(self, room, pid, data):
        """A piece of drawing from the drawer: store it and return what to pass on to everyone else."""
        s = room.state
        if not self.in_game(s) or s.get("phase") != "draw" or pid != self._drawer(s):
            return None
        kind = data.get("k")
        strokes = s["strokes"]
        # Everything is checked before it's kept or passed on: #rrggbb colours, numbers clamped to the canvas, and
        # a drawing can't grow past MAX_STROKES / MAX_POINTS.
        if kind == "start":                         # pen down: a new freehand line
            c = str(data.get("c", "#000000")).lower()
            if not COLOURS.match(c) or len(strokes) >= MAX_STROKES:
                return None
            try:
                w = _width(data)
                x, y = _coords([data.get("x"), data.get("y")])
            except (TypeError, ValueError):
                return None
            strokes.append({"c": c, "w": w, "p": [x, y]})
            out = {"k": "start", "c": c, "w": w, "x": x, "y": y}
        elif kind == "pts":                         # more points for the line being drawn
            pts = data.get("p")
            if not strokes or not isinstance(pts, list) or len(pts) > MAX_BATCH or len(pts) % 2:
                return None
            if sum(len(st["p"]) for st in strokes) + len(pts) > MAX_POINTS:
                return None
            try:
                pts = _coords(pts)
            except (TypeError, ValueError):
                return None
            strokes[-1]["p"] += pts
            out = {"k": "pts", "p": pts}
        elif kind == "shape":                       # a line / box / oval from corner to corner
            c, sh = str(data.get("c", "")).lower(), str(data.get("sh", ""))
            pts = data.get("p")
            if not COLOURS.match(c) or sh not in SHAPES or len(strokes) >= MAX_STROKES \
                    or not isinstance(pts, list) or len(pts) != 4:
                return None
            try:
                w = _width(data)
                pts = _coords(pts)
            except (TypeError, ValueError):
                return None
            strokes.append({"c": c, "w": w, "sh": sh, "p": pts})
            out = {"k": "shape", "c": c, "w": w, "sh": sh, "p": pts}
        elif kind == "fill":                        # paint bucket at one point
            c = str(data.get("c", "")).lower()
            if not COLOURS.match(c) or len(strokes) >= MAX_STROKES:
                return None
            try:
                x, y = _coords([data.get("x"), data.get("y")])
            except (TypeError, ValueError):
                return None
            strokes.append({"c": c, "fill": True, "p": [x, y]})
            out = {"k": "fill", "c": c, "x": x, "y": y}
        elif kind == "undo":
            if not strokes:
                return None
            strokes.pop()
            out = {"k": "undo"}
        elif kind == "clear":
            strokes.clear()
            out = {"k": "clear"}
        else:
            return None
        s["ink"] += 1                               # the drawing's version: a page whose last live piece doesn't match
                                                    # the room update's "ink" redraws from the update's strokes
        out["v"] = s["ink"]
        return out

    def skip(self, room, s):
        """Leader's Skip: pick the first word, end the drawing, or move on from the reveal."""
        now = time.time()
        if s["phase"] == "choose":
            self._choose(room, s, 0, now)
        elif s["phase"] == "draw":
            self._reveal(room, s, now)
        else:
            self._next_turn(room, s, now)
        return None

    def skip_label(self, room, s):
        return {"choose": "the word pick", "draw": "the drawing"}.get(s.get("phase"), "ahead to the next drawing")

    # ---- View ------------------------------------------------------------------------------
    def game_view(self, room, s, pid):
        """The word only for those who know it (others get the mask with any hint letters), the drawer's choices
        only for the drawer, and only the chat lines meant for this player."""
        mine = {"custom": s.get("custom", []) if room.is_host(pid) else None, "customCount": len(s.get("custom", []))}
        if not s["started"]:
            return mine
        now = time.time()
        drawer = self._drawer(s)
        phase = s["phase"]
        knows = pid == drawer or pid in s["guessed"] or phase in ("reveal", "done")
        word = s["word"]
        mask = "".join(c if (not c.isalnum() or i in s["shown"]) else "_" for i, c in enumerate(word))
        board = [{
            "id": p, "name": room.players.get(p, {}).get("name", "?"), "score": s["scores"].get(p, 0),
            "online": bool(room.players.get(p, {}).get("sids")),
            "playing": room.players.get(p, {}).get("role") == "player",
            "drawing": p == drawer and phase in ("choose", "draw"),
            "guessed": p in s["guessed"] and phase != "done",
            "gained": None if phase == "done" else s["guessed"].get(p) or
                      (s.get("drawerGain") if p == drawer and phase == "reveal" else None),
        } for p in s["seats"]]
        board.sort(key=lambda r: -r["score"])
        return {
            "phase": phase, "round": s["round"], "rounds": s["rounds"], "limit": s["limit"],
            "remaining": max(0.0, round(s["until"] - now, 2)) if phase in ("choose", "draw", "reveal") else 0,
            "drawer": drawer, "drawerName": room.players.get(drawer, {}).get("name", "?"),
            "picks": s["choices"] if pid == drawer and phase == "choose" else [],
            "word": word if knows else "", "mask": mask if phase == "draw" else "",
            "strokes": s["strokes"], "ink": s["ink"],
            "chat": [{k: m[k] for k in ("name", "text", "kind")} for m in s["chat"]
                     if m["to"] is None or pid in m["to"]][-60:],
            "board": board, "winners": s.get("winners", []), "iGuessed": pid in s["guessed"],
            "likes": len(s.get("liked", [])), "iLiked": pid in s.get("liked", []),
            "best": s.get("best"), "drawings": len(s.get("gallery", [])),
            **mine,
        }
