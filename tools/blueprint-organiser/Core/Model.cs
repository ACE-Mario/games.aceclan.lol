using System;
using System.Collections.Generic;
using System.Linq;

namespace AceBlueprints.Core
{
    /// <summary>A sub-category in the in-game blueprint menu, with its blueprints in menu order.</summary>
    public sealed class BpSubCategory
    {
        public string Name = "";
        public float MenuPriority;
        public bool IsUndefined;
        public List<string> Blueprints = new List<string>();
        internal PropList Source;

        internal static BpSubCategory From(PropList pl)
        {
            var s = new BpSubCategory { Source = pl };
            s.Name = Str(pl.Get("SubCategoryName")) ?? "";
            s.MenuPriority = pl.Get("MenuPriority")?.Value is float f ? f : 0;
            s.IsUndefined = Flag(pl.Get("IsUndefined"));
            if (pl.Get("BlueprintNames")?.Value is List<object> names) s.Blueprints = names.Select(n => n is TextValue t ? t.Display : n?.ToString() ?? "").ToList();
            return s;
        }

        internal PropList ToProps(PropList template)
        {
            var pl = (Source ?? template).Clone();
            SetStr(pl.Get("SubCategoryName"), Name);
            SetFloat(pl.Get("MenuPriority"), MenuPriority);
            SetFlag(pl.Get("IsUndefined"), IsUndefined);
            var bn = pl.Get("BlueprintNames");
            if (bn != null && bn.Value is List<object>)
            {
                bool text = bn.Type.Child(0)?.Name == "TextProperty";
                bn.Value = Blueprints.Select(b => text ? (object)new TextValue { History = -1, Text = b } : b).ToList();
            }
            return pl;
        }

        /// <summary>A copy for undo: own name and blueprint list, same layout source (never changed in place).</summary>
        public BpSubCategory Copy() => new BpSubCategory { Name = Name, MenuPriority = MenuPriority, IsUndefined = IsUndefined, Blueprints = new List<string>(Blueprints), Source = Source };

        internal static string Str(Prop p) => p?.Value switch { string s => s, TextValue t => t.Display, _ => null };
        internal static bool Flag(Prop p) => p?.Value switch { bool b => b, byte[] r when r.Length > 0 => r[r.Length - 1] != 0, int i => i != 0, _ => false };
        internal static void SetStr(Prop p, string v)
        {
            if (p == null) return;
            if (p.Value is TextValue t) t.Set(v); else if (!p.Raw) p.Value = v;
        }
        internal static void SetFloat(Prop p, float v) { if (p != null && p.Value is float) p.Value = v; }
        internal static void SetInt(Prop p, int v) { if (p != null && p.Value is int) p.Value = v; }
        internal static void SetFlag(Prop p, bool v)
        {
            if (p == null) return;
            if (p.Value is bool) p.Value = v;
            else if (p.Value is byte[] r && r.Length > 0) { var c = (byte[])r.Clone(); c[c.Length - 1] = (byte)(v ? 1 : 0); p.Value = c; }
            else if (p.Value is int) p.Value = v ? 1 : 0;
        }
    }

    /// <summary>A category in the in-game blueprint menu.</summary>
    public sealed class BpCategory
    {
        public string Name = "";
        public int IconID = -1;
        public float MenuPriority;
        public bool IsUndefined;
        public List<BpSubCategory> Subs = new List<BpSubCategory>();
        internal PropList Source;

        public IEnumerable<string> AllBlueprints => Subs.SelectMany(s => s.Blueprints);

        public static BpCategory From(PropList pl)
        {
            var c = new BpCategory { Source = pl };
            c.Name = BpSubCategory.Str(pl.Get("CategoryName")) ?? "";
            c.IconID = pl.Get("IconID")?.Value is int i ? i : -1;
            c.MenuPriority = pl.Get("MenuPriority")?.Value is float f ? f : 0;
            c.IsUndefined = BpSubCategory.Flag(pl.Get("IsUndefined"));
            if (pl.Get("SubCategoryRecords")?.Value is List<object> subs)
                c.Subs = subs.OfType<PropList>().Select(BpSubCategory.From).ToList();
            return c;
        }

        public PropList ToProps(List<PropList> templates)
        {
            // a new category copies the layout of an existing one, so every field the game expects is there
            var template = Source ?? templates.FirstOrDefault(t => !BpSubCategory.Flag(t.Get("IsUndefined"))) ?? templates[0];
            var pl = template.Clone();
            BpSubCategory.SetStr(pl.Get("CategoryName"), Name);
            BpSubCategory.SetInt(pl.Get("IconID"), IconID);
            BpSubCategory.SetFloat(pl.Get("MenuPriority"), MenuPriority);
            BpSubCategory.SetFlag(pl.Get("IsUndefined"), IsUndefined);
            var subsProp = pl.Get("SubCategoryRecords");
            if (subsProp != null && subsProp.Value is List<object> old)
            {
                var subTemplate = old.OfType<PropList>().FirstOrDefault()
                    ?? templates.SelectMany(t => (t.Get("SubCategoryRecords")?.Value as List<object>)?.OfType<PropList>() ?? Enumerable.Empty<PropList>()).FirstOrDefault();
                if (subTemplate == null && Subs.Count > 0) throw new InvalidOperationException("No sub-category layout to copy from.");
                subsProp.Value = Subs.Select(s => (object)s.ToProps(subTemplate)).ToList();
            }
            return pl;
        }

        /// <summary>A copy for undo (sub-categories copied too; the save's layout source is shared, it is only read).</summary>
        public BpCategory Copy() => new BpCategory { Name = Name, IconID = IconID, MenuPriority = MenuPriority, IsUndefined = IsUndefined, Subs = Subs.Select(x => x.Copy()).ToList(), Source = Source };

        /// <summary>A copy of a whole menu.</summary>
        public static List<BpCategory> CopyMenu(IEnumerable<BpCategory> menu) => menu.Select(c => c.Copy()).ToList();

        /// <summary>True when two menus have the same names, flags and blueprint order.</summary>
        public static bool SameMenu(List<BpCategory> a, List<BpCategory> b)
        {
            if (a.Count != b.Count) return false;
            for (int i = 0; i < a.Count; i++)
            {
                var x = a[i]; var y = b[i];
                if (x.Name != y.Name || x.IsUndefined != y.IsUndefined || x.IconID != y.IconID || x.MenuPriority != y.MenuPriority || x.Subs.Count != y.Subs.Count) return false;
                for (int j = 0; j < x.Subs.Count; j++)
                {
                    var s = x.Subs[j]; var t = y.Subs[j];
                    if (s.Name != t.Name || s.IsUndefined != t.IsUndefined || s.MenuPriority != t.MenuPriority || !s.Blueprints.SequenceEqual(t.Blueprints)) return false;
                }
            }
            return true;
        }

        /// <summary>A fresh sub-category marked as the "Undefined" one.</summary>
        public static BpSubCategory NewSub(string name, bool undefined = false) => new BpSubCategory { Name = name, IsUndefined = undefined, MenuPriority = undefined ? float.MaxValue : 0 };
    }
}
