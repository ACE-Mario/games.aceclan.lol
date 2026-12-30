"""ACE Relay rules for live rooms: a drawing passed down a line of players.

Everyone writes a prompt. Each prompt starts a chain that travels round the table: the next player
draws it, the one after guesses what the drawing shows, the next draws that guess, and so on, until
every player has added one step to every chain. Then the chains are played back one at a time for
everyone to watch how "a goose robbing a bank" became "Teemo at the dentist".

The chains are worked on all at once. At step k, the player in seat i works on chain (i - k) mod N,
so each player touches every chain exactly once and never sees their own prompt again.

Drawing works like Sketch & Guess: the drawer's lines come through the server's "live" event (see
relay below). Here they are only stored (as that player's draft), not passed on, because nobody else
should see a drawing before the playback. The draft is what counts when the clock runs out, and it
comes back if the page reloads. Typed answers are saved as drafts the same way.

Players are kept by seat number, so the leader's Give seat swaps someone in without losing anything.

Modes (the "mode" option) change what each step of a chain is (see kind_of):
    classic     write, draw, guess, draw, guess... (the original game)
    secret      the same, in invisible ink: the page hides your own lines and letters while you work (page only)
    animation   Flipbook: write a theme, then every step draws the NEXT FRAME on top of a faint copy of the frame
                before ("onion skin"); the playback ends with the whole chain played as a looping flipbook
    copycat     write, draw, then "copy" steps: the drawing is shown for PEEK seconds, then wiped, and you redraw it
                from memory; the very last step is a guess, so the chain still gets a verdict. The server only sends
                the drawing to copy during the peek, so a reload can't bring it back.

Phases (s["phase"]): "play" (a step is on, everyone works at once, clock in s["until"]) -> after the last step
"show" (the playback, chain by chain, step by step; timed, or Next pressed when pace = click) -> "done" (awards,
and the album of every chain).

State, besides base.py's:
    n, len          players / steps in each chain (len < n with the "length" option)
    k               the step being worked on now (0 = writing the prompts)
    steps           [chain][step] = {"seat", "kind": write|draw|guess|copy|frame, "text" or "strokes", "hearts": [seats],
                    "auto" (a random idea filled in), "skipped" (left blank), "gone" (blank because they left)}
    drafts, done    per seat: this step's work in progress ({"text", "strokes"}) and whether they've handed it in
    ideas, used     the shuffled ideas list and how far through it we are
    show            playback position {"c": chain, "k": step, "end": showing the chain's verdict}
    started_at      when the current step began (Copycat's peek runs from it)
    reacts          the last few emoji reactions in the playback [{"id", "e", "seat", "t"}] (floated up on every page)
    awards, hearts, made, winners, best   filled in at the end (best = the most-hearted single step of the game)

Page -> server: submit, edit (take back a hand-in), idea (a random prompt), mine (my draft after a reload),
heart and react (during playback), next / back (playback, click pace), album (one finished chain); live "relay" messages carry
pen strokes and typed drafts. The view only ever shows a player the one step their chain gives them; everyone
else's work stays hidden until the playback reaches it.
"""
import random
import re
import time

from . import drawing
from .base import SeatedGame
from .util import clean as _clean_line

WRITE_SECONDS = 50
GUESS_SECONDS = 35
GRACE = 1.0                   # after time's up, a moment for the last pen strokes to arrive
MAX_TEXT = 80
SHOW = {"write": 5.5, "draw": 9.5, "guess": 6.5, "copy": 8.5, "frame": 3.0, "end": 7.5,
        "flipbook": 10.0}      # playback seconds per step (auto pace); "flipbook" = a Flipbook chain's ending
PEEK = 6.0                    # Copycat: seconds the drawing to copy stays on screen
COPY_SECONDS_MIN = 45         # Copycat: copying is quicker than drawing from words, but never shorter than this
REACTS = ("😂", "😮", "🔥", "💀", "👏", "😭")    # emoji reactions in the playback
REACT_KEEP = 4.0              # seconds a reaction stays in the room view (long enough for every page to float it)
REACT_GAP = 0.3               # one reaction per seat this often at most (a held-down button can't flood the room)
DRAW_KINDS = ("draw", "copy", "frame")        # steps that are a drawing (everything else is text)
# Pen stroke checks and their limits are shared with Sketch & Guess: see drawing.py.

IDEAS = """
A goose robbing a bank
Teemo at the dentist
A wizard stuck in traffic
A shark learning to ride a bike
Grandma winning a rap battle
A snowman on a beach holiday
A ghost doing yoga
A cat running for president
Two pigeons fighting over a chip
A dragon afraid of the dark
A haunted vending machine
A cowboy riding a giant snail
A knight losing to a chicken
An octopus doing the washing up
A pirate with a fear of water
A vampire at the blood bank
A robot falling in love with a toaster
A penguin selling ice cream
A giraffe stuck in a lift
Baron Nashor taking a nap
A minion wave going on strike
Jhin painting a self-portrait
Blitzcrank fishing for compliments
A poro eating too many snacks
Yuumi riding a skateboard
Jinx at a library
Thresh collecting lanterns at a car boot sale
Malphite in a rock band
Sett lifting a fridge
The dragon pit flooding
A ward hiding in a bush
Someone rage quitting
A support stealing the kill
Lag on the final fight
A jungler with no camps left
A tower falling over
Sage reviving a houseplant
Jett dashing off a cliff
Killjoy's turret making toast
A spike planted in a bakery
Sova's drone at a birthday party
Reyna on a diet
Raze's boombot chasing a cat
Omen hiding under the bed
A sniper aiming at a balloon
A Creeper at a surprise party
A Bed Wars bed being stolen
Mining at three in the morning
A pickaxe made of cake
A llama spitting at a knight
A dog walking its owner
A fish in a business suit
A cactus giving a hug
A volcano with hiccups
A tornado in a teacup
The moon wearing sunglasses
A tree getting a haircut
A cloud crying at a wedding
A sandwich with legs
A pizza delivery by helicopter
A banana slipping on a person
An angry pineapple
Toast landing butter side down
A burger with too many layers
Spaghetti trying to escape
A carrot in witness protection
A sock that lost its partner
A shoe full of spiders
A lamp with an idea
A clock running late
A phone with a flat battery
A laptop on fire
A keyboard missing the W key
A mouse chasing a computer mouse
A sofa eating the remote
A bath full of jelly
A ladder to the moon
A sumo wrestler on a tightrope
A fish ordering sushi
A spider knitting a jumper
A queue for the toilet at a festival
A hamster running a marathon
A shark at the dentist
A frog in a business suit
A wizard whose wand is a baguette
A skeleton at the gym
A cow abducting an alien
A bin chicken stealing lunch
A kangaroo with too much in its pouch
A koala refusing to get up
A magpie swooping a cyclist
A sheep counting people
A tiny horse in a big race
A bear on a unicycle
A mermaid on dry land
A Christmas tree in summer
A sausage sizzle in the rain
A ghost scared of a person
A clown at a funeral
Zeus forgetting his password
A duck in a job interview
A ninja tripping over
A goldfish with a big plan
A supervillain doing taxes
A superhero stuck in a lift
Teemo stepping on his own shroom
Garen spinning into a wall
A Yasuo player at a support role
Nautilus anchoring a cruise ship
Heimerdinger's turrets on strike
Zac bouncing on a trampoline
Annie losing Tibbers at the shops
Rammus going "ok"
A Brimstone orbital on a barbecue
Phoenix running it back in a race
Cypher's camera at a wedding
Viper making tea
A defuser left in the oven
A sniper duel at the zoo
A pickaxe in a jewellery shop
An Ender Dragon at a vet
A villager trading a potato for a diamond
A bridge made of spaghetti
A lighthouse at a disco
A castle made of cheese
A tent in a hurricane
A submarine in a bathtub
A rocket powered shopping trolley
A tractor in a race
A bus full of ducks
A train going uphill backwards
A unicorn at the car wash
A mermaid at the swimming pool
A zombie at a job interview
A skeleton drinking milk
An alien asking for directions
A ninja tripping over a cat
A king with a tiny crown
A princess fixing a car
An angel with a parking ticket
A wizard who forgot the spell
A dinosaur doing homework
A kangaroo boxing a cactus
An elephant hiding behind a lamp post
A monkey with a banana phone
A lion at the hairdresser
A turtle winning a race
A frog prince on a lily pad
A snail with a turbo engine
A bee with a tiny suitcase
A butterfly that is too big
An owl doing a night shift
An eagle carrying a cow
A duck in a bow tie
A chicken crossing the road
A pig in a mud bath
A cow jumping over the moon
A horse at the gym
A rabbit pulling a magician out of a hat
A mouse lifting weights
Fireworks in the rain
A campfire singalong
A sandcastle being knocked over
A kite stuck in a tree
A bowling ball through a window
Someone falling off a swing
A trophy for doing nothing
A gold medal for sleeping
A football through a goal net
A basketball in a teacup
A magnet stuck to a fridge
A lightbulb that won't turn off
A battery running away
A treasure map on a napkin
An anchor that floats
A compass pointing at snacks
A hammer and a nail arguing
A toothbrush in a hurry
A bucket with a hole
A rainbow made of socks
Lightning hitting a scarecrow
A waterfall going upwards
An island with one palm tree
A mountain with a hat
A river of chocolate
A snowball fight in summer
Someone stuck in a revolving door
A sneeze in a library
Hiccups at a funeral
Falling asleep in a meeting
Forgetting your own birthday
Losing your keys in the fridge
Burning the toast again
Waking up late for school
A traffic jam of snails
A queue for the toilet
Dancing in the rain
Brain freeze from a slushie
A dentist with no teeth
A chef who can't cook
A lifeguard who can't swim
A firefighter scared of candles
A pilot afraid of heights
A teacher asleep at the desk
A postman chased by a letter
A doctor with a cold
Discord ping at midnight
A group call where nobody talks
A muted microphone
Someone talking while muted
A loading screen that never ends
The servers going down
A noob finding a sword
A level up during a boss fight
Respawning in the wrong place
Opening a treasure chest full of bees
A potion that tastes awful
A shield with a hole in it
A bow shooting a sausage
A health bar on a sandwich
A checkpoint in a supermarket
A boss fight with a bin
A snail delivering the mail
A walrus at a job interview
A haunted bouncy castle
A wombat building a sandcastle
A platypus filing its taxes
An emu stuck in a revolving door
A koala DJ at a party
A possum stealing the TV remote
A crocodile at the dentist
A cockatoo yelling at the sunrise
A seagull stealing someone's chips
A drop bear on a zip line
A pigeon wearing a tiny hat
A cat judging a dog show
A dog who thinks it's a cat
A fish riding a bicycle
A hamster driving a monster truck
A giraffe playing limbo
A sloth winning a sprint
A goat on a trampoline
A cow playing the bagpipes
A snowman in a sauna
A grandpa on a skateboard
A baby running a business meeting
A detective looking for a lost sock
A plumber fixing a waterfall
A barber cutting a lion's mane
A chef cooking a giant egg
A lifeguard saving a rubber duck
A magician losing the rabbit
An astronaut ordering pizza on the moon
A robot learning to dance
A vampire at the beach
A werewolf at the hairdresser
A mummy unravelling at a party
A witch on a vacuum cleaner
A ghost trying to use a phone
A dragon toasting marshmallows
A troll under a very small bridge
A giant stepping on Lego
A mermaid stuck in traffic
A pirate at the supermarket
A cowboy herding cats
A knight in a car wash
A queen at a drive-through
A wizard at the barber
Ezreal at a job interview
Poppy carrying a giant hammer up the stairs
Gragas at a fancy dinner
Amumu looking for a friend
Singed driving a garbage truck
Kled riding a very nervous lizard
Ivern hugging a tree
Bard collecting chimes at the park
Ornn opening a forge in a mall
Kennen in a lightning storm
Skye's dog fetching a stick
Gekko's pet on a lead
Chamber at a tailor
Harbor bringing the ocean indoors
Deadlock at a locksmith
A spike rush at a garden centre
A creeper hugging a snowman
A Minecraft cow in real life
Building a dirt house in the rain
Falling into lava on purpose
A pig flying with a saddle
A sheep that won't stop changing colour
Steve's first day at a desk job
A bed in the Nether
An ace in the hole
The clan trophy on fire
Jerry the bot taking a holiday
A Discord call at a wedding
Someone streaming their breakfast
A gamer touching grass for the first time
A keyboard covered in Vegemite
A controller with too many buttons
A headset on a dog
A monitor showing the outside
A sausage dog in a hot dog bun
A bin night disaster
A ute full of balloons
Thongs on the wrong feet
A barbecue in a blizzard
A kangaroo at the post office
Cricket in a living room
A magpie wearing a helmet
A hat with corks on a shark
A toaster wearing swimming goggles
A surprise party for a cactus
A wedding cake falling over
A birthday candle that won't go out
A clown car full of lawyers
A picnic invaded by ants
A shopping trolley with a mind of its own
A lighthouse for lost socks
A fridge full of jelly
A sneeze that blows down a house
A stampede of rubber ducks
A cloud stuck on a mountain
A tree house on a rocket
The sun taking a sick day
"""


def clean(text):
    """A typed prompt or guess on one line, trimmed to MAX_TEXT."""
    return _clean_line(text, MAX_TEXT)


STOP = set("a an the of in on at to with and or for from by is are was it its his her their my your our this that".split())


def words(text):
    """The words that matter in a prompt, for comparing first prompt and last guess: lower case, no little
    words like "a" / "the", and rough stems (geese stay geese, but "robbing" and "rob" match)."""
    out = set()
    for w in re.findall(r"[a-z0-9]+", str(text).lower()):
        if w in STOP:
            continue
        for suf in ("ing", "es", "s"):
            if len(w) > len(suf) + 2 and w.endswith(suf):
                w = w[:-len(suf)]
                if suf == "ing" and len(w) > 2 and w[-1] == w[-2]:      # robbing -> rob
                    w = w[:-1]
                break
        out.add(w)
    return out


def verdict(prompt, guess):
    """How much of the first prompt survived to the last guess: "made", "close" or "lost"."""
    a, b = words(prompt), words(guess)
    if not a or not b:
        return "lost"
    if a == b:
        return "made"
    share = len(a & b) / len(a | b)            # Jaccard: shared words / all words
    # "made" also when one side is the other plus at most one extra word ("goose robbing bank" vs "goose bank")
    if share >= 0.6 or (a <= b and len(b) - len(a) <= 1) or (b <= a and len(a) - len(b) <= 1 and len(b) >= 2):
        return "made"
    return "close" if share >= 0.25 else "lost"


def kind_of(k, mode="classic", length=0):
    """What step k of every chain is in this mode (`length` = steps in a chain, for Copycat's closing guess).

    classic / secret: 0 = write the prompt, then draw / guess turn about.
    animation:        0 = write a theme, 1 = the first frame ("draw"), then every step is the next "frame".
    copycat:          0 = write, 1 = draw it, then "copy" from memory, and the last step is a "guess" (from 3 steps).
    """
    if k == 0:
        return "write"
    if mode == "animation":
        return "draw" if k == 1 else "frame"
    if mode == "copycat":
        if k == 1:
            return "draw"
        return "guess" if k == length - 1 else "copy"
    return "draw" if k % 2 else "guess"


def is_drawing(kind):
    """True for the steps that hand in a drawing (draw, copy, frame), False for text (write, guess)."""
    return kind in DRAW_KINDS


class Relay(SeatedGame):
    id = "relay"
    name = "ACE Relay"
    min_players = 3
    max_players = 12
    late_join = False
    lobby_text = "Take a seat to play. Everyone writes a prompt, then drawings and guesses pass down the line."
    options = {
        "mode": [("classic", "Classic: draw, guess, repeat"), ("secret", "Invisible ink: you can't see your own work"),
                 ("animation", "Flipbook: every step draws the next frame"),
                 ("copycat", "Copycat: copy the drawing from memory")],
        "time": [("80", "80 seconds to draw"), ("60", "60 seconds"), ("100", "100 seconds"), ("120", "120 seconds"),
                 ("150", "150 seconds")],
        "prompts": [("own", "Everyone writes their own"), ("ideas", "Random ideas (no writing)")],
        "pace": [("auto", "Playback plays itself"), ("click", "Press Next for each step")],
        "length": [("0", "Chains go all the way round"), ("5", "Chains of 5 steps at most"),
                   ("7", "Chains of 7 steps at most"), ("9", "Chains of 9 steps at most")],
    }

    # ---- Game flow -------------------------------------------------------------------------
    def begin(self, room, s):
        """Set up the chains. With the "ideas" option the prompts are filled in at once and play starts at drawing."""
        n = len(s["seats"])
        ideas = list(dict.fromkeys(line.strip() for line in IDEAS.strip().splitlines() if line.strip()))
        random.shuffle(ideas)
        s.update({
            "n": n, "steps": [[] for _ in range(n)], "k": 0, "phase": "", "until": 0, "limit": 0,
            "done": [False] * n, "drafts": [{"text": "", "strokes": []} for _ in range(n)],
            "ideas": ideas, "used": 0, "show": None, "draw_time": int(s["options"]["time"]),
            "manual": s["options"]["pace"] == "click", "awards": [], "hearts": {},
            "len": min(n, int(s["options"].get("length") or 0) or n),
            "mode": s["options"].get("mode") or "classic", "started_at": 0, "reacts": [], "react_id": 0,
            "react_at": {}, "best": None,
        })
        mode_name = {"secret": " in invisible ink", "animation": " (Flipbook)", "copycat": " (Copycat)"}.get(s["mode"], "")
        self._log(s, f"ACE Relay{mode_name} with {n} players: {n} chains, {s['len']} steps each. Pens ready!", "go")
        if s["options"]["prompts"] == "ideas":
            for seat in range(n):
                s["steps"][seat].append({"seat": seat, "kind": "write", "text": self._idea(s), "auto": True, "hearts": []})
            s["k"] = 1
        self._start_step(room, s, time.time())
        return None

    def _idea(self, s):
        """The next random idea; reshuffles when they've all been used."""
        if s["used"] >= len(s["ideas"]):
            random.shuffle(s["ideas"])
            s["used"] = 0
        s["used"] += 1
        return s["ideas"][s["used"] - 1]

    def _chain(self, s, seat, k=None):
        """The chain this seat works on at step k."""
        return (seat - (s["k"] if k is None else k)) % s["n"]

    def _kind(self, s, k=None):
        """What step k (default: the one on now) is in this game's mode. See kind_of."""
        return kind_of(s["k"] if k is None else k, s.get("mode", "classic"), s.get("len", s["n"]))

    def _start_step(self, room, s, now):
        """Start step k: set its clock and clear everyone's drafts."""
        k = s["k"]
        kind = self._kind(s)
        # Copying from memory gets the peek on top of three quarters of the drawing time; a flipbook frame is a
        # small change to the last one, so it gets three quarters too (but never less than COPY_SECONDS_MIN).
        quick = max(COPY_SECONDS_MIN, round(s["draw_time"] * 0.75))
        limit = {"write": WRITE_SECONDS, "draw": s["draw_time"], "guess": GUESS_SECONDS,
                 "copy": quick + PEEK, "frame": quick}[kind]
        s.update({"phase": "play", "until": now + limit, "limit": limit, "done": [False] * s["n"], "started_at": now,
                  "drafts": [{"text": "", "strokes": []} for _ in range(s["n"])]})
        if k:
            what = {"draw": "Draw what you were given!", "guess": "What does the drawing show?",
                    "copy": "Copy the drawing from memory!", "frame": "Draw the next frame!"}[kind]
            if s.get("mode") == "animation" and k == 1:
                what = "Draw the first frame of the flipbook!"
            self._log(s, f"Step {k + 1} of {s.get('len', s['n'])}: {what}", "go")

    def _here(self, room, s, seat):
        """Connected, or dropped out only a moment ago (a reload): the step waits for them a little."""
        return self.present(room, s["seats"][seat])

    def _end_step(self, room, s, now):
        """Time's up (or everyone is done): file every seat's work into its chain and move on."""
        k = s["k"]
        kind = self._kind(s)
        for seat in range(s["n"]):
            c = self._chain(s, seat)
            d = s["drafts"][seat]
            step = {"seat": seat, "kind": kind, "hearts": []}
            if is_drawing(kind):
                step["strokes"] = d["strokes"]
                if not d["strokes"]:
                    step["skipped"] = True
            else:
                text = clean(d["text"])
                if not text and kind == "write":
                    text, step["auto"] = self._idea(s), True
                elif not text:
                    text, step["skipped"] = "???", True
                step["text"] = text
            if step.get("skipped") and not self._here(room, s, seat):
                step["gone"] = True             # they've left: the next player is handed the step before this one
            s["steps"][c].append(step)
        s["k"] = k + 1
        if s["k"] >= s.get("len", s["n"]):
            self._start_show(room, s, now)
        else:
            self._start_step(room, s, now)

    def _given(self, s, c, k, kind):
        """What the player at step k of chain c works from: the latest step of the kind they need (a prompt or guess
        to draw; a drawing to guess, copy or carry on as the next frame), passing over steps left blank by players
        who have gone. None = nothing usable."""
        want_text = kind == "draw"
        for st in reversed(s["steps"][c][:k]):
            if st.get("gone"):
                continue
            if (not is_drawing(st["kind"])) == want_text:
                return st
        return None

    def _start_show(self, room, s, now):
        """Every chain is done: play them back from the first step of chain 0."""
        s["phase"] = "show"
        s["show"] = {"c": 0, "k": 0, "end": False}
        self._set_show_clock(s, now)
        self._log(s, "Every chain is finished. Time for the playback!", "go")

    def _set_show_clock(self, s, now):
        """How long the playback stays on this step (auto pace); click pace has no clock."""
        sh = s["show"]
        if s["manual"]:
            s["until"] = 0
            return
        if sh["end"]:
            key = "flipbook" if s.get("mode") == "animation" else "end"
        else:
            key = s["steps"][sh["c"]][sh["k"]]["kind"]
        s["until"] = now + SHOW[key]

    def _show_next(self, room, s, now):
        """Playback moves on: the next step of this chain, then its verdict, then the next chain, then the end."""
        sh = s["show"]
        if not sh["end"]:
            steps = s["steps"][sh["c"]]
            nxt = sh["k"] + 1
            while nxt < len(steps) and steps[nxt].get("gone"):
                nxt += 1                        # blank steps from players who left aren't worth a stop
            if nxt < len(steps):
                sh["k"] = nxt
            else:
                sh["end"] = True
        elif sh["c"] + 1 < s["n"]:
            sh.update({"c": sh["c"] + 1, "k": 0, "end": False})
        else:
            self._end(room, s)
            return
        self._set_show_clock(s, now)

    def _show_back(self, room, s, now):
        """Click pace: go back one stop in the playback (the verdict -> the last step -> the step before...),
        and from the first step of a chain back to the previous chain's verdict. Hearts aren't touched."""
        sh = s["show"]
        steps = s["steps"][sh["c"]]
        if sh["end"]:
            sh["end"] = False
            sh["k"] = len(steps) - 1
            while sh["k"] > 0 and steps[sh["k"]].get("gone"):
                sh["k"] -= 1
        elif sh["k"] > 0:
            prev = sh["k"] - 1
            while prev > 0 and steps[prev].get("gone"):
                prev -= 1
            sh["k"] = prev
        elif sh["c"] > 0:
            sh.update({"c": sh["c"] - 1, "end": True})
            sh["k"] = len(s["steps"][sh["c"]]) - 1
        self._set_show_clock(s, now)

    def _chain_verdict(self, s, c):
        """Did chain c's first prompt survive to its last real guess? {"result": made|close|lost|"", "last": guess}"""
        steps = s["steps"][c]
        guesses = [st for st in steps[1:] if st["kind"] == "guess" and not st.get("gone")]
        if s.get("mode") == "animation" or not guesses:      # a flipbook has no guesses: it's watched, not judged
            return {"result": "", "last": ""}
        return {"result": verdict(steps[0]["text"], guesses[-1]["text"]), "last": guesses[-1]["text"]}

    def _end(self, room, s):
        """The playback is over: count hearts per seat, hand out the two awards and name the winner(s)."""
        s["phase"] = "done"
        s["show"] = None
        n = s["n"]
        art, guess, total = [0] * n, [0] * n, [0] * n
        best, best_at = None, None
        for c, chain in enumerate(s["steps"]):
            for i, st in enumerate(chain):
                h = len(st["hearts"])
                total[st["seat"]] += h
                if is_drawing(st["kind"]):
                    art[st["seat"]] += h
                else:
                    guess[st["seat"]] += h
                if h and (best is None or h > len(best["hearts"])):     # first one wins a tie: it was seen first
                    best, best_at = st, (c, i)
        eye, clear = self._spot_on(s)
        made = sum(1 for c in range(n) if self._chain_verdict(s, c)["result"] == "made")
        awards = []

        def award(key, title, counts, unit, counts_unit=False):
            """Give `title` to the seat(s) with the top count, if anyone scored. counts_unit: the page shows
            "<count> <unit>" instead of "<count> hearts <unit>"."""
            top = max(counts)
            if top > 0:
                who = [i for i in range(n) if counts[i] == top]
                awards.append({"key": key, "title": title, "seats": who, "count": top, "unit": unit,
                               "plain": counts_unit})

        award("artist", "Top artist", art, "on drawings")
        award("guesser", "Sharpest wit", guess, "on prompts and guesses")
        # Skill awards (no hearts needed): whose guesses hit the words the drawing was of, and whose drawings
        # were guessed spot on. Flipbooks have no guesses, so these never show up there.
        award("eye", "Eagle eye", eye, "spot-on guesses", counts_unit=True)
        award("clear", "Clearest drawer", clear, "drawings guessed right", counts_unit=True)
        s["awards"] = awards
        s["best"] = {"chain": best_at[0], "step": best_at[1]} if best else None
        s["made"] = made
        s["hearts"] = total
        top = max(total) if total else 0
        winners = [i for i in range(n) if total[i] == top] if top else []
        s["winners"] = winners
        names = " and ".join(self.seat_name(room, s, i) for i in winners)
        tail = f"{made} of {n} chain{'s' if n != 1 else ''} made it to the end."
        if s.get("mode") == "animation":           # flipbooks aren't judged, so no "made it" count
            tail = f"{n} flipbook{'s' if n != 1 else ''} made."
        if winners:
            self.finish(s, winners[0], f"{names} {'win' if len(winners) > 1 else 'wins'} the crowd with {top} "
                                       f"heart{'s' if top != 1 else ''}! {tail}")
        else:
            self.finish(s, None, f"That's every chain. {tail}", "go")

    def _spot_on(self, s):
        """Per seat: (guesses that matched what the drawing was of, drawings that were guessed right).

        A guess is checked against the latest text before it in the chain (the prompt or guess the drawing(s) in
        between were made from), with the same word matching as a chain's verdict; a "made" there counts for the
        guesser, and for whoever made the drawing just before the guess. Blank, auto and gone steps don't count."""
        n = s["n"]
        eye, clear = [0] * n, [0] * n
        if s.get("mode") == "animation":
            return eye, clear
        for chain in s["steps"]:
            for i, st in enumerate(chain):
                if st["kind"] != "guess" or st.get("skipped"):
                    continue
                before = [x for x in chain[:i] if not x.get("gone")]
                texts = [x for x in before if not is_drawing(x["kind"])]
                pics = [x for x in before if is_drawing(x["kind"]) and not x.get("skipped")]
                if not texts or not pics or verdict(texts[-1]["text"], st["text"]) != "made":
                    continue
                eye[st["seat"]] += 1
                clear[pics[-1]["seat"]] += 1
        return eye, clear

    def tick(self, room, now):
        """Ends a step when time's up or everyone still here has handed in; runs the playback clock."""
        s = room.state
        if not self.in_game(s):
            return False
        if s["phase"] == "play":
            # Players who have left don't hold the step up, but a room with nobody here at all just runs the clock.
            waiting = [i for i in range(s["n"]) if not s["done"][i] and self._here(room, s, i)]
            anyone = any(self._here(room, s, i) for i in range(s["n"]))
            if now >= s["until"] + GRACE or (anyone and not waiting):
                self._end_step(room, s, now)
                return True
        elif s["phase"] == "show" and s["until"] and now >= s["until"]:
            self._show_next(room, s, now)
            return True
        return False

    # ---- Actions ---------------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        s = room.state
        if action == "album":                   # the finished chains, one at a time (not in every update)
            if not s.get("started") or s.get("phase") != "done":
                return "The album opens when the game ends."
            try:
                c = int(data.get("chain"))
            except (TypeError, ValueError):
                return "Pick a chain."
            if not 0 <= c < s["n"]:
                return "Pick a chain."
            return {"chain": c, "steps": self._steps_out(room, s, c, len(s["steps"][c]) - 1, None)}
        return super().handle(room, pid, action, data)

    def play(self, room, s, seat, action, data):
        """A seated player's move (see the top of the file for the list)."""
        now = time.time()
        if action == "mine":                    # my draft after a reload: answered without a room update
            if s["phase"] != "play":
                return {"draft": None}
            d = s["drafts"][seat]
            return {"draft": {"text": d["text"], "strokes": d["strokes"], "done": s["done"][seat], "k": s["k"]}}

        if action == "idea":
            if s["phase"] != "play" or self._kind(s) != "write":
                return "Ideas are for writing a prompt."
            return {"idea": self._idea(s)}

        if action == "submit":
            if s["phase"] != "play":
                return "There's nothing to hand in right now."
            kind = self._kind(s)
            if not is_drawing(kind):
                text = clean(data.get("text"))
                if not text:
                    return "Write something first." if kind == "write" else "Have a guess first (anything goes)."
                s["drafts"][seat]["text"] = text
            elif not s["drafts"][seat]["strokes"]:
                return "Draw something first."
            s["done"][seat] = True
            return None

        if action == "edit":
            if s["phase"] != "play":
                return "Too late to change it."
            s["done"][seat] = False
            return None

        if action == "heart":
            if s["phase"] != "show":
                return "Hearts are for the playback."
            sh = s["show"]
            try:
                c, k = int(data.get("chain")), int(data.get("step"))
            except (TypeError, ValueError):
                return None
            if c != sh["c"] or not 0 <= k <= sh["k"] or k >= len(s["steps"][c]):
                return "That one isn't showing."
            st = s["steps"][c][k]
            if st["seat"] == seat:
                return "No hearting your own work!"
            if st.get("auto") or st.get("skipped"):          # a random idea or a blank step isn't anyone's work
                return "That one was filled in for them, so it can't take hearts."
            if seat in st["hearts"]:
                st["hearts"].remove(seat)
            else:
                st["hearts"].append(seat)
            return None

        if action == "react":
            if s["phase"] != "show":
                return None
            e = str(data.get("e", ""))
            if e not in REACTS:
                return None
            if now - s["react_at"].get(seat, 0) < REACT_GAP:
                return None                     # too fast: quietly dropped
            s["react_at"][seat] = now
            s["react_id"] += 1
            s["reacts"] = [r for r in s["reacts"] if now - r["t"] < REACT_KEEP][-11:]
            s["reacts"].append({"id": s["react_id"], "e": e, "seat": seat, "t": now})
            return None

        if action in ("next", "back"):
            if s["phase"] != "show":
                return None
            if seat != s["show"]["c"] and not room.is_host(s["seats"][seat]):
                return "The leader or the chain's owner moves the playback on."
            if action == "next":
                self._show_next(room, s, now)
            else:
                self._show_back(room, s, now)
            return None

        return "Unknown action."

    def relay(self, room, pid, data):
        """A piece of the drawer's picture (or a typed draft). Kept as their draft; nothing is passed on."""
        s = room.state
        if not self.in_game(s) or s.get("phase") != "play":
            return None
        seat = self.seat_of(s, pid)
        if seat is None or s["done"][seat]:
            return None
        kind = data.get("k")
        d = s["drafts"][seat]
        step = self._kind(s)
        if kind == "txt":
            if not is_drawing(step):
                d["text"] = str(data.get("t", ""))[:MAX_TEXT]
            return None
        if not is_drawing(step):
            return None
        if step == "copy" and time.time() < s["started_at"] + PEEK:
            return None                         # Copycat: no drawing while the original is still on screen
        # Pen strokes are only stored here (as this player's draft), never passed on: drawing.apply checks them the
        # same way as Sketch & Guess (#rrggbb colours, numbers clamped to the canvas, MAX_STROKES / MAX_POINTS) and
        # quietly drops anything bad.
        drawing.apply(d["strokes"], data)
        return None

    def skip(self, room, s):
        """Leader's Skip: end this step now, or move the playback on."""
        now = time.time()
        if s["phase"] == "play":
            self._end_step(room, s, now)
        elif s["phase"] == "show":
            self._show_next(room, s, now)
        return None

    def skip_label(self, room, s):
        return "ahead to the next step" if s.get("phase") == "play" else "ahead in the playback"

    # ---- View ------------------------------------------------------------------------------
    def _name(self, room, s, seat):
        """Short name for seat_name."""
        return self.seat_name(room, s, seat)

    def _steps_out(self, room, s, c, upto, me):
        """Chain c's steps 0..upto as the page draws them; `me` is the viewer's seat (for "did I heart this")."""
        out = []
        for i, st in enumerate(s["steps"][c][:upto + 1]):
            row = {"i": i, "kind": st["kind"], "seat": st["seat"], "name": self._name(room, s, st["seat"]),
                   "hearts": len(st["hearts"]), "iHeart": me in st["hearts"],
                   "skipped": bool(st.get("skipped")), "auto": bool(st.get("auto")), "gone": bool(st.get("gone"))}
            if is_drawing(st["kind"]):
                row["strokes"] = st["strokes"]
            else:
                row["text"] = st["text"]
            out.append(row)
        return out

    def game_view(self, room, s, seat):
        """During play each seat sees only its own task (the one step it works from); the playback shows the
        current chain up to the current step; the end shows the summary. Watchers get no task."""
        if not s["started"] or "n" not in s:
            return {}
        now = time.time()
        n = s["n"]
        players = [{"seat": i, "name": self._name(room, s, i), "done": s["done"][i] if s["phase"] == "play" else False,
                    "online": bool(room.players.get(s["seats"][i], {}).get("sids"))} for i in range(n)]
        out = {"phase": s["phase"], "n": n, "len": s.get("len", n), "k": s["k"], "people": players,
               "remaining": max(0.0, round(s["until"] - now, 2)) if s["until"] else 0,
               "limit": s["limit"], "manual": s["manual"], "mode": s.get("mode", "classic"),
               "reacts": [{"id": r["id"], "e": r["e"], "seat": r["seat"]} for r in s.get("reacts", [])
                          if now - r["t"] < REACT_KEEP] if s["phase"] == "show" else []}
        if s["phase"] == "play":
            kind = self._kind(s)
            out["kind"] = kind
            if seat is not None:
                c = self._chain(s, seat)
                prev = s["steps"][c][s["k"] - 1] if s["k"] else None
                task = {"chain": c, "done": s["done"][seat]}
                given = self._given(s, c, s["k"], kind) if kind != "write" else None
                task["passed"] = bool(prev and prev.get("gone") and given)
                if kind == "draw":
                    task["prompt"] = (given or prev)["text"]
                elif kind == "guess":
                    src = given or prev
                    task["strokes"] = src["strokes"]
                    task["blank"] = bool(src.get("skipped"))
                elif kind == "frame":
                    # The flipbook's theme stays on the card all the way down, and the frame before is the onion
                    # skin to draw over (the last one actually drawn, if someone left a blank).
                    task["prompt"] = s["steps"][c][0]["text"]
                    task["frame"] = s["k"]                   # frame 1 was step 1
                    src = self._given(s, c, s["k"], "copy")
                    task["strokes"] = src["strokes"] if src else []
                elif kind == "copy":
                    # Only during the peek: after it the drawing is gone for good (a reload can't bring it back).
                    peek = s["started_at"] + PEEK - now
                    src = given or prev
                    task["peek"] = round(max(0.0, peek), 2)
                    task["blank"] = bool(src.get("skipped"))
                    task["strokes"] = src.get("strokes", []) if peek > 0 else []
                if s["done"][seat] and not is_drawing(kind):
                    task["text"] = s["drafts"][seat]["text"]
                out["task"] = task
        elif s["phase"] == "show":
            sh = s["show"]
            c = sh["c"]
            out["show"] = {
                "chain": c, "step": sh["k"], "end": sh["end"], "owner": self._name(room, s, c), "ownerSeat": c,
                "len": len(s["steps"][c]), "steps": self._steps_out(room, s, c, sh["k"], seat),
                "canNext": seat == c or room.is_host(s["seats"][seat] if seat is not None else ""),
                "verdict": self._chain_verdict(s, c) if sh["end"] else None,
            }
            if seat is None:
                out["show"]["canNext"] = False
        elif s["phase"] == "done":
            out["summary"] = {
                "chains": [{"chain": c, "owner": self._name(room, s, c), "prompt": s["steps"][c][0]["text"],
                            **self._chain_verdict(s, c)} for c in range(n)],
                "awards": [{**a, "names": [self._name(room, s, i) for i in a["seats"]]} for a in s["awards"]],
                "hearts": [{"seat": i, "name": self._name(room, s, i), "hearts": s["hearts"][i]} for i in range(n)],
                "made": s.get("made", 0), "winners": s.get("winners", []),
                "best": self._best_out(room, s),
            }
        return out

    def _best_out(self, room, s):
        """The moment of the game for the end screen: the most-hearted single step, with whose chain it was in."""
        b = s.get("best")
        if not b:
            return None
        row = self._steps_out(room, s, b["chain"], b["step"], None)[-1]
        return {**row, "chain": b["chain"], "owner": self._name(room, s, b["chain"])}
