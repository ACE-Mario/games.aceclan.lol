# ACE Games (Minecraft plugin)

Chest-menu versions of the clan's games for the clan Minecraft server (Paper 26.2). Players type `/games` and get a
chest with:

- **Start a game**: Ace Poker Night, Clan Trivia, ACE Big Board, ACE Summit, ACE Crown Quest, ACE Bingo
- **Rooms open now**: rooms people are in (left click joins, right click watches)
- **ACE Casino**: every casino table (Hold'em, Blackjack, Roulette, Money Wheel, Baccarat, Craps, Slots, Video Poker)
- **Bingo cards**: the saved Bingo cards
- **Join with a code**: type a 4-letter room code in chat

Minecraft players sit in the **same rooms** as people on games.aceclan.lol, the Hangout and Roblox. The casino uses a
wallet per Minecraft account (player id `mc<uuid>`), with the same $100 an hour as everyone else.

## Game stations

An op can turn any block into a station for one game or casino table: look at it and type
`/games station poker` (a game id) or `/games station <table code>` (tab completes both). Right clicking it then sits
you at that table, or joins a room of that game that hasn't started (or opens a new one), and the chest opens. Two
lines float over every station: its name and who's there right now ("Waiting: Bob, Al", "Here: ..."). Ops sneak-click to
use the block itself. `/games station remove` (looking at it) or breaking the block removes a station;
`/games station list` lists them. They're kept in `plugins/ACEGames/config.yml` under `stations`.

## How it works

The plugin knows nothing about any one game. About once a second (straight away after a click) it calls the games
server's `POST /api/bridge/poll` (server/bridge.py) with everyone who has the menu open or is in a room, plus their
moves. It gets back a simple menu per player (server/bridge_menus.py: title, status line, timer, wallet, chips and
sections of text / cards / rows / buttons) and draws it:

```
top row      [game + status] [text] [text] [text] [clock] [text] [wallet] [what's happened] [leave]
rows 2-6     the sections, each on a new row: a grey pane with its name, then its cards / rows / buttons
bottom row   when needed: the chip picker, page arrows
```

- Buttons that need a number (raise to, buy in, a roulette number) open a picker chest with sensible amounts, or let
  you type one in chat (`1500`, `1.5k`). Choices (game options) open a picker; text (a Bingo prediction) is typed in chat.
- Playing cards are paper with the rank as the stack size (A = 1, J = 11, Q = 12, K = 13), red or white names.
- Closing the chest keeps you in the room: the action bar shows what's happening and you get a ping and a clickable
  `[Open]` in chat when it's your turn. `/games` opens it again, `/games leave` leaves the room.
- A game that gets a menu in bridge_menus.py works here (and in Roblox) with no plugin change.

Files: `Layout.java` (menu -> chest, no Bukkit, so it can be checked away from a server), `Moves.java` (button + chip +
held cards + picked value -> the move), `AceGames.java` (polling, clicks, chat, `/games`), `Items.java` (slots -> items).

## Commands

| Command | Who | What |
| --- | --- | --- |
| `/games` (or `/acegames`) | everyone | open the menu |
| `/games join ABCD` | everyone | join a room by its code |
| `/games leave` | everyone | leave the room you're in |
| `/games status` | everyone | games server address, key set or not, last answer |
| `/games key <key>` | ops | the link key (only if ACE Link isn't installed: its key is used otherwise) |
| `/games url <url>` | ops | the games server address (default https://play.aceclan.lol) |
| `/games station <game or table>` | ops | the block you look at opens that game / table (`remove`, `list`) |

The key is the same one as ACE Link's: `G:\AceClan\games.aceclan.lol\server\saved\mclink\key.txt`.

## Build

The cloud can't reach repo.papermc.io, so build on the clan PC:

```
cd minecraft\ace-games
gradlew.bat build
```

The jar is `build\libs\ACEGames-<version>.jar (1.1.0)`. Upload it to the Apex server's `plugins\` folder and restart the
Minecraft server. Needs the games server running the bridge (server/bridge.py).
