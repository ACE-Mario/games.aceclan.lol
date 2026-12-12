package lol.aceclan.link;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.bukkit.Bukkit;
import org.bukkit.Material;
import org.bukkit.Rotation;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.BlockFace;
import org.bukkit.entity.Entity;
import org.bukkit.entity.GlowItemFrame;
import org.bukkit.entity.ItemFrame;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.MapMeta;
import org.bukkit.map.MapCanvas;
import org.bukkit.map.MapRenderer;
import org.bukkit.map.MapView;

import javax.imageio.ImageIO;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CompletableFuture;

/**
 * Real pictures on the Hangout map's walls: every sign, painting and screen the Hangout export has a picture of is a
 * grid of invisible glowing item frames, each holding a map with its 128 x 128 piece of the picture.
 *
 * Screens ("kind": "screen") are live: a game cabinet's screen shows that game's live table (who's playing or waiting),
 * and a room's other screens show who's in the room (from every world) and the room's live tables, redrawn every few
 * seconds. Pictures are kept in plugins/ACELink/art/, and which map shows what in art.json, so they come back after a
 * restart and a rebuild reuses the same maps.
 */
final class ScreenArt {
    static final String TAG = "acelink-art";
    private final AceLink plugin;
    private final File dir, index;
    private final Map<Integer, Tile> tiles = new HashMap<>();          // map id -> what it shows
    private final Deque<Integer> spare = new ArrayDeque<>();           // map ids from the last build, to use again
    private final List<Live> lives = new ArrayList<>();

    static final class Tile {
        String img, live;                 // a picture file, or a live screen's key
        int i, j, w, h;
        BufferedImage piece;              // 128 x 128, made on first draw
        long drawn = -1;
    }

    /** A live screen: a whole picture redrawn now and then, its tiles take their piece. */
    static final class Live {
        String key, room, game, feed;     // feed: "history-month" / "history-year" (HistoryBoards), slot: which one
        int w, h, slot;
        BufferedImage image;
        long version;
    }

    ScreenArt(AceLink plugin) {
        this.plugin = plugin;
        dir = new File(plugin.getDataFolder(), "art");
        index = new File(plugin.getDataFolder(), "art.json");
    }

    // ---- After a restart: give the maps their pictures back ---------------------------------------------------------
    void load() {
        try {
            JsonObject o = JsonParser.parseString(Files.readString(index.toPath(), StandardCharsets.UTF_8)).getAsJsonObject();
            for (Map.Entry<String, JsonElement> e : o.getAsJsonObject("tiles").entrySet()) {
                JsonObject t = e.getValue().getAsJsonObject();
                Tile tile = new Tile();
                tile.img = t.has("img") ? t.get("img").getAsString() : null;
                tile.live = t.has("live") ? t.get("live").getAsString() : null;
                tile.i = t.get("i").getAsInt(); tile.j = t.get("j").getAsInt(); tile.w = t.get("w").getAsInt(); tile.h = t.get("h").getAsInt();
                int id = Integer.parseInt(e.getKey());
                tiles.put(id, tile);
                MapView v = Bukkit.getMap(id);
                if (v != null) attach(v, tile);
            }
            if (o.has("lives")) for (JsonElement el : o.getAsJsonArray("lives")) {
                JsonObject l = el.getAsJsonObject();
                Live live = new Live();
                live.key = l.get("key").getAsString(); live.room = l.get("room").getAsString();
                live.game = l.has("game") ? l.get("game").getAsString() : null;
                live.feed = l.has("feed") ? l.get("feed").getAsString() : null;
                live.slot = l.has("slot") ? l.get("slot").getAsInt() : 0;
                live.w = l.get("w").getAsInt(); live.h = l.get("h").getAsInt();
                lives.add(live);
            }
        } catch (IOException | RuntimeException ignored) { }
    }

    private void save() {
        JsonObject o = new JsonObject(), ts = new JsonObject();
        for (Map.Entry<Integer, Tile> e : tiles.entrySet()) {
            Tile t = e.getValue();
            JsonObject j = new JsonObject();
            if (t.img != null) j.addProperty("img", t.img);
            if (t.live != null) j.addProperty("live", t.live);
            j.addProperty("i", t.i); j.addProperty("j", t.j); j.addProperty("w", t.w); j.addProperty("h", t.h);
            ts.add(String.valueOf(e.getKey()), j);
        }
        o.add("tiles", ts);
        JsonArray ls = new JsonArray();
        for (Live l : lives) {
            JsonObject j = new JsonObject();
            j.addProperty("key", l.key); j.addProperty("room", l.room);
            if (l.game != null) j.addProperty("game", l.game);
            if (l.feed != null) { j.addProperty("feed", l.feed); j.addProperty("slot", l.slot); }
            j.addProperty("w", l.w); j.addProperty("h", l.h);
            ls.add(j);
        }
        o.add("lives", ls);
        try { Files.writeString(index.toPath(), o.toString(), StandardCharsets.UTF_8); } catch (IOException ignored) { }
    }

    // ---- Building ----------------------------------------------------------------------------------------------------
    /** Before a rebuild: the old frames go, their maps are kept to be used again. */
    void clear(World world) {
        for (Entity e : world.getEntities()) if (e.getScoreboardTags().contains(TAG)) e.remove();
        spare.addAll(tiles.keySet());
        tiles.clear();
        lives.clear();
    }

    /** Fetch every picture the plan uses that isn't in art/ yet. Completes on any thread. */
    CompletableFuture<Void> fetch(JsonObject plan) {
        dir.mkdirs();
        Set<String> want = new HashSet<>();
        for (JsonElement el : plan.getAsJsonArray("rooms")) {
            JsonObject r = el.getAsJsonObject();
            if (!r.has("screens")) continue;
            for (JsonElement s : r.getAsJsonArray("screens")) {
                if (!s.getAsJsonObject().has("img")) continue;                 // live screens have no picture
                String img = s.getAsJsonObject().get("img").getAsString();
                if (img.matches("^[A-Za-z0-9_.-]{1,80}\\.png$") && !new File(dir, img).isFile()) want.add(img);
            }
        }
        List<CompletableFuture<?>> all = new ArrayList<>();
        for (String img : want) {
            HttpRequest req = HttpRequest.newBuilder(URI.create(plugin.url() + "/hangout/export/img/" + img))
                    .timeout(Duration.ofSeconds(30)).header("User-Agent", "ACE-Link").GET().build();
            all.add(plugin.http().sendAsync(req, HttpResponse.BodyHandlers.ofByteArray()).thenAccept(res -> {
                if (res.statusCode() == 200 && res.body().length < 3_000_000) {
                    try { Files.write(new File(dir, img).toPath(), res.body()); } catch (IOException ignored) { }
                }
            }).exceptionally(e -> null));
        }
        return CompletableFuture.allOf(all.toArray(new CompletableFuture[0]));
    }

    /** Hang one room's screens (main thread, after its blocks are down). */
    int hang(World world, HangoutMap.Room room, JsonObject r) {
        if (!r.has("screens")) return 0;
        int n = 0;
        for (JsonElement el : r.getAsJsonArray("screens")) {
            JsonObject s = el.getAsJsonObject();
            BlockFace face;
            try { face = BlockFace.valueOf(s.get("facing").getAsString()); } catch (IllegalArgumentException e) { continue; }
            int w = s.get("w").getAsInt(), h = s.get("h").getAsInt(), rx = s.get("rx").getAsInt(), rz = s.get("rz").getAsInt();
            String img = s.has("img") ? s.get("img").getAsString() : null, kind = s.has("kind") ? s.get("kind").getAsString() : "picture";
            if (img == null && !kind.equals("screen")) continue;              // a picture with no picture
            String liveKey = null;
            if (kind.equals("screen")) {
                Live l = new Live();
                l.key = room.id + ":" + lives.size();
                l.room = room.id;
                l.game = s.has("game") ? s.get("game").getAsString() : null;
                l.feed = s.has("feed") ? s.get("feed").getAsString() : null;
                l.slot = s.has("slot") ? s.get("slot").getAsInt() : s.has("page") ? s.get("page").getAsInt() : 0;   // clan boards say "page"
                l.w = w; l.h = h;
                lives.add(l);
                liveKey = l.key;
            }
            int skipped = 0;
            for (int j = 0; j < h; j++)
                for (int i = 0; i < w; i++) {
                    Block cell = world.getBlockAt(room.ox + s.get("x").getAsInt() + rx * i, room.oy + s.get("y").getAsInt() - j,
                            room.oz + s.get("z").getAsInt() + rz * i);
                    Block behind = cell.getRelative(face.getOppositeFace());
                    if (!cell.getType().isAir() && cell.getType() != Material.LIGHT) { skipped++; continue; }   // something's in the way
                    if (!behind.getType().isSolid()) behind.setType(Material.BLACK_CONCRETE, false); // frames need a wall
                    if (cell.getType() == Material.LIGHT) cell.setType(Material.AIR, false);
                    Tile t = new Tile();
                    t.img = liveKey == null ? img : null;
                    t.live = liveKey;
                    t.i = i; t.j = j; t.w = w; t.h = h;
                    MapView v = map(world);
                    attach(v, t);
                    tiles.put(v.getId(), t);
                    ItemStack item = new ItemStack(Material.FILLED_MAP);
                    if (item.getItemMeta() instanceof MapMeta mm) { mm.setMapView(v); item.setItemMeta(mm); }
                    try {
                        world.spawn(cell.getLocation(), GlowItemFrame.class, f -> {
                            f.setFacingDirection(face, true);
                            f.addScoreboardTag(TAG);
                            f.setItem(item, false);
                            f.setRotation(Rotation.NONE);
                            f.setVisible(false);
                            f.setFixed(true);
                            f.setInvulnerable(true);
                            f.setPersistent(true);
                        });
                        n++;
                    } catch (IllegalArgumentException ignored) { }       // no room for a frame here
                }
            if (skipped > 0)
                plugin.getLogger().warning("Room " + room.id + ": " + kind + " at " + s.get("x").getAsInt() + " " + s.get("y").getAsInt() + " "
                        + s.get("z").getAsInt() + " (" + w + "x" + h + ", facing " + face + ") has blocks in " + skipped + " of its "
                        + (w * h) + " cells; those parts aren't shown.");
        }
        return n;
    }

    void done() { save(); spare.clear(); }

    private MapView map(World world) {
        Integer id = spare.poll();
        MapView v = id != null ? Bukkit.getMap(id) : null;
        if (v == null) v = Bukkit.createMap(world);
        return v;
    }

    private void attach(MapView v, Tile t) {
        for (MapRenderer r : new ArrayList<>(v.getRenderers())) v.removeRenderer(r);
        v.setTrackingPosition(false);
        v.setUnlimitedTracking(false);
        v.setScale(MapView.Scale.CLOSEST);
        v.addRenderer(new MapRenderer(false) {
            @Override
            public void render(MapView view, MapCanvas canvas, Player player) {
                long version = 0;
                BufferedImage whole = null;
                if (t.live != null) {
                    Live l = live(t.live);
                    if (l == null || l.image == null) return;
                    whole = l.image;
                    version = l.version;
                }
                if (t.drawn == version && t.drawn >= 0) return;
                if (whole == null) whole = picture(t.img, t.w, t.h);
                if (whole == null) return;
                t.piece = whole.getSubimage(t.i * 128, t.j * 128, 128, 128);
                canvas.drawImage(0, 0, t.piece);
                t.drawn = version;
            }
        });
    }

    private Live live(String key) {
        for (Live l : lives) if (l.key.equals(key)) return l;
        return null;
    }

    private final Map<String, BufferedImage> scaled = new HashMap<>();

    /** The picture, stretched to the frames it covers (w x h maps of 128 px). */
    private final Map<String, Long> missing = new HashMap<>();     // pictures that weren't there: tried again once a minute

    private BufferedImage picture(String img, int w, int h) {
        String k = img + "@" + w + "x" + h;
        BufferedImage out = scaled.get(k);
        if (out != null) return out;
        Long miss = missing.get(img);
        if (miss != null && System.currentTimeMillis() - miss < 60_000) return null;
        try {
            BufferedImage src = ImageIO.read(new File(dir, img));
            if (src == null) { missing.put(img, System.currentTimeMillis()); return null; }
            missing.remove(img);
            out = new BufferedImage(w * 128, h * 128, BufferedImage.TYPE_INT_ARGB);
            Graphics2D g = out.createGraphics();
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.drawImage(src, 0, 0, w * 128, h * 128, null);
            g.dispose();
            if (scaled.size() > 400) scaled.clear();
            scaled.put(k, out);
            return out;
        } catch (IOException e) {
            missing.put(img, System.currentTimeMillis());
            return null;
        }
    }

    // ---- Live screens ------------------------------------------------------------------------------------------------
    JsonObject history;                   // /api/hangout/lookup/history, for the History Hall's screens

    void history(JsonObject h) { if (h != null && h.has("months")) history = h; }

    /** Some screen draws the clan's history (so the map asks the games server for it now and then). */
    boolean wantsHistory() {
        for (Live l : lives) if (HistoryBoards.handles(l.feed)) return true;
        return false;
    }

    JsonObject clan;                      // /api/hangout/lookup/clan, for the Trophy Room's boards
    private boolean clanFailed;

    void clan(JsonObject c) { clanFailed = c == null; clan = c; }

    /** Some screen draws the clan's records or leaderboards. */
    boolean wantsClan() {
        for (Live l : lives) if (ClanBoards.handles(l.feed)) return true;
        return false;
    }

    /** Redraw every live screen from who's where and the live tables (every few seconds). */
    void refresh(Map<String, List<String>> peopleByRoom, JsonArray tables, Map<String, String> roomNames) {
        long now = System.currentTimeMillis();
        for (Live l : lives) {
            List<String> lines = new ArrayList<>();
            String title;
            List<String> board = HistoryBoards.handles(l.feed) ? HistoryBoards.board(history, l.feed, l.slot)
                    : ClanBoards.handles(l.feed) ? ClanBoards.board(clan, clanFailed, l.feed, l.slot, now) : null;
            if (board != null) {
                title = board.get(0);
                lines.addAll(board.subList(1, board.size()));
            } else if (l.game != null) {
                JsonObject best = null;
                for (JsonElement el : tables == null ? new JsonArray() : tables) {
                    JsonObject t = el.getAsJsonObject();
                    if (l.game.equalsIgnoreCase(str(t, "room")) || l.game.equalsIgnoreCase(str(t, "game"))) { best = t; break; }
                }
                title = best != null ? first(str(best, "label"), str(best, "name"), l.game) : pretty(l.game);
                if (best == null) lines.add("Nobody's playing. Right click to start!");
                else {
                    List<String> seats = strings(best.get("seats"));
                    lines.add(best.has("inGame") && best.get("inGame").getAsBoolean() ? "PLAYING NOW" : "WAITING FOR PLAYERS");
                    if (!str(best, "status").isEmpty()) lines.add(str(best, "status"));
                    lines.add(seats.isEmpty() ? "Free seats" : String.join(", ", seats));
                    int watch = best.has("watchers") ? best.get("watchers").getAsInt() : 0;
                    if (watch > 0) lines.add(watch + " watching");
                }
            } else {
                title = roomNames.getOrDefault(l.room, l.room);
                List<String> here = peopleByRoom.getOrDefault(l.room, List.of());
                lines.add(here.isEmpty() ? "Nobody here right now" : "Here: " + String.join(", ", here));
                for (JsonElement el : tables == null ? new JsonArray() : tables) {
                    JsonObject t = el.getAsJsonObject();
                    if (!l.room.equals(str(t, "area"))) continue;
                    List<String> seats = strings(t.get("seats"));
                    lines.add(first(str(t, "label"), str(t, "name"), "Table") + ": " + (seats.isEmpty() ? "free" : String.join(", ", seats)));
                    if (lines.size() > 8) break;
                }
            }
            String sig = title + "|" + String.join("|", lines);
            if (l.image != null && sig.hashCode() == (int) (l.version >>> 32)) continue;
            l.image = draw(l.w, l.h, title, lines);
            l.version = ((long) sig.hashCode() << 32) | ((l.version + 1) & 0xffffffffL);
        }
    }

    private static BufferedImage draw(int w, int h, String title, List<String> lines) {
        return ScreenDraw.draw(w, h, title, lines);
    }

    private static String str(JsonObject o, String k) { return o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsString() : ""; }
    private static String first(String... v) { for (String s : v) if (s != null && !s.isEmpty()) return s; return ""; }
    private static String pretty(String s) { return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1).replace('-', ' '); }

    private static List<String> strings(JsonElement e) {
        List<String> out = new ArrayList<>();
        if (e != null && e.isJsonArray()) for (JsonElement x : e.getAsJsonArray()) out.add(x.isJsonPrimitive() ? x.getAsString() : x.toString());
        return out;
    }

    boolean hasLive() { return !lives.isEmpty(); }
}
