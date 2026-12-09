// Works out the best hold for a video poker hand off the main thread (see vp-rules.js).
importScripts("vp-rules.js?v=20261208v");
onmessage = e => {
  const { id, game, cards, coins } = e.data;
  postMessage({ id, ...self.VPRules.analyse(game, cards, coins) });
};
