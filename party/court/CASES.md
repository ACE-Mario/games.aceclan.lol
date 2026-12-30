# ACE Kangaroo Court: case and card format

Everything a trial needs lives in `cases.json` (read by `server/games/court.py`; it reloads when the file changes).
Check it with `python -I party/court/tools/check_cases.py` before committing.

Tone: ACE is a friends' joke clan. Cases are silly, petty, small-stakes crimes (stolen lamingtons, a rigged
meat-tray raffle, a goat elected to council), never real people, real crimes against people, or anything grim.
Australian flavour is welcome (the person is in Adelaide). Never copy another game's cases, cards or text.
No socks anywhere (another courtroom game's whole theme).
People in cases (defendants, witnesses) are named after ACE members: Martin, Clammy, William, Declan, Christian,
Bilal, Carlin, Dante, Daniel (person, Dec 26). Spread them around, call them "he", keep titles and jobs ("Sergeant
Dante", "Martin from the chippy"). Animals, objects and relatives ("Carlin's nan") keep their own names.

```jsonc
{
  "cases": [
    {
      "id": "lamington-heist",                  // a-z0-9 and dashes, never changes once live
      "title": "The Great Lamington Heist",     // shown big on the court screen
      "charge": "Stealing 400 lamingtons from the CWA bake sale",  // "The defendant is charged with ..." reads on
      "defendant": {
        "name": "Gary Thistlewood",
        "blurb": "41, owns three leaf blowers, has never once been seen eating a vegetable.",
        "look": { "body": "#c0392b", "pants": "#2d3a4f", "skin": "#f1c27d", "hat": "cap" }   // hat: none|cap|beanie|bucket|top|crown|hardhat|chef|cowboy
      },
      "facts": [                                 // 3-4 known facts everyone sees; leave room for both sides
        "The lamingtons vanished between 10:10 and 10:20 am.",
        "Gary was seen near the tent pushing an empty wheelbarrow.",
        "Gary says he is allergic to coconut."
      ],
      "witnesses": [                             // 3-5; handed out to witness players (who improvise as them)
        { "name": "Margaret Pike", "who": "CWA treasurer, ran the bake sale", "saw": "You saw a wheelbarrow-shaped shadow behind the tent at 10:15." }
      ],
      "evidence": {                              // 2-4 case cards per side, shuffled into that side's hand
        "prosecution": [ { "title": "Coconut flakes on Gary's ute seat", "note": "Hundreds of them.", "icon": "car" } ],
        "defence":     [ { "title": "A doctor's note about the coconut allergy", "note": "Signed 'Doctor Gary'.", "icon": "file-text" } ]
      },
      "sentences": [ "Bake 400 lamingtons by hand, under supervision" ],  // 1-3 extra sentences for the judge to pick from
      "twists": [                                // optional, 0-3: BREAKING NEWS halfway through (one is picked)
        { "title": "The coconut was fake", "text": "Lab tests show the coconut on Gary's ute is desiccated cardboard." }
      ]
    }
  ],
  "evidence": [ { "title": "A receipt for 40 kg of glitter", "note": "Paid in cash.", "icon": "receipt" } ],  // generic cards, dealt to either side
  "sentences": [ "Banned from every Bunnings sausage sizzle for life" ],
  "agendas": [ "You secretly want the defendant found guilty. Never say so." ],   // a witness's secret, one each
  "objections": [ "Hearsay!", "Irrelevant!" ],
  "twists": [ { "title": "A surprise witness", "text": "Someone who saw everything has walked into court." } ],  // used by cases without their own; {defendant} fills in
  "bot": {                                    // what computer players say; {card} {note} {defendant} {charge} {witness} fill in
    "opening_prosecution": [ "..." ], "opening_defence": [ "..." ],
    "present": [ "Your Honour, I present {card}. {note}" ],
    "call": [ "I call {witness} to the stand." ],
    "testify": [ "I know what I saw." ],
    "object": [ "Objection! {reason}" ],
    "closing_prosecution": [ "..." ], "closing_defence": [ "..." ],
    "judge_sustain": [ "Sustained." ], "judge_overrule": [ "Overruled." ],
    "twist": [ "Your Honour, this changes everything!" ]   // a bot lawyer's reaction to BREAKING NEWS
  },
  "prompts": {                                // the "Stuck?" card for people (at most 140 characters each)
    "ask": [ "{witness}, where exactly were you when this happened?" ],   // questions for the witness on the stand
    "stand": [ "Remember something new, all of a sudden." ],             // tips for the witness on the stand
    "judge": [ "Ask {floor}: what does this have to do with the charge?" ], // things to try from the bench
    "spin_prosecution": [ "{card}: why would an innocent person have this?" ],  // ways to sell the card just played
    "spin_defence": [ "{card} proves {defendant} was somewhere else. Say where." ]
  }
}
```

`icon` is a picture name from `icons.js` (Lucide icons, ISC licence): run `node party/court/tools/icons.js --list`
to see them. A card's title is at most 60 characters, its note at most 90.

BREAKING NEWS (room option "twists", on by default): halfway through the evidence turns the court stops for ten
seconds and one twist is read out (the case's own, else a general one). It becomes a known fact ("NEW: ...") and
both lawyers get one more blank card. A twist title is at most 60 characters, its text at most 140. Write twists
that change the story without settling it: something both sides can spin.

"Put a player in the dock" (room option): the defendant is renamed, everywhere in the case, to someone at the table
from the jury seats. Only the defendant's full name (and a member name inside it, like "Martin" in "Uncle Martin",
when no witness shares it) is swapped, as whole words, so write the defendant's name the same way every time.

"Stuck?" prompts: whoever has to talk gets a small card of lines to try, four at a time, picked once per turn. The
lawyer on the floor sees their side's `bot` opening/closing lines in statements, `spin_<side>` once they've played
a card, and `ask` while a witness is on the stand; the witness on the stand sees `stand`; the judge sees `judge`.
{defendant} {charge} {witness} {card} {floor} (whoever has the floor) fill in. Write them as nudges, not scripts:
something a nervous player can say straight away and then run with.
