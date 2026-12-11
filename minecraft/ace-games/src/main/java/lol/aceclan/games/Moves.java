package lol.aceclan.games;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

/** Turns a menu button (plus the picked chip, held cards and an asked-for value) into the move to send. */
public final class Moves {
    private Moves() {}

    /** The move for a button, before any ask. Returns null with a reason in why[0] if it can't be sent. */
    public static JsonObject build(JsonObject button, JsonObject menu, Layout.UiState ui, String[] why) {
        if (Layout.bool(button, "off")) {
            why[0] = "That isn't possible right now.";
            return null;
        }
        JsonObject act = button.has("act") && button.get("act").isJsonObject()
                ? button.getAsJsonObject("act").deepCopy() : new JsonObject();
        if (Layout.bool(button, "chip")) {
            JsonObject chips = Layout.obj(menu.get("chips"));
            String key = chips == null ? "amount" : Layout.str(chips, "key", "amount");
            if (ui.chip <= 0) {
                why[0] = "Pick a chip first (bottom row).";
                return null;
            }
            act.addProperty(key, ui.chip);
        }
        String pick = Layout.str(button, "pick", "");
        if (!pick.isEmpty()) {
            JsonArray sections = Layout.arr(menu, "sections");
            for (int i = 0; i < sections.size(); i++) {
                JsonObject s = Layout.obj(sections.get(i));
                if (s != null && pick.equals(Layout.str(s, "pick", ""))) {
                    boolean[] on = ui.picks.get(i);
                    JsonArray held = new JsonArray();
                    if (on != null) for (boolean b : on) held.add(b);
                    act.add(pick, held);
                    break;
                }
            }
        }
        return act;
    }

    /** Check a typed or picked value against the ask and put it in the move. Returns an error, or null. */
    public static String apply(JsonObject act, JsonObject ask, String raw) {
        String kind = Layout.str(ask, "kind", "number");
        String key = Layout.str(ask, "key", "value");
        String prefix = Layout.str(ask, "prefix", "");
        JsonElement value;
        raw = raw == null ? "" : raw.trim();
        if (kind.equals("number")) {
            String digits = raw.replace(",", "").replace("$", "");
            if (digits.toLowerCase().endsWith("k")) {
                try {
                    digits = Long.toString(Math.round(Double.parseDouble(digits.substring(0, digits.length() - 1)) * 1000));
                } catch (NumberFormatException e) {
                    digits = "";
                }
            }
            Long n = Layout.parseLong(digits);
            if (n == null) return "That isn't a number.";
            if (ask.has("min") && !ask.get("min").isJsonNull() && n < ask.get("min").getAsLong())
                return "It has to be at least " + String.format("%,d", ask.get("min").getAsLong()) + ".";
            if (ask.has("max") && !ask.get("max").isJsonNull() && n > ask.get("max").getAsLong())
                return "It can be at most " + String.format("%,d", ask.get("max").getAsLong()) + ".";
            value = prefix.isEmpty() ? new JsonPrimitive(n) : new JsonPrimitive(prefix + n);
        } else if (kind.equals("choice")) {
            boolean ok = false;
            for (JsonElement e : Layout.arr(ask, "choices"))
                if (e.isJsonArray() && !e.getAsJsonArray().isEmpty() && e.getAsJsonArray().get(0).getAsString().equals(raw)) ok = true;
            if (!ok) return "Pick one of the choices.";
            value = new JsonPrimitive(prefix + raw);
        } else {
            if (raw.isEmpty()) return "Type something first.";
            if (raw.length() > 200) raw = raw.substring(0, 200);
            value = new JsonPrimitive(prefix + raw);
        }
        // dotted keys ("options.blinds") go inside
        String[] parts = key.split("\\.");
        JsonObject at = act;
        for (int i = 0; i < parts.length - 1; i++) {
            if (!at.has(parts[i]) || !at.get(parts[i]).isJsonObject()) at.add(parts[i], new JsonObject());
            at = at.getAsJsonObject(parts[i]);
        }
        at.add(parts[parts.length - 1], value);
        return null;
    }
}
