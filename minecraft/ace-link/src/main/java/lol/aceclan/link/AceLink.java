package lol.aceclan.link;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.format.NamedTextColor;
import org.bukkit.Bukkit;
import org.bukkit.Chunk;
import org.bukkit.ChunkSnapshot;
import org.bukkit.Color;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.BlockState;
import org.bukkit.block.Container;
import org.bukkit.block.data.BlockData;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.ArmorStand;
import org.bukkit.entity.Entity;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.*;
import org.bukkit.event.entity.EntityChangeBlockEvent;
import org.bukkit.event.entity.EntityExplodeEvent;
import org.bukkit.event.player.PlayerArmorStandManipulateEvent;
import org.bukkit.event.player.PlayerBucketEmptyEvent;
import org.bukkit.event.player.PlayerBucketFillEvent;
import org.bukkit.event.player.PlayerInteractAtEntityEvent;
import org.bukkit.event.world.StructureGrowEvent;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.LeatherArmorMeta;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * ACE Link: shows a box of this world (the "region") in the ACE Hangout's Minecraft World room, live, both ways.
 *
 * Every 5 ticks it sends the games server (POST {url}/api/mclink/sync) the blocks that changed in the region and the
 * players in or near it, and gets back the blocks people placed or broke in the Hangout and where the Hangout people
 * are (shown here as armour stands with their name). The first call sends the whole region.
 *
 * Changes are found by comparing the region's chunks with what was last sent: straight away for chunks where
 * something happened (block events mark them), and every chunk in turn a few times a minute for anything else
 * (WorldEdit, redstone, water).
 */
public final class AceLink extends JavaPlugin implements Listener {
    private static final String AIR = "minecraft:air";
    private static final String TAG = "acelink";
    private static final int MAX_CELLS = 4_000_000;

    private final Gson gson = new Gson();
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build();
    private final AtomicBoolean busy = new AtomicBoolean(false);

    // The region
    private World world;
    private int ox, oy, oz, sx, sy, sz;
    private int[] known;                                   // palette index per cell, (y * sz + z) * sx + x
    private final List<String> palette = new ArrayList<>();
    private final Map<String, Integer> paletteIndex = new HashMap<>();
    private final Map<BlockData, Integer> dataIndex = new HashMap<>();
    private final Set<Long> dirtyChunks = new LinkedHashSet<>();
    private final List<long[]> chunkList = new ArrayList<>();
    private int sweep = 0;

    // The link
    private final Map<Integer, String> outgoing = new LinkedHashMap<>();   // cell -> state, waiting to be sent
    private boolean needHello = true;
    private long ack = 0;
    private String lastError = "";
    private long lastOk = 0;
    private int failures = 0;
    private BukkitTask syncTask, tickTask;

    // Hangout people shown here
    private final Map<String, Stand> stands = new HashMap<>();

    private static final class Stand {
        ArmorStand entity;
        double tx, ty, tz;
        float tyaw;
        long seen;
    }

    // ---- Start and stop ------------------------------------------------------------------------------------------------
    @Override
    public void onEnable() {
        saveDefaultConfig();
        getServer().getPluginManager().registerEvents(this, this);
        Objects.requireNonNull(getCommand("acelink")).setExecutor(this);
        // the world may not be loaded yet when plugins start
        Bukkit.getScheduler().runTaskLater(this, this::start, 20L);
    }

    @Override
    public void onDisable() {
        stop();
    }

    private void stop() {
        if (syncTask != null) syncTask.cancel();
        if (tickTask != null) tickTask.cancel();
        syncTask = tickTask = null;
        for (Stand s : stands.values()) if (s.entity != null) s.entity.remove();
        stands.clear();
        if (world != null) {
            for (long[] c : chunkList) world.removePluginChunkTicket((int) c[0], (int) c[1], this);
        }
        known = null;
    }

    private void start() {
        stop();
        reloadConfig();
        if (!getConfig().getBoolean("enabled", true)) {
            getLogger().info("The ACE Hangout link is off (/acelink on).");
            return;
        }
        String wname = getConfig().getString("region.world", "world");
        world = Bukkit.getWorld(wname);
        if (world == null) {
            lastError = "There's no world called " + wname + ".";
            getLogger().warning(lastError);
            return;
        }
        ox = getConfig().getInt("region.x");
        oy = getConfig().getInt("region.y");
        oz = getConfig().getInt("region.z");
        sx = clamp(getConfig().getInt("region.size-x", 64), 1, 256);
        sy = clamp(getConfig().getInt("region.size-y", 40), 1, 192);
        sz = clamp(getConfig().getInt("region.size-z", 64), 1, 256);
        oy = clamp(oy, world.getMinHeight(), world.getMaxHeight() - 1);
        sy = Math.min(sy, world.getMaxHeight() - oy);
        if ((long) sx * sy * sz > MAX_CELLS) {
            lastError = "The region is too big (at most 4 million blocks).";
            getLogger().warning(lastError);
            return;
        }
        // remove armour stands left over from a crash
        for (Entity e : world.getEntities()) if (e.getScoreboardTags().contains(TAG)) e.remove();

        palette.clear(); paletteIndex.clear(); dataIndex.clear(); outgoing.clear(); dirtyChunks.clear(); chunkList.clear();
        idOf(AIR);
        known = new int[sx * sy * sz];
        for (int cx = ox >> 4; cx <= (ox + sx - 1) >> 4; cx++)
            for (int cz = oz >> 4; cz <= (oz + sz - 1) >> 4; cz++) {
                chunkList.add(new long[]{cx, cz});
                world.addPluginChunkTicket(cx, cz, this);          // keep the region loaded and ticking
                scanChunk(cx, cz, false);
            }
        needHello = true;
        ack = 0;
        failures = 0;
        syncTask = Bukkit.getScheduler().runTaskTimer(this, this::syncTick, 10L, 5L);
        tickTask = Bukkit.getScheduler().runTaskTimer(this, this::everyTick, 1L, 1L);
        getLogger().info("Linking " + sx + "x" + sy + "x" + sz + " blocks of " + world.getName() + " from " + ox + " " + oy + " " + oz + " to the ACE Hangout.");
    }

    private static int clamp(int v, int lo, int hi) { return Math.max(lo, Math.min(hi, v)); }

    // ---- The region's blocks ------------------------------------------------------------------------------------------
    private int idOf(String state) {
        Integer i = paletteIndex.get(state);
        if (i != null) return i;
        int n = palette.size();
        palette.add(state);
        paletteIndex.put(state, n);
        return n;
    }

    private int idOf(BlockData data) {
        Integer i = dataIndex.get(data);
        if (i != null) return i;
        String s = data.getAsString();
        if (s.equals("minecraft:cave_air") || s.equals("minecraft:void_air")) s = AIR;
        int id = idOf(s);
        if (dataIndex.size() < 20000) dataIndex.put(data, id);
        return id;
    }

    private int cell(int x, int y, int z) { return (y * sz + z) * sx + x; }

    /** Compare one chunk with what was last sent; changed blocks go out with the next sync (unless first). */
    private void scanChunk(int cx, int cz, boolean report) {
        if (known == null) return;
        if (!world.isChunkLoaded(cx, cz)) { if (report) return; world.getChunkAt(cx, cz); }
        ChunkSnapshot snap = world.getChunkAt(cx, cz).getChunkSnapshot(false, false, false);
        int x0 = Math.max(ox, cx << 4), x1 = Math.min(ox + sx, (cx << 4) + 16);
        int z0 = Math.max(oz, cz << 4), z1 = Math.min(oz + sz, (cz << 4) + 16);
        for (int y = 0; y < sy; y++)
            for (int wz = z0; wz < z1; wz++)
                for (int wx = x0; wx < x1; wx++) {
                    int id = idOf(snap.getBlockData(wx & 15, oy + y, wz & 15));
                    int c = cell(wx - ox, y, wz - oz);
                    if (known[c] != id) {
                        known[c] = id;
                        if (report) outgoing.put(c, palette.get(id));
                    }
                }
    }

    private boolean inRegion(Block b) {
        if (known == null || b.getWorld() != world) return false;
        int x = b.getX() - ox, y = b.getY() - oy, z = b.getZ() - oz;
        return x >= -1 && y >= -1 && z >= -1 && x <= sx && y <= sy && z <= sz;
    }

    private void touch(Block b) {
        if (inRegion(b)) dirtyChunks.add(((long) (b.getX() >> 4) << 32) | ((b.getZ() >> 4) & 0xffffffffL));
    }

    private void everyTick() {
        if (known == null) return;
        // chunks where something happened
        int n = 0;
        Iterator<Long> it = dirtyChunks.iterator();
        while (it.hasNext() && n++ < 8) {
            long k = it.next();
            it.remove();
            scanChunk((int) (k >> 32), (int) k, true);
        }
        // and one chunk in turn, for whatever no event told us about
        if (!chunkList.isEmpty() && Bukkit.getCurrentTick() % 2 == 0) {
            long[] c = chunkList.get(sweep++ % chunkList.size());
            scanChunk((int) c[0], (int) c[1], true);
        }
        // Hangout people glide to where they are
        for (Stand s : stands.values()) {
            ArmorStand a = s.entity;
            if (a == null || !a.isValid()) continue;
            Location l = a.getLocation();
            double k = 0.3;
            double dx = s.tx - l.getX(), dy = s.ty - l.getY(), dz = s.tz - l.getZ();
            if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 0.01 && Math.abs(s.tyaw - l.getYaw()) < 1) continue;
            float dyaw = ((s.tyaw - l.getYaw()) % 360 + 540) % 360 - 180;
            l.set(l.getX() + dx * k, l.getY() + dy * k, l.getZ() + dz * k);
            l.setYaw(l.getYaw() + dyaw * (float) k);
            a.teleport(l);
        }
    }

    // Block events: mark the chunk so it's checked on the next tick
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockPlaceEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockBreakEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockMultiPlaceEvent e) { for (BlockState s : e.getReplacedBlockStates()) touch(s.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockFromToEvent e) { touch(e.getToBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockFormEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockSpreadEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockGrowEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockFadeEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockBurnEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(LeavesDecayEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockRedstoneEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockExplodeEvent e) { touch(e.getBlock()); e.blockList().forEach(this::touch); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(EntityExplodeEvent e) { e.blockList().forEach(this::touch); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(EntityChangeBlockEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockPistonExtendEvent e) { touch(e.getBlock()); e.getBlocks().forEach(b -> { touch(b); touch(b.getRelative(e.getDirection())); }); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockPistonRetractEvent e) { touch(e.getBlock()); e.getBlocks().forEach(b -> { touch(b); touch(b.getRelative(e.getDirection())); }); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(PlayerBucketEmptyEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(PlayerBucketFillEvent e) { touch(e.getBlock()); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(StructureGrowEvent e) { e.getBlocks().forEach(s -> touch(s.getBlock())); }
    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true) public void on(BlockFertilizeEvent e) { touch(e.getBlock()); e.getBlocks().forEach(s -> touch(s.getBlock())); }

    // Hangout people's armour stands can't be robbed or moved
    @EventHandler(ignoreCancelled = true)
    public void on(PlayerArmorStandManipulateEvent e) { if (e.getRightClicked().getScoreboardTags().contains(TAG)) e.setCancelled(true); }
    @EventHandler(ignoreCancelled = true)
    public void on(PlayerInteractAtEntityEvent e) { if (e.getRightClicked().getScoreboardTags().contains(TAG)) e.setCancelled(true); }

    // ---- Talking to the games server --------------------------------------------------------------------------------
    private void syncTick() {
        if (known == null || busy.get()) return;
        String url = getConfig().getString("url", "https://play.aceclan.lol").replaceAll("/+$", "");
        String key = getConfig().getString("key", "");
        if (key == null || key.isBlank()) {
            if (!"no key".equals(lastError)) getLogger().warning("No key yet: /acelink key <key from the games server's server/saved/mclink/key.txt>");
            lastError = "no key";
            return;
        }
        // back off when the games server is down: 1, 2, 4 ... up to 30 seconds
        if (failures > 0 && System.currentTimeMillis() - lastTry < Math.min(30_000L, 1000L << Math.min(5, failures - 1))) return;

        JsonObject body = new JsonObject();
        boolean hello = needHello;
        if (hello) {
            JsonObject h = new JsonObject();
            h.add("size", arr(sx, sy, sz));
            h.add("origin", arr(ox, oy, oz));
            h.addProperty("world", world.getName());
            h.addProperty("server", getConfig().getString("server-name", "ACE Minecraft"));
            h.addProperty("version", "Paper " + Bukkit.getMinecraftVersion());
            body.add("hello", h);
            JsonObject snap = new JsonObject();
            JsonArray pal = new JsonArray();
            palette.forEach(pal::add);
            snap.add("palette", pal);
            snap.addProperty("rle", rle(known));
            body.add("snapshot", snap);
        }
        // blocks that changed here
        Map<Integer, String> sending = new LinkedHashMap<>();
        JsonArray changes = new JsonArray();
        if (!hello) {
            Iterator<Map.Entry<Integer, String>> it = outgoing.entrySet().iterator();
            while (it.hasNext() && sending.size() < 5000) {
                Map.Entry<Integer, String> e = it.next();
                sending.put(e.getKey(), e.getValue());
                int c = e.getKey(), x = c % sx, z = (c / sx) % sz, y = c / (sx * sz);
                JsonArray ch = new JsonArray();
                ch.add(x); ch.add(y); ch.add(z); ch.add(e.getValue());
                changes.add(ch);
                it.remove();
            }
        } else outgoing.clear();
        body.add("changes", changes);
        body.addProperty("ack", ack);
        // players in or near the region
        JsonArray players = new JsonArray();
        for (Player p : world.getPlayers()) {
            Location l = p.getLocation();
            double x = l.getX() - ox, y = l.getY() - oy, z = l.getZ() - oz;
            if (x < -8 || z < -8 || x > sx + 8 || z > sz + 8 || y < -8 || y > sy + 8) continue;
            if (p.isInvisible() || p.getGameMode() == org.bukkit.GameMode.SPECTATOR) continue;
            JsonObject o = new JsonObject();
            o.addProperty("n", p.getName());
            o.addProperty("x", round2(x)); o.addProperty("y", round2(y)); o.addProperty("z", round2(z));
            o.addProperty("f", Math.round(l.getYaw() * 10) / 10.0);
            o.addProperty("s", p.isSneaking());
            players.add(o);
        }
        body.add("players", players);

        String json = gson.toJson(body);
        HttpRequest req = HttpRequest.newBuilder(URI.create(url + "/api/mclink/sync"))
                .timeout(Duration.ofSeconds(hello ? 30 : 10))
                .header("Content-Type", "application/json")
                .header("X-ACE-Key", key)
                .header("User-Agent", "ACE-Link/" + getPluginMeta().getVersion())
                .POST(HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8)).build();
        busy.set(true);
        lastTry = System.currentTimeMillis();
        http.sendAsync(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8)).whenComplete((res, err) ->
                Bukkit.getScheduler().runTask(this, () -> {
                    busy.set(false);
                    if (known == null) return;
                    if (err != null || res == null) { failed("The games server didn't answer (" + (err == null ? "?" : err.getClass().getSimpleName()) + ").", sending); return; }
                    JsonObject ans;
                    try { ans = JsonParser.parseString(res.body()).getAsJsonObject(); }
                    catch (RuntimeException ex) { failed("The games server sent something odd (HTTP " + res.statusCode() + ").", sending); return; }
                    if (ans.has("error")) { failed(ans.get("error").getAsString(), sending); return; }
                    if (ans.has("need")) { needHello = true; return; }
                    if (hello) {
                        needHello = false;
                        getLogger().info("Linked to the ACE Hangout: the Minecraft World room now shows this region.");
                    }
                    if (failures > 0 || !lastError.isEmpty()) getLogger().info("Back in touch with the games server.");
                    failures = 0; lastError = ""; lastOk = System.currentTimeMillis();
                    applyEdits(ans.getAsJsonArray("edits"));
                    showPeople(ans.getAsJsonArray("people"));
                }));
    }

    private long lastTry = 0;

    private void failed(String why, Map<Integer, String> unsent) {
        // put the blocks back in the queue (newer changes to the same block win)
        for (Map.Entry<Integer, String> e : unsent.entrySet()) outgoing.putIfAbsent(e.getKey(), e.getValue());
        failures++;
        if (!why.equals(lastError) || failures == 1) getLogger().warning("ACE Hangout link: " + why);
        lastError = why;
        if (failures >= 3) for (Stand s : stands.values()) if (s.entity != null) s.entity.remove();
        if (failures >= 3) stands.clear();
    }

    /** Blocks placed or broken in the Hangout. */
    private void applyEdits(JsonArray edits) {
        if (edits == null) return;
        for (JsonElement el : edits) {
            JsonArray e = el.getAsJsonArray();
            long seq = e.get(0).getAsLong();
            if (seq <= ack) continue;
            ack = seq;
            int x = e.get(1).getAsInt(), y = e.get(2).getAsInt(), z = e.get(3).getAsInt();
            String state = e.get(4).getAsString(), by = e.get(5).getAsString();
            if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) continue;
            Block b = world.getBlockAt(ox + x, oy + y, oz + z);
            int c = cell(x, y, z);
            boolean ok = true;
            if (state.equals(AIR)) {
                BlockState bs = b.getState(false);
                if (bs instanceof Container || b.getType() == Material.BEDROCK) ok = false;     // never empty a chest from the Hangout
            } else if (!b.getType().isAir() && !b.isReplaceable()) ok = false;
            BlockData data = null;
            if (ok) {
                try { data = Bukkit.createBlockData(state); } catch (IllegalArgumentException ex) { ok = false; }
            }
            if (ok) {
                b.setBlockData(data, true);
                known[c] = idOf(b.getBlockData());
                getLogger().fine(by + " (Hangout) set " + state + " at " + b.getX() + " " + b.getY() + " " + b.getZ());
            }
            // tell the Hangout what's really there now (puts it back if it said no)
            int real = idOf(b.getBlockData());
            known[c] = real;
            if (!ok || !palette.get(real).equals(state)) outgoing.put(c, palette.get(real));
        }
    }

    /** Hangout people in the Minecraft World room, as armour stands. */
    private void showPeople(JsonArray people) {
        long now = System.currentTimeMillis();
        if (people != null) for (JsonElement el : people) {
            JsonObject p = el.getAsJsonObject();
            String name = p.get("n").getAsString();
            double x = ox + p.get("x").getAsDouble(), y = oy + p.get("y").getAsDouble(), z = oz + p.get("z").getAsDouble();
            float yaw = (float) p.get("f").getAsDouble();
            Stand s = stands.get(name);
            if (s == null || s.entity == null || !s.entity.isValid()) {
                s = new Stand();
                Location at = new Location(world, x, y, z, yaw, 0);
                Color col = parseColor(p.has("c") ? p.get("c").getAsString() : "#7c3aed");
                s.entity = world.spawn(at, ArmorStand.class, a -> {
                    a.addScoreboardTag(TAG);
                    a.customName(Component.text("[Hangout] ", NamedTextColor.LIGHT_PURPLE).append(Component.text(name, NamedTextColor.WHITE)));
                    a.setCustomNameVisible(true);
                    a.setGravity(false);
                    a.setInvulnerable(true);
                    a.setPersistent(false);
                    a.setBasePlate(false);
                    a.setArms(true);
                    a.setCanPickupItems(false);
                    a.getEquipment().setHelmet(dyed(Material.LEATHER_HELMET, col));
                    a.getEquipment().setChestplate(dyed(Material.LEATHER_CHESTPLATE, col));
                    a.getEquipment().setLeggings(dyed(Material.LEATHER_LEGGINGS, Color.fromRGB(0x2a2433)));
                    a.getEquipment().setBoots(dyed(Material.LEATHER_BOOTS, Color.fromRGB(0x1a1424)));
                    for (EquipmentSlot slot : EquipmentSlot.values()) {
                        try { a.addEquipmentLock(slot, ArmorStand.LockType.REMOVING_OR_CHANGING); } catch (RuntimeException ignored) { }
                    }
                });
                stands.put(name, s);
                world.getPlayers().forEach(pl -> {
                    if (near(pl.getLocation())) pl.sendMessage(Component.text("[Hangout] " + name + " walked into the Minecraft World.", NamedTextColor.LIGHT_PURPLE));
                });
            }
            s.tx = x; s.ty = y; s.tz = z; s.tyaw = yaw; s.seen = now;
        }
        Iterator<Map.Entry<String, Stand>> it = stands.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Stand> e = it.next();
            if (now - e.getValue().seen > 2500) {
                if (e.getValue().entity != null) e.getValue().entity.remove();
                it.remove();
            }
        }
    }

    private boolean near(Location l) {
        double x = l.getX() - ox, z = l.getZ() - oz;
        return x > -48 && z > -48 && x < sx + 48 && z < sz + 48;
    }

    private static ItemStack dyed(Material m, Color c) {
        ItemStack it = new ItemStack(m);
        if (it.getItemMeta() instanceof LeatherArmorMeta meta) { meta.setColor(c); it.setItemMeta(meta); }
        return it;
    }

    private static Color parseColor(String hex) {
        try { return Color.fromRGB(Integer.parseInt(hex.replace("#", ""), 16) & 0xffffff); }
        catch (NumberFormatException e) { return Color.fromRGB(0x7c3aed); }
    }

    private static JsonArray arr(int... v) { JsonArray a = new JsonArray(); for (int i : v) a.add(i); return a; }
    private static double round2(double v) { return Math.round(v * 100) / 100.0; }

    /** The region as run-length pairs of varints (palette index, count), base64: what the Hangout reads. */
    private static String rle(int[] cells) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(cells.length / 8 + 16);
        int i = 0, n = cells.length;
        while (i < n) {
            int v = cells[i], j = i + 1;
            while (j < n && cells[j] == v) j++;
            varint(out, v);
            varint(out, j - i);
            i = j;
        }
        return Base64.getEncoder().encodeToString(out.toByteArray());
    }

    private static void varint(ByteArrayOutputStream out, int v) {
        while (true) {
            int b = v & 127;
            v >>>= 7;
            if (v != 0) out.write(b | 128);
            else { out.write(b); return; }
        }
    }

    // ---- /acelink -----------------------------------------------------------------------------------------------------
    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        String sub = args.length > 0 ? args[0].toLowerCase(Locale.ROOT) : "status";
        switch (sub) {
            case "key" -> {
                if (args.length < 2) { sender.sendMessage("/acelink key <key>  (from the games server's server/saved/mclink/key.txt)"); return true; }
                getConfig().set("key", args[1].trim());
                saveConfig();
                sender.sendMessage(Component.text("Key saved. Connecting to the ACE Hangout...", NamedTextColor.GREEN));
                start();
            }
            case "url" -> {
                if (args.length < 2) { sender.sendMessage("/acelink url <https://play.aceclan.lol>"); return true; }
                getConfig().set("url", args[1].trim());
                saveConfig();
                start();
                sender.sendMessage(Component.text("Games server set to " + args[1], NamedTextColor.GREEN));
            }
            case "here" -> {
                if (!(sender instanceof Player p)) { sender.sendMessage("Stand in the world in game to use this."); return true; }
                int w = args.length > 1 ? parse(args[1], 64) : getConfig().getInt("region.size-x", 64);
                int h = args.length > 2 ? parse(args[2], 40) : getConfig().getInt("region.size-y", 40);
                int d = args.length > 3 ? parse(args[3], w) : getConfig().getInt("region.size-z", 64);
                w = clamp(w, 8, 256); h = clamp(h, 4, 192); d = clamp(d, 8, 256);
                if ((long) w * h * d > MAX_CELLS) { sender.sendMessage(Component.text("That's too big (at most 4 million blocks).", NamedTextColor.RED)); return true; }
                Location l = p.getLocation();
                getConfig().set("region.world", l.getWorld().getName());
                getConfig().set("region.x", l.getBlockX() - w / 2);
                getConfig().set("region.y", l.getBlockY() - 1);
                getConfig().set("region.z", l.getBlockZ() - d / 2);
                getConfig().set("region.size-x", w);
                getConfig().set("region.size-y", h);
                getConfig().set("region.size-z", d);
                saveConfig();
                start();
                sender.sendMessage(Component.text("The Hangout now shows " + w + "x" + h + "x" + d + " blocks round you. The block under your feet is its ground.", NamedTextColor.GREEN));
            }
            case "resend" -> { needHello = true; sender.sendMessage("Sending the whole region again."); }
            case "on", "off" -> {
                getConfig().set("enabled", sub.equals("on"));
                saveConfig();
                start();
                sender.sendMessage("ACE Hangout link " + (sub.equals("on") ? "on." : "off."));
            }
            default -> {
                boolean live = known != null && System.currentTimeMillis() - lastOk < 10_000;
                sender.sendMessage(Component.text("ACE Hangout link: " + (live ? "connected" : known == null ? "off" : "not connected"),
                        live ? NamedTextColor.GREEN : NamedTextColor.RED));
                if (world != null) sender.sendMessage("Region: " + sx + "x" + sy + "x" + sz + " in " + world.getName() + " from " + ox + " " + oy + " " + oz);
                sender.sendMessage("Hangout people here: " + stands.size() + (lastError.isEmpty() ? "" : "   Last problem: " + lastError));
                sender.sendMessage("/acelink here [w h d] | key <key> | url <url> | resend | on | off");
            }
        }
        return true;
    }

    private static int parse(String s, int def) {
        try { return Integer.parseInt(s); } catch (NumberFormatException e) { return def; }
    }
}
