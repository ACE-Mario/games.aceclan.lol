// ACE factory planner: a small linear programming solver (two-phase simplex).
//
// The planner turns "make 10 Heavy Modular Frames a minute as cheaply as possible" into a linear program:
// one number per recipe (how many machines run it), one per raw resource (how much gets mined), and one row
// per item saying "made + mined >= used + wanted". This file finds the cheapest answer.
//
//   AceLP.solve({ n, cost, rows })
//     n     number of variables (all of them are >= 0)
//     cost  array of n numbers; the solver makes sum(cost[j] * x[j]) as small as it can
//     rows  [{ a: { j: coefficient, ... }, op: "<=" | ">=" | "=", b: number }, ...]
//   -> { status: "optimal" | "infeasible" | "unbounded", x: [n numbers], value }
//
// It keeps the whole table in memory (dense), which is fine for planner sized problems (a few hundred rows and
// columns). Pivots use the most negative reduced cost, and switch to Bland's rule (lowest index) after a run of
// steps that don't improve anything, so it can't loop forever on ties.
(function (root) {
  "use strict";
  const EPS = 1e-9;    // reduced costs closer to zero than this count as zero
  const PIV = 1e-7;    // never divide by a number smaller than this (tiny pivots wreck the table)
  const FEAS = 1e-9;   // how far below zero a value may drift and still count as zero

  function solve(lp) {
    const n = lp.n, rows = lp.rows, m = rows.length;
    // count the extra columns: a slack for each <=, a surplus + artificial for each >=, an artificial for each =
    let nSlack = 0, nArt = 0;
    const kinds = rows.map((r) => {
      let op = r.op, flip = r.b < 0 || (r.b === 0 && op === ">=");   // keep every right hand side >= 0 (after the nudge below)
      if (flip) op = op === "<=" ? ">=" : op === ">=" ? "<=" : "=";
      if (op === "<=") nSlack++; else if (op === ">=") { nSlack++; nArt++; } else nArt++;
      return { op, flip };
    });
    // scale each variable so its biggest number is 1 (fluids run in the thousands, screws in the hundreds):
    // the solver works on x' = x * colScale[j] and the answer is turned back at the end
    const colScale = new Float64Array(n).fill(0);
    for (const r of rows) for (const j in r.a) colScale[j] = Math.max(colScale[j], Math.abs(r.a[j]));
    for (let j = 0; j < n; j++) if (!colScale[j]) colScale[j] = 1;
    const W = n + nSlack + nArt;                     // columns before the right hand side
    const RHS = W;
    const T = new Array(m);
    const basis = new Int32Array(m);
    const isArt = new Uint8Array(W);
    let s = n, a = n + nSlack;
    for (let i = 0; i < m; i++) {
      const row = new Float64Array(W + 1), sign = kinds[i].flip ? -1 : 1;
      for (const j in rows[i].a) row[j] = sign * rows[i].a[j] / colScale[j];
      // loosen every row by a tiny, different amount: planner problems are full of ties (lots of items at exactly
      // zero), and ties are what make the simplex method go round in circles. Loosening (never tightening) means a
      // plan that works still works; the answer is off by at most a millionth of an item a minute.
      const nudge = 1e-7 * (1 + ((i * 7919) % 101) / 101);
      const b0 = rows[i].op === ">=" ? rows[i].b - nudge : rows[i].op === "<=" ? rows[i].b + nudge : rows[i].b;
      row[RHS] = sign * b0;
      const op = kinds[i].op;
      if (op === "<=") { row[s] = 1; basis[i] = s++; }
      else if (op === ">=") { row[s++] = -1; row[a] = 1; isArt[a] = 1; basis[i] = a++; }
      else { row[a] = 1; isArt[a] = 1; basis[i] = a++; }
      T[i] = row;
    }

    // z = reduced cost row for the current objective; blocked[j] = column j may never enter the basis
    function run(costOf, blocked) {
      const z = new Float64Array(W + 1);
      for (let j = 0; j < W; j++) z[j] = costOf(j);
      for (let i = 0; i < m; i++) {                  // make z agree with the starting basis
        const cb = z[basis[i]];
        if (cb !== 0) { const r = T[i]; for (let j = 0; j <= W; j++) z[j] -= cb * r[j]; }
      }
      let stall = 0, last = Infinity, bland = false;
      for (let iter = 0; iter < 50000; iter++) {
        if (stall > 50) bland = true;               // once on, Bland's rule stays on (it is the one that can't cycle)
        let enter = -1, best = -EPS;
        for (let j = 0; j < W; j++) {
          if (blocked[j] || z[j] >= -EPS) continue;
          if (bland) { enter = j; break; }
          if (z[j] < best) { best = z[j]; enter = j; }
        }
        if (enter < 0) return "optimal";
        // ratio test in two passes (Harris): find the smallest ratio allowing a little slack, then among the rows
        // that tie with it take the biggest pivot number, which keeps the arithmetic from blowing up
        // (in Bland mode: the plain smallest ratio, ties to the lowest column number)
        let ratio = Infinity;
        for (let i = 0; i < m; i++) {
          const v = T[i][enter];
          if (v > PIV) { const q = (Math.max(0, T[i][RHS]) + (bland ? 0 : FEAS)) / v; if (q < ratio) ratio = q; }
        }
        if (bland) ratio += 1e-12;
        if (ratio === Infinity) return "unbounded";
        let leave = -1, big = 0;
        for (let i = 0; i < m; i++) {
          const v = T[i][enter];
          if (v > PIV && Math.max(0, T[i][RHS]) / v <= ratio) {
            if (bland ? leave < 0 || basis[i] < basis[leave] : v > big) { big = v; leave = i; }
          }
        }
        pivot(leave, enter, z);
        const val = -z[RHS];
        if (val < last - 1e-9 * (1 + Math.abs(val))) { last = val; stall = 0; } else stall++;
      }
      return "stuck";                                // safety net: far too many steps, something is badly off
    }

    function pivot(r, c, z) {
      const pr = T[r], pv = pr[c];
      for (let j = 0; j <= W; j++) pr[j] /= pv;
      for (let i = 0; i < m; i++) {
        if (i === r) continue;
        const f = T[i][c];
        if (f !== 0) { const ri = T[i]; for (let j = 0; j <= W; j++) ri[j] -= f * pr[j]; }
      }
      if (z) { const f = z[c]; if (f !== 0) for (let j = 0; j <= W; j++) z[j] -= f * pr[j]; }
      basis[r] = c;
    }

    // phase 1: push every artificial column to zero; if that can't be done the plan is impossible
    const none = new Uint8Array(W);
    if (nArt) {
      if (run((j) => (isArt[j] ? 1 : 0), none) === "stuck") return { status: "stuck", x: new Array(n).fill(0), value: NaN };
      let infeas = 0;
      for (let i = 0; i < m; i++) if (isArt[basis[i]]) infeas += T[i][RHS];
      if (infeas > 1e-6) return { status: "infeasible", x: new Array(n).fill(0), value: NaN };
      // swap any artificial still in the basis (at zero) for a real column, so phase 2 can't move it
      for (let i = 0; i < m; i++) {
        if (!isArt[basis[i]]) continue;
        for (let j = 0; j < W; j++) if (!isArt[j] && Math.abs(T[i][j]) > EPS) { pivot(i, j, null); break; }
      }
    }
    // phase 2: the real objective, artificials not allowed back in
    const st = run((j) => (j < n ? (lp.cost[j] || 0) / colScale[j] : 0), isArt);
    if (st === "stuck") return { status: "stuck", x: new Array(n).fill(0), value: NaN };
    const x = new Array(n).fill(0);
    for (let i = 0; i < m; i++) if (basis[i] < n) x[basis[i]] = Math.max(0, T[i][RHS]) / colScale[basis[i]];
    let value = 0;
    for (let j = 0; j < n; j++) value += (lp.cost[j] || 0) * x[j];
    return { status: st, x, value };
  }

  const api = { solve };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AceLP = api;
})(typeof self !== "undefined" ? self : this);
