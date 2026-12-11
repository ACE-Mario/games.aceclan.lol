package lol.aceclan.link;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.*;

/**
 * The Trophy Room's screens in the Minecraft Hangout map: the clan's records and leaderboards, from the games server's
 * /api/hangout/lookup/clan (the same data the web Trophy Room, hangout/rooms/trophies.js, draws).
 *
 * A hand-built room marks a screen with "feed": "clan-records" or "clan-leaderboard" ("page": 0 / 1 = which of the
 * boards taking turns). Pure Java (Gson only, no Bukkit).
 */
final class ClanBoards {
    private ClanBoards() { }

    static final String OFFLINE = "Clan stats are offline";
    private static final Set<String> PCT = Set.of("winRate", "damageShare", "killParticipation", "firstBlood", "throwRate",
            "comebackRate", "dragon", "timeDeadShare");

    static boolean handles(String feed) { return feed != null && feed.startsWith("clan-"); }

    /** [title, line, line, ...] for a screen. clan == null: not loaded yet (failed = the last ask failed). */
    static List<String> board(JsonObject clan, boolean failed, String feed, int page, long now) {
        boolean records = "clan-records".equals(feed);
        if (clan == null) return List.of(records ? "HALL OF FAME" : "LEADERBOARD", failed ? OFFLINE : "Loading the clan's records…");
        Map<String, String> names = new HashMap<>();
        if (clan.has("members") && clan.get("members").isJsonArray())
            for (JsonElement e : clan.getAsJsonArray("members")) {
                if (!e.isJsonObject()) continue;
                JsonObject m = e.getAsJsonObject();
                String n = str(m, "name");
                names.put(str(m, "id"), (n.isEmpty() ? str(m, "id") : n).replaceFirst("(?i)^ACE\\s+", ""));
            }
        return records ? records(clan, names) : leaderboard(clan, names, page, now);
    }

    private static List<String> records(JsonObject clan, Map<String, String> names) {
        List<String> out = new ArrayList<>();
        out.add("HALL OF FAME");
        JsonArray recs = clan.has("records") && clan.get("records").isJsonArray() ? clan.getAsJsonArray("records") : new JsonArray();
        for (JsonElement e : recs) {
            if (!e.isJsonObject()) continue;
            JsonObject r = e.getAsJsonObject();
            out.add(str(r, "label") + ": " + fmt(str(r, "key"), r.get("value")) + " · " + names.getOrDefault(str(r, "member"), str(r, "member")));
            if (out.size() >= 9) break;
        }
        if (out.size() == 1) out.add("No records yet");
        return out;
    }

    /** Boards take turns every 8 seconds; page 0 and 1 show different ones (like the web room's two screens). */
    private static List<String> leaderboard(JsonObject clan, Map<String, String> names, int page, long now) {
        List<JsonObject> boards = new ArrayList<>();
        if (clan.has("leaderboard") && clan.get("leaderboard").isJsonArray())
            for (JsonElement e : clan.getAsJsonArray("leaderboard")) {
                if (!e.isJsonObject()) continue;
                JsonObject b = e.getAsJsonObject();
                if (b.has("rows") && b.get("rows").isJsonArray()) for (JsonElement r : b.getAsJsonArray("rows"))
                    if (r.isJsonObject() && r.getAsJsonObject().has("value") && !r.getAsJsonObject().get("value").isJsonNull()) { boards.add(b); break; }
            }
        if (boards.isEmpty()) return List.of("LEADERBOARD", "No leaderboards yet");
        long cycle = now / 8000;
        JsonObject b = boards.get((int) ((cycle * 2 + page) % boards.size()));
        boolean high = b.has("high") && b.get("high").getAsBoolean();
        List<JsonObject> rows = new ArrayList<>();
        for (JsonElement e : b.getAsJsonArray("rows")) {
            if (!e.isJsonObject()) continue;
            JsonObject r = e.getAsJsonObject();
            if (r.has("value") && !r.get("value").isJsonNull() && r.get("value").isJsonPrimitive() && r.get("value").getAsJsonPrimitive().isNumber()
                    && num(r, "games") >= 5) rows.add(r);
        }
        rows.sort((x, y) -> high ? Double.compare(dbl(y, "value"), dbl(x, "value")) : Double.compare(dbl(x, "value"), dbl(y, "value")));
        List<String> out = new ArrayList<>();
        out.add(str(b, "label").toUpperCase(Locale.ROOT));
        out.add(high ? "Highest first" : "Lowest first");
        for (int i = 0; i < Math.min(5, rows.size()); i++) {
            JsonObject r = rows.get(i);
            out.add((i + 1) + ". " + names.getOrDefault(str(r, "member"), str(r, "member")) + "  " + fmt(str(b, "key"), r.get("value")));
        }
        if (rows.isEmpty()) out.add("Not enough games yet");
        return out;
    }

    /** Like trophies.js fmt(): times as m:ss, rates as %, numbers trimmed. */
    static String fmt(String key, JsonElement v) {
        if (v == null || v.isJsonNull()) return "–";
        if (!v.isJsonPrimitive() || !v.getAsJsonPrimitive().isNumber()) return v.isJsonPrimitive() ? v.getAsString() : v.toString();
        double d = v.getAsDouble();
        if (key.equals("longest") || key.equals("shortestWin") || key.equals("timeDead"))
            return (long) Math.floor(d / 60) + ":" + String.format(Locale.ROOT, "%02d", Math.round(d % 60) % 60);
        if (PCT.contains(key)) return Math.round(d <= 1 ? d * 100 : d) + "%";
        if (d == Math.rint(d)) return String.format(Locale.ROOT, "%,d", (long) d);
        return String.format(Locale.ROOT, d < 10 ? "%.2f" : "%.1f", d);
    }

    private static String str(JsonObject o, String k) {
        return o != null && o.has(k) && !o.get(k).isJsonNull() && o.get(k).isJsonPrimitive() ? o.get(k).getAsString() : "";
    }

    private static int num(JsonObject o, String k) {
        try { return o != null && o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsInt() : 0; } catch (RuntimeException e) { return 0; }
    }

    private static double dbl(JsonObject o, String k) {
        try { return o != null && o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsDouble() : 0; } catch (RuntimeException e) { return 0; }
    }
}
