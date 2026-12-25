using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace AceBlueprints.Core
{
    /// <summary>How properties are written in this part of the save.</summary>
    public sealed class PropContext
    {
        /// <summary>1.1+ saves: property tags carry the full type tree (UE 5.4 style).</summary>
        public bool CompleteTags;
        /// <summary>Object save version; below 53 an array of structs carries an inner struct tag.</summary>
        public int ObjectVersion;
    }

    /// <summary>Type of a property, as a tree: e.g. ArrayProperty(StructProperty(BlueprintCategoryRecord)).</summary>
    public sealed class TypeNode
    {
        public string Name = "";
        public List<TypeNode> Children = new List<TypeNode>();
        public TypeNode() { }
        public TypeNode(string name, params TypeNode[] kids) { Name = name; Children.AddRange(kids); }
        public TypeNode Child(int i) => i < Children.Count ? Children[i] : null;
        public TypeNode Clone() => new TypeNode(Name, Children.Select(c => c.Clone()).ToArray());
        public static TypeNode Read(BinReader r)
        {
            var n = new TypeNode { Name = r.Str() };
            int c = r.I32();
            if (c < 0 || c > 64) throw new InvalidDataException("Bad property type tree.");
            for (int i = 0; i < c; i++) n.Children.Add(Read(r));
            return n;
        }
        public void Write(BinWriter w)
        {
            w.Str(Name); w.I32(Children.Count);
            foreach (var c in Children) c.Write(w);
        }
        public override string ToString() => Children.Count == 0 ? Name : Name + "(" + string.Join(",", Children) + ")";
    }

    /// <summary>
    /// One property: its tag and its value. Values we understand are parsed so they can be changed;
    /// anything else is kept as the exact bytes it was read from, so it is written back untouched.
    /// </summary>
    public sealed class Prop
    {
        public string Name;
        public TypeNode Type;            // complete type tree (built from the old tag for older saves)
        public int Index;
        public byte Flags;               // new-style tag flags
        public byte[] PropGuid;          // 16 bytes or null
        // old-style tag extras
        public byte[] StructGuid;        // 16 bytes (StructProperty)
        public string EnumName;          // Byte/Enum property enum name
        public bool BoolValue;

        // value
        public object Value;             // string, int, float, bool, byte[] raw, PropList (struct), List<object> (array), TextValue
        public bool Raw;                 // Value is byte[] of the exact value bytes
        public Prop InnerStructTag;      // arrays of structs in old saves

        public string TypeName => Type?.Name ?? "";

        public Prop Clone()
        {
            var p = (Prop)MemberwiseClone();
            p.Type = Type?.Clone();
            p.Value = CloneValue(Value);
            p.InnerStructTag = InnerStructTag?.Clone();
            return p;
        }
        static object CloneValue(object v)
        {
            switch (v)
            {
                case PropList pl: return pl.Clone();
                case List<object> l: return l.Select(CloneValue).ToList();
                case byte[] b: return (byte[])b.Clone();
                case TextValue t: return t.Clone();
                default: return v;
            }
        }
    }

    /// <summary>FText value. We fully understand the simple kinds; others are kept raw.</summary>
    public sealed class TextValue
    {
        public uint Flags;
        public sbyte History;            // -1 = none (culture invariant), 0 = base
        public string Namespace = "", Key = "", Text = "";
        public bool HasInvariant = true;
        public byte[] RawRest;           // other history kinds: bytes after the history byte
        public TextValue Clone() => (TextValue)MemberwiseClone();
        public string Display => RawRest != null ? "(text)" : Text;

        public static TextValue Read(BinReader r, int end)
        {
            var t = new TextValue { Flags = r.U32(), History = r.I8() };
            if (t.History == 0) { t.Namespace = r.Str(); t.Key = r.Str(); t.Text = r.Str(); }
            else if (t.History == -1) { t.HasInvariant = r.I32() == 1; if (t.HasInvariant) t.Text = r.Str(); }
            else { t.RawRest = r.Bytes(end - r.Pos); }
            return t;
        }
        public void Write(BinWriter w)
        {
            w.U32(Flags); w.I8(History);
            if (History == 0) { w.Str(Namespace); w.Str(Key); w.Str(Text); }
            else if (History == -1) { w.I32(HasInvariant ? 1 : 0); if (HasInvariant) w.Str(Text); }
            else w.Bytes(RawRest);
        }
        /// <summary>Set the shown text. Turns the value into a plain culture-invariant text.</summary>
        public void Set(string s)
        {
            Text = s;
            if (History != 0) { History = -1; HasInvariant = true; RawRest = null; }
        }
    }

    /// <summary>A "None"-terminated list of properties (an object's or a struct's).</summary>
    public sealed class PropList
    {
        public List<Prop> Items = new List<Prop>();
        public PropList Clone() => new PropList { Items = Items.Select(p => p.Clone()).ToList() };
        public Prop Get(string name) => Items.FirstOrDefault(p => p.Name == name);
        public Prop FirstOfType(string type) => Items.FirstOrDefault(p => p.TypeName == type);

        public static PropList Read(BinReader r, PropContext ctx)
        {
            var list = new PropList();
            while (true)
            {
                var p = ReadTag(r, ctx);
                if (p == null) break;
                list.Items.Add(p);
            }
            return list;
        }

        /// <summary>Read one property tag + value (null at "None").</summary>
        public static Prop ReadOne(BinReader r, PropContext ctx) => ReadTag(r, ctx);

        // Returns null for the "None" terminator. Reads the value too.
        static Prop ReadTag(BinReader r, PropContext ctx)
        {
            string name = r.Str();
            if (name == "None" || name == "") return null;
            var p = new Prop { Name = name };
            int size;
            if (ctx.CompleteTags)
            {
                p.Type = TypeNode.Read(r);
                size = r.I32();
                p.Flags = r.U8();
                if ((p.Flags & 1) != 0) p.Index = r.I32();
                if ((p.Flags & 2) != 0) p.PropGuid = r.Bytes(16);
                p.BoolValue = (p.Flags & 0x10) != 0;
            }
            else
            {
                string type = r.Str();
                size = r.I32();
                p.Index = r.I32();
                p.Type = new TypeNode(type);
                switch (type)
                {
                    case "ArrayProperty":
                    case "SetProperty":
                        p.Type.Children.Add(new TypeNode(r.Str())); break;
                    case "StructProperty":
                        p.Type.Children.Add(new TypeNode(r.Str())); p.StructGuid = r.Bytes(16); break;
                    case "BoolProperty":
                        p.BoolValue = r.U8() != 0; break;
                    case "ByteProperty":
                    case "EnumProperty":
                        p.EnumName = r.Str(); break;
                    case "MapProperty":
                        p.Type.Children.Add(new TypeNode(r.Str())); p.Type.Children.Add(new TypeNode(r.Str())); break;
                }
                if (r.U8() == 1) p.PropGuid = r.Bytes(16);
            }
            int start = r.Pos, end = start + size;
            if (size < 0 || end > r.Length) throw new InvalidDataException($"Property {name} runs past the end of its object.");
            try
            {
                ReadValue(r, p, ctx, size);
                if (r.Pos != end) throw new InvalidDataException("size mismatch");
            }
            catch (Exception)
            {
                // Anything we can't follow is kept byte for byte.
                r.Pos = start;
                p.Value = r.Bytes(size); p.Raw = true; p.InnerStructTag = null;
            }
            return p;
        }

        static void ReadValue(BinReader r, Prop p, PropContext ctx, int size)
        {
            int end = r.Pos + size;
            switch (p.TypeName)
            {
                case "BoolProperty": p.Value = p.BoolValue; if (size != 0) throw new InvalidDataException(); return;
                case "IntProperty": p.Value = r.I32(); return;
                case "FloatProperty": p.Value = r.F32(); return;
                case "StrProperty":
                case "NameProperty": p.Value = r.Str(); return;
                case "TextProperty": p.Value = TextValue.Read(r, end); return;
                case "StructProperty":
                    {
                        string sname = ShortStruct(p.Type.Child(0));
                        if (IsNativeStruct(sname)) { p.Value = r.Bytes(size); p.Raw = true; return; }
                        p.Value = Read(r, ctx); return;
                    }
                case "ArrayProperty":
                    {
                        string inner = p.Type.Child(0)?.Name ?? "";
                        int count = r.I32();
                        var vals = new List<object>();
                        switch (inner)
                        {
                            case "StrProperty":
                            case "NameProperty":
                                for (int i = 0; i < count; i++) vals.Add(r.Str());
                                break;
                            case "IntProperty":
                                for (int i = 0; i < count; i++) vals.Add(r.I32());
                                break;
                            case "TextProperty":
                                for (int i = 0; i < count; i++) vals.Add(TextValue.Read(r, end));
                                break;
                            case "StructProperty":
                                {
                                    TypeNode structType = p.Type.Child(0).Child(0);
                                    if (ctx.ObjectVersion < 53 || !ctx.CompleteTags)
                                    {
                                        // older saves: an inner tag names the struct; it's followed by the elements
                                        var it = new Prop { Name = r.Str() };
                                        string t = r.Str();
                                        r.I32(); // total element size, rewritten on save
                                        it.Index = r.I32();
                                        it.Type = new TypeNode(t, new TypeNode(r.Str()));
                                        it.StructGuid = r.Bytes(16);
                                        if (r.U8() == 1) it.PropGuid = r.Bytes(16);
                                        p.InnerStructTag = it;
                                        structType = it.Type.Child(0);
                                    }
                                    if (IsNativeStruct(ShortStruct(structType))) throw new InvalidDataException("native struct array");
                                    for (int i = 0; i < count; i++) vals.Add(Read(r, ctx));
                                    break;
                                }
                            default:
                                throw new InvalidDataException("array kind not handled");
                        }
                        p.Value = vals;
                        return;
                    }
                default:
                    p.Value = r.Bytes(size); p.Raw = true; return;
            }
        }

        static string ShortStruct(TypeNode n)
        {
            string s = n?.Name ?? "";
            int dot = s.LastIndexOf('.');
            return dot >= 0 ? s.Substring(dot + 1) : s;
        }

        // Structs written as plain binary rather than as a property list.
        static readonly HashSet<string> Native = new HashSet<string> {
            "Color","IntPoint","LinearColor","Vector2D","Vector","Rotator","Quat","Vector4","Vector4D","Box",
            "RailroadTrackPosition","TimerHandle","Guid","ClientIdentityInfo","InventoryItem","FluidBox","SlateBrush",
            "DateTime","UniqueNetIdRepl","PlayerInfoHandle","FICFrameRange","LBBalancerIndexing","FINNetworkTrace",
            "FIRTrace","FINGPUT1BufferPixel","FIRInstancedStruct","FINLuaProcessorStateStorage","FINLuaRuntimePersistenceState",
            "IntVector","SoftClassPath","Transform","Vector_NetQuantize","FrameNumber","TopLevelAssetPath"
        };
        static bool IsNativeStruct(string s) => Native.Contains(s);

        // ---- writing ----

        public void Write(BinWriter w, PropContext ctx)
        {
            foreach (var p in Items) WriteProp(w, p, ctx);
            w.Str("None");
        }

        static void WriteProp(BinWriter w, Prop p, PropContext ctx)
        {
            w.Str(p.Name);
            int sizeAt;
            if (ctx.CompleteTags)
            {
                p.Type.Write(w);
                sizeAt = w.Pos; w.I32(0);
                byte flags = p.Flags;
                if (p.TypeName == "BoolProperty") flags = (byte)(p.Value is bool b && b ? (flags | 0x10) : (flags & ~0x10));
                w.U8(flags);
                if ((flags & 1) != 0) w.I32(p.Index);
                if ((flags & 2) != 0) w.Bytes(p.PropGuid);
            }
            else
            {
                w.Str(p.TypeName);
                sizeAt = w.Pos; w.I32(0);
                w.I32(p.Index);
                switch (p.TypeName)
                {
                    case "ArrayProperty":
                    case "SetProperty": w.Str(p.Type.Child(0).Name); break;
                    case "StructProperty": w.Str(p.Type.Child(0).Name); w.Bytes(p.StructGuid ?? new byte[16]); break;
                    case "BoolProperty": w.U8((byte)(p.Value is bool b && b ? 1 : 0)); break;
                    case "ByteProperty":
                    case "EnumProperty": w.Str(p.EnumName); break;
                    case "MapProperty": w.Str(p.Type.Child(0).Name); w.Str(p.Type.Child(1).Name); break;
                }
                if (p.PropGuid != null) { w.U8(1); w.Bytes(p.PropGuid); } else w.U8(0);
            }
            int start = w.Pos;
            WriteValue(w, p, ctx);
            w.PatchI32(sizeAt, w.Pos - start);
        }

        static void WriteValue(BinWriter w, Prop p, PropContext ctx)
        {
            if (p.Raw) { w.Bytes((byte[])p.Value); return; }
            switch (p.Value)
            {
                case bool _: return; // value lives in the tag
                case int i: w.I32(i); return;
                case float f: w.F32(f); return;
                case string s: w.Str(s); return;
                case TextValue t: t.Write(w); return;
                case PropList pl: pl.Write(w, ctx); return;
                case List<object> vals:
                    {
                        w.I32(vals.Count);
                        int innerSizeAt = -1, innerStart = 0;
                        if (p.InnerStructTag != null)
                        {
                            var it = p.InnerStructTag;
                            w.Str(it.Name); w.Str(it.TypeName);
                            innerSizeAt = w.Pos; w.I32(0);
                            w.I32(it.Index);
                            w.Str(it.Type.Child(0).Name);
                            w.Bytes(it.StructGuid ?? new byte[16]);
                            if (it.PropGuid != null) { w.U8(1); w.Bytes(it.PropGuid); } else w.U8(0);
                            innerStart = w.Pos;
                        }
                        foreach (var v in vals)
                        {
                            switch (v)
                            {
                                case string s: w.Str(s); break;
                                case int i: w.I32(i); break;
                                case TextValue t: t.Write(w); break;
                                case PropList pl: pl.Write(w, ctx); break;
                                default: throw new InvalidOperationException("Unknown array element.");
                            }
                        }
                        if (innerSizeAt >= 0) w.PatchI32(innerSizeAt, w.Pos - innerStart);
                        return;
                    }
                default: throw new InvalidOperationException($"Can't write property {p.Name}.");
            }
        }
    }
}
