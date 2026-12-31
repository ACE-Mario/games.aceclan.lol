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
    tier                the word's difficulty ("easy" / "medium" / "hard"): hard words score more (TIER_BONUS)
    times               {pid: seconds} how long each right guess took (for the reveal card and the awards)
    inked               has the drawer put anything on the paper yet? (an idle drawer's turn is skipped)
    stats, awards       per-player totals for the end-of-game awards, then the awards themselves

Word memory (server/saved/sketch_words.json, shared by every room): how often each word was drawn, how many people
saw it and how many got it, and when it was last drawn. It does two jobs: words drawn in the last RECENT_DAYS go to
the back of the pile (so the same words don't come up night after night), and once enough people have seen a word
its real guess rate decides how hard it is (before that, a guess from its pack and length).

Page -> server: choose ({choice}), guess ({text}: a guess, or chat once you know the word), like, hint (the drawer
shows one more letter), custom (the leader's words), gallery (after the game). Live "relay" messages carry the drawing. The view hides the word from
everyone who hasn't guessed it (they get a mask), and chat between people who know the word goes only to them.
"""
import json
import os
import random
import re
import threading
import time

from . import drawing
from .base import SeatedGame
from .paths import game_dir

CHOOSE_SECONDS = 15
REVEAL_SECONDS = 6
MAX_GALLERY = 48              # drawings kept for the end-of-game gallery
MAX_CUSTOM = 300              # the leader's own words
LIKE_POINTS = 25              # a like on your drawing
# Pen stroke checks and their limits (colours, shapes, canvas size, MAX_STROKES / MAX_POINTS) are in drawing.py.
CHOICES = 3                   # words the drawer picks from
GUESS_POINTS = 100            # a right guess: 100, plus up to SPEED_POINTS more the sooner it came...
SPEED_POINTS = 400
FIRST_BONUS = 50              # ...plus this for the first one to get it
DRAWER_POINTS = 40            # the drawer, if anyone got it: 40 + 60 for each person who did
DRAWER_PER_GUESS = 60
IDLE_SECONDS = 25             # a drawer who hasn't put a single mark down by now has their turn skipped
TIER_BONUS = {"easy": 1.0, "medium": 1.25, "hard": 1.5}   # points multiplier for guessers and drawer by word difficulty
HINT_STYLES = {               # "hints" option: auto hints at these fractions of the clock, and the most letters given
    "2": ((0.5, 0.75), 0.34),                         # (the drawer's own hint button stops at the same cap)
    "0": ((), 0.34),                                  # no automatic hints; the drawer can still give some
    "lots": ((0.3, 0.5, 0.65, 0.8), 0.5),
}
SCAN = 40                     # how far into the shuffled pile the word picker looks for an easy, a medium and a hard word

# ---- Word memory (shared by every room, kept on disk) --------------------------------------------------------------
SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WORDS_FILE = os.environ.get("ACE_SKETCH_WORDS") or os.path.join(SITE, "server", "saved", "sketch_words.json")
RECENT_DAYS = 10              # a word drawn this recently goes to the back of the pile
RATE_AFTER = 6                # people who must have seen a word before its own guess rate sets its difficulty
_words_lock = threading.Lock()
_words_cache = None           # loaded once, then kept in memory and written back after every drawing


def _memory():
    """The word memory: {norm(word): {"d": times drawn, "s": guessers who saw it, "g": guessers who got it, "t": last drawn}}."""
    global _words_cache
    if _words_cache is None:
        try:
            with open(WORDS_FILE, encoding="utf-8") as f:
                data = json.load(f)
            _words_cache = data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            _words_cache = {}
    return _words_cache


def remember_word(word, saw, got, now=None):
    """Note a finished drawing of `word`: `saw` people were guessing, `got` of them got it. Written straight to disk."""
    key = norm(word)
    if not key:
        return
    with _words_lock:
        mem = _memory()
        w = mem.setdefault(key, {"d": 0, "s": 0, "g": 0, "t": 0})
        w["d"] += 1
        w["s"] += max(0, int(saw))
        w["g"] += max(0, min(int(saw), int(got)))
        w["t"] = int(now or time.time())
        try:
            os.makedirs(os.path.dirname(WORDS_FILE), exist_ok=True)
            tmp = WORDS_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(mem, f, separators=(",", ":"))
            os.replace(tmp, WORDS_FILE)
        except OSError:
            pass                                        # a full or read-only disk only costs the memory, not the game


def word_info(word, pack_hard=False):
    """(tier, rate) for a word: rate = share of people who got it (None until RATE_AFTER have seen it).

    Without enough plays the tier is a guess: the Hard mode pack is hard; longer words (8+ letters), several words and
    names (champions/agents start with a capital) are medium; the rest easy."""
    with _words_lock:
        w = dict(_memory().get(norm(word)) or {})
    if w.get("s", 0) >= RATE_AFTER:
        rate = w["g"] / w["s"]
        return ("easy" if rate >= 0.6 else "medium" if rate >= 0.3 else "hard"), round(rate, 2)
    if pack_hard:
        return "hard", None
    if " " in word or len(norm(word)) >= 8 or word[:1].isupper():
        return "medium", None
    return "easy", None


def drawn_lately(word, now=None):
    """Was this word drawn in any room in the last RECENT_DAYS?"""
    with _words_lock:
        t = (_memory().get(norm(word)) or {}).get("t", 0)
    return (now or time.time()) - t < RECENT_DAYS * 86400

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
        "hints": [("2", "2 letter hints"), ("0", "No letter hints"), ("lots", "Lots of hints")],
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
        now = time.time()
        # Words any room drew lately go to the back of the pile, so they only come up once the fresh ones run out.
        pool.sort(key=lambda w: drawn_lately(w, now))
        hard = {w.replace("-", " ") for w in PACKS["hard"][1].split()} if "hard" in keys else set()
        s.update({
            "pool": pool, "used": 0, "hardWords": sorted(hard & set(pool)), "round": 1, "rounds": int(s["options"]["rounds"]),
            "limit": int(s["options"]["time"]), "turn": -1, "drawn": [],
            "scores": {pid: 0 for pid in s["seats"]}, "chat": [], "phase": "", "word": "",
            "choices": [], "guessed": {}, "strokes": [], "ink": 0, "until": 0, "shown": [],
            "gallery": [], "likes": {}, "best": None, "tier": "", "times": {}, "inked": False,
            "stats": {}, "awards": [], "hintStyle": s["options"].get("hints", "2"),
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
        s["choices"] = self._pick_words(s)
        s.update({"phase": "choose", "until": now + CHOOSE_SECONDS, "word": "", "guessed": {}, "times": {},
                  "strokes": [], "shown": [], "liked": [], "gi": None, "tier": "", "inked": False})
        s["ink"] += 1
        self._say(s, f"{room.players[pid]['name']} is choosing a word.")

    def _tiers(self, s, words):
        """[(word, tier, rate)] for these words (see word_info)."""
        hard = set(s.get("hardWords") or [])
        return [(w, *word_info(w, w in hard)) for w in words]

    def _pick_words(self, s):
        """The drawer's three words: one easy, one medium and one hard when the next SCAN words of the pile have them,
        otherwise just the next ones. Picked words leave the pile; when it runs low it's reshuffled from the start."""
        pool = s["pool"]
        if s["used"] + CHOICES > len(pool):                 # used every word: shuffle and go round again
            random.shuffle(pool)
            s["used"] = 0
        ahead = pool[s["used"]:s["used"] + SCAN]
        picks, tiers = [], {}
        for w, tier, _ in self._tiers(s, ahead):
            tiers.setdefault(tier, w)
        # A tier missing from the next SCAN words: look further down the pile for one. The skipped easy words stay at
        # the front of the window, so after a few picks the window could run out of medium/hard words and every
        # drawer got three easy ones (the sketch-rules check caught this about 1 game in 4).
        missing = {"easy", "medium", "hard"} - set(tiers)
        if missing:
            for w, tier, _ in self._tiers(s, pool[s["used"] + SCAN:]):
                if tier in missing:
                    tiers[tier] = w
                    missing.discard(tier)
                    if not missing:
                        break
        picks = [tiers[t] for t in ("easy", "medium", "hard") if t in tiers]
        for w in ahead:                                     # top up with the next words in the pile
            if len(picks) >= CHOICES:
                break
            if w not in picks:
                picks.append(w)
        order = {"easy": 0, "medium": 1, "hard": 2}           # shown easy -> hard, left to right
        picks.sort(key=lambda w: order[self._tiers(s, [w])[0][1]])
        # Move the picks to the used end of the pile, keeping everything else in order.
        rest = [w for w in pool[s["used"]:] if w not in picks]
        pool[s["used"]:] = picks + rest
        s["used"] += len(picks)
        return picks

    def _choose(self, room, s, i, now):
        """The drawer took word i (or the clock picked for them): start drawing."""
        s["word"] = s["choices"][i]
        s["tier"] = self._tiers(s, [s["word"]])[0][1]
        s["choices"] = []
        s.update({"phase": "draw", "asked": now, "until": now + s["limit"]})
        self._say(s, f"{room.players[self._drawer(s)]['name']} is drawing!", "go")

    def _stat(self, s, pid):
        """This player's running totals for the awards."""
        return s.setdefault("stats", {}).setdefault(pid, {"got": 0, "fast": None, "artGot": 0, "artSaw": 0, "hardGot": 0})

    def _reveal(self, room, s, now, why=""):
        """The drawing's over: show the word, score the drawer, keep the picture for the gallery, and note how the
        word went in the word memory (only when the drawer actually drew something)."""
        drawer = self._drawer(s)
        n = len(s["guessed"])
        bonus = TIER_BONUS.get(s.get("tier"), 1.0)
        if n and drawer:
            gain = round((DRAWER_POINTS + DRAWER_PER_GUESS * n) * bonus)
            s["scores"][drawer] = s["scores"].get(drawer, 0) + gain
            s["drawerGain"] = gain
        else:
            s["drawerGain"] = 0
        saw = [p for p in s["seats"] if p != drawer and self._here(room, p)] or list(s["guessed"])
        saw = list(dict.fromkeys(saw + list(s["guessed"])))
        if drawer and s.get("inked", bool(s.get("strokes"))):
            st = self._stat(s, drawer)
            st["artGot"] += n
            st["artSaw"] += len(saw)
            remember_word(s["word"], len(saw), n, now)
        s.update({"phase": "reveal", "until": now + REVEAL_SECONDS})
        if s["strokes"] and drawer:                      # keep it for the gallery at the end
            s["gallery"].append({"word": s["word"], "drawer": drawer,
                                 "name": room.players.get(drawer, {}).get("name", "?"),
                                 "strokes": [dict(st, p=list(st["p"])) for st in s["strokes"]],
                                 "got": n, "likes": len(s["liked"])})
            del s["gallery"][:-MAX_GALLERY]
            s["gi"] = len(s["gallery"]) - 1         # likes during the reveal go on this one, not an older drawing
        self._say(s, (why + " " if why else "") + f"The word was {s['word']}." + (f" {n} got it." if n else " Nobody got it."), "word")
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
        s["awards"] = self._awards(room, s)
        ranked = sorted(s["seats"], key=lambda p: -s["scores"].get(p, 0))
        top = s["scores"].get(ranked[0], 0) if ranked else 0
        winners = [p for p in ranked if s["scores"].get(p, 0) == top] if top > 0 else []
        s["winners"] = winners
        names = " and ".join(room.players.get(p, {}).get("name", "?") for p in winners)
        self.finish(s, winners[0] if winners else None,
                    f"{names} {'win' if len(winners) > 1 else 'wins'} with {top} points!" if winners and top
                    else "Game over.")

    def _awards(self, room, s):
        """End-of-game awards from the players' totals: [{"key", "title", "name", "detail"}], only ones someone earned."""
        name = lambda p: room.players.get(p, {}).get("name", "?")
        stats = {p: v for p, v in (s.get("stats") or {}).items() if p in s["seats"]}
        out = []
        fast = [(v["fast"][0], p, v["fast"][1]) for p, v in stats.items() if v.get("fast")]
        if fast:
            secs, p, word = min(fast)
            out.append({"key": "fast", "title": "Quickest guess", "name": name(p), "detail": f"{word} in {secs:.1f}s"})
        sharp = [(v["got"], p) for p, v in stats.items() if v["got"]]
        if sharp:
            got, p = max(sharp, key=lambda x: (x[0], -s["seats"].index(x[1])))
            out.append({"key": "sharp", "title": "Sharpest eye", "name": name(p), "detail": f"guessed {got} word{'s' if got != 1 else ''}"})
        art = [(v["artGot"] / v["artSaw"], v["artGot"], p) for p, v in stats.items() if v["artSaw"] and v["artGot"]]
        if art:
            share, _, p = max(art, key=lambda x: (x[0], x[1]))
            out.append({"key": "artist", "title": "Clearest artist", "name": name(p),
                        "detail": f"{round(share * 100)}% of guessers got their drawings"})
        hard = [(v["hardGot"], p) for p, v in stats.items() if v["hardGot"]]
        if hard:
            n, p = max(hard, key=lambda x: (x[0], -s["seats"].index(x[1])))
            out.append({"key": "hard", "title": "Cracked the hard ones", "name": name(p), "detail": f"{n} hard word{'s' if n != 1 else ''} guessed"})
        if s.get("best"):
            b = s["best"]
            out.append({"key": "liked", "title": "Most liked drawing", "name": b["name"], "detail": f"{b['word']} ({b['likes']} ❤)"})
        return out

    def _hint_cap(self, s):
        """The most letters hints may show for this word (auto hints and the drawer's button together):
        a share of its letters, and always at least two left hidden."""
        letters = sum(1 for c in s["word"] if c.isalnum())
        share = HINT_STYLES.get(s.get("hintStyle"), HINT_STYLES["2"])[1]
        return max(0, min(round(letters * share), letters - 2))

    def _show_letter(self, s):
        """Turn one more hidden letter face up. False if the cap is reached."""
        letters = [i for i, c in enumerate(s["word"]) if c.isalnum() and i not in s["shown"]]
        if len(s["shown"]) >= self._hint_cap(s) or len(letters) <= 2:
            return False
        s["shown"].append(random.choice(letters))
        return True

    def _hint_letters(self, s, now):
        """Automatic letter hints as the clock runs down (when they come depends on the "hints" option).
        A hint the drawer already gave counts towards these, so the button never adds to the total."""
        if s["phase"] != "draw":
            return False
        gone = (now - s["asked"]) / s["limit"]
        want = sum(gone >= f for f in HINT_STYLES.get(s.get("hintStyle"), HINT_STYLES["2"])[0])
        if len(s["shown"]) < want:
            return self._show_letter(s)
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
        if s["phase"] == "draw" and not s.get("inked", bool(s.get("strokes"))) and now - s["asked"] >= IDLE_SECONDS:
            # Nothing on the paper after IDLE_SECONDS: they've wandered off (or frozen). Move on rather than make
            # everyone stare at a blank page for the rest of the clock.
            self._reveal(room, s, now, f"{room.players.get(drawer, {}).get('name', 'The drawer')} didn't draw anything, so that turn is skipped.")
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

        if action == "hint":                             # the drawer turns one more letter face up
            if pid != drawer or s["phase"] != "draw":
                return "Only the drawer can give a hint."
            if not self._show_letter(s):
                return "No more hints for this word."
            self._say(s, f"{name} gave a letter away.")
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
                pts = round(pts * TIER_BONUS.get(s.get("tier"), 1.0))      # hard words are worth more
                secs = round(now - s["asked"], 1)
                s["guessed"][pid] = pts
                s.setdefault("times", {})[pid] = secs
                s["scores"][pid] = s["scores"].get(pid, 0) + pts
                st = self._stat(s, pid)
                st["got"] += 1
                st["hardGot"] += s.get("tier") == "hard"
                if not st["fast"] or secs < st["fast"][0]:
                    st["fast"] = [secs, s["word"]]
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
                if drawer:                                   # the drawer likes to know they're nearly there
                    self._say(s, f"{name} is really close!", "close", to=[drawer])
            return None

        return "Unknown action."

    def relay(self, room, pid, data):
        """A piece of drawing from the drawer: store it and return what to pass on to everyone else."""
        s = room.state
        if not self.in_game(s) or s.get("phase") != "draw" or pid != self._drawer(s):
            return None
        # Everything is checked before it's kept or passed on (drawing.apply): #rrggbb colours, numbers clamped to
        # the canvas, and a drawing can't grow past MAX_STROKES / MAX_POINTS. None = dropped, nothing to pass on.
        out = drawing.apply(s["strokes"], data)
        if out is None:
            return None
        if out["k"] in ("start", "shape", "fill"):
            s["inked"] = True                       # they've put something down: no idle skip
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
            # The word's difficulty (from the word memory) for the drawer's choices and the word being drawn.
            "pickTiers": [{"tier": t, "rate": r, "bonus": TIER_BONUS[t]} for _, t, r in self._tiers(s, s["choices"])]
                         if pid == drawer and phase == "choose" else [],
            "tier": s.get("tier") if phase in ("draw", "reveal") else "",
            "hintsLeft": max(0, self._hint_cap(s) - len(s["shown"])) if pid == drawer and phase == "draw" else 0,
            # Who got it, how fast and for how much: shown on the reveal card.
            "got": [{"name": room.players.get(p, {}).get("name", "?"), "pts": s["guessed"][p], "secs": s.get("times", {}).get(p)}
                    for p in sorted(s["guessed"], key=lambda p: s.get("times", {}).get(p, 999))] if phase == "reveal" else [],
            "drawerGain": s.get("drawerGain", 0) if phase == "reveal" else 0,
            "awards": s.get("awards", []) if phase == "done" else [],
            **mine,
        }
