# ACE Tabletop credits

## Icons

The toolbar, top bar and mode bar icons come from **Lucide** (https://lucide.dev), version 0.460.0.
They are copied into `index.html` and `dnd.js` as inline SVG.

Lucide is under the ISC licence:

> ISC License
>
> Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT).
> All other copyright (c) for Lucide are held by Lucide Contributors 2022.
>
> Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is
> hereby granted, provided that the above copyright notice and this permission notice appear in all copies.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE
> INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
> ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE,
> DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN
> CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

## Token pictures found online

"Find one online" on a token searches Wikimedia Commons (https://commons.wikimedia.org). Each result shows its
author and licence. Pictures there are free to use under their own licences (often public domain or Creative
Commons); credit the author if the licence asks for it.

## Token icons

Tokens without a picture show an icon from **game-icons.net** (https://game-icons.net), picked from a word in the
token's name (goblin, wolf, priest...) or chosen on the token card. The icons are by Lorc, Delapouite and the other
game-icons.net contributors, under **CC BY 3.0** (https://creativecommons.org/licenses/by/3.0/). They are copied
into `icons.js` (from the @iconify-json/game-icons package) as SVG paths, coloured to fit each token.

## D&D rules library, treasure and shops (SRD 5.1)

The SRD monsters in the Tokens tab, the **Rules** book (spells, conditions, equipment, magic items) and their stat blocks
come from the System Reference Document 5.1. Only SRD 5.1 material is used: nothing from the published books.

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and
available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative
Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

The data was built by `srd/build_srd.py` from the `dnd5-srd` npm package (MIT, a JSON copy of the SRD) and the
`@opencharacter/5e-srd-5.1` npm package (CC BY 4.0, magic item text). Stat blocks are lightly reformatted for the
Tabletop (one trait or action a line); the rules text is otherwise as written in the SRD. See `srd/LICENSE.md`.

Treasure tables and shops (`server/games/srd_items.json`): item names, prices and rules text from the SRD 5.1, taken
from the 5e-bits/5e-database project (https://github.com/5e-bits/5e-database) and trimmed. The treasure tables, gem and
art lists, shop rules and shop/keeper names are ACE's own.

## Ready-made adventures

The adventures in `adventures/` (The Hollow Deep, Murder at the Gilded Goose, The Hush of Thornbury, The Masquerade at
Vell House) are original, written for ACE Tabletop. Standard creatures and the magic items in them use the rules of the
System Reference Document 5.1 by Wizards of the Coast, under CC BY 4.0 (see the SRD section above).

