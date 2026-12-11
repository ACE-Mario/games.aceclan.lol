package lol.aceclan.games;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import lol.aceclan.games.Screen.Click;
import lol.aceclan.games.Screen.Slot;

import java.util.*;
import java.util.regex.Pattern;

/**
 * Lays the games server's simple menus (server/bridge_menus.py) out in a chest.
 *
 *   top row      [info] [text] [text] [text] [clock] [text] [wallet] [log] [leave]
 *   rows 2-5/6   the menu's sections, each starting on a new row: a grey pane with the section's name, then its
 *                cards / rows / buttons (wrapping onto the next row when there are more than fit)
 *   bottom row   only when needed: chip picker, and page arrows when the sections don't fit on one page
 *
 * Pure Java + Gson so it can be checked away from a Minecraft server (see LayoutCheck).
 */
public final class Layout {
    private Layout() {}

    public static final int WIDTH = 9;
    static final int WRAP = 38;
    private static final Pattern PLAYING_CARD = Pattern.compile("^(10|[2-9AJQK])([♠♥♦♣])$");

    /** What the player has picked on their side: the page, the chip, video poker holds. */
    public static final class UiState {
        public int page = 0;
        public long chip = 0;
        public final Map<Integer, boolean[]> picks = new HashMap<>();
        public long picksFrom = -1;     // the menu version the picks were taken from
    }

    // ---- Games' icons ---------------------------------------------------------------------------------------------
    static final Map<String, String> ICON = Map.ofEntries(
            Map.entry("poker", "paper"), Map.entry("trivia", "book"), Map.entry("bigboard", "jukebox"),
            Map.entry("summit", "ladder"), Map.entry("crown", "golden_helmet"), Map.entry("bingo", "filled_map"),
            Map.entry("holdem", "emerald"), Map.entry("blackjack", "black_concrete"), Map.entry("roulette", "red_concrete"),
            Map.entry("wheel", "sunflower"), Map.entry("baccarat", "blue_concrete"), Map.entry("craps", "white_concrete"),
            Map.entry("slots", "gold_block"), Map.entry("videopoker", "observer"));

    static String icon(String game) { return ICON.getOrDefault(game == null ? "" : game, "chest"); }

    private static final String[] CHIP_ITEMS = {"white_dye", "red_dye", "lime_dye", "black_dye", "purple_dye",
            "orange_dye", "light_blue_dye", "yellow_dye"};

    // ---- A game's menu --------------------------------------------------------------------------------------------
    public static Screen game(JsonObject menu, String game, String room, UiState ui, long version) {
        Screen sc = new Screen(Screen.Kind.GAME, clip(str(menu, "title", "ACE Games"), 32), 6);
        JsonArray sections = arr(menu, "sections");

        // picks (video poker holds) start from what the server says each time the menu changes
        if (ui.picksFrom != version) {
            ui.picks.clear();
            for (int i = 0; i < sections.size(); i++) {
                JsonObject s = obj(sections.get(i));
                if (s == null || !"cards".equals(str(s, "kind", "")) || !s.has("pick")) continue;
                JsonArray cs = arr(s, "cards");
                boolean[] on = new boolean[cs.size()];
                for (int j = 0; j < cs.size(); j++) on[j] = bool(obj(cs.get(j)), "on");
                ui.picks.put(i, on);
            }
            ui.picksFrom = version;
        }

        // top row
        Slot info = new Slot(icon(game), str(menu, "title", "ACE Games")).color("gold");
        String sub = str(menu, "sub", "");
        if (!sub.isEmpty()) info.lines("yellow", sub, WRAP);
        if (room != null && room.length() == 4) info.line("gray", "Room code " + room + " (games.aceclan.lol)");
        info.line("dark_gray", "Close with Esc. /games opens it again.");
        info.glow(sub.startsWith("Your turn"));
        sc.put(0, info);

        if (menu.has("timer") && !menu.get("timer").isJsonNull()) {
            double left = menu.get("timer").getAsDouble();
            sc.timerSlot = 4;
            sc.timerEnds = System.currentTimeMillis() + (long) (left * 1000);
            sc.put(4, clock(left));
        }
        if (menu.has("wallet") && !menu.get("wallet").isJsonNull()) {
            sc.put(6, new Slot("gold_ingot", "Your wallet: " + money(menu.get("wallet").getAsLong())).color("gold")
                    .line("gray", "Casino play money. Same wallet as on the website."));
        }
        JsonArray log = arr(menu, "log");
        if (log.size() > 0) {
            Slot book = new Slot("book", "What's happened").color("aqua");
            for (JsonElement e : log) {
                JsonObject l = obj(e);
                if (l != null) book.lines(toneColour(str(l, "tone", "")), str(l, "t", ""), WRAP);
            }
            sc.put(7, book);
        }
        sc.put(8, new Slot("barrier", "Leave the room").color("red")
                .line("gray", "Back to the list of games.").onClick(Click.of(Click.Type.LEAVE)));

        // the first few lines of text go in the top row, the rest flow with the other sections
        int[] topFree = {1, 2, 3, 5};
        int topUsed = 0;
        // each section is a block of lines; text that didn't fit up top shares lines of its own
        List<List<List<Slot>>> blocks = new ArrayList<>();
        List<Boolean> textBlock = new ArrayList<>();
        List<Slot> textLine = null;
        String prevKind = "";
        boolean prevLabeled = false;
        for (int si = 0; si < sections.size(); si++) {
            JsonObject s = obj(sections.get(si));
            if (s == null) continue;
            String kind = str(s, "kind", "");
            if (kind.equals("text")) {
                Slot t = textSlot(s);
                if (topUsed < topFree.length) {
                    sc.put(topFree[topUsed++], t);
                    continue;
                }
                if (textLine == null || textLine.size() >= WIDTH) {
                    textLine = new ArrayList<>();
                    blocks.add(new ArrayList<>(List.of(textLine)));
                    textBlock.add(true);
                }
                textLine.add(t);
                prevKind = "text";
                continue;
            }
            textLine = null;
            List<Slot> items = new ArrayList<>();
            String label = str(s, "label", "");
            switch (kind) {
                case "cards" -> {
                    JsonArray cs = arr(s, "cards");
                    boolean[] on = ui.picks.get(si);
                    for (int j = 0; j < cs.size(); j++) {
                        JsonObject c = obj(cs.get(j));
                        if (c == null) continue;
                        Slot cs2 = cardSlot(c, on != null && j < on.length ? on[j] : bool(c, "on"));
                        if (on != null) {
                            cs2.onClick(Click.toggle(si, j));
                            cs2.line("gray", on[j] ? "Held. Click to let it go." : "Click to hold.");
                        } else if (c.has("act") && c.get("act").isJsonObject()) {
                            cs2.onClick(Click.act(c.getAsJsonObject("act")));
                        }
                        items.add(cs2);
                    }
                    if (cs.isEmpty() && !label.isEmpty()) label = label + " (none yet)";
                }
                case "rows" -> {
                    for (JsonElement e : arr(s, "rows")) {
                        JsonObject r = obj(e);
                        if (r != null) items.add(rowSlot(r));
                    }
                }
                case "buttons" -> {
                    for (JsonElement e : arr(s, "buttons")) {
                        JsonObject b = obj(e);
                        if (b != null) items.add(buttonSlot(b, menu, ui));
                    }
                }
                default -> { continue; }
            }
            if (items.isEmpty() && label.isEmpty()) continue;
            List<List<Slot>> block = new ArrayList<>();
            List<Slot> line = new ArrayList<>();
            if (!label.isEmpty()) line.add(new Slot("gray_stained_glass_pane", label).color("gray"));
            // an unnamed section right after a named one of the same kind carries on under it (a Bingo card's rows)
            else if (kind.equals(prevKind) && prevLabeled) line.add(null);
            for (Slot it : items) {
                if (line.size() >= WIDTH) {
                    block.add(line);
                    line = new ArrayList<>();
                    if (!label.isEmpty() || (kind.equals(prevKind) && prevLabeled)) line.add(null);
                }
                line.add(it);
            }
            block.add(line);
            blocks.add(block);
            textBlock.add(false);
            if (!label.isEmpty()) prevLabeled = true;
            else if (!kind.equals(prevKind)) prevLabeled = false;
            prevKind = kind;
        }

        JsonObject chips = obj(menu.get("chips"));
        boolean bottom = chips != null;
        int room4 = bottom ? 4 : 5;
        // too many lines: tuck short one-line sections in beside the line before them, a gap between
        int total = 0;
        for (var b : blocks) total += b.size();
        for (int i = 1; i < blocks.size() && total > room4; i++) {
            var b = blocks.get(i);
            var prev = blocks.get(i - 1);
            if (b.size() != 1 || textBlock.get(i) || textBlock.get(i - 1)) continue;
            List<Slot> last = prev.get(prev.size() - 1);
            List<Slot> mine = new ArrayList<>(b.get(0));
            while (!mine.isEmpty() && mine.get(0) == null) mine.remove(0);
            if (last.size() + 1 + mine.size() > WIDTH) continue;
            last.add(null);
            last.addAll(mine);
            blocks.remove(i);
            textBlock.remove(i);
            i--;
            total--;
        }
        List<List<Slot>> lines = new ArrayList<>();
        for (var b : blocks) lines.addAll(b);
        if (lines.size() > room4) {
            bottom = true;
            room4 = 4;
        }
        sc.pages = Math.max(1, (lines.size() + room4 - 1) / room4);
        ui.page = Math.max(0, Math.min(ui.page, sc.pages - 1));
        sc.page = ui.page;
        for (int r = 0; r < room4; r++) {
            int li = ui.page * room4 + r;
            if (li >= lines.size()) break;
            List<Slot> line = lines.get(li);
            for (int c = 0; c < line.size() && c < WIDTH; c++) sc.put((r + 1) * WIDTH + c, line.get(c));
        }
        if (bottom) {
            int base = 45;
            if (chips != null) {
                JsonArray vals = arr(chips, "values");
                long pick = ui.chip;
                boolean found = false;
                for (JsonElement v : vals) if (v.getAsLong() == pick) found = true;
                if (!found && !vals.isEmpty()) ui.chip = pick = vals.get(0).getAsLong();
                String key = str(chips, "key", "amount");
                for (int i = 0; i < vals.size() && i < 7; i++) {
                    long v = vals.get(i).getAsLong();
                    Slot ch = new Slot(CHIP_ITEMS[i % CHIP_ITEMS.length], (key.equals("denom") ? "Coin size " : "Chip ") + money(v))
                            .color(v == pick ? "green" : "white").glow(v == pick)
                            .line("gray", v == pick ? "Picked. Buttons marked with a chip use it." : "Click to use this chip.")
                            .onClick(Click.chip(v));
                    sc.put(base + 1 + i, ch);
                }
            }
            if (sc.pages > 1) {
                if (ui.page > 0) sc.put(base, new Slot("arrow", "Page " + ui.page + " of " + sc.pages).color("yellow")
                        .line("gray", "Back a page").onClick(Click.page(-1)));
                if (ui.page < sc.pages - 1) sc.put(base + 8, new Slot("arrow", "Page " + (ui.page + 2) + " of " + sc.pages)
                        .color("yellow").line("gray", "More of this menu").onClick(Click.page(1)));
            }
        }
        return sc;
    }

    static Slot clock(double left) {
        int secs = (int) Math.ceil(Math.max(0, left));
        return new Slot("clock", secs > 0 ? secs + "s left" : "Time's up").color(secs <= 5 ? "red" : "yellow").count(Math.max(1, secs));
    }

    static Slot textSlot(JsonObject s) {
        String tone = str(s, "tone", "");
        String t = str(s, "text", "");
        String mat = switch (tone) {
            case "go" -> "lime_dye";
            case "bad" -> "red_dye";
            case "win" -> "gold_nugget";
            case "dim" -> "gray_dye";
            default -> "oak_sign";
        };
        List<String> w = wrap(t, WRAP);
        Slot slot = new Slot(mat, w.isEmpty() ? " " : w.get(0)).color(toneColour(tone));
        for (int i = 1; i < w.size(); i++) slot.line(toneColour(tone), w.get(i));
        return slot;
    }

    static Slot cardSlot(JsonObject c, boolean on) {
        String t = str(c, "t", "?");
        String colour = str(c, "c", "black");
        var m = PLAYING_CARD.matcher(t);
        Slot slot;
        if (m.matches() && !colour.equals("back")) {
            String r = m.group(1);
            int rank = switch (r) { case "A" -> 1; case "J" -> 11; case "Q" -> 12; case "K" -> 13; default -> Integer.parseInt(r); };
            slot = new Slot("paper", t).color(colour.equals("red") ? "red" : "white").count(rank);
        } else {
            String mat = switch (colour) {
                case "red" -> "red_concrete";
                case "back" -> "purple_stained_glass";
                case "gold" -> "gold_block";
                case "blue" -> "light_blue_concrete";
                case "green" -> "lime_concrete";
                case "purple" -> "purple_concrete";
                case "grey", "gray" -> "light_gray_concrete";
                default -> "black_concrete";
            };
            List<String> w = wrap(t, WRAP);
            slot = new Slot(mat, w.isEmpty() ? "?" : w.get(0)).color(switch (colour) {
                case "red" -> "red"; case "gold" -> "gold"; case "blue" -> "aqua"; case "green" -> "green";
                case "purple" -> "light_purple"; case "grey", "gray", "back" -> "gray"; default -> "white";
            });
            for (int i = 1; i < w.size(); i++) slot.line("white", w.get(i));
        }
        if (on) slot.glow(true).line("green", "✔");
        return slot;
    }

    static Slot rowSlot(JsonObject r) {
        boolean hl = bool(r, "hl"), dim = bool(r, "dim");
        String t = str(r, "t", ""), right = str(r, "r", "").trim();
        Slot slot = new Slot(dim ? "gray_dye" : hl ? "glow_item_frame" : "name_tag", t)
                .color(dim ? "gray" : hl ? "green" : "white").glow(hl);
        if (!right.isEmpty()) slot.lines(dim ? "dark_gray" : "yellow", right, WRAP);
        return slot;
    }

    static Slot buttonSlot(JsonObject b, JsonObject menu, UiState ui) {
        boolean off = bool(b, "off");
        String tone = str(b, "tone", "");
        String mat = off ? "gray_stained_glass_pane" : switch (tone) {
            case "go" -> "lime_concrete";
            case "bad" -> "red_concrete";
            case "win" -> "gold_block";
            default -> "light_blue_concrete";
        };
        Slot slot = new Slot(mat, str(b, "label", "?"))
                .color(off ? "dark_gray" : switch (tone) { case "go" -> "green"; case "bad" -> "red"; case "win" -> "gold"; default -> "aqua"; });
        if (off) slot.line("dark_gray", "Not right now.");
        if (bool(b, "chip")) {
            JsonObject chips = obj(menu.get("chips"));
            String key = chips == null ? "amount" : str(chips, "key", "amount");
            slot.line("gold", (key.equals("denom") ? "Coin size " : "Uses your chip: ") + money(ui.chip));
        }
        JsonObject ask = obj(b.get("ask"));
        if (ask != null) slot.line("gray", "Click to pick: " + str(ask, "label", "a value"));
        return slot.onClick(Click.button(b));
    }

    // ---- The list of games (not in a room) ------------------------------------------------------------------------
    public static Screen lobby(JsonObject lobby, UiState ui, boolean waiting) {
        Screen sc = new Screen(Screen.Kind.LOBBY, "ACE Games", 6);
        sc.put(0, new Slot("nether_star", "ACE Games").color("gold")
                .line("yellow", "Play with the clan, in the same rooms")
                .line("yellow", "as games.aceclan.lol, the Hangout and Roblox.")
                .line("dark_gray", waiting ? "Talking to the games server..." : "Left click: play. Right click a room: watch."));
        sc.put(4, new Slot("oak_sign", "Join with a code").color("aqua")
                .line("gray", "Got a 4-letter room code from a friend?").line("gray", "Click, then type it in chat.")
                .onClick(Click.of(Click.Type.JOIN_CODE)));
        sc.put(8, new Slot("barrier", "Close").color("red").onClick(Click.of(Click.Type.CLOSE)));
        if (lobby == null) {
            sc.put(22, new Slot("clock", waiting ? "Loading..." : "The games server isn't answering").color(waiting ? "yellow" : "red")
                    .line("gray", waiting ? "One moment." : "The clan PC may be off. Try again later."));
            return sc;
        }
        List<List<Slot>> lines = new ArrayList<>();
        // games you can start
        List<Slot> start = new ArrayList<>();
        for (JsonElement e : arr(lobby, "games")) {
            JsonObject g = obj(e);
            if (g == null) continue;
            Slot s = new Slot(icon(str(g, "game", "")), "New " + str(g, "name", "game")).color("green")
                    .lines("gray", str(g, "blurb", ""), WRAP).line("yellow", "Click to open a new room.");
            start.add(s.onClick(Click.create(g)));
        }
        addSection(lines, "Start a game", start);
        // rooms people are in
        List<Slot> open = new ArrayList<>();
        for (JsonElement e : arr(lobby, "rooms")) {
            JsonObject r = obj(e);
            if (r == null) continue;
            String code = str(r, "room", "");
            Slot s = new Slot(icon(str(r, "game", "")), str(r, "name", "Game") + " · " + code).color("aqua")
                    .lines("white", String.join(", ", strings(arr(r, "people"))), WRAP)
                    .line(bool(r, "inGame") ? "gold" : "green", bool(r, "inGame") ? "Playing now" : "In the lobby")
                    .line("yellow", "Left click: join.  Right click: watch.");
            s.onClick(Click.join(code, false)).onRight(Click.join(code, true));
            open.add(s);
        }
        addSection(lines, "Rooms open now", open);
        // casino tables
        List<Slot> tables = new ArrayList<>();
        for (JsonElement e : arr(lobby, "tables")) {
            JsonObject t = obj(e);
            if (t == null) continue;
            List<String> people = strings(arr(t, "people"));
            Slot s = new Slot(icon(str(t, "game", "")), str(t, "label", "Table")).color("gold")
                    .line("gray", people.isEmpty() ? "Nobody here yet." : "Here: " + String.join(", ", people))
                    .line("yellow", "Click to walk up to the table.");
            if (!people.isEmpty()) s.count(Math.min(64, people.size()));
            tables.add(s.onClick(Click.join(str(t, "room", ""), false)));
        }
        addSection(lines, "ACE Casino (play money)", tables);
        // Bingo cards
        List<Slot> cards = new ArrayList<>();
        for (JsonElement e : arr(lobby, "cards")) {
            JsonObject c = obj(e);
            if (c == null) continue;
            int online = c.has("online") ? c.get("online").getAsInt() : 0;
            Slot s = new Slot("filled_map", str(c, "name", "Card")).color("light_purple")
                    .line("gray", online > 0 ? online + " here now" : "Nobody on it right now")
                    .line("gray", bool(c, "locked") ? "Predictions locked: stamping only." : "Still taking predictions.")
                    .line("yellow", "Click to open the card.");
            cards.add(s.onClick(Click.join(str(c, "room", ""), false)));
        }
        addSection(lines, "Bingo cards", cards);

        int per = 5;
        if (lines.size() > per) per = 4;
        sc.pages = Math.max(1, (lines.size() + per - 1) / per);
        ui.page = Math.max(0, Math.min(ui.page, sc.pages - 1));
        sc.page = ui.page;
        for (int r = 0; r < per; r++) {
            int li = ui.page * per + r;
            if (li >= lines.size()) break;
            List<Slot> line = lines.get(li);
            for (int c = 0; c < line.size(); c++) sc.put((r + 1) * WIDTH + c, line.get(c));
        }
        if (sc.pages > 1) {
            if (ui.page > 0) sc.put(45, new Slot("arrow", "Back a page").color("yellow").onClick(Click.page(-1)));
            if (ui.page < sc.pages - 1) sc.put(53, new Slot("arrow", "More").color("yellow").onClick(Click.page(1)));
        }
        return sc;
    }

    private static void addSection(List<List<Slot>> lines, String label, List<Slot> items) {
        if (items.isEmpty()) return;
        List<Slot> line = new ArrayList<>();
        line.add(new Slot("gray_stained_glass_pane", label).color("gray"));
        for (Slot s : items) {
            if (line.size() >= WIDTH) {
                lines.add(line);
                line = new ArrayList<>();
            }
            line.add(s);
        }
        lines.add(line);
    }

    // ---- Pickers for a button's "ask" -----------------------------------------------------------------------------
    /** A chest to pick a number or one of a few choices. Text is always typed in chat (no screen). */
    public static Screen ask(JsonObject ask) {
        String kind = str(ask, "kind", "number");
        String label = str(ask, "label", "Pick one");
        List<Slot> items = new ArrayList<>();
        String def = ask.has("def") && !ask.get("def").isJsonNull() ? ask.get("def").getAsString() : "";
        if (kind.equals("choice")) {
            for (JsonElement e : arr(ask, "choices")) {
                if (!e.isJsonArray() || e.getAsJsonArray().size() < 2) continue;
                String v = e.getAsJsonArray().get(0).getAsString(), lab = e.getAsJsonArray().get(1).getAsString();
                items.add(new Slot(v.equals(def) ? "lime_concrete" : "light_blue_concrete", lab)
                        .color(v.equals(def) ? "green" : "aqua").glow(v.equals(def))
                        .line("gray", v.equals(def) ? "Picked now" : "Click to pick").onClick(Click.value(v)));
            }
        } else {
            Long lo = ask.has("min") && !ask.get("min").isJsonNull() ? ask.get("min").getAsLong() : null;
            Long hi = ask.has("max") && !ask.get("max").isJsonNull() ? ask.get("max").getAsLong() : null;
            Long d = def.isEmpty() ? null : parseLong(def);
            if (lo != null && hi != null && hi - lo < 45) {
                for (long v = lo; v <= hi; v++) items.add(numberSlot(v, d != null && d == v, true));
            } else {
                TreeSet<Long> picks = new TreeSet<>();
                if (lo != null) picks.add(lo);
                if (d != null) picks.add(d);
                if (lo != null && hi != null) {
                    for (double f : new double[]{0.1, 0.25, 0.5, 0.75}) picks.add(niceRound(lo + (long) ((hi - lo) * f)));
                    if (lo > 0) {
                        if (lo * 2 <= hi) picks.add(lo * 2);
                        if (lo * 3 <= hi) picks.add(lo * 3);
                    }
                }
                if (hi != null) picks.add(hi);
                picks.removeIf(v -> (lo != null && v < lo) || (hi != null && v > hi));
                for (long v : picks) {
                    Slot s = numberSlot(v, d != null && d == v, false);
                    if (hi != null && v == hi && lo != null && hi > lo) s.line("gold", "The most you can");
                    if (lo != null && v == lo && hi != null && hi > lo) s.line("gray", "The least you can");
                    items.add(s);
                }
            }
        }
        int rows = Math.min(6, 2 + (items.size() + 8) / 9);
        Screen sc = new Screen(Screen.Kind.ASK, clip(label, 32), rows);
        for (int i = 0; i < items.size() && i < (rows - 1) * 9; i++) sc.put(i, items.get(i));
        int last = (rows - 1) * 9;
        sc.put(last, new Slot("arrow", "Back").color("yellow").line("gray", "Don't pick anything").onClick(Click.of(Click.Type.ASK_BACK)));
        if (!kind.equals("choice")) {
            Slot type = new Slot("oak_sign", "Type a number in chat").color("aqua").onClick(Click.of(Click.Type.ASK_TYPE));
            if (ask.has("min") || ask.has("max"))
                type.line("gray", "From " + (ask.has("min") ? ask.get("min").getAsString() : "?") + " to "
                        + (ask.has("max") ? ask.get("max").getAsString() : "?"));
            sc.put(last + 4, type);
        }
        return sc;
    }

    private static Slot numberSlot(long v, boolean isDefault, boolean small) {
        Slot s = new Slot(isDefault ? "lime_concrete" : small ? "white_concrete" : "light_blue_concrete", String.format("%,d", v))
                .color(isDefault ? "green" : "white").glow(isDefault).onClick(Click.value(Long.toString(v)));
        if (small && v > 0) s.count((int) Math.min(64, v));
        return s;
    }

    static long niceRound(long v) {
        if (v < 20) return v;
        long step = v < 200 ? 5 : v < 2000 ? 50 : v < 20000 ? 500 : 5000;
        return Math.round((double) v / step) * step;
    }

    // ---- Helpers --------------------------------------------------------------------------------------------------
    static String toneColour(String tone) {
        return switch (tone) {
            case "go" -> "green";
            case "bad" -> "red";
            case "win" -> "gold";
            case "dim" -> "gray";
            default -> "white";
        };
    }

    public static String money(long n) {
        return (n < 0 ? "-$" : "$") + String.format("%,d", Math.abs(n));
    }

    static String clip(String s, int n) { return s.length() <= n ? s : s.substring(0, n - 1) + "…"; }

    public static List<String> wrap(String text, int width) {
        List<String> out = new ArrayList<>();
        if (text == null) return out;
        for (String para : text.split("\n")) {
            StringBuilder line = new StringBuilder();
            for (String word : para.split(" ")) {
                if (word.isEmpty()) continue;
                if (line.length() > 0 && line.length() + 1 + word.length() > width) {
                    out.add(line.toString());
                    line.setLength(0);
                }
                if (line.length() > 0) line.append(' ');
                line.append(word);
            }
            if (line.length() > 0) out.add(line.toString());
        }
        return out;
    }

    static Long parseLong(String s) {
        try { return Long.parseLong(s.trim()); } catch (Exception e) {
            try { return (long) Double.parseDouble(s.trim()); } catch (Exception e2) { return null; }
        }
    }

    static JsonObject obj(JsonElement e) { return e != null && e.isJsonObject() ? e.getAsJsonObject() : null; }

    static JsonArray arr(JsonObject o, String k) {
        return o != null && o.has(k) && o.get(k).isJsonArray() ? o.getAsJsonArray(k) : new JsonArray();
    }

    static String str(JsonObject o, String k, String def) {
        if (o == null || !o.has(k) || o.get(k).isJsonNull()) return def;
        JsonElement e = o.get(k);
        return e.isJsonPrimitive() ? e.getAsString() : def;
    }

    static boolean bool(JsonObject o, String k) {
        if (o == null || !o.has(k) || o.get(k).isJsonNull()) return false;
        JsonElement e = o.get(k);
        return e.isJsonPrimitive() && (e.getAsJsonPrimitive().isBoolean() ? e.getAsBoolean() : !e.getAsString().isEmpty());
    }

    static List<String> strings(JsonArray a) {
        List<String> out = new ArrayList<>();
        for (JsonElement e : a) if (e.isJsonPrimitive()) out.add(e.getAsString());
        return out;
    }
}
