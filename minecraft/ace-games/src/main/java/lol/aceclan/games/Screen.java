package lol.aceclan.games;

import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;

/**
 * One chest screen, worked out without touching Bukkit (so it can be checked outside a Minecraft server):
 * what item sits in each slot and what clicking it does. Items.java turns it into real ItemStacks.
 */
public final class Screen {
    public enum Kind { LOBBY, GAME, ASK }

    public final Kind kind;
    public final String title;
    public final int rows;
    public final Slot[] slots;
    public int timerSlot = -1;          // the clock item, counted down every second
    public long timerEnds = 0;          // System.currentTimeMillis() when the clock runs out
    public int page = 0, pages = 1;

    public Screen(Kind kind, String title, int rows) {
        this.kind = kind;
        this.title = title;
        this.rows = rows;
        this.slots = new Slot[rows * 9];
    }

    public void put(int index, Slot slot) {
        if (index >= 0 && index < slots.length) slots[index] = slot;
    }

    /** What an item looks like and does. Colours are Adventure colour names (white, gray, gold, green, red ...). */
    public static final class Slot {
        public String material;
        public String name;
        public String nameColor = "white";
        public final List<String[]> lore = new ArrayList<>();   // {colour, text}
        public int count = 1;
        public boolean glow = false;
        public Click click;             // left click (null: does nothing)
        public Click rightClick;        // right click (null: same as left)

        public Slot(String material, String name) {
            this.material = material;
            this.name = name;
        }

        public Slot color(String c) { nameColor = c; return this; }
        public Slot line(String colour, String text) { lore.add(new String[]{colour, text}); return this; }
        public Slot lines(String colour, String text, int width) {
            for (String l : Layout.wrap(text, width)) lore.add(new String[]{colour, l});
            return this;
        }
        public Slot count(int n) { count = Math.max(1, Math.min(64, n)); return this; }
        public Slot glow(boolean g) { glow = g; return this; }
        public Slot onClick(Click c) { click = c; return this; }
        public Slot onRight(Click c) { rightClick = c; return this; }
    }

    /** What a click does. The plugin carries these out (send a move, open a picker, turn a page ...). */
    public static final class Click {
        public enum Type {
            BUTTON,      // a menu button: data = the button (act, ask, chip, pick, off)
            ACT,         // send data as the move straight away
            TOGGLE,      // flip a card in a "pick" section (video poker holds): section, index
            CHIP,        // pick a chip: value
            PAGE,        // turn the page: value = +1 / -1
            LEAVE,       // leave the room (back to the list)
            CLOSE,       // close the menu
            CREATE,      // start a new room: data = lobby game entry
            JOIN,        // join a room: room, spectate
            JOIN_CODE,   // type a room code in chat
            ASK_VALUE,   // a value picked on a picker screen: value (string)
            ASK_TYPE,    // type the value in chat instead
            ASK_BACK,    // leave the picker without picking
            NONE
        }

        public final Type type;
        public JsonObject data;
        public String room;
        public boolean spectate;
        public String value;
        public int section = -1, index = -1;

        public Click(Type type) { this.type = type; }

        public static Click of(Type type) { return new Click(type); }
        public static Click button(JsonObject b) { Click c = new Click(Type.BUTTON); c.data = b; return c; }
        public static Click act(JsonObject a) { Click c = new Click(Type.ACT); c.data = a; return c; }
        public static Click join(String room, boolean spectate) {
            Click c = new Click(Type.JOIN); c.room = room; c.spectate = spectate; return c;
        }
        public static Click value(String v) { Click c = new Click(Type.ASK_VALUE); c.value = v; return c; }
        public static Click page(int d) { Click c = new Click(Type.PAGE); c.value = Integer.toString(d); return c; }
        public static Click chip(long v) { Click c = new Click(Type.CHIP); c.value = Long.toString(v); return c; }
        public static Click toggle(int section, int index) {
            Click c = new Click(Type.TOGGLE); c.section = section; c.index = index; return c;
        }
        public static Click create(JsonObject entry) { Click c = new Click(Type.CREATE); c.data = entry; return c; }
    }
}
