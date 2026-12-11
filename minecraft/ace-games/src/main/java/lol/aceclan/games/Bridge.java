package lol.aceclan.games;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/** POST /api/bridge/poll on the games server (server/bridge.py). Call it off the main thread. */
public final class Bridge {
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(6)).build();

    public JsonObject poll(String url, String key, JsonObject body) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url.replaceAll("/+$", "") + "/api/bridge/poll"))
                .timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .header("X-ACE-Key", key)
                .header("User-Agent", "ACEGames-Minecraft")
                .POST(HttpRequest.BodyPublishers.ofString(body.toString(), StandardCharsets.UTF_8))
                .build();
        HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (res.statusCode() == 403) throw new IllegalStateException("The games server says the link key is wrong (/games key).");
        if (res.statusCode() != 200) throw new IllegalStateException("The games server answered " + res.statusCode() + ".");
        return JsonParser.parseString(res.body()).getAsJsonObject();
    }
}
