using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;

namespace AceBlueprints.Core
{
    /// <summary>
    /// The zlib chunk stream used by .sav bodies and .sbp bodies.
    /// Each chunk: tag (4), header version (4), max chunk size (8), [algorithm byte if v2],
    /// compressed size (8), uncompressed size (8), compressed size (8), uncompressed size (8), zlib data.
    /// </summary>
    public sealed class ChunkInfo
    {
        public uint PackageTag;
        public uint HeaderVersion;   // 0 = v1 (48 byte header), 0x22222222 = v2 (49 byte header)
        public int MaxChunkSize;
        public byte Algorithm = 3;
    }

    public static class Chunks
    {
        public const uint HeaderV2 = 0x22222222;

        public static byte[] Inflate(byte[] file, int start, out ChunkInfo info)
        {
            info = null;
            var parts = new List<byte[]>();
            int total = 0;
            int p = start;
            while (p < file.Length)
            {
                if (file.Length - p < 48) throw new InvalidDataException("Broken compressed chunk header.");
                uint tag = BitConverter.ToUInt32(file, p);
                uint ver = BitConverter.ToUInt32(file, p + 4);
                bool v2 = ver == HeaderV2;
                int hsize = v2 ? 49 : 48;
                if (info == null)
                {
                    info = new ChunkInfo { PackageTag = tag, HeaderVersion = ver, MaxChunkSize = BitConverter.ToInt32(file, p + 8) };
                    if (v2) info.Algorithm = file[p + 16];
                }
                if (tag != info.PackageTag) throw new InvalidDataException($"Chunk at byte {p} has the wrong tag.");
                int uncompressed = (int)BitConverter.ToInt64(file, p + (v2 ? 25 : 24));
                int compressed = (int)BitConverter.ToInt64(file, p + (v2 ? 33 : 32));
                p += hsize;
                if (compressed < 0 || p + compressed > file.Length) throw new InvalidDataException("Compressed chunk runs past the end of the file.");
                var outBuf = new byte[uncompressed];
                using (var z = new ZLibStream(new MemoryStream(file, p, compressed), CompressionMode.Decompress))
                {
                    int got = 0;
                    while (got < uncompressed)
                    {
                        int n = z.Read(outBuf, got, uncompressed - got);
                        if (n <= 0) throw new InvalidDataException("Chunk ended early while unpacking.");
                        got += n;
                    }
                }
                parts.Add(outBuf);
                total += uncompressed;
                p += compressed;
            }
            if (info == null) throw new InvalidDataException("No compressed data found.");
            var all = new byte[total];
            int o = 0;
            foreach (var part in parts) { Buffer.BlockCopy(part, 0, all, o, part.Length); o += part.Length; }
            return all;
        }

        public static byte[] Deflate(byte[] body, ChunkInfo info)
        {
            bool v2 = info.HeaderVersion == HeaderV2;
            int max = info.MaxChunkSize > 0 ? info.MaxChunkSize : 131072;
            int count = (body.Length + max - 1) / max;
            var parts = new byte[count][];
            // chunks are independent, so pack them in parallel (big saves are hundreds of MB)
            System.Threading.Tasks.Parallel.For(0, count, k =>
            {
                int p = k * max;
                int n = Math.Min(max, body.Length - p);
                var cms = new MemoryStream();
                using (var z = new ZLibStream(cms, CompressionLevel.Optimal, true)) z.Write(body, p, n);
                var comp = cms.ToArray();
                var h = new BinWriter();
                h.U32(info.PackageTag);
                h.U32(info.HeaderVersion);
                h.I32(max); h.I32(0);
                if (v2) h.U8(info.Algorithm);
                h.I32(comp.Length); h.I32(0);
                h.I32(n); h.I32(0);
                h.I32(comp.Length); h.I32(0);
                h.I32(n); h.I32(0);
                var head = h.ToArray();
                var all = new byte[head.Length + comp.Length];
                Buffer.BlockCopy(head, 0, all, 0, head.Length);
                Buffer.BlockCopy(comp, 0, all, head.Length, comp.Length);
                parts[k] = all;
            });
            var outMs = new MemoryStream();
            foreach (var part in parts) outMs.Write(part);
            return outMs.ToArray();
        }
    }
}
