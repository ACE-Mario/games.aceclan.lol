# SRD 5.1 licence

`srd-5.1.json` (monsters, spells, conditions, equipment and magic items used by ACE Tabletop) is material from the
System Reference Document 5.1.

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and
available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative
Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

Changes made: the text was converted to JSON, stat blocks were split into one trait or action a line (with attack
bonuses and damage dice pulled out so they can be rolled), spell lists in stat blocks were put on one line, "Melf's acid arrow" is called acid arrow (its SRD name),
templated magic item names like "{base} +1" were given a
base ("Weapon +1"), and each monster got a token size, colour and 3D look for ACE Tabletop.

Sources: `dnd5-srd` (npm, MIT licence, Copyright (c) 2018 Adrian Padua, a JSON copy of the SRD) and
`@opencharacter/5e-srd-5.1` (npm, CC BY 4.0). Rebuild with `build_srd.py` (see its header).

No other Wizards of the Coast material (no Product Identity, nothing from the Player's Handbook, Monster Manual or
other books beyond what the SRD includes) is in this folder. ACE Tabletop is not affiliated with or endorsed by
Wizards of the Coast.
