// Starts Discord's SDK on an ACE Games page inside Discord (loaded by shared/discord-game.js).
// The game picker (discord/hub.js) uses AceDiscord.sdk to sign in; game pages only need the handshake.
(() => {
  const D = window.AceDiscord;
  if (!D || !window.DiscordSDKLib) { D && D.failReady && D.failReady(new Error("Discord's SDK didn't load.")); return; }
  DiscordSDKLib.patchUrlMappings([{ prefix: "/dcdn", target: "cdn.discordapp.com" }, { prefix: "/play", target: "play.aceclan.lol" }],
    { patchSrcAttributes: true });
  const begin = id => {
    try {
      D.sdk = new DiscordSDKLib.DiscordSDK(id);
      D.ready = D.sdk.ready().then(() => D.sdk);
    } catch (e) { console.warn("ACE Games activity:", e); D.ready = Promise.reject(e); }
    return D.ready;
  };
  // Inside Discord the address is <app id>.discordsays.com, so the app id is known without asking the games
  // server first. Saying hello straight away matters on phones: Discord gives up ("failed to launch") if the
  // hello is late, and a round trip to the PC through Discord's proxy and the tunnel can be slow there.
  const host = location.hostname.split(".")[0];
  if (D.inDiscord && /^\d{15,22}$/.test(host)) { D.clientId = host; D.store.set("ace-dc-app", host); }
  if (D.clientId) begin(D.clientId);
  else D.ready = fetch(D.play + "/api/discord/app?app=games").then(r => r.json()).then(a => {
    if (!a.client_id) throw new Error("ACE Games isn't set up on the games server yet (server/discord.env).");
    D.clientId = a.client_id;
    D.store.set("ace-dc-app", a.client_id);
    return begin(a.client_id);
  });
  D.ready.catch(e => console.warn("ACE Games activity:", e));
  if (D.settleReady) D.settleReady(D.ready);          // anyone already waiting on the placeholder (discord-game.js)
})();
