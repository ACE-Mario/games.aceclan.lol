using System;
using System.Collections.Generic;
using System.Linq;

namespace AceBlueprints.Core
{
    /// <summary>
    /// The player's own sorting rules, e.g. "name starts with RAIL -> Trains › General" or "makes Motor ->
    /// Production › Motors". Checked top to bottom; the first rule that matches wins. Rules are tried before the
    /// built-in guess (Names.Suggest), so Auto-sort and "file new blueprints" follow them. Saved in settings.json.
    /// </summary>
    public sealed class SortRule
    {
        public string When { get; set; } = "name starts with";   // one of Kinds
        public string Value { get; set; } = "";
        public string Category { get; set; } = "";
        public string Sub { get; set; } = "General";

        public static readonly string[] Kinds = { "name starts with", "name contains", "makes", "has machine", "costs", "search" };

        public bool Matches(BlueprintInfo b, Query.Context ctx = null)
        {
            var v = (Value ?? "").Trim();
            if (v.Length == 0) return false;
            var cmp = StringComparison.OrdinalIgnoreCase;
            switch (When)
            {
                case "name starts with": return b.Name.StartsWith(v, cmp);
                case "name contains": return b.Name.Contains(v, cmp);
                case "makes": return b.MadeRecipes.Any(r => Names.Pretty(r).Contains(v, cmp));
                case "has machine": return b.MachineCounts.Keys.Any(k => Names.Pretty(k).Contains(v, cmp));
                case "costs": return b.Cost.Any(c => Names.Pretty(c.Item).Contains(v, cmp));
                case "search": return Query.Parse(v).Matches(b, ctx ?? new Query.Context { Data = GameData.Current });
                default: return false;
            }
        }

        public override string ToString() => $"{When} \"{Value}\"  →  {Category} › {Sub}";

        /// <summary>Where a blueprint should go: the first matching rule, else the built-in guess. Also says which.</summary>
        public static (string Category, string Sub, SortRule Rule) Place(BlueprintInfo b, IEnumerable<SortRule> rules, Query.Context ctx = null)
        {
            foreach (var r in rules ?? Enumerable.Empty<SortRule>())
                if (!string.IsNullOrWhiteSpace(r.Category) && r.Matches(b, ctx))
                    return (r.Category.Trim(), string.IsNullOrWhiteSpace(r.Sub) ? "General" : r.Sub.Trim(), r);
            var (c, s) = Names.Suggest(b);
            return (c, s, null);
        }
    }
}
