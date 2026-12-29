// Ace Agents: how a card gets turned over, shared by both modes.
//
// Tap twice: the first tap only picks a card out ("Tap again"), the second turns it over. One slip of a
// finger on a phone used to be able to flip the bomb and end the game; now it can't. Players who want
// the old way switch on "One tap turns a card" (saved per browser in localStorage "ace-agents-quick").
//
// Keyboard: type a square like B3 (row letter, then column number) to pick that card out, the same
// square again (or Enter) to turn it over. Esc lets go. Ignored while typing in a box (the clue word).
//
//   AgentsPick.attach(cardButtons, i => turnOver(i))   once, after the 25 cards are made
//   AgentsPick.tap(i)          from a card's click: true = turn it over now, false = only picked out
//   AgentsPick.paint()         after a redraw that rewrote the cards' classes
//   AgentsPick.clear()         turn changed / game over: let go of the picked-out card
//   AgentsPick.enabled = fn    () => may this player turn cards over right now? (keys do nothing if not)
window.AgentsPick = (() => {
  "use strict";
  const KEY = "ace-agents-quick";
  const HOLD_MS = 6000;           // a picked-out card lets go by itself after this long
  let cards = [], armed = -1, timer = 0, onTurn = () => {}, typed = "";
  const api = { enabled: () => false };

  const quick = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };

  function paint() {
    cards.forEach((b, i) => b.classList.toggle("armed", i === armed));
  }
  function clear() {
    clearTimeout(timer);
    if (armed < 0) return;
    armed = -1;
    paint();
  }
  function arm(i) {
    clearTimeout(timer);
    armed = i;
    paint();
    timer = setTimeout(clear, HOLD_MS);
  }
  function tap(i) {
    if (quick() || armed === i) { clear(); return true; }
    arm(i);
    if (window.AceFX) AceFX.sound("tick");
    return false;
  }

  function attach(buttons, turn) {
    cards = buttons;
    onTurn = turn;
    armed = -1;
    for (const b of cards) if (!b.querySelector(".tip")) {
      const tip = document.createElement("span");
      tip.className = "tip";
      tip.textContent = "Tap again";
      b.appendChild(tip);
    }
    const box = document.getElementById("quickPick");
    if (box && !box.dataset.ready) {
      box.dataset.ready = "1";
      box.checked = quick();
      box.addEventListener("change", () => {
        try { localStorage.setItem(KEY, box.checked ? "1" : "0"); } catch { /* storage blocked: stays as it is this visit */ }
        clear();
      });
    }
  }

  // Square typing: letter A-E then 1-5.
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !cards.length) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (e.key === "Escape") { typed = ""; clear(); return; }
    if (!api.enabled()) { typed = ""; return; }
    if (e.key === "Enter" && armed >= 0 && !cards[armed].disabled) { e.preventDefault(); const i = armed; clear(); onTurn(i); return; }
    const k = e.key.toUpperCase();
    if (/^[A-E]$/.test(k)) { typed = k; return; }
    if (/^[1-5]$/.test(k) && typed) {
      const i = "ABCDE".indexOf(typed) * 5 + Number(k) - 1;
      typed = "";
      if (cards[i] && !cards[i].disabled && tap(i)) onTurn(i);
      return;
    }
    typed = "";
  });

  return Object.assign(api, { attach, tap, paint, clear, quick });
})();
