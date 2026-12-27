// Where each game lives on the site. Game folders are grouped by category (party/sketch/, gameshows/summit/...),
// but a game's id is still its own folder name ("sketch"), the same id the games server, hidden.json and Jerry use.
// To add a game: put its folder in a category below and list it here. The games server finds folders by itself
// (server/paths.py), and 404.html sends old links (games.aceclan.lol/sketch/) to the new place.
(function () {
  var CATS = {
    "daily": ["acedle", "squads", "mappin", "crossword", "voices"],
    "party": ["sketch", "relay", "town", "case", "bomb", "whoami", "dub", "agents", "kaboom", "context", "senseless", "court", "wingit", "forgery", "blendin", "straightface", "inkbrawl", "deadair", "yearbook", "micdrop", "readroom", "napkin"],
    "gameshows": ["summit", "spin", "bigboard", "hunted", "trivia", "punchline", "longshot", "spotlight", "civics", "aussie"],
    "cards-and-boards": ["casino", "poker", "canasta", "snakes", "crown", "dice", "cryptic", "landlord"],
    "together": ["board", "bingo", "dnd"],
  };
  var home = {};
  Object.keys(CATS).forEach(function (c) { CATS[c].forEach(function (g) { home[g] = c; }); });

  window.AcePaths = {
    cats: CATS,
    /** The category a game is in ("party"), or "" for pages outside the categories (hangout, discord). */
    cat: function (id) { return home[id] || ""; },
    /** The site path of a game's page: "poker" -> "/cards-and-boards/poker/". Other folders stay "/hangout/". */
    path: function (id) { return "/" + (home[id] ? home[id] + "/" : "") + id + "/"; },
    /** Which game a site path belongs to: "/party/sketch/index.html" -> "sketch", "/hangout/" -> "hangout". */
    id: function (pathname) {
      var p = String(pathname == null ? location.pathname : pathname).split("/").filter(Boolean);
      return ((CATS[p[0]] ? p[1] : p[0]) || "").toLowerCase();
    },
    /** An old flat path ("/sketch/?room=X" style, without the query) in its new place, or "" when it isn't one. */
    moved: function (pathname) {
      var p = String(pathname).split("/");
      return p[1] && home[p[1]] ? "/" + home[p[1]] + "/" + p.slice(1).join("/") : "";
    },
  };
})();
