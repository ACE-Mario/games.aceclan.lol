using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json.Nodes;
using CUE4Parse.UE4.Assets.Exports.Material;
using CUE4Parse.UE4.Assets.Exports.StaticMesh;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse.UE4.Objects.Core.Math;
using CUE4Parse.UE4.Objects.UObject;
using CUE4Parse_Conversion.Dto;
using CUE4Parse_Conversion.Meshes;
using CUE4Parse_Conversion.Options;
using CUE4Parse_Conversion.Textures;
using SkiaSharp;

namespace AceBlueprints.Models
{
    /// <summary>
    /// Merges several Unreal static meshes (each with its transform in the actor's frame) into one binary glTF:
    /// one primitive per material, base colour texture embedded as JPEG/PNG. Unreal (x, y, z) cm -> glTF (x, z, y) / 100.
    /// </summary>
    sealed class GlbWriter
    {
        const int MaxTris = 150_000;
        const int TexSize = 512;

        sealed class Prim { public List<float> Pos = new(), Nrm = new(), Uv = new(); public List<uint> Idx = new(); }
        // Paint = the game tints this material with the part's paint (its material has the paint colour parameters);
        // Glass = see-through (translucent, glass colour); Mask = the game's paint mask texture (AOMasks: red = ambient
        // occlusion, green/blue = where primary/secondary paint goes), written as the glTF occlusion texture.
        sealed class Mat { public string Name; public int Image = -1, Mask = -1; public float[] Color = { 1, 1, 1, 1 }; public bool Blend, Paint, Glass; public Prim Prim = new(); }

        readonly Dictionary<string, Mat> mats = new(StringComparer.OrdinalIgnoreCase);
        readonly List<(byte[] Data, string Mime)> images = new();
        readonly Dictionary<string, int> imageByTex = new(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string, StaticMeshDto> meshes = new(StringComparer.OrdinalIgnoreCase);
        public int Triangles { get; private set; }
        public int Textures => images.Count;

        public void Add(UStaticMesh mesh, FTransform xf)
        {
            string key = mesh.GetPathName();
            if (!meshes.TryGetValue(key, out var dto))
            {
                if (!MeshConverter.TryConvert(mesh, out dto, EMeshQuality.All, ENaniteMeshFormat.NoNanite, null)) dto = null;
                meshes[key] = dto;
            }
            if (dto == null || dto.LODs == null || dto.LODs.Count == 0) return;
            var lod = dto.LODs.FirstOrDefault(l => l.Indices != null && l.Indices.Length / 3 <= MaxTris) ?? dto.LODs.OrderBy(l => l.Indices?.Length ?? int.MaxValue).First();
            if (lod.Vertices == null || lod.Indices == null) return;
            bool mirror = xf.Scale3D.X * xf.Scale3D.Y * xf.Scale3D.Z < 0;
            foreach (var sec in lod.Sections ?? Array.Empty<MeshSectionDto>())
            {
                if (sec.IsDisabled || sec.NumFaces <= 0) continue;
                var mdto = dto.GetMaterial(sec);
                var mat = MaterialFor(mdto?.Material, mdto?.Name ?? ("mat" + sec.MaterialIndex));
                var pr = mat.Prim;
                var remap = new Dictionary<uint, uint>();
                for (int f = 0; f < sec.NumFaces; f++)
                {
                    uint a = lod.Indices[sec.FirstIndex + f * 3], b = lod.Indices[sec.FirstIndex + f * 3 + 1], c = lod.Indices[sec.FirstIndex + f * 3 + 2];
                    uint A = Vert(pr, remap, lod.Vertices, a, xf), B = Vert(pr, remap, lod.Vertices, b, xf), C = Vert(pr, remap, lod.Vertices, c, xf);
                    // Unreal's front faces are clockwise in its left-handed frame; swapping Y and Z makes them
                    // counter-clockwise in glTF's, so the order stays (and flips for a mirrored part)
                    if (mirror) { pr.Idx.Add(A); pr.Idx.Add(C); pr.Idx.Add(B); }
                    else { pr.Idx.Add(A); pr.Idx.Add(B); pr.Idx.Add(C); }
                    Triangles++;
                }
            }
        }

        static uint Vert(Prim pr, Dictionary<uint, uint> remap, MeshVertex[] verts, uint i, FTransform xf)
        {
            if (remap.TryGetValue(i, out var o)) return o;
            var v = verts[i];
            var p = xf.TransformPosition(v.Position);
            var n = xf.TransformVectorNoScale(new FVector(v.Normal.X, v.Normal.Y, v.Normal.Z));
            float len = MathF.Sqrt(n.X * n.X + n.Y * n.Y + n.Z * n.Z);
            if (len < 1e-6f) { n = new FVector(0, 0, 1); len = 1; }
            o = (uint)(pr.Pos.Count / 3);
            pr.Pos.Add(p.X / 100f); pr.Pos.Add(p.Z / 100f); pr.Pos.Add(p.Y / 100f);
            pr.Nrm.Add(n.X / len); pr.Nrm.Add(n.Z / len); pr.Nrm.Add(n.Y / len);
            pr.Uv.Add(v.Uv.U); pr.Uv.Add(v.Uv.V);
            remap[i] = o;
            return o;
        }

        static readonly System.Text.RegularExpressions.Regex DiffuseName = new("albedo|basecolou?r|diffuse|_bc$|_d$|_alb", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

        Mat MaterialFor(FPackageIndex mi, string name)
        {
            string key = mi != null && !mi.IsNull ? (mi.ResolvedObject?.GetPathName() ?? name) : name;
            if (mats.TryGetValue(key, out var m)) return m;
            m = new Mat { Name = name };
            mats[key] = m;
            try
            {
                if (mi != null && !mi.IsNull && mi.TryLoad(out var obj) && obj is UMaterialInterface mat)
                {
                    var prm = new CMaterialParams2();
                    mat.GetParams(prm, EMaterialDepth.AllLayers);
                    m.Blend = prm.IsTranslucent;
                    UTexture tex = null;
                    foreach (var names in CMaterialParams2.Diffuse) if (prm.TryGetTexture2d(out tex, names)) break; else tex = null;
                    if (tex == null) tex = prm.Textures.Where(kv => DiffuseName.IsMatch(kv.Key) || (kv.Value is UTexture tx && DiffuseName.IsMatch(tx.Name))).Select(kv => kv.Value as UTexture).FirstOrDefault(t => t != null);
                    if (tex != null) m.Image = Image(tex);
                    // paint: the factory materials carry PrimaryPaintMetal_Color(_R/_G/_B); glass: translucent + GlassColor
                    bool HasParam(string n) => prm.Colors.ContainsKey(n) || prm.Scalars.ContainsKey(n + "_R");
                    m.Glass = prm.IsTranslucent && (prm.Colors.ContainsKey("GlassColor") || (mat.GetPathName() ?? "").Contains("Glass", StringComparison.OrdinalIgnoreCase));
                    m.Paint = !m.Glass && (HasParam("PrimaryPaintMetal_Color") || HasParam("PrimaryPaintedMetal_Color") || (prm.Switches.TryGetValue("CanBePainted", out var cbp) && cbp));
                    if (prm.Switches.TryGetValue("CanBePainted", out var cb2) && !cb2) m.Paint = false;
                    UTexture mask = null;
                    foreach (var mn in new[] { "AOMasks", "Masks", "MaskAO" }) if (prm.TryGetTexture2d(out mask, mn)) break; else mask = null;
                    if (mask != null && m.Paint) m.Mask = Image(mask, true);
                    foreach (var names in CMaterialParams2.DiffuseColors)
                        if (prm.TryGetLinearColor(out var c, names)) { m.Color = new[] { c.R, c.G, c.B, 1f }; break; }
                }
            }
            catch (Exception e) { GameModels.Log($"  material {name}: {e.Message}"); }
            return m;
        }

        int Image(UTexture tex, bool data = false)
        {
            string key = tex.GetPathName() + (data ? "#data" : "");
            if (imageByTex.TryGetValue(key, out var i)) return i;
            i = -1;
            try
            {
                var ct = TextureDecoder.Decode(tex, TexSize, new ExportOptions(), default);
                if (ct != null)
                {
                    using var bmp = TextureEncoder.ToSkBitmap(ct);
                    bool alpha = !data && bmp.AlphaType != SKAlphaType.Opaque && HasAlpha(bmp);
                    using var img = SKImage.FromBitmap(bmp);
                    // masks are data, not pictures: PNG so the channels aren't smeared by JPEG
                    using var enc = img.Encode(alpha || data ? SKEncodedImageFormat.Png : SKEncodedImageFormat.Jpeg, 85);
                    if (enc != null) { images.Add((enc.ToArray(), alpha || data ? "image/png" : "image/jpeg")); i = images.Count - 1; }
                }
            }
            catch (Exception e) { GameModels.Log($"  texture {tex.Name}: {e.Message}"); }
            imageByTex[key] = i;
            return i;
        }

        static bool HasAlpha(SKBitmap b)
        {
            for (int y = 0; y < b.Height; y += 4) for (int x = 0; x < b.Width; x += 4) if (b.GetPixel(x, y).Alpha < 250) return true;
            return false;
        }

        public byte[] Build()
        {
            var bin = new MemoryStream();
            var views = new JsonArray(); var accs = new JsonArray(); var prims = new JsonArray();
            var materials = new JsonArray(); var textures = new JsonArray(); var imgs = new JsonArray();

            int View(byte[] data, int? target)
            {
                while (bin.Length % 4 != 0) bin.WriteByte(0);
                var v = new JsonObject { ["buffer"] = 0, ["byteOffset"] = bin.Length, ["byteLength"] = data.Length };
                if (target != null) v["target"] = target.Value;
                bin.Write(data);
                views.Add(v);
                return views.Count - 1;
            }
            int Acc(int view, int compType, int count, string type, float[] min = null, float[] max = null)
            {
                var a = new JsonObject { ["bufferView"] = view, ["componentType"] = compType, ["count"] = count, ["type"] = type };
                if (min != null) { a["min"] = new JsonArray(min.Select(x => (JsonNode)x).ToArray()); a["max"] = new JsonArray(max.Select(x => (JsonNode)x).ToArray()); }
                accs.Add(a);
                return accs.Count - 1;
            }
            static byte[] F(List<float> l) { var b = new byte[l.Count * 4]; Buffer.BlockCopy(l.ToArray(), 0, b, 0, b.Length); return b; }

            foreach (var (data, mime) in images)
            {
                int v = View(data, null);
                imgs.Add(new JsonObject { ["bufferView"] = v, ["mimeType"] = mime });
                textures.Add(new JsonObject { ["source"] = imgs.Count - 1, ["sampler"] = 0 });
            }
            foreach (var m in mats.Values.Where(m => m.Prim.Idx.Count > 0))
            {
                var pbr = new JsonObject { ["metallicFactor"] = 0.1, ["roughnessFactor"] = 0.7, ["baseColorFactor"] = new JsonArray(m.Color.Select(x => (JsonNode)x).ToArray()) };
                if (m.Image >= 0) pbr["baseColorTexture"] = new JsonObject { ["index"] = m.Image };
                var mj = new JsonObject { ["name"] = m.Name, ["pbrMetallicRoughness"] = pbr };
                if (m.Glass) mj["alphaMode"] = "BLEND";
                else if (m.Blend || (m.Image >= 0 && images[m.Image].Mime == "image/png")) { mj["alphaMode"] = m.Blend ? "BLEND" : "MASK"; }
                if (m.Mask >= 0) mj["occlusionTexture"] = new JsonObject { ["index"] = m.Mask };
                // read by viewer/real.js: which parts take paint and which are glass
                mj["extras"] = new JsonObject { ["acePaint"] = m.Paint, ["aceGlass"] = m.Glass, ["aceMask"] = m.Mask >= 0 };
                materials.Add(mj);
                var pr = m.Prim;
                float[] mn = { float.MaxValue, float.MaxValue, float.MaxValue }, mx = { float.MinValue, float.MinValue, float.MinValue };
                for (int i = 0; i < pr.Pos.Count; i++) { int k = i % 3; mn[k] = Math.Min(mn[k], pr.Pos[i]); mx[k] = Math.Max(mx[k], pr.Pos[i]); }
                int n = pr.Pos.Count / 3;
                int pa = Acc(View(F(pr.Pos), 34962), 5126, n, "VEC3", mn, mx);
                int na = Acc(View(F(pr.Nrm), 34962), 5126, n, "VEC3");
                int ua = Acc(View(F(pr.Uv), 34962), 5126, n, "VEC2");
                var ib = new byte[pr.Idx.Count * 4]; Buffer.BlockCopy(pr.Idx.ToArray(), 0, ib, 0, ib.Length);
                int ia = Acc(View(ib, 34963), 5125, pr.Idx.Count, "SCALAR");
                prims.Add(new JsonObject { ["attributes"] = new JsonObject { ["POSITION"] = pa, ["NORMAL"] = na, ["TEXCOORD_0"] = ua }, ["indices"] = ia, ["material"] = materials.Count - 1 });
            }
            while (bin.Length % 4 != 0) bin.WriteByte(0);
            var gltf = new JsonObject
            {
                ["asset"] = new JsonObject { ["version"] = "2.0", ["generator"] = "ACE Blueprint Organiser (local cache, from the player's own game files)" },
                ["scene"] = 0,
                ["scenes"] = new JsonArray(new JsonObject { ["nodes"] = new JsonArray(0) }),
                ["nodes"] = new JsonArray(new JsonObject { ["mesh"] = 0 }),
                ["meshes"] = new JsonArray(new JsonObject { ["primitives"] = prims }),
                ["materials"] = materials,
                ["accessors"] = accs,
                ["bufferViews"] = views,
                ["buffers"] = new JsonArray(new JsonObject { ["byteLength"] = bin.Length }),
            };
            if (imgs.Count > 0) { gltf["images"] = imgs; gltf["textures"] = textures; gltf["samplers"] = new JsonArray(new JsonObject { ["magFilter"] = 9729, ["minFilter"] = 9987, ["wrapS"] = 10497, ["wrapT"] = 10497 }); }
            var json = Encoding.UTF8.GetBytes(gltf.ToJsonString());
            int jl = (json.Length + 3) & ~3;
            var binArr = bin.ToArray();
            using var o = new MemoryStream();
            using var w = new BinaryWriter(o);
            w.Write(0x46546C67u); w.Write(2u); w.Write((uint)(12 + 8 + jl + 8 + binArr.Length));
            w.Write((uint)jl); w.Write(0x4E4F534Au); w.Write(json); for (int i = json.Length; i < jl; i++) w.Write((byte)0x20);
            w.Write((uint)binArr.Length); w.Write(0x004E4942u); w.Write(binArr);
            w.Flush();
            return o.ToArray();
        }
    }
}
