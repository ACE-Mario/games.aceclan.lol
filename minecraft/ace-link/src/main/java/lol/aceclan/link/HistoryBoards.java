package lol.aceclan.link;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.time.Month;
import java.time.format.TextStyle;
import java.util.*;

/**
 * The History Hall's screens in the Minecraft Hangout map: what a month plaque or a year board says, from the games
 * server's /api/hangout/lookup/history (server/history_hall.py, the same data the web History Hall draws).
 *
 * A hand-built room marks a screen with "feed": "history-month" (slot 0 = this month, 1 = last month, ...) or
 * "history-year" (slot 0 = this year, 1 = last year). Pure Java (Gson only, no Bukkit), so it can be checked anywhere.
 */
final class HistoryBoards {
    private HistoryBoards() { }

    static boolean handles(String feed) { return feed != null && feed.startsWith("history-"); }

    /** [title, line, line, ...] for a screen, or null when there's no history yet (the screen keeps its room board). */
    static List<String> board(JsonObject history, String feed, int slot) {
        if (history == null || !history.has("months") || !history.get("months").isJsonArray()) return null;
        JsonArray months = history.getAsJsonArray("months");
        if (months.isEmpty()) return null;
        Map<String, String> names = new HashMap<>();
        if (history.has("members") && history.get("members").isJsonArray())
            for (JsonElement e : history.getAsJsonArray("members")) {
                JsonObject m = e.getAsJsonObject();
                names.put(str(m, "id"), str(m, "name"));
            }
        return "history-year".equals(feed) ? year(history, months, names, slot) : month(history, months, names, slot);
    }

    // ---- One month: the clan's games and win rate, who played most, what happened ------------------------------------
    private static List<String> month(JsonObject history, JsonArray months, Map<String, String> names, int slot) {
        int i = months.size() - 1 - slot;
        if (i < 0) return List.of("Before the archive", "No games saved yet");
        JsonObject mo = months.get(i).getAsJsonObject();
        int y = num(mo, "y"), m = num(mo, "m"), games = num(mo, "games"), wins = num(mo, "wins");
        List<String> out = new ArrayList<>();
        out.add(monthName(m) + " " + y);
        if (games == 0) out.add(slot == 0 ? "No games yet this month" : "No games on record");
        else {
            out.add(games + " games · " + pct(wins, games) + " won");
            out.add(trim(dbl(mo, "hours")) + " hours played");
        }
        // who played most that month
        List<Map.Entry<String, JsonObject>> by = new ArrayList<>();
        if (mo.has("by") && mo.get("by").isJsonObject())
            for (Map.Entry<String, JsonElement> e : mo.getAsJsonObject("by").entrySet()) by.add(Map.entry(e.getKey(), e.getValue().getAsJsonObject()));
        by.sort((a, b) -> num(b.getValue(), "g") - num(a.getValue(), "g"));
        for (int k = 0; k < Math.min(2, by.size()); k++) {
            JsonObject r = by.get(k).getValue();
            out.add(names.getOrDefault(by.get(k).getKey(), "?") + ": " + num(r, "g") + " games, " + pct(num(r, "w"), num(r, "g")));
        }
        // the month's biggest moments (debuts, promotions, best months, milestones)
        List<JsonObject> moments = new ArrayList<>();
        if (history.has("moments") && history.get("moments").isJsonArray())
            for (JsonElement e : history.getAsJsonArray("moments")) {
                JsonObject x = e.getAsJsonObject();
                if (num(x, "y") == y && num(x, "m") == m) moments.add(x);
            }
        moments.sort((a, b) -> num(b, "w") - num(a, "w"));
        for (int k = 0; k < Math.min(2, moments.size()); k++) {
            JsonObject x = moments.get(k);
            out.add("» " + str(x, "title"));
        }
        return out;
    }

    // ---- One year: totals, then each member's most played champion -------------------------------------------------
    private static List<String> year(JsonObject history, JsonArray months, Map<String, String> names, int slot) {
        int last = num(months.get(months.size() - 1).getAsJsonObject(), "y"), y = last - slot;
        int games = 0, wins = 0;
        double hours = 0;
        for (JsonElement e : months) {
            JsonObject mo = e.getAsJsonObject();
            if (num(mo, "y") != y) continue;
            games += num(mo, "games"); wins += num(mo, "wins"); hours += dbl(mo, "hours");
        }
        List<String> out = new ArrayList<>();
        out.add(y + " #yearinlol");
        if (games == 0) { out.add("No games on record"); return out; }
        out.add(games + " games · " + pct(wins, games) + " won · " + trim(hours) + " hours");
        JsonObject yr = history.has("years") && history.get("years").isJsonObject() && history.getAsJsonObject("years").has(String.valueOf(y))
                ? history.getAsJsonObject("years").getAsJsonObject(String.valueOf(y)) : null;
        if (yr != null) {
            List<Map.Entry<String, JsonElement>> rows = new ArrayList<>(yr.entrySet());
            rows.sort((a, b) -> num(b.getValue().getAsJsonObject(), "games") - num(a.getValue().getAsJsonObject(), "games"));
            for (Map.Entry<String, JsonElement> e : rows) {
                JsonObject r = e.getValue().getAsJsonObject();
                if (num(r, "games") == 0) continue;
                String champ = str(r, "champ");
                out.add(names.getOrDefault(e.getKey(), "?") + ": " + num(r, "games") + " games"
                        + (champ.isEmpty() ? "" : ", mostly " + champ));
                if (out.size() >= 8) break;
            }
        }
        return out;
    }

    // ---- Helpers -----------------------------------------------------------------------------------------------------
    static String monthName(int m) {
        return m >= 1 && m <= 12 ? Month.of(m).getDisplayName(TextStyle.FULL, Locale.ENGLISH) : "?";
    }

    private static String pct(int w, int g) { return g == 0 ? "–" : Math.round(100.0 * w / g) + "%"; }

    private static String trim(double v) {
        return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(Math.round(v * 10) / 10.0);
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
