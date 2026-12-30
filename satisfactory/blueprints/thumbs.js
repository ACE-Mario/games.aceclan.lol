// Card pictures for the blueprint library: each blueprint drawn once at an angle by the same 3D renderer as the
// preview (view3d.js), on one hidden canvas shared by every card, one at a time. The picture is a small JPEG that
// cache.js keeps, so this only runs the first time a blueprint (or a new version of it) is shown on a computer.
// If WebGL isn't there, every call answers "" and the cards keep their flat 2D sketch.
import { createViewer } from "./view3d.js";

const W = 480, H = 300;
let host = null, viewer = null, chain = Promise.resolve(), idle = 0, dead = false;

function start() {
  if (viewer || dead) return viewer;
  host = document.createElement("div");
  // off screen but laid out (a hidden element has no size, and the renderer sizes itself from it)
  host.style.cssText = `position:fixed;left:-${W * 3}px;top:0;width:${W}px;height:${H}px;pointer-events:none;`;
  host.setAttribute("aria-hidden", "true");
  document.body.appendChild(host);
  try { viewer = createViewer(host, {}); } catch (e) { dead = true; host.remove(); host = null; }
  return viewer;
}
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

// a = full analysis from analyze.js. Resolves to a JPEG data URL, or "" when it can't draw.
export function thumb3d(a) {
  const job = chain.then(async () => {
    clearTimeout(idle);
    const v = start();
    if (!v) return "";
    try {
      v.show(a);
      v.zoomBy(0.72);                           // fill the card: the preview's framing leaves room for the side panel
      await frame(); await frame();             // let the renderer size itself and build the belts first
      const url = v.snapshot();
      return url && url.length > 2000 ? url : "";   // a blank canvas comes back tiny
    } catch (e) { return ""; }
    finally {
      // free the GPU once the queue has been quiet for a bit
      idle = setTimeout(() => { if (viewer) { viewer.dispose(); viewer = null; host && host.remove(); host = null; } }, 4000);
    }
  });
  chain = job.catch(() => "");
  return job;
}
