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

Phases (s["phase"]): "play" (a step is on, everyone works at once, clock in s["until"]) -> after the last step
"show" (the playback, chain by chain, step by step; timed, or Next pressed when pace = click) -> "done" (awards,
and the album of every chain).

State, besides base.py's:
    n, len          players / steps in each chain (len < n with the "length" option)
    k               the step being worked on now (0 = writing the prompts)
    steps           [chain][step] = {"seat", "kind": write|draw|guess, "text" or "strokes", "hearts": [seats],
                    "auto" (a random idea filled in), "skipped" (left blank), "gone" (blank because they left)}
    drafts, done    per seat: this step's work in progress ({"text", "strokes"}) and whether they've handed it in
    ideas, used     the shuffled ideas list and how far through it we are
    show            playback position {"c": chain, "k": step, "end": showing the chain's verdict}
    awards, hearts, made, winners   filled in at the end

Page -> server: submit, edit (take back a hand-in), idea (a random prompt), mine (my draft after a reload),
heart (during playback), next (playback, click pace), album (one finished chain); live "relay" messages carry
pen strokes and typed drafts. The view only ever shows a player the one step their chain gives them; everyone
else's work stays hidden until the playback reaches it.
"""
import random
import re
import time

from .base import SeatedGame

WRITE_SECONDS = 50
GUESS_SECONDS = 35
GRACE = 1.0                   # after time's up, a moment for the last pen strokes to arrive
MAX_TEXT = 80
MAX_POINTS = 40000            # numbers kept per drawing (like Sketch & Guess)
SHAPES = ("line", "rect", "ellipse", "frect", "fellipse")
MAX_STROKES = 600
COLOURS = re.compile(r"^#[0-9a-f]{6}$")
SHOW = {"write": 5.5, "draw": 9.5, "guess": 6.5, "end": 7.5}    # playback seconds per step (auto pace)
CANVAS = 1000                 # drawings use a 0..1000 square; the page scales it
MAX_WIDTH = 60                # thickest pen
MAX_BATCH = 400               # numbers in one "pts" message (200 points)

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
    return re.sub(r"\s+", " ", str(text or "")).strip()[:MAX_TEXT]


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


def _coords(values):
    """Numbers from the page as whole canvas coordinates, clamped to 0..CANVAS (raises on junk)."""
    return [max(0, min(CANVAS, int(v))) for v in values]


def _width(data):
    """The pen width from a drawing message, 1..MAX_WIDTH (default 6)."""
    return max(1, min(MAX_WIDTH, int(data.get("w", 6))))


def kind_of(k):
    """What step k of every chain is: 0 = write the prompt, then draw / guess turn about."""
    return "write" if k == 0 else ("draw" if k % 2 else "guess")


class Relay(SeatedGame):
    id = "relay"
    name = "ACE Relay"
    min_players = 3
    max_players = 12
    late_join = False
    lobby_text = "Take a seat to play. Everyone writes a prompt, then drawings and guesses pass down the line."
    options = {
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
        })
        self._log(s, f"ACE Relay with {n} players: {n} chains, {s['len']} steps each. Pens ready!", "go")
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

    def _start_step(self, room, s, now):
        """Start step k: set its clock and clear everyone's drafts."""
        k = s["k"]
        kind = kind_of(k)
        limit = {"write": WRITE_SECONDS, "draw": s["draw_time"], "guess": GUESS_SECONDS}[kind]
        s.update({"phase": "play", "until": now + limit, "limit": limit, "done": [False] * s["n"],
                  "drafts": [{"text": "", "strokes": []} for _ in range(s["n"])]})
        if k:
            what = {"draw": "Draw what you were given!", "guess": "What does the drawing show?"}[kind]
            self._log(s, f"Step {k + 1} of {s.get('len', s['n'])}: {what}", "go")

    def _here(self, room, s, seat):
        """Connected, or dropped out only a moment ago (a reload): the step waits for them a little."""
        return self.present(room, s["seats"][seat])

    def _end_step(self, room, s, now):
        """Time's up (or everyone is done): file every seat's work into its chain and move on."""
        k = s["k"]
        kind = kind_of(k)
        for seat in range(s["n"]):
            c = self._chain(s, seat)
            d = s["drafts"][seat]
            step = {"seat": seat, "kind": kind, "hearts": []}
            if kind == "draw":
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
        to draw, a drawing to guess), passing over steps left blank by players who have gone. None = nothing usable."""
        want_text = kind == "draw"
        for st in reversed(s["steps"][c][:k]):
            if st.get("gone"):
                continue
            if (st["kind"] != "draw") == want_text:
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
        key = "end" if sh["end"] else s["steps"][sh["c"]][sh["k"]]["kind"]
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

    def _chain_verdict(self, s, c):
        """Did chain c's first prompt survive to its last real guess? {"result": made|close|lost|"", "last": guess}"""
        steps = s["steps"][c]
        guesses = [st for st in steps[1:] if st["kind"] == "guess" and not st.get("gone")]
        if not guesses:
            return {"result": "", "last": ""}
        return {"result": verdict(steps[0]["text"], guesses[-1]["text"]), "last": guesses[-1]["text"]}

    def _end(self, room, s):
        """The playback is over: count hearts per seat, hand out the two awards and name the winner(s)."""
        s["phase"] = "done"
        s["show"] = None
        n = s["n"]
        art, guess, total = [0] * n, [0] * n, [0] * n
        for chain in s["steps"]:
            for st in chain:
                h = len(st["hearts"])
                total[st["seat"]] += h
                if st["kind"] == "draw":
                    art[st["seat"]] += h
                else:
                    guess[st["seat"]] += h
        made = sum(1 for c in range(n) if self._chain_verdict(s, c)["result"] == "made")
        awards = []

        def award(key, title, counts, unit):
            top = max(counts)
            if top > 0:
                who = [i for i in range(n) if counts[i] == top]
                awards.append({"key": key, "title": title, "seats": who, "count": top, "unit": unit})

        award("artist", "Top artist", art, "on drawings")
        award("guesser", "Sharpest wit", guess, "on prompts and guesses")
        s["awards"] = awards
        s["made"] = made
        s["hearts"] = total
        top = max(total) if total else 0
        winners = [i for i in range(n) if total[i] == top] if top else []
        s["winners"] = winners
        names = " and ".join(self.seat_name(room, s, i) for i in winners)
        tail = f"{made} of {n} chain{'s' if n != 1 else ''} made it to the end."
        if winners:
            self.finish(s, winners[0], f"{names} {'win' if len(winners) > 1 else 'wins'} the crowd with {top} "
                                       f"heart{'s' if top != 1 else ''}! {tail}")
        else:
            self.finish(s, None, f"That's every chain. {tail}", "go")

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
            if s["phase"] != "play" or kind_of(s["k"]) != "write":
                return "Ideas are for writing a prompt."
            return {"idea": self._idea(s)}

        if action == "submit":
            if s["phase"] != "play":
                return "There's nothing to hand in right now."
            kind = kind_of(s["k"])
            if kind != "draw":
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

        if action == "next":
            if s["phase"] != "show":
                return None
            if seat != s["show"]["c"] and not room.is_host(s["seats"][seat]):
                return "The leader or the chain's owner moves the playback on."
            self._show_next(room, s, now)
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
        if kind == "txt":
            if kind_of(s["k"]) != "draw":
                d["text"] = str(data.get("t", ""))[:MAX_TEXT]
            return None
        if kind_of(s["k"]) != "draw":
            return None
        strokes = d["strokes"]
        # Everything from the page is checked: colours must be #rrggbb, numbers are clamped to the canvas, and a
        # drawing can't grow past MAX_STROKES / MAX_POINTS. Bad numbers raise and are dropped below.
        try:
            if kind == "start":                 # pen down: a new freehand line
                c = str(data.get("c", "#000000")).lower()
                if not COLOURS.match(c) or len(strokes) >= MAX_STROKES:
                    return None
                strokes.append({"c": c, "w": _width(data), "p": _coords([data.get("x"), data.get("y")])})
            elif kind == "pts":                 # more points for the line being drawn
                pts = data.get("p")
                if not strokes or not isinstance(pts, list) or len(pts) > MAX_BATCH or len(pts) % 2:
                    return None
                if sum(len(st["p"]) for st in strokes) + len(pts) > MAX_POINTS:
                    return None
                strokes[-1]["p"] += _coords(pts)
            elif kind == "shape":               # a line / box / oval from corner to corner
                c, sh, pts = str(data.get("c", "")).lower(), str(data.get("sh", "")), data.get("p")
                if not COLOURS.match(c) or sh not in SHAPES or len(strokes) >= MAX_STROKES \
                        or not isinstance(pts, list) or len(pts) != 4:
                    return None
                strokes.append({"c": c, "w": _width(data), "sh": sh, "p": _coords(pts)})
            elif kind == "fill":                # paint bucket at one point
                c = str(data.get("c", "")).lower()
                if not COLOURS.match(c) or len(strokes) >= MAX_STROKES:
                    return None
                strokes.append({"c": c, "fill": True, "p": _coords([data.get("x"), data.get("y")])})
            elif kind == "undo":
                if strokes:
                    strokes.pop()
            elif kind == "clear":
                strokes.clear()
        except (TypeError, ValueError):
            return None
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
            if st["kind"] == "draw":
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
               "limit": s["limit"], "manual": s["manual"]}
        if s["phase"] == "play":
            kind = kind_of(s["k"])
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
                if s["done"][seat] and kind != "draw":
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
            }
        return out
