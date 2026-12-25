using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace AceBlueprints.Core
{
    /// <summary>
    /// A Satisfactory .sav file, opened only far enough to read and change the blueprint menu
    /// (the FGBlueprintSubsystem actor's mBlueprintCategoryRecords). Everything else in the save is
    /// copied through byte for byte.
    /// </summary>
    public sealed class SaveFile
    {
        public string Path;
        public int HeaderType, SaveVersion, BuildVersion;
        public string SaveName = "", MapName = "", SessionName = "";
        public DateTime SavedUtc;

        byte[] file;
        int headerEnd;
        ChunkInfo chunkInfo;
        byte[] body;

        // where the blueprint subsystem sits in the body
        int dataBlobLenPos = -1, objSizePos = -1, propStart = -1, propEnd = -1;
        PropContext ctx;
        Prop categoriesProp;
        public bool HasSubsystem => objSizePos >= 0;
        public bool HasCategories => categoriesProp != null;
        public Prop CategoriesProp => categoriesProp;
        public string Problem;   // why the menu couldn't be read, if it couldn't

        /// <summary>Read only the header (fast; for listing saves).</summary>
        public static SaveFile ReadHeader(string path)
        {
            var s = new SaveFile { Path = path };
            using (var fs = File.OpenRead(path))
            {
                // the header is small, but a modded save's mod list can make it longer
                foreach (int want in new[] { 1 << 16, 1 << 22 })
                {
                    int n = (int)Math.Min(fs.Length, want);
                    var buf = new byte[n];
                    fs.Position = 0;
                    fs.ReadExactly(buf, 0, n);
                    s.file = buf;
                    try { s.ParseHeader(); break; }
                    catch (InvalidDataException) when (n < fs.Length && want < (1 << 22)) { }
                }
            }
            s.file = null;
            return s;
        }

        public static SaveFile Open(string path)
        {
            var s = new SaveFile { Path = path, file = File.ReadAllBytes(path) };
            s.ParseHeader();
            s.body = Chunks.Inflate(s.file, s.headerEnd, out s.chunkInfo);
            try { s.FindSubsystem(); }
            catch (Exception e) { s.Problem = e.Message; s.objSizePos = -1; s.categoriesProp = null; }
            return s;
        }

        void ParseHeader()
        {
            var r = new BinReader(file);
            HeaderType = r.I32(); SaveVersion = r.I32(); BuildVersion = r.I32();
            if (HeaderType >= 14) SaveName = r.Str();
            MapName = r.Str();
            r.Str(); // map options
            SessionName = r.Str();
            r.I32(); // play time
            long ticks = r.I64();
            try { SavedUtc = new DateTime(ticks, DateTimeKind.Utc); } catch { SavedUtc = DateTime.MinValue; }
            r.U8(); // visibility
            if (HeaderType >= 7) r.I32();
            if (HeaderType >= 8) { r.Str(); r.I32(); }
            if (HeaderType >= 10) r.Str();
            if (HeaderType >= 11) r.I32();
            if (HeaderType >= 12) { if (r.I32() == 1) r.Skip(16); } // MD5 hash (valid flag + 16 bytes)
            if (HeaderType >= 13) r.I32();
            headerEnd = r.Pos;
            if (SaveVersion < 37) throw new InvalidDataException("This save is from before Update 8. Load and save it in the current game first.");
        }

        // ---------------- finding the blueprint subsystem ----------------

        static int ReadVersionData(BinReader r)
        {
            r.U32();                 // version of this block
            r.I32(); int ue5 = r.I32();   // package file version UE4, UE5
            r.I32();                 // licensee version
            r.U16(); r.U16(); r.U16(); r.U32(); r.Str();   // engine version
            int n = r.I32();
            if (n < 0 || n > 10000) throw new InvalidDataException("Bad custom version list.");
            r.Skip(n * 20);
            return ue5;
        }

        static void SkipRef(BinReader r) { r.Str(); r.Str(); }

        void FindSubsystem()
        {
            var r = new BinReader(body);
            int declared = r.I32();
            r.I32(); // UE5: high half of the size
            if (declared + 8 != body.Length) throw new InvalidDataException("Save body size doesn't match; the save may be damaged.");
            int headerUe5 = 0;
            if (SaveVersion >= 53) headerUe5 = ReadVersionData(r);
            if (SaveVersion >= 38)
            {
                int grids = r.I32();
                for (int g = 0; g < grids; g++)
                {
                    r.Str(); r.I32(); r.U32();
                    uint kids = r.U32();
                    for (uint k = 0; k < kids; k++) { r.Str(); r.U32(); }
                }
            }
            int levelCount = r.I32();
            for (int i = 0; i <= levelCount; i++)
            {
                bool persistent = i == levelCount;
                if (!persistent) r.Str();
                int tocLen = r.I32(); r.I32();
                int tocPos = r.Pos; r.Skip(tocLen);
                int dataLenPos = r.Pos;
                int dataLen = r.I32(); r.I32();
                int dataPos = r.Pos; r.Skip(dataLen);
                if (!persistent)
                {
                    if (SaveVersion >= 51) r.I32();
                    int n = r.I32(); for (int k = 0; k < n; k++) SkipRef(r);
                    if (SaveVersion >= 53 && r.I32() >= 1) ReadVersionData(r);
                    continue;
                }
                // persistent level: look through the object headers
                var tr = new BinReader(body, tocPos);
                int count = tr.I32();
                int found = -1;
                for (int k = 0; k < count; k++)
                {
                    int kind = tr.I32();
                    string type = tr.Str(); tr.Str(); string inst = tr.Str();
                    if (SaveVersion >= 49) tr.U32();
                    if (kind == 1) { tr.I32(); tr.Skip(40); tr.I32(); }
                    else tr.Str();
                    // the game's class really is spelled "BP_BlueprintSusbystem"
                    if (found < 0 && kind == 1 && (type.EndsWith("BP_BlueprintSusbystem_C", StringComparison.Ordinal)
                        || type.EndsWith("BP_BlueprintSubsystem_C", StringComparison.Ordinal)
                        || inst.EndsWith("PersistentLevel.BlueprintSubsystem", StringComparison.Ordinal)))
                        found = k;
                }
                if (found < 0) throw new InvalidDataException("This save has no blueprint menu yet. Open the blueprint menu in game, save, and try again.");
                // walk the object contents to the one we want
                var dr = new BinReader(body, dataPos);
                int dcount = dr.I32();
                if (dcount != count) throw new InvalidDataException("Object counts don't match; the save may be damaged.");
                for (int k = 0; k < count; k++)
                {
                    int objVersion = SaveVersion;
                    if (SaveVersion >= 38) { objVersion = dr.I32(); dr.I32(); }
                    int sizePos = dr.Pos;
                    int size = dr.I32();
                    int objStart = dr.Pos;
                    dr.Skip(size);
                    int ue5 = headerUe5;
                    if (objVersion >= 53 && dr.I32() == 1) ue5 = ReadVersionData(dr);
                    if (k != found) continue;

                    dataBlobLenPos = dataLenPos;
                    objSizePos = sizePos;
                    ctx = new PropContext { CompleteTags = objVersion >= 53 && ue5 >= 1012, ObjectVersion = objVersion };
                    var or = new BinReader(body, objStart);
                    SkipRef(or);                                // parent
                    int comps = or.I32(); for (int c = 0; c < comps; c++) SkipRef(or);
                    if (ctx.CompleteTags) or.U8();              // serialization control
                    int listStart = or.Pos;
                    var props = PropList.Read(or, ctx);
                    // locate the bytes of mBlueprintCategoryRecords inside this object
                    categoriesProp = props.Get("mBlueprintCategoryRecords");
                    if (categoriesProp == null) throw new InvalidDataException("No blueprint categories in this save yet. Make a category in game, save, and try again.");
                    if (categoriesProp.Raw || !(categoriesProp.Value is List<object>)) throw new InvalidDataException("The blueprint menu in this save is in a format this app doesn't understand yet.");
                    // find byte span by re-reading tags one by one
                    var sr = new BinReader(body, listStart);
                    foreach (var p in props.Items)
                    {
                        int before = sr.Pos;
                        SkipOne(sr, ctx);
                        if (ReferenceEquals(p, categoriesProp)) { propStart = before; propEnd = sr.Pos; break; }
                    }
                    if (propStart < 0) throw new InvalidDataException("Couldn't find the category list bytes.");
                    break;
                }
                break;
            }
        }

        // Step over one tagged property (to measure where a property's bytes start and end).
        static void SkipOne(BinReader r, PropContext ctx)
        {
            var tmp = new BinReader(r.Data, r.Pos);
            string name = tmp.Str();
            if (ctx.CompleteTags)
            {
                TypeNode.Read(tmp);
                int size = tmp.I32();
                byte flags = tmp.U8();
                if ((flags & 1) != 0) tmp.I32();
                if ((flags & 2) != 0) tmp.Skip(16);
                tmp.Skip(size);
            }
            else
            {
                string type = tmp.Str();
                int size = tmp.I32();
                tmp.I32();
                switch (type)
                {
                    case "ArrayProperty": case "SetProperty": tmp.Str(); break;
                    case "StructProperty": tmp.Str(); tmp.Skip(16); break;
                    case "BoolProperty": tmp.U8(); break;
                    case "ByteProperty": case "EnumProperty": tmp.Str(); break;
                    case "MapProperty": tmp.Str(); tmp.Str(); break;
                }
                if (tmp.U8() == 1) tmp.Skip(16);
                tmp.Skip(size);
            }
            r.Pos = tmp.Pos;
        }

        // ---------------- the menu model ----------------

        public List<BpCategory> ReadCategories()
        {
            var list = new List<BpCategory>();
            if (categoriesProp == null) return list;
            foreach (var o in (List<object>)categoriesProp.Value)
                if (o is PropList pl) list.Add(BpCategory.From(pl));
            return list;
        }

        /// <summary>Write the menu back into the save body (in memory). Call Save to write the file.</summary>
        public void WriteCategories(List<BpCategory> cats)
        {
            if (categoriesProp == null) throw new InvalidOperationException(Problem ?? "No blueprint menu in this save.");
            var template = ((List<object>)categoriesProp.Value).OfType<PropList>().ToList();
            var newVals = new List<object>();
            foreach (var c in cats) newVals.Add(c.ToProps(template));
            categoriesProp.Value = newVals;

            var w = new BinWriter();
            new PropList { Items = { categoriesProp } }.Write(w, ctx);
            var bytes = w.ToArray();
            // drop the trailing "None" (5 + 4 bytes) that PropList.Write adds
            int noneLen = 4 + 5;
            var propBytes = new byte[bytes.Length - noneLen];
            Buffer.BlockCopy(bytes, 0, propBytes, 0, propBytes.Length);

            int oldLen = propEnd - propStart;
            int delta = propBytes.Length - oldLen;
            var nb = new byte[body.Length + delta];
            Buffer.BlockCopy(body, 0, nb, 0, propStart);
            Buffer.BlockCopy(propBytes, 0, nb, propStart, propBytes.Length);
            Buffer.BlockCopy(body, propEnd, nb, propStart + propBytes.Length, body.Length - propEnd);
            AddI32(nb, 0, delta);               // whole body size
            AddI32(nb, dataBlobLenPos, delta);  // persistent level object data size
            AddI32(nb, objSizePos, delta);      // this object's size
            body = nb;
            propEnd = propStart + propBytes.Length;
        }

        static void AddI32(byte[] b, int at, int delta)
        {
            int v = BitConverter.ToInt32(b, at) + delta;
            BitConverter.GetBytes(v).CopyTo(b, at);
        }

        /// <summary>The whole file as it would be written now.</summary>
        public byte[] Build()
        {
            var comp = Chunks.Deflate(body, chunkInfo);
            var outb = new byte[headerEnd + comp.Length];
            Buffer.BlockCopy(file, 0, outb, 0, headerEnd);
            Buffer.BlockCopy(comp, 0, outb, headerEnd, comp.Length);
            return outb;
        }

        /// <summary>Uncompressed body, for tests.</summary>
        public byte[] Body => body;

        /// <summary>Write the save. The caller makes the backup first.</summary>
        public void SaveTo(string path)
        {
            var bytes = Build();
            // check what we wrote reads back the same way before replacing anything
            var tmp = path + ".acetmp";
            File.WriteAllBytes(tmp, bytes);
            var check = Open(tmp);
            if (!check.HasCategories) { File.Delete(tmp); throw new InvalidDataException("The changed save didn't read back correctly, so it was not written. " + check.Problem); }
            var a = check.ReadCategories(); var b = ReadCategories();
            if (!BpCategory.SameMenu(a, b)) { File.Delete(tmp); throw new InvalidDataException("The changed save didn't read back the same, so it was not written."); }
            if (File.Exists(path)) File.Replace(tmp, path, null);
            else File.Move(tmp, path);
        }
    }
}
