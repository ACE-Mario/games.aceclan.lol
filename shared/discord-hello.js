// Starts Discord's SDK on an ACE Games page inside Discord (loaded by shared/discord-game.js).
// The game picker (discord/hub.js) uses AceDiscord.sdk to sign in; game pages only need the handshake.
(() => {
  const D = window.AceDiscord;
  if (!D || !window.DiscordSDKLib) return;
  DiscordSDKLib.patchUrlMappings([{ prefix: "/dcdn", target: "cdn.discordapp.com" }, { prefix: "/play", target: "play.aceclan.lol" }],
    { patchSrcAttributes: true });
  const begin = id => {
    try {
      D.sdk = new DiscordSDKLib.DiscordSDK(id);
      D.ready = D.sdk.ready().then(() => D.sdk);
    } catch (e) { console.warn("ACE Games activity:", e); D.ready = Promise.reject(e); }
    return D.ready;
  };
  if (D.clientId) begin(D.clientId);
  else D.ready = fetch(D.play + "/api/discord/app?app=games").then(r => r.json()).then(a => {
    if (!a.client_id) throw new Error("ACE Games isn't set up on the games server yet (server/discord.env).");
    D.clientId = a.client_id;
    D.store.set("ace-dc-app", a.client_id);
    return begin(a.client_id);
  });
  D.ready.catch(e => console.warn("ACE Games activity:", e));
})();
