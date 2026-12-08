# ACE Spotlight question bank

One file per specialist subject. The file name (without `.txt`) is the subject's id; `general.txt` is the
general knowledge round and doesn't show in the subject list.

    # name: League of Legends
    # group: Games
    # blurb: Champions, items, maps and esports
    Question? | Answer | other accepted answer | another

- The first answer after the question is the one shown to players. Add any other spelling or short form
  people might type as extra answers (a surname on its own, "da Vinci" for "Leonardo da Vinci", "UK").
- Typing doesn't need to be exact: capitals, accents, "the", "river", "mount" and the like are ignored, number
  words count as digits, and a small typo in a longer word is let through (never in numbers). The leader can
  overrule the checker during the game.
- Questions should have one clear answer that can be typed in a few words. Avoid facts that change
  (current records, "the latest", who holds a title now).
- Lines starting with `#` are comments. Don't use `|` inside a question.
- The game server reads these files when a game starts, so new questions work without a restart.
