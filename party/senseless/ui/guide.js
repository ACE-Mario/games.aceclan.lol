// ACE Senseless role guides: what each role can and can't do, how they play, who they can reach. Used by the lobby
// ("How it plays"), the start gate (onboarding before your first level) and the menu's How to play page.
import { ROLES, roleIcon, roleBadge, padGlyph, kbd } from "./icons.js?v=20261223m";
import { keyOf, ACTION } from "./settings.js?v=20261223m";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const K = id => kbd(keyOf(id));
const P = id => (ACTION[id] && ACTION[id].pad != null ? padGlyph(ACTION[id].pad) : "");

export const GUIDE = {
  blind: {
    line: "You're the ears of the team.",
    can: ["Talk", "Hear everything, in 3D: footsteps, machines, voices, tunes"],
    cant: "See. Your screen stays dark. Clap to light the room up by echo for a moment.",
    how: [
      ["Clap", "clap", "Lights up the walls around you for a second, like a bat. Claps carry: everyone hears them (the deaf see a ripple)."],
      ["Listen", null, "Sounds come from where they are. Turn until a sound is in front of you, then walk to it."],
      ["Use", "use", "A soft chime and a voice tell you when something usable is in reach. Keypads read out their pad numbers."],
      ["Talk", "mic", "Say what you hear: tunes, tones, which way things are. The mute hears you and passes it on; the deaf can't hear you at all."],
    ],
    tips: ["Put headphones on. Left and right matter.", "Footsteps on grating and water sound different. So do walls you bump into.", "Ask the mute to knock: one tap means yes, two means no."],
  },
  deaf: {
    line: "You're the eyes and the voice.",
    can: ["See everything", "Talk"],
    cant: "Hear. No game sound, no voices. Sounds show as ripples, captions and arrows at the screen's edge.",
    how: [
      ["Read", null, "Codes, symbols and signs are often only written. Read them out loud for the blind player."],
      ["Watch", null, "Ripples show where sounds happen; a caption says what it was and which way. People who are talking get a ring."],
      ["Talk", "mic", "Everyone but you can hear you. Nobody can answer you out loud, so ask yes / no questions and watch for signals."],
      ["Signals", "signals", "The mute's hand signals and pings are your way in. You can sign back too."],
    ],
    tips: ["Keep the mute in sight: they're your ears.", "Watch the talking rings in the team list to see who's speaking.", "Short, clear instructions work best: 'Blind, walk forward. Stop.'"],
  },
  mute: {
    line: "You're the bridge: the only one who gets both halves.",
    can: ["See everything", "Hear everything"],
    cant: "Talk. Your mic never opens. Hand signals, pings, taps and claps only.",
    how: [
      ["Signals", "signals", "Hold to open the signals wheel, aim at a sign, let go. The deaf player sees it; the blind can't."],
      ["Ping", "ping", "Point at a spot. Double tap for danger, hold to leave a mark that stays."],
      ["Tap", "tap", "Touch someone nearby. The blind feel taps and the way you push them. Hold to lead them by the hand."],
      ["Clap", "clap", "Everyone notices a clap. Agree with your team what one and two claps mean."],
    ],
    tips: ["Tell the deaf what you hear with signals; tell the blind what you see with taps.", "Count down on your fingers (1-9) for timed presses.", "You hear the blind player. Nod (yes) and shake (no) are on the wheel."],
  },
};

/** Who can get a message to whom, and how (the game's rules, enforced by the server). */
export const LINKS = [
  ["blind", "mute", "voice"], ["deaf", "blind", "voice"], ["deaf", "mute", "voice, signals"],
  ["mute", "deaf", "signals, pings"], ["mute", "blind", "taps, claps, leading"], ["blind", "deaf", "nothing direct"],
];

/** The three roles in a triangle with arrows for who can reach whom. me = highlight that role. */
export function commsMap(me) {
  const pos = { blind: [180, 40], deaf: [48, 262], mute: [312, 262] };
  const arrow = (a, b, label, i) => {
    const [x1, y1] = pos[a], [x2, y2] = pos[b];
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L, off = 7;
    const sx = x1 + dx / L * 36 + nx * off, sy = y1 + dy / L * 36 + ny * off, ex = x2 - dx / L * 38 + nx * off, ey = y2 - dy / L * 38 + ny * off;
    const none = label === "nothing direct";
    const hot = me && (a === me || b === me);
    const mx = (sx + ex) / 2 + nx * 13, my = (sy + ey) / 2 + ny * 13;
    let ang = Math.atan2(dy, dx) * 180 / Math.PI;
    if (ang > 90) ang -= 180; if (ang < -90) ang += 180;
    return `<g class="sl-link${none ? " none" : ""}${hot ? " hot" : ""}" style="--lc:${ROLES[a].color}">
      <line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" marker-end="url(#slArrow${i})"/>
      <text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" transform="rotate(${ang.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)})">${esc(label)}</text>
      <defs><marker id="slArrow${i}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="${none ? "#5b5f68" : ROLES[a].color}"/></marker></defs></g>`;
  };
  const node = r => `<foreignObject x="${pos[r][0] - 34}" y="${pos[r][1] - 30}" width="68" height="78"><div class="sl-cnode${me === r ? " me" : ""}">${roleBadge(r, 46)}<b style="color:${ROLES[r].color}">${ROLES[r].name}</b></div></foreignObject>`;
  return `<svg class="sl-comms" viewBox="0 0 360 312" role="img" aria-label="Who can reach whom">
    ${LINKS.map((l, i) => arrow(l[0], l[1], l[2], i)).join("")}${Object.keys(pos).map(node).join("")}</svg>`;
}

/** The key + button for an action, e.g. "<kbd>Q</kbd> <pad>Y</pad>". */
export const keys = id => `<span class="sl-keys">${K(id)}${P(id)}</span>`;

/** A full guide for one role (menu's How to play, lobby preview). */
export function guideHtml(role) {
  const G = GUIDE[role], R = ROLES[role];
  if (!G) return `<p>You're watching. You see and hear the game like the mute player does.</p>`;
  return `<div class="sl-guide" style="--rc:${R.color}">
    <header>${roleBadge(role, 64)}<div><small>You are</small><h2>${R.name}</h2><p>${esc(G.line)}</p></div></header>
    <ul class="sl-cando">${G.can.map(c => `<li class="can">${esc(c)}</li>`).join("")}<li class="cant">${esc(G.cant)}</li></ul>
    <h3>How you play</h3>
    <div class="sl-hows">${G.how.map(([t, id, d]) => `<div class="sl-how"><b>${esc(t)}</b>${id ? keys(id) : ""}<p>${esc(d)}</p></div>`).join("")}</div>
    <h3>Who you can reach</h3>${commsMap(role)}
    <h3>Tips</h3><ul class="sl-tips">${G.tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul>
  </div>`;
}

export const roleIconHtml = roleIcon;
