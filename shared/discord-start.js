// Discord opens an Activity at the top of the site. Two Discord apps use this site:
//  - ACEdle (app 1575817606538076230): sent on to daily/acedle/.
//  - ACE Games (any other app id): sent on to discord/, the game picker for every party game.
// Inside Discord the page's address is <app id>.discordsays.com, which says which app opened it.
// The Discord SDK talks to Discord using document.referrer, which this redirect would change to our own address,
// so the real referrer (the Discord app) goes along in the link and the next page puts it back.
if (new URLSearchParams(location.search).has("frame_id")) {
  const ACEDLE = "1575817606538076230";
  const app = location.hostname.split(".")[0];
  const to = /\.discordsays\.com$/.test(location.hostname) && app !== ACEDLE ? "discord/" : "daily/acedle/";
  location.replace(to + location.search + "&ace_ref=" + encodeURIComponent(document.referrer || "none"));
}
