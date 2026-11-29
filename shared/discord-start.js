// Discord opens the ACEdle Activity at the top of the site; send it on to ACEdle (keeping Discord's details).
// The Discord SDK talks to Discord using document.referrer, which this redirect would change to our own address,
// so the real referrer (the Discord app) goes along in the link and acedle/discord.js puts it back.
if (new URLSearchParams(location.search).has("frame_id")) {
  location.replace("acedle/" + location.search + "&ace_ref=" + encodeURIComponent(document.referrer || "none"));
}
