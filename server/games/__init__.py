"""Games the live server can host. Add a new game by writing a module like agents.py
(new_state, default_seat, handle, view) and listing it here. Seated turn-based games can
build on base.SeatedGame, which already handles the lobby, seats and admin panel."""
from .acechess import AceChess
from .acedle import Acedle
from .agents import Agents
from .bigboard import BigBoard
from .bingo import Bingo
from .board import Board
from .bomb import Bomb
from .canasta import Canasta
from .context import OutOfContext
from .court import Court
from .cardroom import CardRoom
from .casino_blackjack import Blackjack
from .casino_craps import Craps
from .casino_holdem import Holdem
from .casino_rounds import Baccarat, MoneyWheel, Roulette
from .casino_slots import Slots
from .casino_videopoker import VideoPoker
from .casefiles import CaseFiles
from .crown import Crown
from .dice import Dice
from .dub import Dub
from .cryptic import Cryptic
from .hangout import Hangout
from .hangoutbuild import HangoutBuild
from .hunted import Hunted
from .kaboom import Kaboom
from .longshot import LongShot
from .mcworld import McWorld
from .poker import Poker
from .punchline import Punchline
from .relay import Relay
from .sketch import Sketch
from .snakes import Snakes
from .spin import Spin
from .spotlight import Spotlight
from .studio import Studio
from .summit import Summit
from .tabletop import Tabletop
from .town import Town
from .townsquare import TownSquare
from .trivia import Trivia
from .landlord import Landlord
from .senseless import Senseless
from .whoami import WhoAmI
from .wingit import WingingIt
from .napkin import BackOfTheNapkin
from .readroom import ReadTheRoom
from .forgery import Forgery
from .straightface import StraightFace
from .blendin import BlendIn
from .inkbrawl import InkBrawl
from .deadair import DeadAir
from .yearbook import Yearbook
from .micdrop import MicDrop

GAMES = {g.id: g for g in (Agents(), Snakes(), Trivia(), Poker(), Canasta(), Sketch(), Board(), Tabletop(), Acedle(),
                            Punchline(), Town(), Crown(), Cryptic(), Relay(), Bomb(), WhoAmI(), Kaboom(), CaseFiles(),
                            Dice(), Bingo(), BigBoard(), Summit(), Hunted(), Spin(), LongShot(), Spotlight(), Dub(),
                            Blackjack(), Roulette(), MoneyWheel(), Baccarat(), Craps(), Holdem(), Slots(), VideoPoker(), Hangout(), HangoutBuild(),
                            Studio(), TownSquare(), AceChess(), CardRoom(), McWorld(), OutOfContext(), Landlord(), Senseless(), Court(), WingingIt(), Forgery(), BlendIn(), StraightFace(), InkBrawl(), DeadAir(), Yearbook(), MicDrop(), ReadTheRoom(), BackOfTheNapkin())}
