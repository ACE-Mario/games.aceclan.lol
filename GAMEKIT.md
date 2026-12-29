# ACE Game Kit: making a new game

The Game Kit is the quick way to make an online game for games.aceclan.lol, by hand. One command
writes a game that already works (lobby, seats, bots, Leader tools, rejoin, Discord, the matte look); you then
change the rules and the drawing. A kit game is three short files instead of the ~1,000 lines a game used to need.

## 1. Make one (30 seconds)

```
python tools/gamekit/gamekit.py new pushluck "ACE Push Your Luck"
python tools/gamekit/gamekit.py new guessit "ACE Guess It" --template rounds --category gameshows
```

- `pushluck` is the **id**: the folder name and the server's game type. Lowercase, and it never changes later.
- `--template` picks the starter game (`python tools/gamekit/gamekit.py templates` lists them):
  - `turns` (default): players take turns. A push-your-luck dice game: roll or bank, first to 50.
  - `rounds`: everyone answers at once against a clock, then a reveal. A "closest number guess" quiz.
- `--category`: `party` (default), `gameshows`, `cards-and-boards`, `daily` or `together`.

It writes the files, adds the game to the server's list, `shared/paths.js`, the home page and `OVERVIEW.md`, and
puts it in `hidden.json` so nobody finds it half-built. `gamekit.py show <id>` puts it on the home page (or use
Jerry's Games tab). `gamekit.py remove <id> --yes` undoes the whole thing.

Play it:

```
python server/server.py --local
```

then open `http://localhost:5050/party/pushluck/`. Press **Fill with bots** to play alone.

## 2. The three files

| File | What's in it |
| --- | --- |
| `party/pushluck/game.json` | Name, blurb, player count, bots on/off, the leader's options, phase names, rules text. **Both** the server and the page read it, so a setting is written once. |
| `server/games/pushluck.py` | The rules (Python). Decides everything: dice, scores, who sees what. |
| `party/pushluck/pushluck.js` | The page. Draws whatever the server sends and turns button presses into moves. |

Plus `index.html` (rarely touched) and `style.css` (the game's own look).

### game.json

```json
{
  "id": "pushluck",
  "name": "ACE Push Your Luck",
  "blurb": "One line for the home card and title screen.",
  "players": [2, 6],
  "bots": true,
  "stand_in": true,
  "options": [
    {"key": "target", "label": "Play to", "choices": [["50", "50 points"], ["100", "100 points"]]}
  ],
  "phases": {"play": "Roll or bank"},
  "rules": ["On your turn press <b>Roll</b>...", "..."]
}
```

- `options`: the leader's settings. The first choice is the default. The rules read one with `self.option(s, "target")`.
- `stand_in`: turn games only. Adds the "Someone away" option: the house plays the turn of someone idle or gone.
- `phases`: the words the top banner shows for each phase.
- `rules`: one list item each. A little HTML (`<b>`) is fine: it's our own file.

## 3. Writing the rules (server/games/&lt;id&gt;.py)

A kit game is a class with plain methods. The kit (`server/games/kit.py`) does the rest.

```python
from .kit import KitGame, move

class PushYourLuck(KitGame):
    id = "pushluck"

    def setup(self, room, s):              # the leader pressed Start
        s["pub"]["total"] = 0              # s["pub"]: everyone sees it
        self.start_turn(room, s, 0)        # seat 0 goes first

    @move("roll", turn=True)               # the page sends ui.send("roll")
    def roll(self, room, s, seat, data):
        n = random.randint(1, 6)
        if n == 1:
            self.next_turn(room, s)
            return None
        s["pub"]["total"] += n             # return None = done, or a message to refuse the move

    def bot(self, room, s, seat):          # what a bot does: (move, data)
        return ("bank", {}) if s["pub"]["total"] >= 20 else ("roll", {})
```

### Who sees what

This is the part games used to get wrong, so the kit makes the safe way the easy way:

| Put it in | Who gets it |
| --- | --- |
| `s["pub"]` | everyone, as `s.pub` on the page |
| `s["hidden"][seat]` | only that player, as `s.me` (watchers get nothing) |
| `s["answers"]` (via `self.answer`) | nobody. Pages only see *who* has answered, and your own answer. Copy what should be shown into `s["pub"]` when the phase ends |
| any other key (`s["deck"]`) | nobody: it stays on the server |

### Moves

`@move("name", turn=True, phase="guess")` marks a method as something a player can do.

- `turn=True`: only the player whose turn it is.
- `phase="guess"` (or a list): only in that phase.
- `watchers=True`: people without a seat can do it too (`seat` is `None`), e.g. an audience vote. That includes spectators who came in through a Watch link (`?watch=1`): `server.py` asks `watcher_move(action)` before turning them away.

Return `None` when the move worked, or a message (`"Roll at least once first."`) to refuse it; the player sees
the message. Bots go through the same checks, so a bot can never cheat.

Read what the page sent with `self.num(data, "value", 0, 100)`, `self.text(data, "answer", 80)` or
`self.pick_of(data, "card", allowed)`. They return `None` for anything odd, so a broken page can't crash the game.

### Turns

- `self.start_turn(room, s, seat)` gives the turn to a seat. `self.next_turn(room, s)` passes it on (skipping
  seats knocked out) and adds 1 to `s["round"]` each time it goes round the table.
- `new_turn(self, room, s, seat)`: write this to reset per-turn things. The kit calls it on every new turn.
- `self.knock_out(room, s, seat, "ran out of hearts")` for elimination games.
- Give a turn a clock with `start_turn(..., seconds=30)`; when it runs out the kit calls `end_play(room, s)`.

### Phases, clocks, and "everyone at once"

```python
self.phase(s, "guess", seconds=30, everyone=True)   # everyone answers; 30 second clock

@move("guess", phase="guess")
def guess(self, room, s, seat, data):
    return self.answer(s, seat, self.num(data, "value"))

def end_guess(self, room, s):          # everyone answered, the clock ran out, or the leader pressed Skip
    for seat, value in self.answers(s).items():
        ...
    self.phase(s, "reveal", seconds=8)

def end_reveal(self, room, s):
    ...
```

- When a phase ends the kit calls `end_<phase name>`. That's how a game moves along: each `end_` sets up the next part.
- `everyone=True` ends the phase early as soon as every player who's here has answered. People who dropped out
  aren't waited for.
- In an everyone-phase each bot is asked `bot()` once, a moment after the phase starts. A bot that returns None
  doesn't answer, so give such a phase a clock.

### Scores and the end

`self.points(s, seat, 3)`, `self.top(s)` (seats with the most points), `self.ranking(s)`, and
`self.win(room, s, seats)` to end the game (one seat, or a list for a tie). The page shows the banner and confetti.

### Other helpers

`self.say(s, "text", "good")` adds a log line. `self.who(room, s, seat)` is a player's name.
`self.lines("questions.txt")` reads a text file in the game's folder (blank and `#` lines skipped), and reads it
again when it changes, so you can edit questions while the server runs. `shuffled(list)` is a shuffled copy.

## 4. Drawing the page (&lt;id&gt;.js)

```js
AceKit.start({
  game: "pushluck",
  render(s, ui) {
    const { h, pub } = ui;
    return h("div", { class: "kit-board" },
      ui.scores(),
      ui.die(pub.last && pub.last.n),
      ui.button("Roll", "roll", {}, { primary: true, off: !ui.myTurn }));
  },
});
```

`render` runs on **every** update and returns what to show. No clearing, no patching: build the whole view each
time. `h(tag, attributes, ...children)` makes elements; text is always plain text, so a player called
`<script>` is just a name.

What `ui` has:

| | |
| --- | --- |
| `ui.send(move, data)` | make a move |
| `ui.myTurn` | is it my move (my turn, or I still have to answer) |
| `ui.seat`, `ui.watching` | my seat number (null when watching) |
| `ui.pub`, `ui.me` | the public state and my hidden state |
| `ui.name(seat)` | a player's name |
| `ui.button(label, move, data, {primary, off, big, danger})` | a button that sends a move |
| `ui.choices([{label, value, sub, on, off}], move, key)` | a grid of big choice buttons |
| `ui.field(key, {move, type, placeholder, button})` | a text/number box with a Send button that **keeps what you're typing** while other people's moves redraw the page. Use a new key (`"guess-" + s.round`) for a fresh box |
| `ui.clock()` | the phase's countdown bar (ticks by itself) |
| `ui.scores({extra})` | everyone's scores, whose turn it is, who's answered, who won |
| `ui.waiting()` | "Waiting for Ana and Bot 2" |
| `ui.die(n, {rolling, dim, small})` | a die face |
| `ui.status(main, sub)`, `ui.hint(text)` | replace the top banner / the line under it |

The kit fills the top banner by itself ("Your turn", "Bo's turn", "Everyone guesses", "Game over"), using the
`phases` names from game.json. Pass `status: false` to `AceKit.start` to draw your own.

## 5. Test it

```
python tools/gamekit/gamekit.py check pushluck     # wired up everywhere? then bots play it through the real server
python tools/gamekit/gamekit.py sim pushluck       # bots play 200 whole games in a second
node server/playtest/party_monkey.js pushluck party/pushluck 60      # 3 real browsers click everything (server on 5050)
```

`sim` is the balancing tool: it prints how long games last, how often each seat wins and how close the scores are.
Options and player count: `--option target=100 --players 2 --games 3000`. It works on older games too
(`sim snakes`). The Push Your Luck template was balanced with it: going first won 34% of 4-player games, so later
seats get a small head start (now 27/24/23/27%).

The PC's auto deploy runs the same bot test (`preflight.py`) on every game before it restarts the games server,
so a kit game that crashes holds the restart instead of going live broken.

## 6. When it's ready

1. `python tools/gamekit/gamekit.py show <id>` (takes it out of `hidden.json`).
2. Give the home card in `index.html` its own art and colours (`--g1`, `--g2`, `--glow`, the `<svg>`). The title
   screen borrows the card's art.
3. Fix the line `new` added to `OVERVIEW.md` if the game grew.
4. `new` already gave party, game show and cards & boards games a Hangout Arcade cabinet (a line in
   `hangout/rooms/arcade.js`, purple by default: give it the game's colour). It shows once the game isn't hidden.
   `tools/test/games_check.py` fails if one of those games has no cabinet.
5. Optional extra other games have: a Roblox/Minecraft menu (`server/bridge_menus.py`).

## Changing the kit itself

After editing `server/games/kit.py`, `shared/kit.js`, `gamekit.py` or a template, run
`python tools/gamekit/test_gamekit.py`: it makes a game from every template in a throwaway copy of the repo, runs
check + sim on it, removes it and makes sure every shared file is back exactly as it was. Bump `KIT_VERSION` in
`gamekit.py` (and the `?v=` on existing kit games' `kit.js`/`kit.css` links) when kit.js or kit.css change.

## What the kit doesn't do (yet)

- Late-join games (sitting down mid-game, like Trivia): kit games keep seats fixed once the game starts.
- Teams: use `base.SeatedGame` directly (Agents) for team games.
- 3D: draw with three.js yourself inside `render` (see `cards-and-boards/table3d/` for how other games do it).

A kit game is still a normal `SeatedGame` underneath (`server/games/base.py`), so anything another game does can
be added by overriding the same methods.
