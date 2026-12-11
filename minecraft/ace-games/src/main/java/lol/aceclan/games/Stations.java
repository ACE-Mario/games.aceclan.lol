package lol.aceclan.games;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Game stations: blocks in the world that open one game or casino table when right-clicked (an op sets them with
 * /games station <game or table>). What a station opens and the line floating over it come from the lobby the games
 * server sends. No Bukkit here, so it can be checked away from a server.
 *
 * A target is either a casino table's room code (from the lobby's "tables") or a game id (from its "games"): a game
 * station joins a room of that game that hasn't started yet, or opens a new one.
 */
final class Stations {
    private Stations() { }

    /** What right-clicking a station does: {"op": "join", "room"} or {"op": "create", "game", "ask"?}, or null if the
     *  target isn't in the lobby (the game was taken out, or the lobby hasn't come yet). */
    static JsonObject resolve(JsonObject lobby, String target) {
        if (lobby == null || target == null) return null;
        for (JsonElement e : Layout.arr(lobby, "tables")) {
            JsonObject t = Layout.obj(e);
            if (t != null && target.equalsIgnoreCase(Layout.str(t, "room", ""))) return op("join", "room", Layout.str(t, "room", ""));
        }
        JsonObject game = null;
        for (JsonElement e : Layout.arr(lobby, "games")) {
            JsonObject g = Layout.obj(e);
            if (g != null && target.equalsIgnoreCase(Layout.str(g, "game", ""))) game = g;
        }
        if (game == null) return null;
        for (JsonElement e : Layout.arr(lobby, "rooms")) {
            JsonObject r = Layout.obj(e);
            if (r != null && target.equalsIgnoreCase(Layout.str(r, "game", "")) && !Layout.bool(r, "inGame"))
                return op("join", "room", Layout.str(r, "room", ""));
        }
        JsonObject o = op("create", "game", Layout.str(game, "game", ""));
        if (game.has("ask")) o.add("ask", game.get("ask"));
        return o;
    }

    /** The two lines floating over a station: its name, and who's there / what's happening. */
    static String[] label(JsonObject lobby, String target) {
        if (lobby == null) return new String[]{pretty(target), "Right click to play"};
        for (JsonElement e : Layout.arr(lobby, "tables")) {
            JsonObject t = Layout.obj(e);
            if (t == null || !target.equalsIgnoreCase(Layout.str(t, "room", ""))) continue;
            List<String> people = Layout.strings(Layout.arr(t, "people"));
            return new String[]{Layout.str(t, "label", "Casino table"),
                    people.isEmpty() ? "Nobody here yet · Right click to sit down" : "Here: " + join(people) + " · Right click to join"};
        }
        String name = null;
        for (JsonElement e : Layout.arr(lobby, "games")) {
            JsonObject g = Layout.obj(e);
            if (g != null && target.equalsIgnoreCase(Layout.str(g, "game", ""))) name = Layout.str(g, "name", target);
        }
        if (name == null) return new String[]{pretty(target), "Not on the games server right now"};
        List<String> playing = new ArrayList<>(), waiting = new ArrayList<>();
        for (JsonElement e : Layout.arr(lobby, "rooms")) {
            JsonObject r = Layout.obj(e);
            if (r == null || !target.equalsIgnoreCase(Layout.str(r, "game", ""))) continue;
            (Layout.bool(r, "inGame") ? playing : waiting).addAll(Layout.strings(Layout.arr(r, "people")));
        }
        String line = !waiting.isEmpty() ? "Waiting: " + join(waiting) + " · Right click to join"
                : !playing.isEmpty() ? "Playing: " + join(playing) + " · Right click for a new room"
                : "Right click to start a game";
        return new String[]{name, line};
    }

    private static JsonObject op(String op, String k, String v) {
        JsonObject o = new JsonObject();
        o.addProperty("op", op);
        o.addProperty(k, v);
        return o;
    }

    private static String join(List<String> names) {
        if (names.size() <= 4) return String.join(", ", names);
        return String.join(", ", names.subList(0, 3)) + " +" + (names.size() - 3);
    }

    static String pretty(String s) {
        if (s == null || s.isEmpty()) return "Game";
        return Character.toUpperCase(s.charAt(0)) + s.substring(1).replace('_', ' ').replace('-', ' ');
    }

    /** Targets for tab completion: game ids, then table codes. */
    static List<String> targets(JsonObject lobby) {
        List<String> out = new ArrayList<>();
        if (lobby == null) return out;
        for (JsonElement e : Layout.arr(lobby, "games")) { JsonObject g = Layout.obj(e); if (g != null) out.add(Layout.str(g, "game", "")); }
        for (JsonElement e : Layout.arr(lobby, "tables")) { JsonObject t = Layout.obj(e); if (t != null) out.add(Layout.str(t, "room", "")); }
        out.removeIf(String::isEmpty);
        return out;
    }
}
