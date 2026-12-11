package lol.aceclan.games;

import com.google.gson.JsonObject;

import java.util.UUID;

/** One Minecraft player using the games menu. */
final class Session {
    enum Typing { NONE, ASK, CODE, CREATE }

    final UUID uuid;
    final String ext;               // the id the games server knows them by: their UUID without dashes
    String name;

    // what the games server last sent
    long v = -1;
    String room, game;
    JsonObject menu;
    String lastSub = "";
    boolean myTurn;                 // the menu said it's their move (so the ping is once per turn)
    String station;                 // a station they right-clicked before the lobby came
    long stationAt;                 // when they last right-clicked a station (ignore a second click straight after)
    boolean waiting;                // a join/create/move of theirs is on its way to the games server

    // what's on their screen
    final Layout.UiState ui = new Layout.UiState();
    Screen screen;
    boolean open;                   // one of our chests is open
    boolean switching;              // we're swapping chests (ignore the close that causes)
    boolean told;                   // told them how to reopen the menu

    // a button waiting for a value
    JsonObject askAct, ask;
    Typing typing = Typing.NONE;
    JsonObject createEntry;         // the lobby game a typed card name is for

    Session(UUID uuid, String name) {
        this.uuid = uuid;
        this.ext = uuid.toString().replace("-", "");
        this.name = name;
    }

    boolean inRoom() { return room != null && !room.isEmpty(); }
}
