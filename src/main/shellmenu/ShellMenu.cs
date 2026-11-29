// The helper of the context menu of Explorer (see ../shellmenu.js). It is compiled once, when the program is built (tools/make-shellmenu.js),
// with the C# compiler that is part of Windows (C# 5). It reads one line per menu from the program: x TAB y TAB file TAB file ... (a Windows
// file name cannot hold a tab), answers "done ..." or "error ..." and ends when the program closes its input.
using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[assembly: AssemblyTitle("Alternate Commander: Explorer menu helper")]
[assembly: AssemblyProduct("Alternate Commander")]
[assembly: AssemblyVersion("1.0.0.0")]

[ComImport, Guid("000214E6-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellFolderX {
  [PreserveSig] int ParseDisplayName(IntPtr hwnd, IntPtr pbc, [MarshalAs(UnmanagedType.LPWStr)] string name, ref uint eaten, out IntPtr pidl, ref uint attrs);
  [PreserveSig] int EnumObjects(IntPtr hwnd, int flags, out IntPtr e);
  [PreserveSig] int BindToObject(IntPtr pidl, IntPtr pbc, ref Guid riid, out IntPtr ppv);
  [PreserveSig] int BindToStorage(IntPtr pidl, IntPtr pbc, ref Guid riid, out IntPtr ppv);
  [PreserveSig] int CompareIDs(IntPtr l, IntPtr a, IntPtr b);
  [PreserveSig] int CreateViewObject(IntPtr hwnd, ref Guid riid, out IntPtr ppv);
  [PreserveSig] int GetAttributesOf(uint c, [MarshalAs(UnmanagedType.LPArray)] IntPtr[] apidl, ref uint attrs);
  [PreserveSig] int GetUIObjectOf(IntPtr hwnd, uint c, [MarshalAs(UnmanagedType.LPArray)] IntPtr[] apidl, ref Guid riid, IntPtr reserved, out IntPtr ppv);
}

[ComImport, Guid("000214E4-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IContextMenuX {
  [PreserveSig] int QueryContextMenu(IntPtr hmenu, uint index, uint idFirst, uint idLast, uint flags);
  [PreserveSig] int InvokeCommand(ref CMINVOKE info);
  [PreserveSig] int GetCommandString(UIntPtr id, uint type, IntPtr reserved, IntPtr name, uint cch);
}

[ComImport, Guid("000214F4-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IContextMenu2X : IContextMenuX {
  [PreserveSig] new int QueryContextMenu(IntPtr hmenu, uint index, uint idFirst, uint idLast, uint flags);
  [PreserveSig] new int InvokeCommand(ref CMINVOKE info);
  [PreserveSig] new int GetCommandString(UIntPtr id, uint type, IntPtr reserved, IntPtr name, uint cch);
  [PreserveSig] int HandleMenuMsg(uint msg, IntPtr w, IntPtr l);
}

[ComImport, Guid("BCFCE0A0-EC17-11D0-8D10-00A0C90F2719"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IContextMenu3X : IContextMenu2X {
  [PreserveSig] new int QueryContextMenu(IntPtr hmenu, uint index, uint idFirst, uint idLast, uint flags);
  [PreserveSig] new int InvokeCommand(ref CMINVOKE info);
  [PreserveSig] new int GetCommandString(UIntPtr id, uint type, IntPtr reserved, IntPtr name, uint cch);
  [PreserveSig] new int HandleMenuMsg(uint msg, IntPtr w, IntPtr l);
  [PreserveSig] int HandleMenuMsg2(uint msg, IntPtr w, IntPtr l, out IntPtr result);
}

[StructLayout(LayoutKind.Sequential)]
public struct CMINVOKE {
  public int cbSize; public int fMask; public IntPtr hwnd; public IntPtr lpVerb;
  [MarshalAs(UnmanagedType.LPStr)] public string lpParameters;
  [MarshalAs(UnmanagedType.LPStr)] public string lpDirectory;
  public int nShow; public int dwHotKey; public IntPtr hIcon;
  [MarshalAs(UnmanagedType.LPStr)] public string lpTitle;
  public IntPtr lpVerbW;
  [MarshalAs(UnmanagedType.LPWStr)] public string lpParametersW;
  [MarshalAs(UnmanagedType.LPWStr)] public string lpDirectoryW;
  [MarshalAs(UnmanagedType.LPWStr)] public string lpTitleW;
  public int ptX; public int ptY;
}

public class ShellMenu : NativeWindow {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr CreatePopupMenu();
  [DllImport("user32.dll")] static extern bool DestroyMenu(IntPtr h);
  [DllImport("user32.dll")] static extern uint TrackPopupMenuEx(IntPtr hmenu, uint flags, int x, int y, IntPtr hwnd, IntPtr tpm);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("shell32.dll")] static extern int SHParseDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr bc, out IntPtr pidl, uint sfgaoIn, out uint sfgaoOut);
  [DllImport("shell32.dll")] static extern int SHBindToParent(IntPtr pidl, ref Guid riid, out IntPtr ppv, out IntPtr pidlLast);
  [DllImport("ole32.dll")] static extern void CoTaskMemFree(IntPtr p);

  const int WM_INITMENUPOPUP = 0x117, WM_DRAWITEM = 0x2B, WM_MEASUREITEM = 0x2C, WM_MENUCHAR = 0x120;
  IContextMenu2X cm2; IContextMenu3X cm3;

  public static void Init() { SetProcessDPIAware(); }

  // the name of a command of the menu ("rename", "delete", "copy" ...); empty when the program that added it gives none
  static string Verb(IContextMenuX cm, uint id) {
    IntPtr buf = Marshal.AllocHGlobal(1024);
    try {
      Marshal.WriteInt16(buf, 0);
      return cm.GetCommandString((UIntPtr)id, 4 /*GCS_VERBW*/, IntPtr.Zero, buf, 512) == 0 ? Marshal.PtrToStringUni(buf) : "";
    } catch { return ""; } finally { Marshal.FreeHGlobal(buf); }
  }

  protected override void WndProc(ref Message m) {
    if (cm2 != null && (m.Msg == WM_INITMENUPOPUP || m.Msg == WM_DRAWITEM || m.Msg == WM_MEASUREITEM || m.Msg == WM_MENUCHAR)) {
      try {
        if (cm3 != null) { IntPtr r; if (cm3.HandleMenuMsg2((uint)m.Msg, m.WParam, m.LParam, out r) == 0) { m.Result = r; return; } }
        else if (cm2.HandleMenuMsg((uint)m.Msg, m.WParam, m.LParam) == 0) { m.Result = IntPtr.Zero; return; }
      } catch { }
    }
    base.WndProc(ref m);
  }

  public static string Show(string[] files, int x, int y) {
    var host = new ShellMenu();
    var cp = new CreateParams(); cp.X = x; cp.Y = y; cp.Width = 1; cp.Height = 1; cp.Style = unchecked((int)0x80000000); cp.ExStyle = 0x88;
    host.CreateHandle(cp);
    var full = new IntPtr[files.Length]; var child = new IntPtr[files.Length];
    IntPtr hmenu = IntPtr.Zero; object cmObj = null; IShellFolderX folder = null; string result = "cmd=0";
    try {
      Guid iidFolder = new Guid("000214E6-0000-0000-C000-000000000046");
      IntPtr folderPtr = IntPtr.Zero;
      for (int i = 0; i < files.Length; i++) {
        uint a; int hr = SHParseDisplayName(files[i], IntPtr.Zero, out full[i], 0, out a);
        if (hr != 0) return "error SHParseDisplayName " + hr.ToString("x") + " " + files[i];
        IntPtr fp; hr = SHBindToParent(full[i], ref iidFolder, out fp, out child[i]);
        if (hr != 0) return "error SHBindToParent " + hr.ToString("x");
        if (i == 0) folderPtr = fp; else Marshal.Release(fp);
      }
      folder = (IShellFolderX)Marshal.GetObjectForIUnknown(folderPtr);
      Marshal.Release(folderPtr);
      Guid iidCm = new Guid("000214E4-0000-0000-C000-000000000046");
      IntPtr cmPtr;
      int h2 = folder.GetUIObjectOf(host.Handle, (uint)files.Length, child, ref iidCm, IntPtr.Zero, out cmPtr);
      if (h2 != 0) return "error GetUIObjectOf " + h2.ToString("x");
      cmObj = Marshal.GetObjectForIUnknown(cmPtr);
      Marshal.Release(cmPtr);
      var cm = (IContextMenuX)cmObj;
      host.cm2 = cmObj as IContextMenu2X; host.cm3 = cmObj as IContextMenu3X;
      hmenu = CreatePopupMenu();
      int q = cm.QueryContextMenu(hmenu, 0, 1, 0x7FFF, 0x10 /*CMF_CANRENAME*/ | ((Control.ModifierKeys & Keys.Shift) != 0 ? 0x100u : 0u));
      int count = GetMenuItemCount(hmenu);
      // the menu may only take the focus when this process owns the foreground: a tap on Alt gives the right
      keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
      SetForegroundWindow(host.Handle);
      uint cmd = TrackPopupMenuEx(hmenu, 0x100 | 0x2, x, y, host.Handle, IntPtr.Zero);
      PostMessage(host.Handle, 0, IntPtr.Zero, IntPtr.Zero);
      result = "cmd=" + cmd + " items=" + count;
      string verb = cmd > 0 ? Verb(cm, cmd - 1) : "";
      if (verb.Length > 0) result += " verb=" + verb;
      // "Rename" does nothing by itself: Windows leaves it to the window that showed the menu (CMF_CANRENAME). The program renames.
      if (cmd > 0 && !String.Equals(verb, "rename", StringComparison.OrdinalIgnoreCase)) {
        var info = new CMINVOKE();
        info.cbSize = Marshal.SizeOf(typeof(CMINVOKE));
        info.fMask = 0x4000 | 0x20000000; // unicode + the point of the click
        info.hwnd = host.Handle;
        info.lpVerb = (IntPtr)(cmd - 1); info.lpVerbW = (IntPtr)(cmd - 1);
        info.nShow = 1; info.ptX = x; info.ptY = y;
        string dir = System.IO.Path.GetDirectoryName(files[0]);
        info.lpDirectory = dir; info.lpDirectoryW = dir;
        int ir = cm.InvokeCommand(ref info);
        result += " invoke=" + ir.ToString("x");
      }
    } finally {
      if (hmenu != IntPtr.Zero) DestroyMenu(hmenu);
      host.cm2 = null; host.cm3 = null;
      if (cmObj != null) Marshal.ReleaseComObject(cmObj);
      if (folder != null) Marshal.ReleaseComObject(folder);
      foreach (var p in full) if (p != IntPtr.Zero) CoTaskMemFree(p);
      host.DestroyHandle();
    }
    return result;
  }

  [STAThread]
  static void Main() {
    Init();
    var utf8 = new System.Text.UTF8Encoding(false);
    var input = new StreamReader(Console.OpenStandardInput(), utf8);
    var output = new StreamWriter(Console.OpenStandardOutput(), utf8) { AutoFlush = true, NewLine = "\n" };
    output.WriteLine("ready");
    string line;
    while ((line = input.ReadLine()) != null) {
      try {
        string[] p = line.Split('\t');
        if (p.Length < 3) { output.WriteLine("error not a request"); continue; }
        var files = new string[p.Length - 2];
        Array.Copy(p, 2, files, 0, files.Length);
        output.WriteLine("done " + Show(files, int.Parse(p[0]), int.Parse(p[1])));
      } catch (Exception e) { output.WriteLine("error " + e.Message.Replace('\r', ' ').Replace('\n', ' ')); }
    }
  }
}
