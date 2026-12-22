using System;
using System.IO;
using System.Text;

namespace AceBlueprints.Core
{
    /// <summary>Little-endian reader over a byte array, with Unreal FString support.</summary>
    public sealed class BinReader
    {
        public readonly byte[] Data;
        public int Pos;
        public BinReader(byte[] data, int pos = 0) { Data = data; Pos = pos; }
        public int Length => Data.Length;
        public bool AtEnd => Pos >= Data.Length;

        void Need(int n)
        {
            if (n < 0 || Pos + n > Data.Length)
                throw new InvalidDataException($"Unexpected end of data at byte {Pos} (wanted {n} more).");
        }
        public byte U8() { Need(1); return Data[Pos++]; }
        public sbyte I8() { Need(1); return (sbyte)Data[Pos++]; }
        public ushort U16() { Need(2); var v = BitConverter.ToUInt16(Data, Pos); Pos += 2; return v; }
        public int I32() { Need(4); var v = BitConverter.ToInt32(Data, Pos); Pos += 4; return v; }
        public uint U32() { Need(4); var v = BitConverter.ToUInt32(Data, Pos); Pos += 4; return v; }
        public long I64() { Need(8); var v = BitConverter.ToInt64(Data, Pos); Pos += 8; return v; }
        public float F32() { Need(4); var v = BitConverter.ToSingle(Data, Pos); Pos += 4; return v; }
        public double F64() { Need(8); var v = BitConverter.ToDouble(Data, Pos); Pos += 8; return v; }
        public byte[] Bytes(int n) { Need(n); var b = new byte[n]; Buffer.BlockCopy(Data, Pos, b, 0, n); Pos += n; return b; }
        public void Skip(int n) { Need(n); Pos += n; }

        public string Str()
        {
            int len = I32();
            if (len == 0) return "";
            if (len > 0)
            {
                if (len > 1 << 24) throw new InvalidDataException($"String too long ({len}) at byte {Pos - 4}.");
                Need(len);
                var s = Encoding.Latin1.GetString(Data, Pos, len - 1);
                Pos += len;
                return s;
            }
            int chars = -len;
            if (chars > 1 << 23) throw new InvalidDataException($"String too long ({chars}) at byte {Pos - 4}.");
            Need(chars * 2);
            var u = Encoding.Unicode.GetString(Data, Pos, (chars - 1) * 2);
            Pos += chars * 2;
            return u;
        }
    }

    /// <summary>Little-endian writer, with Unreal FString support.</summary>
    public sealed class BinWriter
    {
        readonly MemoryStream ms = new MemoryStream();
        public int Pos => (int)ms.Position;
        public void U8(byte v) => ms.WriteByte(v);
        public void I8(sbyte v) => ms.WriteByte((byte)v);
        public void I32(int v) => ms.Write(BitConverter.GetBytes(v));
        public void U32(uint v) => ms.Write(BitConverter.GetBytes(v));
        public void F32(float v) => ms.Write(BitConverter.GetBytes(v));
        public void Bytes(byte[] b) { if (b != null) ms.Write(b); }
        public void PatchI32(int at, int v)
        {
            long keep = ms.Position;
            ms.Position = at; ms.Write(BitConverter.GetBytes(v)); ms.Position = keep;
        }
        public void Str(string s)
        {
            if (string.IsNullOrEmpty(s)) { I32(0); return; }
            bool ascii = true;
            foreach (char c in s) if (c > 127) { ascii = false; break; }
            if (ascii)
            {
                I32(s.Length + 1); ms.Write(Encoding.ASCII.GetBytes(s)); ms.WriteByte(0);
            }
            else
            {
                I32(-(s.Length + 1)); ms.Write(Encoding.Unicode.GetBytes(s)); ms.WriteByte(0); ms.WriteByte(0);
            }
        }
        public byte[] ToArray() => ms.ToArray();
    }
}
