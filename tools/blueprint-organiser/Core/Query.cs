using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace AceBlueprints.Core
{
    /// <summary>
    /// The search box. Plain words match anywhere (name, description, machines, items), like before. Extra words:
    ///   makes:motor     a machine in it is set to make it          needs:coal    its machines' recipes use it
    ///   costs:concrete  it costs that to build                     machine:refinery / has:refinery  it has that building
    ///   in:production   where it is in the menu                    name:rail     only the name
    ///   mk1 mk2 mk3     which Blueprint Designer it needs          parts>100 parts<20 power>50 (MW at 100%)
    ///   is:new is:unsorted is:shared is:stale (stored cost out of date) is:versions (has other versions)
    ///   -word           leave out anything that matches word       "two words"   a phrase
    /// Words are combined with AND.
    /// </summary>
    public sealed class Query
    {
        /// <summary>What the query needs to know that the blueprint alone doesn't.</summary>
        public sealed class Context
        {
            public Func<string, string> Where = _ => "";
            public Func<string, bool> IsNew = _ => false, IsShared = _ => false, HasVersions = _ => false;
            public GameData Data;
        }

        sealed class Term { public string Key, Op, Value; public bool Not; }
        readonly List<Term> terms = new List<Term>();
        public bool Empty => terms.Count == 0;

        public static Query Parse(string text)
        {
            var q = new Query();
            foreach (var raw in Split(text ?? ""))
            {
                var t = new Term();
                string w = raw;
                if (w.StartsWith("-") && w.Length > 1) { t.Not = true; w = w.Substring(1); }
                int colon = w.IndexOf(':');
                int cmp = w.IndexOfAny(new[] { '>', '<', '=' });
                if (colon > 0 && (cmp < 0 || colon < cmp)) { t.Key = w.Substring(0, colon).ToLowerInvariant(); t.Op = ":"; t.Value = w.Substring(colon + 1); }
                else if (cmp > 0) { t.Key = w.Substring(0, cmp).ToLowerInvariant(); t.Op = w[cmp].ToString(); t.Value = w.Substring(cmp + 1); }
                else { t.Key = ""; t.Value = w; }
                t.Value = t.Value.ToLowerInvariant();
                if (t.Value.Length == 0 && t.Key.Length > 0) continue;     // "makes:" still being typed
                q.terms.Add(t);
            }
            return q;
        }

        /// <summary>Split on spaces, keeping "quoted phrases" (and key:"quoted value") together.</summary>
        static IEnumerable<string> Split(string s)
        {
            var sb = new StringBuilder(); bool quoted = false;
            foreach (char c in s)
            {
                if (c == '"') { quoted = !quoted; continue; }
                if (char.IsWhiteSpace(c) && !quoted) { if (sb.Length > 0) { yield return sb.ToString(); sb.Clear(); } continue; }
                sb.Append(c);
            }
            if (sb.Length > 0) yield return sb.ToString();
        }

        public bool Matches(BlueprintInfo b, Context ctx)
        {
            string all = null;
            foreach (var t in terms)
            {
                bool hit = Test(b, t, ctx, ref all);
                if (hit == t.Not) return false;
            }
            return true;
        }

        static bool Has(IEnumerable<string> l, string v) => l.Any(x => (x ?? "").ToLowerInvariant().Contains(v));

        static bool Test(BlueprintInfo b, Term t, Context ctx, ref string all)
        {
            string v = t.Value;
            switch (t.Key)
            {
                case "":
                    // bare words that mean something on their own
                    if (v == "mk1" || v == "mk.1") return b.DesignerMk == 1;
                    if (v == "mk2" || v == "mk.2") return b.DesignerMk == 2;
                    if (v == "mk3" || v == "mk.3") return b.DesignerMk == 3;
                    all ??= b.SearchText();
                    return all.Contains(v);
                case "makes": case "make": case "out":
                    return Has(b.MadeRecipes.Select(Names.Pretty), v);
                case "needs": case "need": case "uses": case "in-items":
                    return ctx.Data != null && Has(ctx.Data.Needs(b), v);
                case "costs": case "cost":
                    return Has(b.Cost.Select(c => Names.Pretty(c.Item)), v) || (ctx.Data != null && Has(b.Cost.Select(c => ctx.Data.ItemName(c.Item)), v));
                case "machine": case "has": case "building":
                    return Has(b.MachineCounts.Keys.Select(Names.Pretty), v);
                case "in": case "menu":
                    return (ctx.Where(b.Name) ?? "").ToLowerInvariant().Contains(v);
                case "name":
                    return b.Name.ToLowerInvariant().Contains(v);
                case "mk":
                    return int.TryParse(v.TrimStart('.'), out var mk) && b.DesignerMk == mk;
                case "is":
                    return v switch
                    {
                        "new" => ctx.IsNew(b.Name),
                        "unsorted" or "undefined" => ctx.Where(b.Name) == "Undefined",
                        "sorted" => ctx.Where(b.Name) != "Undefined",
                        "shared" => ctx.IsShared(b.Name),
                        "stale" => ctx.Data != null && ctx.Data.Check(b).LooksStale,
                        "versions" or "version" => ctx.HasVersions(b.Name),
                        "broken" => b.Error != null,
                        _ => false
                    };
                case "parts":
                    return Compare(b.Parts.Count, t);
                case "power": case "mw":
                    {
                        if (ctx.Data == null) return false;
                        var (used, made) = ctx.Data.Power(b);
                        return Compare(Math.Max(used, made), t);
                    }
                default:
                    // unknown key: treat the whole thing as a plain word, so "10:30" or "a:b" in a name still works
                    all ??= b.SearchText();
                    return all.Contains(t.Key + t.Op + v);
            }
        }

        static bool Compare(double x, Term t)
        {
            if (!double.TryParse(t.Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var n)) return false;
            return t.Op switch { ">" => x > n, "<" => x < n, "=" or ":" => Math.Abs(x - n) < 0.5, _ => false };
        }
    }
}
