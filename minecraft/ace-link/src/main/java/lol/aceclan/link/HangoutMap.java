package lol.aceclan.link;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.format.TextColor;
import org.bukkit.Bukkit;
import org.bukkit.Color;
import org.bukkit.GameRule;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.WorldCreator;
import org.bukkit.block.Block;
import org.bukkit.block.data.BlockData;
import org.bukkit.entity.Display;
import org.bukkit.entity.Entity;
import org.bukkit.entity.LivingEntity;
import org.bukkit.entity.Mannequin;
import org.bukkit.entity.Player;
import org.bukkit.entity.Pose;
import org.bukkit.entity.TextDisplay;
import org.bukkit.generator.ChunkGenerator;
import org.bukkit.util.Transformation;
import org.joml.Quaternionf;
import org.joml.Vector3f;

import java.io.File;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.*;

/**
 * The ACE Hangout as a Minecraft map, in its own world ("ace_hangout"): every Hangout room built out of blocks in a row,
 * from the games server's GET /api/mcmap/plan (server/mcmap.py, made from the shared Hangout export the Roblox
 * experience uses too).
 *
 * - Doors work: walk up to one and you're moved to the room it leads to, where the Hangout would put you.
 * - Hangout and Roblox people walk round their room here as mannequins, and play their emotes.
 * - Minecraft players here show up in the same Hangout room on the website (and in Roblox), and /emote plays one.
 * - Game cabinets and casino tables become ACE Games stations (plugins/ACELink/map-stations.yml, read by ACE Games).
 * - /hangout takes you there, /hangout leave brings you back.
 */
final class HangoutMap {
    static final String TAG = "acelink-map";
    private static final String[] EMOTES = {"wave", "dance", "cheer", "laugh", "gg", "sit", "jump", "point"};

    private final AceLink plugin;
    private JsonObject plan;                       // what the games server sent (kept in hangout-map.json)
    private final List<Room> rooms = new ArrayList<>();
    private World world;
    private int baseY;
    private double scale = 2;

    // building
    private BukkitBuild build;
    final ScreenArt art;
    private JsonArray lastPeople, lastTables;

    // people
    private final Map<String, Npc> npcs = new HashMap<>();
    private final Map<UUID, Long> doorCool = new HashMap<>();
    private final Map<UUID, Location> cameFrom = new HashMap<>();
    private final Map<UUID, String[]> emote = new HashMap<>();      // player -> [emote, count]
    private int emoteN = 0;

    static final class Room {
        String id, name;
        int ox, oy, oz, sx, sy, sz;
        double m0x, m0y, m0z;
        double kx = 2, ky = 2, kz = 2;              // blocks per Hangout metre (hand-built rooms are stretched to fit)
        double spawnX, spawnY, spawnZ;
        float spawnYaw;
        final List<Door> doors = new ArrayList<>();
        boolean has(double x, double z) { return x >= ox && x < ox + sx && z >= oz && z < oz + sz; }
    }

    static final class Door {
        String to, id, label;
        double x, y, z, w;
        float yaw;                                 // Minecraft degrees
        double[] arrive;                           // x, y, z, yaw (room blocks)
    }

    static final class Npc {
        LivingEntity entity;
        String name, src, area;
        double tx, ty, tz;
        float tyaw;
        long seen, en = -1;
        int danceTicks, hopTicks;
    }

    HangoutMap(AceLink plugin) {
        this.plugin = plugin;
        this.art = new ScreenArt(plugin);
    }

    private File planFile() { return new File(plugin.getDataFolder(), "hangout-map.json"); }

    // ---- Start: the world and the last plan --------------------------------------------------------------------------
    void load() {
        if (!plugin.getConfig().getBoolean("map.enabled", false)) return;
        try {
            JsonObject p = JsonParser.parseString(Files.readString(planFile().toPath(), StandardCharsets.UTF_8)).getAsJsonObject();
            openWorld();
            use(p);
            art.load();
        } catch (IOException | RuntimeException e) {
            plugin.getLogger().info("No Hangout map built yet (/acelink map build).");
        }
    }

    void stop() {
        if (build != null) build.cancelled = true;
        for (Npc n : npcs.values()) if (n.entity != null) n.entity.remove();
        npcs.clear();
    }

    boolean ready() { return world != null && !rooms.isEmpty() && build == null; }

    private void openWorld() {
        String name = plugin.getConfig().getString("map.world", "ace_hangout");
        baseY = plugin.getConfig().getInt("map.y", 64);
        world = Bukkit.getWorld(name);
        if (world == null) {
            world = new WorldCreator(name).generator(new Void()).generateStructures(false).createWorld();
        }
        if (world == null) throw new IllegalStateException("couldn't make the world " + name);
        world.setTime(6000);
        world.setStorm(false);
        for (String[] rule : new String[][]{{"doDaylightCycle", "advance_time"}, {"doWeatherCycle", "advance_weather"},
                {"doMobSpawning", "spawn_mobs"}, {"doFireTick", "fire_spread"}, {"mobGriefing", "mob_griefing"}}) {
            for (String n : rule) setRule(n, false);
        }
        world.setSpawnLocation(0, baseY + 1, 0);
    }

    /**
     * A rebuild starts from an empty world: everyone in it goes to the main world's spawn, the map world is unloaded
     * without saving, its folder deleted and the world made again. Old blocks, labels and frames from earlier builds are
     * gone everywhere, not only in the chunks that happen to be loaded. (Map ids live in the main world, so ScreenArt
     * still reuses them.)
     */
    private void freshWorld() {
        String name = plugin.getConfig().getString("map.world", "ace_hangout");
        World old = Bukkit.getWorld(name);
        if (old != null) {
            World main = Bukkit.getWorlds().get(0);
            if (old.equals(main)) { plugin.getLogger().warning("map.world is the main world; not deleting it, building over it."); openWorld(); return; }
            for (Player pl : new ArrayList<>(old.getPlayers())) {
                pl.teleport(main.getSpawnLocation());
                pl.sendMessage(Component.text("The Hangout map is being rebuilt: you're back at spawn. /hangout when it's done.", NamedTextColor.YELLOW));
            }
            File folder = old.getWorldFolder();
            world = null;
            if (!Bukkit.unloadWorld(old, false)) {
                plugin.getLogger().warning("Couldn't unload " + name + " for a clean rebuild; building over the old one.");
                openWorld();
                return;
            }
            try (var walk = Files.walk(folder.toPath())) {
                walk.sorted(Comparator.reverseOrder()).forEach(f -> { try { Files.deleteIfExists(f); } catch (IOException ignored) { } });
            } catch (IOException ignored) { }
            if (folder.exists()) plugin.getLogger().warning("Couldn't delete all of " + folder + "; some old blocks may be left.");
        }
        openWorld();
    }

    @SuppressWarnings({"unchecked", "deprecation"})
    private void setRule(String name, boolean value) {
        try {
            GameRule<?> r = GameRule.getByName(name);
            if (r != null && r.getType() == Boolean.class) world.setGameRule((GameRule<Boolean>) r, value);
        } catch (Throwable ignored) { }
    }

    /** An empty world: nothing but what the map builds. */
    static final class Void extends ChunkGenerator {
        @Override public boolean shouldGenerateNoise() { return false; }
        @Override public boolean shouldGenerateSurface() { return false; }
        @Override public boolean shouldGenerateCaves() { return false; }
        @Override public boolean shouldGenerateDecorations() { return false; }
        @Override public boolean shouldGenerateMobs() { return false; }
        @Override public boolean shouldGenerateStructures() { return false; }
    }

    private void use(JsonObject p) {
        plan = p;
        rooms.clear();
        scale = p.has("scale") ? p.get("scale").getAsDouble() : 2;
        for (JsonElement el : p.getAsJsonArray("rooms")) {
            JsonObject r = el.getAsJsonObject();
            Room room = new Room();
            room.id = r.get("id").getAsString();
            room.name = r.get("name").getAsString();
            JsonArray o = r.getAsJsonArray("origin"), s = r.getAsJsonArray("size"), m0 = r.getAsJsonArray("m0"), sp = r.getAsJsonArray("spawn");
            room.ox = o.get(0).getAsInt(); room.oy = baseY + o.get(1).getAsInt(); room.oz = o.get(2).getAsInt();
            room.sx = s.get(0).getAsInt(); room.sy = s.get(1).getAsInt(); room.sz = s.get(2).getAsInt();
            room.m0x = m0.get(0).getAsDouble(); room.m0y = m0.get(1).getAsDouble(); room.m0z = m0.get(2).getAsDouble();
            JsonArray k = r.has("k") ? r.getAsJsonArray("k") : null;
            if (k != null) { room.kx = k.get(0).getAsDouble(); room.ky = k.get(1).getAsDouble(); room.kz = k.get(2).getAsDouble(); }
            else room.kx = room.ky = room.kz = scale;
            room.spawnX = room.ox + sp.get(0).getAsDouble(); room.spawnY = room.oy + sp.get(1).getAsDouble();
            room.spawnZ = room.oz + sp.get(2).getAsDouble(); room.spawnYaw = sp.get(3).getAsFloat();
            for (JsonElement de : r.getAsJsonArray("doors")) {
                JsonObject d = de.getAsJsonObject();
                if (d.has("open") && !d.get("open").getAsBoolean()) continue;
                Door door = new Door();
                door.to = str(d, "to"); door.id = str(d, "id"); door.label = str(d, "label");
                door.x = room.ox + d.get("x").getAsDouble(); door.y = room.oy + d.get("y").getAsDouble(); door.z = room.oz + d.get("z").getAsDouble();
                door.w = d.get("w").getAsDouble(); door.yaw = d.get("yaw").getAsFloat();
                if (d.has("arrive") && d.get("arrive").isJsonArray()) {
                    JsonArray a = d.getAsJsonArray("arrive");
                    door.arrive = new double[]{room.ox + a.get(0).getAsDouble(), room.oy + a.get(1).getAsDouble(), room.oz + a.get(2).getAsDouble(), a.get(3).getAsDouble()};
                }
                room.doors.add(door);
            }
            rooms.add(room);
        }
    }

    private static String str(JsonObject o, String k) { return o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsString() : ""; }

    Room room(String id) {
        for (Room r : rooms) if (r.id.equals(id)) return r;
        return null;
    }

    Room roomAt(Location l) {
        if (world == null || l.getWorld() != world) return null;
        for (Room r : rooms) if (r.has(l.getX(), l.getZ())) return r;
        return null;
    }

    // ---- Building ----------------------------------------------------------------------------------------------------
    void build(org.bukkit.command.CommandSender who) {
        if (build != null) { who.sendMessage(Component.text("The Hangout map is already being built.", NamedTextColor.YELLOW)); return; }
        String url = plugin.url(), key = plugin.key();
        if (key.isBlank()) { who.sendMessage(Component.text("Set the key first: /acelink key <key>", NamedTextColor.RED)); return; }
        who.sendMessage(Component.text("Asking the games server for the Hangout's rooms...", NamedTextColor.GOLD));
        HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/api/mcmap/plan")).timeout(Duration.ofSeconds(60))
                .header("X-ACE-Key", key).header("User-Agent", "ACE-Link").GET().build();
        plugin.http().sendAsync(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8)).whenComplete((res, err) ->
                plugin.onMain(() -> {
                    if (err != null || res == null) { who.sendMessage(Component.text("The games server didn't answer.", NamedTextColor.RED)); return; }
                    JsonObject p;
                    try { p = JsonParser.parseString(res.body()).getAsJsonObject(); }
                    catch (RuntimeException e) { who.sendMessage(Component.text("The games server sent something odd (HTTP " + res.statusCode() + ").", NamedTextColor.RED)); return; }
                    if (p.has("error")) { who.sendMessage(Component.text(p.get("error").getAsString(), NamedTextColor.RED)); return; }
                    try {
                        Files.writeString(planFile().toPath(), res.body(), StandardCharsets.UTF_8);
                    } catch (IOException e) { plugin.getLogger().warning("Couldn't save hangout-map.json: " + e.getMessage()); }
                    plugin.getConfig().set("map.enabled", true);
                    plugin.saveConfig();
                    stop();
                    freshWorld();
                    use(p);
                    art.clear(world);
                    BukkitBuild b = new BukkitBuild(p, who);
                    build = b;
                    // the pictures for the walls first (from the games server), then the blocks
                    CompletableFuture<?> pics;
                    try { pics = art.fetch(p); }
                    catch (RuntimeException e) {                                // a bad plan must never leave the build stuck
                        plugin.getLogger().warning("Couldn't read the Hangout pictures, building without them: " + e);
                        pics = CompletableFuture.completedFuture(null);
                    }
                    pics.whenComplete((v, e) -> plugin.onMain(() -> {
                        if (b.cancelled) return;
                        b.task = Bukkit.getScheduler().runTaskTimer(plugin, b, 1L, 1L);
                    }));
                }));
    }

    /** Puts the rooms' blocks down a slice at a time (so the server doesn't freeze), then signs, lights, stations. */
    final class BukkitBuild implements Runnable {
        final org.bukkit.command.CommandSender who;
        final List<JsonObject> todo = new ArrayList<>();
        org.bukkit.scheduler.BukkitTask task;
        boolean cancelled;
        int ri = 0, cell = 0, total = 0, placed = 0;
        int[] cells;
        BlockData[] pal;
        long lastNote = 0;

        BukkitBuild(JsonObject p, org.bukkit.command.CommandSender who) {
            this.who = who;
            for (JsonElement el : p.getAsJsonArray("rooms")) {
                JsonObject r = el.getAsJsonObject();
                todo.add(r);
                JsonArray s = r.getAsJsonArray("size");
                total += s.get(0).getAsInt() * s.get(1).getAsInt() * s.get(2).getAsInt();
            }
            // old signs
            for (Entity e : world.getEntities()) if (e.getScoreboardTags().contains(TAG)) e.remove();
        }

        @Override
        public void run() {
            if (cancelled) { task.cancel(); return; }
            int budget = plugin.getConfig().getInt("map.blocks-per-tick", 40000);
            long t0 = System.nanoTime();
            while (budget > 0 && ri < todo.size() && System.nanoTime() - t0 < 25_000_000L) {
                JsonObject r = todo.get(ri);
                Room room = rooms.get(ri);
                if (cells == null) {
                    cells = decode(r.get("rle").getAsString(), room.sx * room.sy * room.sz);
                    JsonArray pa = r.getAsJsonArray("palette");
                    pal = new BlockData[pa.size()];
                    for (int i = 0; i < pal.length; i++) {
                        try { pal[i] = Bukkit.createBlockData(pa.get(i).getAsString()); }
                        catch (IllegalArgumentException e) {
                            pal[i] = Material.WHITE_CONCRETE.createBlockData();
                            plugin.getLogger().warning("Unknown block in room " + room.id + ": " + pa.get(i).getAsString() + " (used white concrete)");
                        }
                    }
                    cell = 0;
                }
                int n = Math.min(budget, cells.length - cell);
                for (int k = 0; k < n; k++, cell++) {
                    if ((k & 1023) == 1023 && System.nanoTime() - t0 > 25_000_000L) { n = k; break; }   // keep the tick short
                    int x = cell % room.sx, z = (cell / room.sx) % room.sz, y = cell / (room.sx * room.sz);
                    Block b = world.getBlockAt(room.ox + x, room.oy + y, room.oz + z);
                    BlockData want = pal[cells[cell]];
                    if (!b.getBlockData().equals(want)) b.setBlockData(want, false);
                }
                budget -= n;
                placed += n;
                if (cell >= cells.length) {
                    finishRoom(r, room);
                    cells = null;
                    ri++;
                }
            }
            if (System.currentTimeMillis() - lastNote > 5000 && ri < todo.size()) {
                lastNote = System.currentTimeMillis();
                who.sendMessage(Component.text("Building the Hangout map: " + (placed * 100L / Math.max(1, total)) + "% ("
                        + rooms.get(ri).name + ")", NamedTextColor.GRAY));
            }
            if (ri >= todo.size()) {
                task.cancel();
                build = null;
                art.done();
                writeStations();
                who.sendMessage(Component.text("The Hangout map is built: " + rooms.size() + " rooms in the world " + world.getName()
                        + ". /hangout takes you there.", NamedTextColor.GREEN));
                plugin.getLogger().info("Built the Hangout map (" + rooms.size() + " rooms).");
            }
        }
    }

    private static int[] decode(String b64, int total) {
        byte[] raw = Base64.getDecoder().decode(b64);
        int[] out = new int[total];
        int p = 0, i = 0;
        while (p < raw.length && i < total) {
            int v = 0, s = 0, b;
            do { b = raw[p++] & 255; v |= (b & 127) << s; s += 7; } while ((b & 128) != 0);
            int k = 0; s = 0;
            do { b = raw[p++] & 255; k |= (b & 127) << s; s += 7; } while ((b & 128) != 0);
            int end = Math.min(total, i + k);
            if (v != 0) Arrays.fill(out, i, end, v);
            i = end;
        }
        return out;
    }

    /** The words on the Hangout's signs (as floating text), invisible light so rooms aren't dark, door names. */
    private void finishRoom(JsonObject r, Room room) {
        // words: flat on the wall they're on (not floating), sized to fit the sign, a little out from it
        if (r.has("texts")) for (JsonElement el : r.getAsJsonArray("texts")) {
            JsonObject t = el.getAsJsonObject();
            List<String> lines = new ArrayList<>();
            for (JsonElement l : t.getAsJsonArray("text")) lines.add(l.getAsString());
            double h = t.get("h").getAsDouble(), w = t.get("w").getAsDouble();
            if (h < 0.45) continue;                                         // too small to read in Minecraft
            int longest = 1;
            for (String l : lines) longest = Math.max(longest, l.length());
            float size = (float) Math.max(0.3, Math.min(4, Math.min(h / lines.size() / 0.27, w / (longest * 0.13))));
            double nx = t.has("nx") ? t.get("nx").getAsDouble() : 0, nz = t.has("nz") ? t.get("nz").getAsDouble() : 1;
            if (Math.abs(t.has("ny") ? t.get("ny").getAsDouble() : 0) > 0.7) continue;     // on a floor or a ceiling
            float yaw = (float) Math.toDegrees(Math.atan2(-nx, nz));
            Location at = new Location(world, room.ox + t.get("x").getAsDouble() + nx * 0.55,
                    room.oy + t.get("y").getAsDouble() - lines.size() * 0.135 * size, room.oz + t.get("z").getAsDouble() + nz * 0.55, yaw, 0);
            label(at, Component.text(String.join("\n", lines), TextColor.fromHexString(hexOr(t, "c", "#ffffff"))), size, false);
        }
        for (Door d : room.doors) {
            Room to = room(d.to);
            String name = to != null ? to.name : d.to.equals("mcworld") ? "Minecraft World" : d.label;
            if (name == null || name.isBlank()) continue;
            double rad = Math.toRadians(d.yaw), fx = -Math.sin(rad), fz = Math.cos(rad);
            // over the doorway, on the inside, facing into the room (a door's yaw looks into its room). Walls can be
            // thicker than a block, so walk in from the door cell until the wall ends and hang it just in front of that.
            double ly = room.oy + 1 + 4.3, in = 0.6;
            for (double t = 0; t <= 6; t += 0.05) {
                double x = d.x + fx * t, z = d.z + fz * t;
                if (air(x, room.oy + 1, z) && air(x, ly, z) && air(x, ly + 0.35, z)) { in = Math.max(0.6, t + 0.05); break; }
            }
            label(new Location(world, d.x + fx * in, ly, d.z + fz * in, d.yaw, 0),
                    Component.text(name, NamedTextColor.GOLD), 1.1f, false);
        }
        // rooms sit side by side in the void, so close each doorway off behind the wall with a dark backing: you see a
        // dark passage (walking into it takes you through), not the sky or the back of the next room
        BlockData dark = Material.BLACK_CONCRETE.createBlockData();
        for (Door d : room.doors) {
            double rad = Math.toRadians(d.yaw), fx = -Math.sin(rad), fz = Math.cos(rad);
            int half = (int) Math.ceil(d.w / 2) + 1;
            for (int i = -half; i <= half; i++)
                for (int y = 0; y <= 6; y++) {
                    Block b = world.getBlockAt((int) Math.floor(d.x - fx + fz * i), room.oy + y, (int) Math.floor(d.z - fz - fx * i));
                    if (b.getType().isAir()) b.setBlockData(dark, false);
                }
        }
        art.hang(world, room, r);
        // light: the Hangout's lights, and a grid of invisible light blocks a little above head height
        BlockData light = Bukkit.createBlockData("minecraft:light[level=15]");
        for (JsonElement el : r.getAsJsonArray("lights")) {
            JsonObject l = el.getAsJsonObject();
            Block b = world.getBlockAt((int) Math.floor(room.ox + l.get("x").getAsDouble()), (int) Math.floor(room.oy + l.get("y").getAsDouble()),
                    (int) Math.floor(room.oz + l.get("z").getAsDouble()));
            if (b.getType().isAir()) b.setBlockData(light, false);
        }
        int ly = room.oy + 1 + (int) Math.round(2.4 * scale);
        for (int x = room.ox + 3; x < room.ox + room.sx - 2; x += 7)
            for (int z = room.oz + 3; z < room.oz + room.sz - 2; z += 7) {
                Block b = world.getBlockAt(x, Math.min(ly, room.oy + room.sy - 2), z);
                if (b.getType().isAir()) b.setBlockData(light, false);
            }
    }

    private boolean air(double x, double y, double z) {
        Material m = world.getBlockAt((int) Math.floor(x), (int) Math.floor(y), (int) Math.floor(z)).getType();
        return m.isAir() || m == Material.LIGHT;
    }

    private static String hexOr(JsonObject o, String k, String def) {
        String v = str(o, k);
        return v.matches("^#[0-9a-fA-F]{6}$") ? v : def;
    }

    private void label(Location at, Component text, float size, boolean billboard) {
        world.spawn(at, TextDisplay.class, d -> {
            d.addScoreboardTag(TAG);
            d.text(text);
            d.setBillboard(billboard ? Display.Billboard.VERTICAL : Display.Billboard.FIXED);
            d.setRotation(at.getYaw(), 0);
            d.setShadowed(true);
            d.setPersistent(true);
            d.setLineWidth(600);
            d.setViewRange(0.4f);
            d.setBackgroundColor(Color.fromARGB(0, 0, 0, 0));
            d.setTransformation(new Transformation(new Vector3f(), new Quaternionf(), new Vector3f(size, size, size), new Quaternionf()));
        });
    }

    /** Cabinets and casino tables -> ACE Games stations (the ACE Games plugin reads this file). */
    private void writeStations() {
        StringBuilder y = new StringBuilder("# Made by ACE Link's Hangout map (/acelink map build). ACE Games turns these blocks into game stations.\nstations:\n");
        int n = 0;
        for (JsonElement el : plan.getAsJsonArray("rooms")) {
            JsonObject r = el.getAsJsonObject();
            Room room = room(r.get("id").getAsString());
            if (room == null) continue;
            for (JsonElement ue : r.getAsJsonArray("uses")) {
                JsonObject u = ue.getAsJsonObject();
                String target = u.has("table") ? u.get("table").getAsString() : str(u, "game");
                if (target.isEmpty()) continue;
                int uy = u.has("y") ? (int) Math.round(u.get("y").getAsDouble()) : 1;     // raised stages and tables
                Block b = stationBlock(room.ox + u.get("x").getAsDouble(), room.oy + uy, room.oz + u.get("z").getAsDouble());
                y.append("  \"").append(world.getName()).append(',').append(b.getX()).append(',').append(b.getY()).append(',').append(b.getZ())
                        .append("\": \"").append(target.replace("\"", "")).append("\"\n");
                n++;
            }
        }
        try {
            Files.writeString(new File(plugin.getDataFolder(), "map-stations.yml").toPath(), y.toString(), StandardCharsets.UTF_8);
            plugin.getLogger().info("Wrote " + n + " game stations for ACE Games (map-stations.yml).");
        } catch (IOException e) { plugin.getLogger().warning("Couldn't write map-stations.yml: " + e.getMessage()); }
    }

    /** The cabinet / table block nearest a use point (the thing you click), or the floor there. */
    private Block stationBlock(double x, int y, double z) {
        Block best = null;
        double bd = 1e9;
        for (int dy = 0; dy <= 3; dy++)
            for (int dx = -3; dx <= 3; dx++)
                for (int dz = -3; dz <= 3; dz++) {
                    Block b = world.getBlockAt((int) Math.floor(x) + dx, y + dy, (int) Math.floor(z) + dz);
                    if (b.getType().isAir() || b.getType() == Material.LIGHT) continue;
                    double d = dx * dx + dz * dz + dy * 0.3;
                    if (d < bd) { bd = d; best = b; }
                }
        return best != null ? best : world.getBlockAt((int) Math.floor(x), y - 1, (int) Math.floor(z));
    }

    // ---- Players: /hangout, doors ------------------------------------------------------------------------------------
    void enter(Player p, String roomId) {
        if (!ready()) { p.sendMessage(Component.text(build != null ? "The Hangout map is still being built." : "The Hangout map isn't built yet (an op types /acelink map build).", NamedTextColor.RED)); return; }
        Room r = roomId != null ? room(roomId) : null;
        if (r == null) r = room(plan.has("start") ? plan.get("start").getAsString() : "lounge");
        if (r == null) r = rooms.get(0);
        if (p.getWorld() != world) cameFrom.put(p.getUniqueId(), p.getLocation());
        p.teleport(new Location(world, r.spawnX, r.spawnY, r.spawnZ, r.spawnYaw, 0));
        doorCool.put(p.getUniqueId(), System.currentTimeMillis() + 1500);
        p.sendMessage(Component.text("Welcome to the ACE Hangout: " + r.name + ". Walk through a door to change rooms, /hangout leave to go back.", NamedTextColor.LIGHT_PURPLE));
    }

    void leave(Player p) {
        Location back = cameFrom.remove(p.getUniqueId());
        if (back == null) {
            if (world == null || p.getWorld() != world) {                 // typed by mistake somewhere else: stay put
                p.sendMessage(Component.text("You're not in the Hangout map.", NamedTextColor.GRAY));
                return;
            }
            back = Bukkit.getWorlds().get(0).getSpawnLocation();
        }
        p.teleport(back);
    }

    /** A player left the server: drop what's kept per player (their way back stays, for /hangout leave next time). */
    void forget(Player p) {
        emote.remove(p.getUniqueId());
        doorCool.remove(p.getUniqueId());
    }

    /** The games server has gone quiet: take the Hangout people away rather than leave them frozen. */
    void clearPeople() {
        for (Npc n : npcs.values()) if (n.entity != null) n.entity.remove();
        npcs.clear();
        lastPeople = null;
    }

    List<String> roomIds() { List<String> o = new ArrayList<>(); for (Room r : rooms) o.add(r.id); return o; }

    /** Every few ticks: doors, and the Hangout people gliding / doing their emotes. */
    void tick() {
        if (!ready()) return;
        long now = System.currentTimeMillis();
        if (Bukkit.getCurrentTick() % 60 == 0 && art.hasLive()) refreshScreens();
        if (now - historyAsked > (art.history == null ? 60_000 : 15 * 60_000) && art.wantsHistory()) askHistory(now);
        if (now - clanAsked > (art.clan == null ? 60_000 : 5 * 60_000) && art.wantsClan()) askClan(now);
        if (Bukkit.getCurrentTick() % 4 == 0) for (Player p : world.getPlayers()) {
            Long cool = doorCool.get(p.getUniqueId());
            if (cool != null && cool > now) continue;
            Room r = roomAt(p.getLocation());
            if (r == null) continue;
            for (Door d : r.doors) {
                double rad = Math.toRadians(d.yaw);
                double fx = -Math.sin(rad), fz = Math.cos(rad);          // the way the door faces (Minecraft yaw)
                double dx = p.getLocation().getX() - d.x, dz = p.getLocation().getZ() - d.z;
                double along = dx * fx + dz * fz, side = dx * fz - dz * fx;
                if (Math.abs(side) <= d.w / 2 + 0.2 && Math.abs(along) <= 1.4 && p.getLocation().getY() - (r.oy + 1) < 3) {
                    through(p, r, d);
                    break;
                }
            }
        }
        for (Npc n : npcs.values()) {
            LivingEntity a = n.entity;
            if (a == null || !a.isValid()) continue;
            Location l = a.getLocation();
            double ty = n.ty;
            if (n.hopTicks > 0) { n.hopTicks--; ty += Math.sin(n.hopTicks / 8.0 * Math.PI) * 0.7; }
            if (n.danceTicks > 0) {
                n.danceTicks--;
                if (n.danceTicks % 6 == 0) pose(a, n.danceTicks % 12 == 0 ? Pose.SNEAKING : Pose.STANDING);
                if (n.danceTicks == 0) pose(a, Pose.STANDING);
            }
            double k = 0.3, dx = n.tx - l.getX(), dy = ty - l.getY(), dz = n.tz - l.getZ();
            float dyaw = ((n.tyaw - l.getYaw()) % 360 + 540) % 360 - 180;
            if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 0.01 && Math.abs(dyaw) < 1) continue;
            if (Math.abs(dx) + Math.abs(dz) > 12) k = 1;                // went through a door: jump there
            l.set(l.getX() + dx * k, l.getY() + dy * k, l.getZ() + dz * k);
            l.setYaw(l.getYaw() + dyaw * (float) k);
            a.teleport(l);
        }
    }

    private void through(Player p, Room from, Door d) {
        if ("mcworld".equals(d.to)) {                     // the Hangout's Minecraft World room is the real linked region
            Location at = plugin.regionSpawn();
            if (at != null) {
                cameFrom.put(p.getUniqueId(), new Location(world, d.x, from.oy + 1, d.z));
                doorCool.put(p.getUniqueId(), System.currentTimeMillis() + 1500);
                p.teleport(at);
                p.sendActionBar(Component.text("Minecraft World (/hangout to go back)", NamedTextColor.GOLD));
            }
            return;
        }
        Room to = room(d.to);
        if (to == null) return;
        Door back = null;
        for (Door o : to.doors) if (from.id.equals(o.to)) { back = o; break; }
        Location at = back != null && back.arrive != null
                ? new Location(world, back.arrive[0], back.arrive[1], back.arrive[2], (float) back.arrive[3], 0)
                : new Location(world, to.spawnX, to.spawnY, to.spawnZ, to.spawnYaw, 0);
        doorCool.put(p.getUniqueId(), System.currentTimeMillis() + 1500);
        p.teleport(at);
        p.sendActionBar(Component.text(to.name, NamedTextColor.GOLD));
    }

    // ---- People both ways --------------------------------------------------------------------------------------------
    void emote(Player p, String e) {
        e = e.toLowerCase(Locale.ROOT);
        if (!Arrays.asList(EMOTES).contains(e)) {
            p.sendMessage(Component.text("Emotes: " + String.join(", ", EMOTES), NamedTextColor.YELLOW));
            return;
        }
        emote.put(p.getUniqueId(), new String[]{e, String.valueOf(++emoteN)});
        p.swingMainHand();
    }

    static List<String> emotes() { return Arrays.asList(EMOTES); }

    /** Everyone on this server for the games server: where they are in the Hangout map (if they're in it). */
    JsonArray everyone(java.util.function.Function<Player, String> skinOf) {
        JsonArray out = new JsonArray();
        for (Player p : Bukkit.getOnlinePlayers()) {
            if (p.getGameMode() == org.bukkit.GameMode.SPECTATOR) continue;
            JsonObject o = new JsonObject();
            o.addProperty("id", p.getUniqueId().toString().replace("-", ""));
            o.addProperty("name", p.getName());
            String skin = skinOf.apply(p);
            if (!skin.isEmpty()) o.addProperty("skin", skin);
            Room r = ready() ? roomAt(p.getLocation()) : null;
            if (r != null) {
                Location l = p.getLocation();
                o.addProperty("area", r.id);
                JsonArray pos = new JsonArray();
                pos.add(round((l.getX() - r.ox) / r.kx + r.m0x));
                pos.add(round((l.getZ() - r.oz) / r.kz + r.m0z));
                pos.add(Math.round(-Math.toRadians(l.getYaw()) * 1000) / 1000.0);
                o.add("pos", pos);
                o.addProperty("y", round(Math.max(0, (l.getY() - r.oy - 1) / r.ky)));
                double v = Math.hypot(p.getVelocity().getX(), p.getVelocity().getZ()) * 20 / r.kx;
                o.addProperty("m", Math.min(2.5, Math.round(v / 2 * 10) / 10.0));
            } else o.addProperty("area", "minecraft");
            String[] e = emote.get(p.getUniqueId());
            if (e != null) { o.addProperty("e", e[0]); o.addProperty("en", Long.parseLong(e[1])); }
            out.add(o);
        }
        return out;
    }

    private static double round(double v) { return Math.round(v * 100) / 100.0; }

    void tables(JsonArray t) { lastTables = t; }

    private long historyAsked = 0;

    /** The clan's League history for the History Hall's plaques (the games server keeps it for an hour). */
    private void askHistory(long now) {
        historyAsked = now;
        HttpRequest req = HttpRequest.newBuilder(URI.create(plugin.url() + "/api/hangout/lookup/history")).timeout(Duration.ofSeconds(20))
                .header("User-Agent", "ACE-Link").GET().build();
        plugin.http().sendAsync(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8)).whenComplete((res, err) -> {
            if (err != null || res == null || res.statusCode() != 200) return;
            try {
                JsonObject h = JsonParser.parseString(res.body()).getAsJsonObject();
                plugin.onMain(() -> art.history(h));   // {"building": true} is ignored: asked again in a minute
            } catch (RuntimeException ignored) { }
        });
    }

    private long clanAsked = 0;

    /** The clan's records and leaderboards for the Trophy Room's boards (the same data the web Trophy Room draws). */
    private void askClan(long now) {
        clanAsked = now;
        HttpRequest req = HttpRequest.newBuilder(URI.create(plugin.url() + "/api/hangout/lookup/clan")).timeout(Duration.ofSeconds(20))
                .header("User-Agent", "ACE-Link").GET().build();
        plugin.http().sendAsync(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8)).whenComplete((res, err) -> {
            JsonObject c = null;
            if (err == null && res != null && res.statusCode() == 200) {
                try {
                    JsonObject o = JsonParser.parseString(res.body()).getAsJsonObject();
                    if (!o.has("error")) c = o;
                } catch (RuntimeException ignored) { }
            }
            JsonObject got = c;
            plugin.onMain(() -> art.clan(got));       // null: "Clan stats are offline"
        });
    }

    /** Live screens: who's in each room (from every world, Minecraft too) and the live tables. */
    private void refreshScreens() {
        Map<String, List<String>> byRoom = new HashMap<>();
        if (lastPeople != null) for (JsonElement el : lastPeople) {
            JsonObject p = el.getAsJsonObject();
            byRoom.computeIfAbsent(str(p, "a"), k -> new ArrayList<>()).add(str(p, "n"));
        }
        for (Player p : world.getPlayers()) {
            Room r = roomAt(p.getLocation());
            if (r != null) byRoom.computeIfAbsent(r.id, k -> new ArrayList<>()).add(p.getName());
        }
        Map<String, String> names = new HashMap<>();
        for (Room r : rooms) names.put(r.id, r.name);
        art.refresh(byRoom, lastTables, names);
    }

    /** The Hangout's (and Roblox's) people, in their rooms here. */
    void showPeople(JsonArray people) {
        lastPeople = people;
        if (!ready()) return;
        long now = System.currentTimeMillis();
        if (people != null) for (JsonElement el : people) try {
            JsonObject p = el.getAsJsonObject();
            String area = str(p, "a");
            Room r = room(area);
            if (r == null || !p.has("pos") || !p.get("pos").isJsonArray()) continue;
            JsonArray pos = p.getAsJsonArray("pos");
            String src = str(p, "src"), name = str(p, "n");
            String key = src + ":" + str(p, "id");
            double x = r.ox + (pos.get(0).getAsDouble() - r.m0x) * r.kx, z = r.oz + (pos.get(1).getAsDouble() - r.m0z) * r.kz;
            x = Math.max(r.ox + 1, Math.min(r.ox + r.sx - 1, x));
            z = Math.max(r.oz + 1, Math.min(r.oz + r.sz - 1, z));
            double y = r.oy + 1 + (p.has("y") && !p.get("y").isJsonNull() ? p.get("y").getAsDouble() : 0) * r.ky;
            float yaw = (float) -Math.toDegrees(pos.get(2).getAsDouble());
            Npc n = npcs.get(key);
            if (n == null || n.entity == null || !n.entity.isValid()) {
                if (n != null && n.entity != null) n.entity.remove();
                n = new Npc();
                n.name = name; n.src = src;
                JsonObject look = p.has("look") && p.get("look").isJsonObject() ? p.getAsJsonObject("look") : new JsonObject();
                boolean rbx = src.equals("rbx");
                n.entity = plugin.spawnNpc(new Location(world, x, y, z, yaw, 0), name, rbx,
                        AceLink.parseColor(hexOr(look, "body", rbx ? "#e5484d" : "#7c3aed")), AceLink.parseColor(hexOr(look, "accent", "#2a2433")));
                n.entity.addScoreboardTag(TAG);
                npcs.put(key, n);
            }
            if (n.area != null && !n.area.equals(area)) n.entity.teleport(new Location(world, x, y, z, yaw, 0));   // a door
            n.area = area;
            n.tx = x; n.ty = y; n.tz = z; n.tyaw = yaw; n.seen = now;
            long en = p.has("en") && !p.get("en").isJsonNull() ? p.get("en").getAsLong() : 0;
            String e = str(p, "e");
            if (n.en >= 0 && en != n.en && !e.isEmpty()) play(n, e);
            n.en = en;
        } catch (RuntimeException bad) { plugin.getLogger().fine("Skipped an odd Hangout person: " + el); }
        Iterator<Npc> it = npcs.values().iterator();
        while (it.hasNext()) {
            Npc n = it.next();
            if (now - n.seen > 4000) { if (n.entity != null) n.entity.remove(); it.remove(); }
        }
    }

    private void play(Npc n, String e) {
        LivingEntity a = n.entity;
        switch (e) {
            case "wave", "point", "gg" -> a.swingMainHand();
            case "laugh" -> { a.swingMainHand(); a.swingOffHand(); }
            case "cheer", "jump" -> { n.hopTicks = 8; a.swingMainHand(); }
            case "dance" -> n.danceTicks = 60;
            case "sit" -> pose(a, sitPose(a));
            default -> { }
        }
    }

    private static Pose sitPose(LivingEntity a) {
        try {
            if (a instanceof Mannequin && Mannequin.validPoses().contains(Pose.SITTING)) return Pose.SITTING;
        } catch (Throwable ignored) { }
        return Pose.SNEAKING;
    }

    private static void pose(LivingEntity a, Pose p) {
        try { a.setPose(p, true); } catch (Throwable ignored) { }
    }

    String status() {
        if (build != null) return "being built";
        if (!ready()) return plugin.getConfig().getBoolean("map.enabled", false) ? "not loaded" : "not built (/acelink map build)";
        return rooms.size() + " rooms in " + world.getName() + ", " + npcs.size() + " Hangout people shown";
    }
}
