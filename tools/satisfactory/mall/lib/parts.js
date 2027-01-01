// parts.js: the logistics pieces (belts, lifts, splitters, mergers, pipes) placed so their ends meet.
//
// Every function takes world points (cm) and travel directions, adds the objects to the Blueprint and
// returns the connection names at each end, so the caller can hook the next piece on.
'use strict';
const G = require('./geo');
const { P } = require('./sbp');

const V = (x, y, z) => ({ x, y, z });
const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z);
const len = v => Math.hypot(v.x, v.y, v.z);
const scale = (v, s) => V(v.x * s, v.y * s, v.z * s);
const yawOfDir = d => Math.atan2(d.y, d.x) * 180 / Math.PI;

/** Spline point in the shape the game saves. */
function splinePoint(loc, arrive, leave) {
  const vec = (name, v) => ({ type: 'StructProperty', name, propertyTagType: { name: 'StructProperty', children: [{ name: 'Vector', children: [{ name: '/Script/CoreUObject', children: [] }] }] }, value: v });
  return { type: 'SplinePointData', properties: { Location: vec('Location', loc), ArriveTangent: vec('ArriveTangent', arrive), LeaveTangent: vec('LeaveTangent', leave) } };
}
function setSpline(h, pts) {
  const sp = h.obj.properties.mSplineData;
  sp.values = pts.map(([l, a, b]) => splinePoint(l, a, b));
}

// Longest single belt/pipe piece the game builds is 56 m; we cut long runs into pieces of at most this.
const MAX_SEG = 4800;

class Parts {
  /** bp = Blueprint, tiers = { belt:'Mk4', lift:'Mk4', pipe:'Mk2' } */
  constructor(bp, tiers) { this.bp = bp; this.tiers = tiers; }

  beltClass(tier) { return 'Build_ConveyorBeltMk' + String(tier || this.tiers.belt).replace(/\D/g, '') + '_C'; }
  liftClass(tier) { return 'Build_ConveyorLiftMk' + String(tier || this.tiers.lift).replace(/\D/g, '') + '_C'; }
  pipeClass() { return /2/.test(this.tiers.pipe) ? 'Build_PipelineMK2_NoIndicator_C' : 'Build_Pipeline_NoIndicator_C'; }

  /**
   * A belt (or pipe) from a to b. da / db = travel direction at each end (unit vectors).
   * A straight run is cut into pieces; a bent one is a single smooth curve.
   * Returns { first, last, pieces } with the connection component names at the start and end.
   */
  run(a, da, b, db, opts = {}) {
    const pipe = !!opts.pipe;
    const cls = pipe ? this.pipeClass() : this.beltClass(opts.tier);
    const c0 = pipe ? 'PipelineConnection0' : 'ConveyorAny0', c1 = pipe ? 'PipelineConnection1' : 'ConveyorAny1';
    const d = sub(b, a), L = len(d);
    const straight = L > 0 && Math.abs((d.x * da.x + d.y * da.y + d.z * da.z) / L - 1) < 1e-6 && Math.abs(da.x * db.x + da.y * db.y + da.z * db.z - 1) < 1e-6;
    const pieces = [];
    if (straight) {
      const n = Math.max(1, Math.ceil(L / MAX_SEG));
      for (let i = 0; i < n; i++) {
        const p0 = V(a.x + d.x * i / n, a.y + d.y * i / n, a.z + d.z * i / n);
        const seg = L / n;
        const h = this.bp.add(cls, { at: [p0.x, p0.y, p0.z], paint: opts.paint });
        const t = scale(da, seg / 2);
        setSpline(h, [[V(0, 0, 0), scale(da, 1), t], [scale(da, seg), t, scale(da, 1)]]);
        pieces.push(h);
      }
    } else {
      // Hermite curve; tangent length ~ the distance gives a round bend.
      const h = this.bp.add(cls, { at: [a.x, a.y, a.z], paint: opts.paint });
      const k = L * (opts.bend || 1);
      setSpline(h, [[V(0, 0, 0), scale(da, 1), scale(da, k)], [d, scale(db, k), scale(db, 1)]]);
      pieces.push(h);
    }
    for (let i = 1; i < pieces.length; i++) this.bp.link(pieces[i - 1].name + '.' + c1, pieces[i].name + '.' + c0);
    if (pipe && opts.supports !== false) this.pipeSupports(pieces, a, d, L, straight);
    return { first: pieces[0].name + '.' + c0, last: pieces[pieces.length - 1].name + '.' + c1, pieces };
  }

  /** Pipes need holding up in the game's eyes only for looks; we add a support every 12 m on long flat runs. */
  pipeSupports() { /* kept simple: pipes in the mall hang from the ceiling grid, no supports */ }

  /** A straight run between two connection points, hooked onto both ends. */
  connect(fromComp, a, da, toComp, b, db, opts = {}) {
    // ends already touch: hook them straight together, no belt needed
    if (len(sub(b, a)) < 5 && fromComp && toComp) { this.bp.link(fromComp, toComp); return null; }
    const r = this.run(a, da, b, db, opts);
    if (fromComp) this.bp.link(fromComp, r.first);
    if (toComp) this.bp.link(r.last, toComp);
    return r;
  }

  /**
   * Conveyor lift. base = input point, dIn = travel direction going in (horizontal),
   * height = top minus base (negative = down), dOut = travel direction coming out at the other end.
   * Long lifts are split into stacked lifts joined end to end.
   */
  lift(base, dIn, height, dOut, opts = {}) {
    const cls = this.liftClass(opts.tier);
    // Measured in the person's own blueprints: a lift's bottom opening faces its local +x, so items
    // going in travel along local -x (yaw = travel direction + 180), and items come out of the top
    // travelling along the TOP's local +x. (Before Jan 1 this was the other way round: lifts were
    // built back to front, linked fine but looked jammed into their belts in game.)
    const yaw = yawOfDir(dIn) + 180;
    const rel = yawOfDir(dOut) - yaw;
    const MAXL = 4400;
    const n = Math.max(1, Math.ceil(Math.abs(height) / MAXL));
    const parts = [];
    for (let i = 0; i < n; i++) {
      const z0 = base.z + height * i / n, hh = height / n;
      const last = i === n - 1;
      const h = this.bp.add(cls, { at: [base.x, base.y, z0], yaw, paint: opts.paint });
      // a lift stacked on this one takes the items in the way they came in: its top turns them round
      const topYaw = last ? rel : 180;
      const tt = h.obj.properties.mTopTransform;
      const q = G.yawQ(topYaw);
      const quat = (name, v) => ({ type: 'StructProperty', name, propertyTagType: { name: 'StructProperty', children: [{ name: 'Quat', children: [{ name: '/Script/CoreUObject', children: [] }] }] }, value: v });
      const vec = (name, v) => ({ type: 'StructProperty', name, propertyTagType: { name: 'StructProperty', children: [{ name: 'Vector', children: [{ name: '/Script/CoreUObject', children: [] }] }] }, value: v });
      tt.value.properties = { Rotation: quat('Rotation', { x: 0, y: 0, z: q.z, w: q.w }), Translation: vec('Translation', V(0, 0, hh)) };
      parts.push(h);
    }
    for (let i = 1; i < parts.length; i++) this.bp.link(parts[i - 1].name + '.ConveyorAny1', parts[i].name + '.ConveyorAny0');
    return { first: parts[0].name + '.ConveyorAny0', last: parts[parts.length - 1].name + '.ConveyorAny1', top: V(base.x, base.y, base.z + height), parts };
  }

  /** Splitter or merger centred at p with items flowing along dir. Returns the handle. */
  attachment(kind, p, dir, opts = {}) {
    const cls = kind === 'merger' ? 'Build_ConveyorAttachmentMerger_C' : 'Build_ConveyorAttachmentSplitter_C';
    return this.bp.add(cls, { at: [p.x, p.y, p.z], yaw: yawOfDir(dir), paint: opts.paint });
  }

  /** Pipe cross junction at p (four ends, fluids go any way). */
  junction(p, dir, opts = {}) {
    return this.bp.add('Build_PipelineJunction_Cross_C', { at: [p.x, p.y, p.z], yaw: yawOfDir(dir), paint: opts.paint });
  }

  /** Nearest port of handle h to point q among names (used to pick the side of a splitter). */
  nearestPort(h, names, q) {
    let best = null, bd = Infinity;
    for (const n of names) { const pp = h.port(n); const dd = len(sub(pp.p, q)); if (dd < bd) { bd = dd; best = pp; } }
    return best;
  }
}

module.exports = { Parts, V, sub, len, scale, yawOfDir };
