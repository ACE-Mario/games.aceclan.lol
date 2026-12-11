package lol.aceclan.games;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import io.papermc.paper.event.player.AsyncChatEvent;
import lol.aceclan.games.Screen.Click;
import net.kyori.adventure.key.Key;
import net.kyori.adventure.sound.Sound;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.event.ClickEvent;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.serializer.plain.PlainTextComponentSerializer;
import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.command.TabCompleter;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.inventory.ClickType;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryCloseEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.plugin.java.JavaPlugin;

import java.io.File;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * ACE Games: the clan's games in chest menus. /games opens a list of games, casino tables and open rooms; picking one
 * seats the player in the same room as people on games.aceclan.lol (server/bridge.py on the games server).
 *
 * Once a second (sooner after a click) it polls the games server with everyone who has the menu open or is in a room,
 * plus the moves they made; it gets back a simple menu per player (server/bridge_menus.py) that Layout draws in a chest.
 * The plugin knows nothing about any one game, so every game with a menu on the games server works here.
 */
public final class AceGames extends JavaPlugin implements Listener, TabCompleter {
    private final Map<UUID, Session> sessions = new java.util.concurrent.ConcurrentHashMap<>();
    private final List<JsonObject> ops = new ArrayList<>();
    private final Bridge bridge = new Bridge();
    private final AtomicBoolean busy = new AtomicBoolean(false);
    private JsonObject lobby;
    private long lastPoll = 0, lastOk = 0;
    private boolean urgent = false;
    private String lastError = "";
    private int failures = 0;

    // ---- Start and stop ------------------------------------------------------------------------------------------
    @Override
    public void onEnable() {
        saveDefaultConfig();
        getServer().getPluginManager().registerEvents(this, this);
        var cmd = Objects.requireNonNull(getCommand("games"));
        cmd.setExecutor(this);
        cmd.setTabCompleter(this);
        Bukkit.getScheduler().runTaskTimer(this, this::pollTick, 20L, 2L);
        Bukkit.getScheduler().runTaskTimer(this, this::clockTick, 20L, 10L);
        if (key().isEmpty()) getLogger().warning("No link key yet: an op can set it with /games key <key> (or install ACE Link with its key).");
    }

    @Override
    public void onDisable() {
        for (Session s : sessions.values()) {
            Player p = Bukkit.getPlayer(s.uuid);
            if (p != null && s.open) p.closeInventory();
        }
        sessions.clear();
    }

    private String url() {
        String u = getConfig().getString("url", "");
        if (u == null || u.isBlank()) u = linkConfig().getString("url", "https://play.aceclan.lol");
        return u == null || u.isBlank() ? "https://play.aceclan.lol" : u.trim();
    }

    private String key() {
        String k = getConfig().getString("key", "");
        if (k == null || k.isBlank()) k = linkConfig().getString("key", "");
        return k == null ? "" : k.trim();
    }

    private YamlConfiguration linkConfig() {
        File f = new File(getDataFolder().getParentFile(), "ACELink" + File.separator + "config.yml");
        return f.isFile() ? YamlConfiguration.loadConfiguration(f) : new YamlConfiguration();
    }

    // ---- Talking to the games server -----------------------------------------------------------------------------
    private void pollTick() {
        if (sessions.isEmpty() && ops.isEmpty()) return;
        long now = System.currentTimeMillis();
        long every = Math.max(10, getConfig().getInt("poll-ticks", 20)) * 50L;
        if (failures > 0) every = Math.min(15000, every * (1L << Math.min(4, failures)));
        if (!(urgent || now - lastPoll >= every) || busy.get()) return;
        String key = key();
        if (key.isEmpty()) {
            lastError = "No link key (an op types /games key <key>).";
            return;
        }
        urgent = false;
        lastPoll = now;
        JsonObject body = new JsonObject();
        body.addProperty("source", "mc");
        body.addProperty("server", Bukkit.getServer().getName() + "-" + getServer().getPort());
        JsonArray players = new JsonArray();
        JsonObject have = new JsonObject();
        boolean wantLobby = false;
        for (Session s : sessions.values()) {
            JsonObject p = new JsonObject();
            p.addProperty("id", s.ext);
            p.addProperty("name", s.name);
            players.add(p);
            if (s.v >= 0) have.addProperty(s.ext, s.v);
            if (!s.inRoom()) wantLobby = true;
        }
        body.add("players", players);
        body.add("have", have);
        JsonArray sent = new JsonArray();
        List<JsonObject> mine = new ArrayList<>(ops);
        ops.clear();
        for (JsonObject o : mine) sent.add(o);
        body.add("ops", sent);
        if (wantLobby) body.addProperty("lobby", true);
        String url = url();
        busy.set(true);
        Bukkit.getScheduler().runTaskAsynchronously(this, () -> {
            JsonObject res = null;
            String err = null;
            try {
                res = bridge.poll(url, key, body);
            } catch (Exception e) {
                err = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
            }
            JsonObject r = res;
            String e2 = err;
            Bukkit.getScheduler().runTask(this, () -> {
                busy.set(false);
                if (r != null) answered(r, mine);
                else failed(e2, mine);
            });
        });
    }

    private void failed(String err, List<JsonObject> lost) {
        failures++;
        lastError = err == null ? "No answer." : err;
        if (failures == 1 || failures % 10 == 0) getLogger().warning("Games server: " + lastError);
        for (JsonObject o : lost) {
            Session s = byExt(Layout.str(o, "p", ""));
            if (s != null) tell(s, "Couldn't reach the games server. Try that again in a moment.", NamedTextColor.RED);
        }
        if (failures == 2) {
            lobby = null;
            for (Session s : sessions.values()) if (s.open && !s.inRoom() && s.ask == null) render(s);
        }
    }

    private void answered(JsonObject res, List<JsonObject> sentOps) {
        failures = 0;
        lastOk = System.currentTimeMillis();
        lastError = "";
        if (res.has("error")) {
            lastError = Layout.str(res, "error", "");
            getLogger().warning("Games server: " + lastError);
        }
        JsonArray results = Layout.arr(res, "results");
        for (int i = 0; i < results.size() && i < sentOps.size(); i++) {
            JsonObject r = Layout.obj(results.get(i));
            Session s = byExt(Layout.str(sentOps.get(i), "p", ""));
            if (r != null && s != null && r.has("error")) {
                tell(s, Layout.str(r, "error", "That didn't work."), NamedTextColor.RED);
                Player p = Bukkit.getPlayer(s.uuid);
                if (p != null) p.playSound(Sound.sound(Key.key("minecraft:block.note_block.bass"), Sound.Source.MASTER, 0.8f, 0.7f));
            }
        }
        boolean lobbyChanged = false;
        if (res.has("lobby") && res.get("lobby").isJsonObject()) {
            JsonObject l = res.getAsJsonObject("lobby");
            lobbyChanged = lobby == null || !lobby.equals(l);
            lobby = l;
        }
        JsonObject states = Layout.obj(res.get("states"));
        Set<Session> changed = new HashSet<>();
        if (states != null) {
            for (Map.Entry<String, JsonElement> e : states.entrySet()) {
                Session s = byExt(e.getKey());
                JsonObject st = Layout.obj(e.getValue());
                if (s == null || st == null) continue;
                boolean wasIn = s.inRoom();
                s.v = st.has("v") ? st.get("v").getAsLong() : 0;
                s.room = Layout.str(st, "room", null);
                s.game = Layout.str(st, "game", null);
                s.menu = Layout.obj(st.get("menu"));
                if (s.menu == null) s.room = null;
                if (wasIn != s.inRoom()) s.ui.page = 0;
                changed.add(s);
                nudge(s);
            }
        }
        for (Session s : sessions.values()) {
            if (!s.open || s.ask != null) continue;            // a picker is up: leave it be until they pick
            if (changed.contains(s) || (lobbyChanged && !s.inRoom())) render(s);
        }
        // someone who closed the list and isn't in a room is done
        sessions.values().removeIf(s -> !s.open && !s.inRoom() && s.typing == Session.Typing.NONE && !s.switching
                && hasNoPendingOps(s));
    }

    private boolean hasNoPendingOps(Session s) {
        for (JsonObject o : ops) if (s.ext.equals(Layout.str(o, "p", ""))) return false;
        return true;
    }

    private Session byExt(String ext) {
        for (Session s : sessions.values()) if (s.ext.equals(ext)) return s;
        return null;
    }

    private void op(Session s, String kind, JsonObject extra) {
        JsonObject o = extra == null ? new JsonObject() : extra;
        if (!kind.equals("action")) s.v = -1;          // a new room starts its versions again: always take the next menu
        o.addProperty("p", s.ext);
        o.addProperty("op", kind);
        ops.add(o);
        urgent = true;
    }

    private void act(Session s, JsonObject move) {
        JsonObject o = new JsonObject();
        o.add("data", move);
        op(s, "action", o);
        Player p = Bukkit.getPlayer(s.uuid);
        if (p != null) p.playSound(Sound.sound(Key.key("minecraft:ui.button.click"), Sound.Source.MASTER, 0.4f, 1.2f));
    }

    /** The menu changed while it's closed: say so in the action bar, and ping them when it's their turn. */
    private void nudge(Session s) {
        String sub = s.menu == null ? "" : Layout.str(s.menu, "sub", "");
        boolean turn = sub.startsWith("Your turn") && !s.lastSub.startsWith("Your turn");
        s.lastSub = sub;
        if (s.open || !s.inRoom() || !getConfig().getBoolean("nudges", true)) return;
        Player p = Bukkit.getPlayer(s.uuid);
        if (p == null) return;
        if (!sub.isEmpty()) p.sendActionBar(Component.text(Layout.str(s.menu, "title", "") + ": " + sub, NamedTextColor.GOLD));
        if (turn) {
            p.playSound(Sound.sound(Key.key("minecraft:block.note_block.pling"), Sound.Source.MASTER, 0.8f, 1.4f));
            p.sendMessage(Component.text("It's your turn in " + Layout.str(s.menu, "title", "your game") + ". ", NamedTextColor.GOLD)
                    .append(Component.text("[Open]", NamedTextColor.GREEN).clickEvent(ClickEvent.runCommand("/games"))));
        }
    }

    // ---- Drawing -------------------------------------------------------------------------------------------------
    private void render(Session s) {
        Screen sc = s.inRoom() && s.menu != null
                ? Layout.game(s.menu, s.game, s.room, s.ui, s.v)
                : Layout.lobby(lobby, s.ui, failures < 2);
        show(s, sc);
    }

    private void show(Session s, Screen sc) {
        Player p = Bukkit.getPlayer(s.uuid);
        if (p == null) return;
        Inventory top = p.getOpenInventory().getTopInventory();
        boolean same = top.getHolder() instanceof MenuHolder h && h.owner.equals(s.uuid) && s.screen != null
                && top.getSize() == sc.rows * 9 && s.screen.title.equals(sc.title) && s.screen.kind == sc.kind;
        Inventory inv = top;
        if (!same) {
            MenuHolder holder = new MenuHolder(s.uuid);
            inv = Bukkit.createInventory(holder, sc.rows * 9, Items.text(sc.title, "dark_gray"));
            holder.inventory = inv;
        }
        for (int i = 0; i < sc.slots.length; i++) inv.setItem(i, Items.of(sc.slots[i]));
        s.screen = sc;
        if (!same) {
            s.switching = true;
            try {
                p.openInventory(inv);
            } finally {
                s.switching = false;
            }
        }
        s.open = true;
    }

    private void clockTick() {
        long now = System.currentTimeMillis();
        for (Session s : sessions.values()) {
            if (!s.open || s.screen == null || s.screen.timerSlot < 0) continue;
            Player p = Bukkit.getPlayer(s.uuid);
            if (p == null) continue;
            Inventory top = p.getOpenInventory().getTopInventory();
            if (!(top.getHolder() instanceof MenuHolder)) continue;
            top.setItem(s.screen.timerSlot, Items.of(Layout.clock((s.screen.timerEnds - now) / 1000.0)));
        }
    }

    private void tell(Session s, String msg, NamedTextColor colour) {
        Player p = Bukkit.getPlayer(s.uuid);
        if (p == null) return;
        p.sendMessage(Component.text("[ACE Games] ", NamedTextColor.GOLD).append(Component.text(msg, colour)));
    }

    // ---- Clicks --------------------------------------------------------------------------------------------------
    @EventHandler(priority = EventPriority.HIGHEST)
    public void onClick(InventoryClickEvent e) {
        if (!(e.getInventory().getHolder() instanceof MenuHolder h)) return;
        e.setCancelled(true);
        if (!(e.getWhoClicked() instanceof Player p) || !h.owner.equals(p.getUniqueId())) return;
        Session s = sessions.get(p.getUniqueId());
        int slot = e.getRawSlot();
        if (s == null || s.screen == null || slot < 0 || slot >= s.screen.slots.length) return;
        Screen.Slot item = s.screen.slots[slot];
        if (item == null) return;
        Click c = (e.getClick() == ClickType.RIGHT || e.getClick() == ClickType.SHIFT_RIGHT) && item.rightClick != null
                ? item.rightClick : item.click;
        if (c != null) click(p, s, c);
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onDrag(InventoryDragEvent e) {
        if (e.getInventory().getHolder() instanceof MenuHolder) e.setCancelled(true);
    }

    @EventHandler
    public void onClose(InventoryCloseEvent e) {
        if (!(e.getInventory().getHolder() instanceof MenuHolder h)) return;
        Session s = sessions.get(h.owner);
        if (s == null || s.switching || e.getReason() == InventoryCloseEvent.Reason.OPEN_NEW) return;
        s.open = false;
        if (s.typing != Session.Typing.NONE) return;
        s.ask = null;
        s.askAct = null;
        if (s.inRoom()) {
            if (!s.told) {
                s.told = true;
                tell(s, "You're still in the room. /games opens it again, /games leave leaves it.", NamedTextColor.GRAY);
            }
        } else {
            sessions.remove(s.uuid);                // stop listing them: the games server forgets them
        }
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent e) {
        sessions.remove(e.getPlayer().getUniqueId());
    }

    private void click(Player p, Session s, Click c) {
        switch (c.type) {
            case BUTTON -> {
                String[] why = new String[1];
                JsonObject move = Moves.build(c.data, s.menu == null ? new JsonObject() : s.menu, s.ui, why);
                if (move == null) {
                    tell(s, why[0], NamedTextColor.RED);
                    return;
                }
                JsonObject ask = Layout.obj(c.data.get("ask"));
                if (ask == null) {
                    act(s, move);
                    return;
                }
                s.ask = ask;
                s.askAct = move;
                if ("text".equals(Layout.str(ask, "kind", ""))) startTyping(p, s, Session.Typing.ASK, Layout.str(ask, "label", "it"));
                else show(s, Layout.ask(ask));
            }
            case ACT -> act(s, c.data.deepCopy());
            case TOGGLE -> {
                boolean[] on = s.ui.picks.get(c.section);
                if (on != null && c.index < on.length) on[c.index] = !on[c.index];
                render(s);
            }
            case CHIP -> {
                s.ui.chip = Long.parseLong(c.value);
                render(s);
            }
            case PAGE -> {
                s.ui.page += Integer.parseInt(c.value);
                render(s);
            }
            case LEAVE -> {
                op(s, "leave", null);
                s.room = null;
                s.menu = null;
                s.ui.page = 0;
                render(s);
            }
            case CLOSE -> p.closeInventory();
            case CREATE -> {
                JsonObject ask = Layout.obj(c.data.get("ask"));
                if (ask != null) {
                    s.createEntry = c.data;
                    startTyping(p, s, Session.Typing.CREATE, Layout.str(ask, "label", "a name"));
                } else {
                    JsonObject o = new JsonObject();
                    o.addProperty("game", Layout.str(c.data, "game", ""));
                    o.add("options", new JsonObject());
                    op(s, "create", o);
                }
            }
            case JOIN -> join(s, c.room, c.spectate);
            case JOIN_CODE -> startTyping(p, s, Session.Typing.CODE, "the 4-letter room code");
            case ASK_VALUE -> picked(s, c.value);
            case ASK_TYPE -> startTyping(p, s, Session.Typing.ASK, Layout.str(s.ask, "label", "a number"));
            case ASK_BACK -> {
                s.ask = null;
                s.askAct = null;
                render(s);
            }
            default -> { }
        }
    }

    private void join(Session s, String room, boolean spectate) {
        JsonObject o = new JsonObject();
        o.addProperty("room", room);
        o.addProperty("spectate", spectate);
        op(s, "join", o);
    }

    private void picked(Session s, String value) {
        if (s.ask == null || s.askAct == null) return;
        String err = Moves.apply(s.askAct, s.ask, value);
        if (err != null) {
            tell(s, err, NamedTextColor.RED);
            return;
        }
        JsonObject move = s.askAct;
        s.ask = null;
        s.askAct = null;
        act(s, move);
        if (Bukkit.getPlayer(s.uuid) != null) render(s);
    }

    // ---- Typing in chat ------------------------------------------------------------------------------------------
    private void startTyping(Player p, Session s, Session.Typing what, String label) {
        s.typing = what;
        s.switching = true;
        try {
            p.closeInventory();
        } finally {
            s.switching = false;
        }
        s.open = false;
        p.sendMessage(Component.text("[ACE Games] ", NamedTextColor.GOLD)
                .append(Component.text("Type " + label + " in chat. ", NamedTextColor.YELLOW))
                .append(Component.text("(cancel to go back)", NamedTextColor.GRAY)));
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void onChat(AsyncChatEvent e) {
        UUID id = e.getPlayer().getUniqueId();
        String text = PlainTextComponentSerializer.plainText().serialize(e.message());
        // the session map belongs to the main thread: hop over and decide there
        Session peek = sessions.get(id);               // a racy read, only to know whether to hide the message
        if (peek == null || peek.typing == Session.Typing.NONE) return;
        e.setCancelled(true);
        Bukkit.getScheduler().runTask(this, () -> typed(id, text));
    }

    private void typed(UUID id, String text) {
        Session s = sessions.get(id);
        Player p = Bukkit.getPlayer(id);
        if (s == null || p == null || s.typing == Session.Typing.NONE) return;
        Session.Typing what = s.typing;
        text = text.trim();
        if (text.equalsIgnoreCase("cancel")) {
            s.typing = Session.Typing.NONE;
            s.ask = null;
            s.askAct = null;
            render(s);
            return;
        }
        switch (what) {
            case ASK -> {
                String err = Moves.apply(s.askAct, s.ask, text);
                if (err != null) {
                    tell(s, err + " Try again, or type cancel.", NamedTextColor.RED);
                    return;
                }
                s.typing = Session.Typing.NONE;
                JsonObject move = s.askAct;
                s.ask = null;
                s.askAct = null;
                act(s, move);
            }
            case CODE -> {
                s.typing = Session.Typing.NONE;
                join(s, text, false);
            }
            case CREATE -> {
                s.typing = Session.Typing.NONE;
                JsonObject entry = s.createEntry;
                JsonObject ask = Layout.obj(entry.get("ask"));
                JsonObject options = new JsonObject();
                options.addProperty(ask == null ? "name" : Layout.str(ask, "key", "name"), text);
                JsonObject o = new JsonObject();
                o.addProperty("game", Layout.str(entry, "game", ""));
                o.add("options", options);
                op(s, "create", o);
            }
            default -> { }
        }
        render(s);
    }

    // ---- /games --------------------------------------------------------------------------------------------------
    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        String sub = args.length > 0 ? args[0].toLowerCase(Locale.ROOT) : "";
        if (sub.equals("key") || sub.equals("url")) {
            if (!sender.hasPermission("acegames.admin")) {
                sender.sendMessage(Component.text("Only ops can change that.", NamedTextColor.RED));
                return true;
            }
            if (args.length < 2) {
                sender.sendMessage(Component.text("/games " + sub + " <" + sub + ">", NamedTextColor.YELLOW));
                return true;
            }
            getConfig().set(sub, args[1].trim());
            saveConfig();
            failures = 0;
            sender.sendMessage(Component.text("Saved the " + (sub.equals("key") ? "link key" : "games server address") + ".", NamedTextColor.GREEN));
            return true;
        }
        if (sub.equals("status")) {
            long ago = lastOk == 0 ? -1 : (System.currentTimeMillis() - lastOk) / 1000;
            sender.sendMessage(Component.text("ACE Games: " + url() + ", key " + (key().isEmpty() ? "NOT set" : "set")
                    + ", " + sessions.size() + " playing, last answer " + (ago < 0 ? "never" : ago + "s ago")
                    + (lastError.isEmpty() ? "" : ". Problem: " + lastError), NamedTextColor.GOLD));
            return true;
        }
        if (!(sender instanceof Player p)) {
            sender.sendMessage(Component.text("Only players can open the games menu. Try /games status.", NamedTextColor.RED));
            return true;
        }
        Session s = sessions.computeIfAbsent(p.getUniqueId(), u -> new Session(u, p.getName()));
        s.name = p.getName();
        if (sub.equals("leave")) {
            if (s.inRoom()) op(s, "leave", null);
            s.room = null;
            s.menu = null;
            if (s.open) p.closeInventory();
            sessions.remove(p.getUniqueId());
            p.sendMessage(Component.text("You left the game.", NamedTextColor.GRAY));
            return true;
        }
        s.typing = Session.Typing.NONE;
        s.ask = null;
        s.askAct = null;
        if (sub.equals("join") && args.length > 1) join(s, args[1], false);
        urgent = true;
        render(s);
        return true;
    }

    @Override
    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {
        if (args.length != 1) return List.of();
        List<String> out = new ArrayList<>(List.of("join", "leave", "status"));
        if (sender.hasPermission("acegames.admin")) out.addAll(List.of("key", "url"));
        out.removeIf(x -> !x.startsWith(args[0].toLowerCase(Locale.ROOT)));
        return out;
    }
}
