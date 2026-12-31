// The helper for phones, tablets and cameras on a USB cable (MTP), see ../phone.js. It uses the Windows Portable Devices interfaces, which are part of
// Windows, and is compiled when the program is built (tools/make-shellmenu.js) with the C# compiler of Windows (C# 5).
// The program writes one JSON object per line ({ n, op, ... }), the helper answers { n, ok, ... } or { n, error, code } and, while a file is
// copied, { n, got: bytes }. { op: "cancel", target: n } stops the copy n. The helper ends when the program closes its input.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

[assembly: AssemblyTitle("Alternate Commander: phone helper")]
[assembly: AssemblyProduct("Alternate Commander")]
[assembly: AssemblyVersion("1.0.0.0")]

[StructLayout(LayoutKind.Sequential, Pack = 4)]
public struct Key {
  public Guid fmt; public uint pid;
  public Key(string g, uint p) { fmt = new Guid(g); pid = p; }
}

/// PROPVARIANT: 16 bytes in a 32-bit process, 24 in a 64-bit one
[StructLayout(LayoutKind.Sequential)]
public struct Variant { public ushort vt, r1, r2, r3; public IntPtr a, b; }

[ComImport, Guid("a1567595-4c2f-4574-a6fa-ecef917b9a40"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IManager {
  void GetDevices([In, Out, MarshalAs(UnmanagedType.LPArray)] IntPtr[] ids, ref uint count);
  void RefreshDeviceList();
  [PreserveSig] int GetDeviceFriendlyName([MarshalAs(UnmanagedType.LPWStr)] string id, [In, Out, MarshalAs(UnmanagedType.LPArray)] char[] name, ref uint cch);
  [PreserveSig] int GetDeviceDescription([MarshalAs(UnmanagedType.LPWStr)] string id, [In, Out, MarshalAs(UnmanagedType.LPArray)] char[] name, ref uint cch);
}

[ComImport, Guid("6848f6f2-3155-4f86-b6f5-263eeeab3143"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IValues {
  void GetCount(out uint n);
  void GetAt(uint i, out Key key, out Variant v);
  void SetValue(ref Key key, ref Variant v);
  [PreserveSig] int GetValue(ref Key key, out Variant v);
  void SetStringValue(ref Key key, [MarshalAs(UnmanagedType.LPWStr)] string v);
  [PreserveSig] int GetStringValue(ref Key key, out IntPtr v);
  void SetUnsignedIntegerValue(ref Key key, uint v);
  [PreserveSig] int GetUnsignedIntegerValue(ref Key key, out uint v);
  void SetSignedIntegerValue(ref Key key, int v);
  [PreserveSig] int GetSignedIntegerValue(ref Key key, out int v);
  void SetUnsignedLargeIntegerValue(ref Key key, ulong v);
  [PreserveSig] int GetUnsignedLargeIntegerValue(ref Key key, out ulong v);
  void SetSignedLargeIntegerValue(ref Key key, long v);
  [PreserveSig] int GetSignedLargeIntegerValue(ref Key key, out long v);
  void SetFloatValue(ref Key key, float v);
  [PreserveSig] int GetFloatValue(ref Key key, out float v);
  void SetErrorValue(ref Key key, int v);
  [PreserveSig] int GetErrorValue(ref Key key, out int v);
  void SetKeyValue(ref Key key, ref Key v);
  [PreserveSig] int GetKeyValue(ref Key key, out Key v);
  void SetBoolValue(ref Key key, int v);
  [PreserveSig] int GetBoolValue(ref Key key, out int v);
  void SetIUnknownValue(ref Key key, IntPtr v);
  [PreserveSig] int GetIUnknownValue(ref Key key, out IntPtr v);
  void SetGuidValue(ref Key key, ref Guid v);
  [PreserveSig] int GetGuidValue(ref Key key, out Guid v);
}

[ComImport, Guid("dada2357-e0ad-492e-98db-dd61c53ba353"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IKeys { void GetCount(out uint n); void GetAt(uint i, out Key key); void Add(ref Key key); }

[ComImport, Guid("89b2e422-4f1b-4316-bcef-a44afea83eb3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IVariants { void GetCount(out uint n); void GetAt(uint i, out Variant v); void Add(ref Variant v); }

[ComImport, Guid("625e2df8-6392-4cf0-9ad1-3cfa5f17775c"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDevice {
  void Open([MarshalAs(UnmanagedType.LPWStr)] string id, IValues client);
  void SendCommand(uint flags, IValues p, out IValues r);
  void Content(out IContent c);
  void Capabilities(out IntPtr c);
  void Cancel();
  void Close();
}

[ComImport, Guid("6a96ed84-7c73-4480-9938-bf5af477d426"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IContent {
  void EnumObjects(uint flags, [MarshalAs(UnmanagedType.LPWStr)] string parent, IntPtr filter, out IEnumIds e);
  void Properties(out IProps p);
  void Transfer(out IResources r);
  void CreateObjectWithPropertiesOnly(IValues v, out IntPtr id);
  void CreateObjectWithPropertiesAndData(IValues v, out IStream s, ref uint optimal, IntPtr cookie);
  [PreserveSig] int Delete(uint options, IVariants ids, IntPtr results);
}

[ComImport, Guid("10ece955-cf41-4728-bfa0-41eedf1bbf19"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IEnumIds { [PreserveSig] int Next(uint n, [In, Out, MarshalAs(UnmanagedType.LPArray)] IntPtr[] ids, out uint got); }

[ComImport, Guid("7f6d695c-03df-4439-a809-59266beee3a6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IProps {
  void GetSupportedProperties([MarshalAs(UnmanagedType.LPWStr)] string id, out IKeys k);
  void GetPropertyAttributes([MarshalAs(UnmanagedType.LPWStr)] string id, ref Key key, out IValues v);
  void GetValues([MarshalAs(UnmanagedType.LPWStr)] string id, IKeys k, out IValues v);
  void SetValues([MarshalAs(UnmanagedType.LPWStr)] string id, IValues v, out IValues results);
}

[ComImport, Guid("fd8878ac-d841-4d17-891c-e6829cdb6934"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IResources {
  void GetSupportedResources([MarshalAs(UnmanagedType.LPWStr)] string id, out IKeys k);
  void GetResourceAttributes([MarshalAs(UnmanagedType.LPWStr)] string id, ref Key key, out IValues v);
  void GetStream([MarshalAs(UnmanagedType.LPWStr)] string id, ref Key key, uint mode, ref uint optimal, out IStream s);
}

/// an error with a text for the user and a code for the program
class Problem : Exception { public string Code; public Problem(string code, string text) : base(text) { Code = code; } }

class Item { public string Id, Name; public bool Dir; public long Size, Time; }

class Phone {
  const string OBJ = "EF6B490D-5CD8-437A-AFFC-DA8B60EE4A3C", CLIENT = "204D9F0C-2292-4080-9F42-40664E70F859";
  static Key ParentId = new Key(OBJ, 3), Name = new Key(OBJ, 4), Format = new Key(OBJ, 6), ContentType = new Key(OBJ, 7), Size = new Key(OBJ, 11),
    FileName = new Key(OBJ, 12), Modified = new Key(OBJ, 19), Data = new Key("E81E79BE-34F0-41BF-B53F-F1A06AE87842", 0);
  static Guid Folder = new Guid("27E2E392-A111-48E0-AB0C-E17705A05F85"), Functional = new Guid("99ED0160-17FF-4C44-9D98-1D7A6F941921"),
    AnyFile = new Guid("0085E0A6-8D34-45D7-BC5C-447E59C73D48"), AnyFormat = new Guid("30000000-AE6C-4804-98BA-C57B46965FE7");
  const int CHUNK = 256 * 1024;
  public const string GONE = "The phone does not answer. Unlock it, choose \"File transfer\" for USB on it and check the cable.";

  IDevice dev; IContent content; IProps props; IKeys wanted;
  readonly Dictionary<string, Item> known = new Dictionary<string, Item>(); // path -> the object on the phone

  static object Make(string clsid) { return Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid(clsid))); }
  static IValues NewValues() { return (IValues)Make("0c15d503-d017-47ce-9016-7b3f978721cc"); }

  public static List<Dictionary<string, object>> Devices(bool all) {
    var list = new List<Dictionary<string, object>>();
    var m = (IManager)Make("0af10cec-2ecd-4b92-9581-34f6ae0637f3");
    m.RefreshDeviceList();
    uint n = 0;
    m.GetDevices(null, ref n);
    if (n == 0) return list;
    var ids = new IntPtr[n];
    m.GetDevices(ids, ref n);
    for (int i = 0; i < n; i++) {
      string id = Take(ids[i]);
      // USB sticks and card readers are in this list, too: they have a drive letter
      if (!all && id.IndexOf("wpdbusenum", StringComparison.OrdinalIgnoreCase) >= 0) continue;
      string name = Text(m, id, true);
      if (name == "") name = Text(m, id, false);
      list.Add(new Dictionary<string, object> { { "id", id }, { "name", name == "" ? "Phone" : name } });
    }
    return list;
  }

  static string Text(IManager m, string id, bool friendly) {
    uint n = 0;
    if (friendly) m.GetDeviceFriendlyName(id, null, ref n); else m.GetDeviceDescription(id, null, ref n);
    if (n == 0 || n > 4096) return "";
    var c = new char[n];
    int hr = friendly ? m.GetDeviceFriendlyName(id, c, ref n) : m.GetDeviceDescription(id, c, ref n);
    return hr < 0 ? "" : new string(c).TrimEnd('\0').Trim();
  }

  static string Take(IntPtr p) { if (p == IntPtr.Zero) return ""; string s = Marshal.PtrToStringUni(p); Marshal.FreeCoTaskMem(p); return s; }

  public Phone(string id) {
    var client = NewValues();
    var k = new Key(CLIENT, 2); client.SetStringValue(ref k, "Alternate Commander");
    k = new Key(CLIENT, 3); client.SetUnsignedIntegerValue(ref k, 1);
    k = new Key(CLIENT, 4); client.SetUnsignedIntegerValue(ref k, 0);
    k = new Key(CLIENT, 5); client.SetUnsignedIntegerValue(ref k, 0);
    k = new Key(CLIENT, 8); client.SetUnsignedIntegerValue(ref k, 0x20000); // SECURITY_IMPERSONATION: drivers need it
    dev = (IDevice)Make("f7c0039a-4762-488a-b4b3-760ef9a1ba9b");
    try { dev.Open(id, client); } catch (Exception) { throw new Problem("EGONE", GONE); }
    dev.Content(out content);
    content.Properties(out props);
    wanted = (IKeys)Make("de2d022d-2480-43be-97f0-d1fa2cf98f4f");
    foreach (var x in new[] { Name, FileName, ContentType, Size, Modified }) { var y = x; wanted.Add(ref y); }
  }

  public void Close() { try { dev.Close(); } catch { } }

  static string Str(IValues v, Key k) { IntPtr p; return v.GetStringValue(ref k, out p) < 0 ? "" : Take(p); }

  static long Date(IValues v) {
    Variant x; var k = Modified;
    if (v.GetValue(ref k, out x) < 0) return 0;
    try {
      if (x.vt != 7) return 0; // VT_DATE: the local time of the phone
      double d = BitConverter.Int64BitsToDouble(IntPtr.Size == 8 ? x.a.ToInt64() : ((long)x.b.ToInt32() << 32) | (uint)x.a.ToInt32());
      var t = DateTime.SpecifyKind(DateTime.FromOADate(d), DateTimeKind.Local).ToUniversalTime();
      return (long)(t - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
    } catch { return 0; } finally { PropVariantClear(ref x); }
  }
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref Variant v);

  Item Read(string id) {
    IValues v;
    props.GetValues(id, wanted, out v);
    try {
      Guid type; var k = ContentType;
      if (v.GetGuidValue(ref k, out type) < 0) type = AnyFile;
      bool dir = type == Folder || type == Functional;
      string name = type == Functional ? Str(v, Name) : Str(v, FileName);
      if (name == "") name = Str(v, Name);
      if (name == "") name = id;
      ulong size; k = Size;
      if (dir || v.GetUnsignedLargeIntegerValue(ref k, out size) < 0) size = 0;
      return new Item { Id = id, Name = name.Replace('/', '_'), Dir = dir, Size = dir ? -1 : (long)size, Time = Date(v) };
    } finally { Marshal.ReleaseComObject(v); }
  }

  static string Join(string dir, string name) { return (dir == "/" ? "" : dir) + "/" + name; }
  static string Parent(string p) { int i = p.LastIndexOf('/'); return i <= 0 ? "/" : p.Substring(0, i); }
  static string Leaf(string p) { return p.Substring(p.LastIndexOf('/') + 1); }

  public List<Item> List(string path) {
    string id = path == "/" ? "DEVICE" : Find(path, true).Id;
    var list = new List<Item>();
    IEnumIds e;
    content.EnumObjects(0, id, IntPtr.Zero, out e);
    var names = new HashSet<string>();
    try {
      var ids = new IntPtr[64];
      for (;;) {
        uint got;
        int hr = e.Next((uint)ids.Length, ids, out got);
        if (hr < 0) Marshal.ThrowExceptionForHR(hr);
        for (int i = 0; i < got; i++) {
          string child = Take(ids[i]);
          Item it;
          try { it = Read(child); } catch (COMException x) { if (IsGone(x)) throw; continue; } // deleted on the phone meanwhile
          if (path == "/" && !it.Dir) continue;
          // a phone may have two objects with one name in a folder: each needs a name of its own here, or the wrong one would be deleted
          string name = it.Name;
          for (int n = 2; !names.Add(it.Name); n++) it.Name = Path.GetFileNameWithoutExtension(name) + " (" + n + ")" + Path.GetExtension(name);
          list.Add(it);
        }
        if (hr != 0 || got == 0) break;
      }
    } finally { Marshal.ReleaseComObject(e); }
    string start = path == "/" ? "/" : path + "/";
    foreach (var old in new List<string>(known.Keys)) if (old.StartsWith(start, StringComparison.Ordinal) && old.IndexOf('/', start.Length) < 0) known.Remove(old);
    foreach (var it in list) known[Join(path, it.Name)] = it;
    return list;
  }

  /// the object with this path; must: an error when it is not there
  Item Find(string path, bool must) {
    Item it;
    if (known.TryGetValue(path, out it)) return it;
    string dir = Parent(path);
    if (dir == "/" || Find(dir, must) != null) {
      List(dir);
      if (known.TryGetValue(path, out it)) return it;
    }
    if (must) throw new Problem("ENOENT", "Not found on the phone: " + path);
    return null;
  }

  void Forget(string path) {
    foreach (var k in new List<string>(known.Keys)) if (k == path || k.StartsWith(path + "/", StringComparison.Ordinal)) known.Remove(k);
  }

  Item FolderAt(string path) {
    if (path == "/") throw new Problem("EROOT", "Open a storage of the phone first (Internal storage, SD card).");
    var it = Find(path, true);
    if (!it.Dir) throw new Problem("ENOTDIR", "Not a folder: " + path);
    return it;
  }

  /// looks at the phone again: what this program remembers may be old
  Item Look(string path) { List(Parent(path)); Item it; return known.TryGetValue(path, out it) ? it : null; }

  public void MakeDir(string parent, string name) {
    var p = FolderAt(parent);
    var there = Look(Join(parent, name));
    if (there != null) { if (there.Dir) throw new Problem("EEXIST", "The folder already exists."); throw new Problem("EEXIST", "A file with this name already exists."); }
    var v = NewValues();
    v.SetStringValue(ref ParentId, p.Id); v.SetStringValue(ref Name, name); v.SetStringValue(ref FileName, name); v.SetGuidValue(ref ContentType, ref Folder);
    IntPtr id;
    content.CreateObjectWithPropertiesOnly(v, out id);
    known[Join(parent, name)] = new Item { Id = Take(id), Name = name, Dir = true, Size = -1 };
  }

  void SetName(Item it, string name) {
    var v = NewValues(); IValues r;
    v.SetStringValue(ref FileName, name);
    props.SetValues(it.Id, v, out r);
    int code;
    if (r != null && r.GetErrorValue(ref FileName, out code) >= 0 && code < 0) Marshal.ThrowExceptionForHR(code);
  }

  public void Rename(string path, string name) {
    var it = Find(path, true);
    if (Parent(path) == "/") throw new Problem("EROOT", "A storage of the phone cannot be renamed.");
    string to = Join(Parent(path), name);
    if (!string.Equals(path, to, StringComparison.OrdinalIgnoreCase) && Look(to) != null) throw new Problem("EEXIST", "The name is already used: " + name);
    SetName(it, name);
    Forget(path);
  }

  void DeleteItem(Item it) {
    var ids = (IVariants)Make("08a99e2f-6d6d-4b80-af5a-baf2bcbe4cb9");
    var x = new Variant { vt = 31, a = Marshal.StringToCoTaskMemUni(it.Id) }; // VT_LPWSTR
    try { ids.Add(ref x); } finally { PropVariantClear(ref x); }
    int hr = content.Delete(it.Dir ? 1u : 0u, ids, IntPtr.Zero); // 1: with everything inside
    if (hr != 0) throw new Problem("EDELETE", "The phone did not delete " + it.Name + (hr < 0 ? " (0x" + hr.ToString("X8") + ")" : ""));
  }

  public void Delete(string path) {
    if (path == "/" || Parent(path) == "/") throw new Problem("EROOT", "A storage of the phone cannot be deleted.");
    var it = Look(path);
    if (it == null) return; // already gone
    DeleteItem(it);
    Forget(path);
  }

  public long Download(string path, string file, Func<bool> stop, Action<long> progress) {
    var it = Find(path, true);
    if (it.Dir) throw new Problem("EISDIR", "This is a folder: " + path);
    IResources res; IStream s; uint optimal = 0;
    content.Transfer(out res);
    res.GetStream(it.Id, ref Data, 0, ref optimal, out s);
    long all = 0;
    IntPtr n = Marshal.AllocCoTaskMem(4);
    try {
      var buf = new byte[Math.Max((int)Math.Min(optimal, 4u << 20), CHUNK)];
      using (var f = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.Read, 1 << 20)) {
        for (;;) {
          if (stop()) throw new Problem("ECANCEL", "Cancelled");
          Marshal.WriteInt32(n, 0);
          s.Read(buf, buf.Length, n);
          int got = Marshal.ReadInt32(n);
          if (got <= 0) break;
          f.Write(buf, 0, got);
          all += got;
          progress(got);
        }
      }
      // a cable that was pulled out may look like the end of the file
      if (it.Size > 0 && it.Size < 0xFFFFFFFFL && all < it.Size) throw new Problem("ESHORT", "The phone sent only a part of the file.");
      return all;
    } finally { Marshal.FreeCoTaskMem(n); Marshal.ReleaseComObject(s); Marshal.ReleaseComObject(res); }
  }

  /// A phone cannot replace a file: the new one is sent under another name first, and only when it is complete the old one is deleted.
  public void Upload(string file, string dir, string name, bool overwrite, Func<bool> stop, Action<long> progress) {
    var p = FolderAt(dir);
    var old = Look(Join(dir, name));
    if (old != null && old.Dir) throw new Problem("EISDIR", "A folder with this name already exists: " + name);
    if (old != null && !overwrite) throw new Problem("EEXIST", "already exists");
    string send = name;
    if (old != null) for (int i = 0; ; i++) { send = name + ".cmdr-new" + (i == 0 ? "" : i.ToString()); if (!known.ContainsKey(Join(dir, send))) break; }
    var fresh = new Item { Name = send, Id = Send(file, p.Id, send, stop, progress) };
    if (old != null) {
      try { DeleteItem(old); } catch { try { DeleteItem(fresh); } catch { } throw; } // the old file stays as it was
      try { SetName(fresh, name); } catch (Exception x) {
        Forget(Join(dir, name));
        throw new Problem("ERENAME", "The file was copied, but the phone did not give it its name. It is called " + send + " now. " + x.Message);
      }
    }
    Forget(Join(dir, name));
  }

  string Send(string file, string parent, string name, Func<bool> stop, Action<long> progress) {
    using (var f = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite, 1 << 20)) {
      var v = NewValues();
      v.SetStringValue(ref ParentId, parent);
      v.SetUnsignedLargeIntegerValue(ref Size, (ulong)f.Length);
      v.SetStringValue(ref FileName, name);
      v.SetStringValue(ref Name, name);
      v.SetGuidValue(ref ContentType, ref AnyFile);
      v.SetGuidValue(ref Format, ref AnyFormat);
      long bits = BitConverter.DoubleToInt64Bits(File.GetLastWriteTime(file).ToOADate());
      var date = new Variant { vt = 7 };
      if (IntPtr.Size == 8) date.a = new IntPtr(bits); else { date.a = new IntPtr((int)bits); date.b = new IntPtr((int)(bits >> 32)); }
      v.SetValue(ref Modified, ref date);
      IStream s; uint optimal = 0;
      content.CreateObjectWithPropertiesAndData(v, out s, ref optimal, IntPtr.Zero);
      IntPtr wrote = Marshal.AllocCoTaskMem(4);
      bool whole = false;
      try {
        var buf = new byte[Math.Max((int)Math.Min(optimal, 4u << 20), CHUNK)];
        for (int got; (got = f.Read(buf, 0, buf.Length)) > 0; ) {
          if (stop()) throw new Problem("ECANCEL", "Cancelled");
          byte[] part = buf;
          if (got < buf.Length) { part = new byte[got]; Buffer.BlockCopy(buf, 0, part, 0, got); }
          s.Write(part, got, wrote);
          if (Marshal.ReadInt32(wrote) != got) throw new Problem("ESHORT", "The phone took only a part of the file. Is there enough space?");
          progress(got);
        }
        s.Commit(0);
        whole = true;
        IntPtr id;
        ((IDataStream)s).GetObjectID(out id);
        return Take(id);
      } finally {
        if (!whole) try { ((IDataStream)s).Cancel(); } catch { }
        Marshal.FreeCoTaskMem(wrote);
        Marshal.ReleaseComObject(s); // without Commit the phone drops the part that has arrived
      }
    }
  }

  /// the phone was unplugged, locked or changed its USB mode: the connection has to be opened again
  public static bool IsGone(Exception e) {
    var x = e as COMException;
    int hr = x != null ? x.ErrorCode : 0;
    return hr == unchecked((int)0x8007001F) || hr == unchecked((int)0x80070016) || hr == unchecked((int)0x800710DF) || hr == unchecked((int)0x8007048F)
      || hr == unchecked((int)0x80070006) || hr == unchecked((int)0x802A0002) || hr == unchecked((int)0x80042001) || hr == unchecked((int)0x80070037);
  }
}

[ComImport, Guid("88e04db3-1012-4d64-9996-f703a950d3f4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDataStream {
  void Read(IntPtr pv, uint cb, IntPtr n); void Write(IntPtr pv, uint cb, IntPtr n); void Seek(long m, uint o, IntPtr p); void SetSize(long n);
  void CopyTo(IntPtr s, long cb, IntPtr r, IntPtr w); void Commit(uint f); void Revert(); void LockRegion(long o, long c, uint t); void UnlockRegion(long o, long c, uint t);
  void Stat(IntPtr s, uint f); void Clone(IntPtr s);
  void GetObjectID(out IntPtr id);
  void Cancel();
}

static class Program {
  static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
  static readonly Dictionary<string, Phone> open = new Dictionary<string, Phone>();
  static readonly ConcurrentDictionary<int, bool> cancelled = new ConcurrentDictionary<int, bool>();
  static StreamWriter o;

  static void Say(Dictionary<string, object> d) { lock (o) { o.Write(json.Serialize(d) + "\n"); o.Flush(); } }
  static string S(Dictionary<string, object> q, string k) { object v; return q.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : ""; }

  static Phone Get(string id) {
    Phone p;
    if (!open.TryGetValue(id, out p)) open[id] = p = new Phone(id);
    return p;
  }
  static void Drop(string id) { Phone p; if (open.TryGetValue(id, out p)) { open.Remove(id); p.Close(); } }

  static void Work(int n, Dictionary<string, object> q, Dictionary<string, object> a) {
    string op = S(q, "op"), dev = S(q, "device"), path = S(q, "path");
    if (op == "devices") { a["devices"] = Phone.Devices(S(q, "all") == "True"); return; }
    if (op == "close") { Drop(dev); return; }
    var p = Get(dev);
    long sent = 0; int last = Environment.TickCount;
    Action<long> progress = delegate(long x) { sent += x; if (Environment.TickCount - last < 100) return; Say(new Dictionary<string, object> { { "n", n }, { "got", sent } }); sent = 0; last = Environment.TickCount; };
    Func<bool> stop = delegate { return cancelled.ContainsKey(n); };
    switch (op) {
      case "list":
        var items = new List<Dictionary<string, object>>();
        foreach (var it in p.List(path)) items.Add(new Dictionary<string, object> { { "name", it.Name }, { "isDir", it.Dir }, { "size", it.Size }, { "mtime", it.Time } });
        a["items"] = items; break;
      case "mkdir": p.MakeDir(path, S(q, "name")); break;
      case "rename": p.Rename(path, S(q, "name")); break;
      case "delete": p.Delete(path); break;
      case "download": p.Download(path, S(q, "file"), stop, progress); break;
      case "upload": p.Upload(S(q, "file"), path, S(q, "name"), S(q, "overwrite") == "True", stop, progress); break;
      default: throw new Problem("EOP", "Unknown command: " + op);
    }
    if (sent > 0) Say(new Dictionary<string, object> { { "n", n }, { "got", sent } });
  }

  static void Loop(BlockingCollection<Dictionary<string, object>> jobs) {
    foreach (var q in jobs.GetConsumingEnumerable()) {
      int n = Convert.ToInt32(q["n"]);
      string op = S(q, "op");
      var a = new Dictionary<string, object> { { "n", n }, { "ok", true } };
      try {
        try { Work(n, q, a); } catch (COMException e) {
          // unplugged and plugged in again since the last time: once more with a new connection. Not a copy or a deletion: they may be half done
          if (!Phone.IsGone(e)) throw;
          Drop(S(q, "device"));
          if (op != "list") throw;
          Work(n, q, a);
        }
      } catch (Exception e) {
        var p = e as Problem;
        if (Phone.IsGone(e)) { Drop(S(q, "device")); p = new Problem("EGONE", Phone.GONE); }
        a = new Dictionary<string, object> { { "n", n }, { "error", p != null ? p.Message : e.Message.Trim() }, { "code", p != null ? p.Code : e is COMException ? "0x" + ((COMException)e).ErrorCode.ToString("X8") : e.GetType().Name } };
      }
      bool x; cancelled.TryRemove(n, out x);
      Say(a);
    }
  }

  static void Main() {
    var utf = new UTF8Encoding(false);
    o = new StreamWriter(Console.OpenStandardOutput(), utf);
    var i = new StreamReader(Console.OpenStandardInput(), utf);
    var jobs = new BlockingCollection<Dictionary<string, object>>();
    var t = new Thread(delegate() { Loop(jobs); });
    t.IsBackground = true;
    t.SetApartmentState(ApartmentState.MTA);
    t.Start();
    Say(new Dictionary<string, object> { { "ready", true } });
    string line;
    while ((line = i.ReadLine()) != null) {
      Dictionary<string, object> q;
      try { q = json.Deserialize<Dictionary<string, object>>(line); } catch { continue; }
      if (q == null || !q.ContainsKey("n")) continue;
      if (S(q, "op") == "cancel") cancelled[Convert.ToInt32(q["target"])] = true; else jobs.Add(q);
    }
  }
}
