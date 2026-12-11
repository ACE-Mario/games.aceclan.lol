// ACE Tabletop's built-in SRD 5.1 library (CC BY 4.0, see LICENSE.md). The data (srd-5.1.json, about 1 MB, 230 KB
// gzipped) is only fetched the first time something asks for it.
//
//   ACE_SRD.load()            -> Promise of { attribution, monsters, spells, conditions, gear, magic }
//   ACE_SRD.monster(id|name)  -> a monster once loaded (null before)
//   ACE_SRD.crNum("1/4")      -> 0.25      ACE_SRD.xp("1/4") -> 50
//
// A monster: { id, n (name), t ("Small humanoid (goblinoid), neutral evil"), type, cr ("1/4"), crn (0.25), xp,
//   ac, hp, hd ("2d6"), size (token squares: 0.5 tiny, 1 small/medium, 2 large, 3 huge, 4 gargantuan),
//   model (the Walk-in Dungeon's 3D creature), c (token colour), dex (modifier),
//   st: the token stat block { speed, abil [6], skills, saves, senses, langs, cr, traits, actions } }
(function () {
  const here = (document.currentScript && document.currentScript.src) || location.href;
  const URL_ = new URL("srd-5.1.json?v=20261211b", here).href;
  const XP = { "0": 10, "1/8": 25, "1/4": 50, "1/2": 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000,
    10: 5900, 11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000,
    22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000 };
  const crNum = cr => { const s = String(cr ?? ""); const m = s.match(/^(\d+)\/(\d+)$/); return m ? m[1] / m[2] : Number(s) || 0; };
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  let data = null, wait = null;
  const byId = new Map();
  function load() {
    if (data) return Promise.resolve(data);
    return wait || (wait = fetch(URL_).then(r => { if (!r.ok) throw new Error("SRD " + r.status); return r.json(); }).then(d => {
      for (const m of d.monsters) {
        m.id = slug(m.n); m.crn = crNum(m.cr); m.xp = XP[m.cr] ?? 0;
        m.dex = Math.floor(((m.st.abil || [])[1] - 10) / 2) || 0;
        byId.set(m.id, m);
      }
      for (const k of ["spells", "conditions", "gear", "magic"]) for (const x of d[k]) x.id = slug(x.n);
      return (data = d);
    }).catch(e => { wait = null; throw e; }));
  }
  window.ACE_SRD = { load, crNum, slug, xp: cr => XP[cr] ?? 0, monster: q => byId.get(q) || byId.get(slug(q || "")) || null,
    get data() { return data; } };
})();
