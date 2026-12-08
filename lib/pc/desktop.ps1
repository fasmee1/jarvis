# Desktop driver for JARVIS computer control (lib/pc/driver.js starts it once and keeps it).
# Reads one JSON request per line on stdin, writes one JSON reply per line on stdout.
# Nothing from the request is ever run as a command: it only picks coordinates, keys and text.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

public static class JarvisPc {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION u; }

  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);

  static void Send(INPUT i) { SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))); }
  static INPUT Mouse(uint flags, uint data) { INPUT i = new INPUT(); i.type = 0; i.u.mi.dwFlags = flags; i.u.mi.mouseData = data; return i; }
  static INPUT Key(ushort vk, ushort scan, uint flags) { INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i; }

  public static int[] Cursor() { POINT p; GetCursorPos(out p); return new int[] { p.X, p.Y }; }

  // glide the pointer (the user can see where it goes)
  public static void MoveTo(int x, int y) {
    POINT p; GetCursorPos(out p);
    int steps = 12;
    for (int k = 1; k <= steps; k++) {
      double t = (double)k / steps; t = t * t * (3 - 2 * t);
      SetCursorPos((int)Math.Round(p.X + (x - p.X) * t), (int)Math.Round(p.Y + (y - p.Y) * t));
      Thread.Sleep(8);
    }
    SetCursorPos(x, y);
  }

  public static void Click(string button, int count) {
    uint down = 0x0002, up = 0x0004; // left
    if (button == "right") { down = 0x0008; up = 0x0010; }
    if (button == "middle") { down = 0x0020; up = 0x0040; }
    for (int c = 0; c < count; c++) { Send(Mouse(down, 0)); Thread.Sleep(30); Send(Mouse(up, 0)); Thread.Sleep(60); }
  }

  public static void Drag(int x2, int y2) {
    Send(Mouse(0x0002, 0)); Thread.Sleep(80);
    MoveTo(x2, y2); Thread.Sleep(80);
    Send(Mouse(0x0004, 0));
  }

  public static void Wheel(int clicks) { Send(Mouse(0x0800, (uint)(clicks * 120))); }

  // a key combination: modifiers down in order, released in reverse
  public static void Keys(int[] vks) {
    foreach (int vk in vks) { Send(Key((ushort)vk, 0, IsExtended(vk) ? 1u : 0u)); Thread.Sleep(15); }
    for (int k = vks.Length - 1; k >= 0; k--) { Send(Key((ushort)vks[k], 0, (IsExtended(vks[k]) ? 1u : 0u) | 2u)); Thread.Sleep(15); }
  }
  static bool IsExtended(int vk) { return (vk >= 0x21 && vk <= 0x2E) || vk == 0x5B || vk == 0x5C; }

  // any text, Thai included, as Unicode key events (independent of the keyboard layout)
  public static void Type(string text) {
    foreach (char ch in text) {
      if (ch == '\r') continue;
      if (ch == '\n') { Keys(new int[] { 0x0D }); continue; }
      Send(Key(0, ch, 4)); Send(Key(0, ch, 4 | 2));
      Thread.Sleep(4);
    }
  }

  // primary screen as JPEG, scaled to at most maxW wide; returns [base64, w, h]
  public static string[] Shot(int left, int top, int width, int height, int maxW) {
    using (Bitmap full = new Bitmap(width, height)) {
      using (Graphics g = Graphics.FromImage(full)) g.CopyFromScreen(left, top, 0, 0, new Size(width, height));
      double s = Math.Min(1.0, (double)maxW / width);
      int w = (int)Math.Round(width * s), h = (int)Math.Round(height * s);
      using (Bitmap small = new Bitmap(w, h)) {
        using (Graphics g = Graphics.FromImage(small)) {
          g.InterpolationMode = InterpolationMode.HighQualityBicubic;
          g.DrawImage(full, 0, 0, w, h);
        }
        ImageCodecInfo jpg = null;
        foreach (ImageCodecInfo c in ImageCodecInfo.GetImageEncoders()) if (c.MimeType == "image/jpeg") jpg = c;
        EncoderParameters ep = new EncoderParameters(1);
        ep.Param[0] = new EncoderParameter(Encoder.Quality, 72L);
        using (MemoryStream ms = new MemoryStream()) {
          small.Save(ms, jpg, ep);
          return new string[] { Convert.ToBase64String(ms.ToArray()), w.ToString(), h.ToString() };
        }
      }
    }
  }
}
'@
[void][JarvisPc]::SetProcessDPIAware()

function Reply($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }

Reply @{ id = 0; ok = $true; ready = $true }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $id = 0
  try {
    $r = $line | ConvertFrom-Json
    $id = [int]$r.id
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $out = @{ id = $id; ok = $true }
    switch ([string]$r.op) {
      'screen' { $out.left = $b.Left; $out.top = $b.Top; $out.width = $b.Width; $out.height = $b.Height }
      'cursor' { $c = [JarvisPc]::Cursor(); $out.x = $c[0]; $out.y = $c[1] }
      'shot' {
        $s = [JarvisPc]::Shot($b.Left, $b.Top, $b.Width, $b.Height, [int]$r.maxW)
        $c = [JarvisPc]::Cursor()
        $out.image = $s[0]; $out.w = [int]$s[1]; $out.h = [int]$s[2]
        $out.left = $b.Left; $out.top = $b.Top; $out.width = $b.Width; $out.height = $b.Height
        $out.cx = $c[0]; $out.cy = $c[1]
      }
      # restore = JARVIS's own pointer: jump to the point, act, and put the user's mouse straight back
      'move' { if (-not $r.restore) { [JarvisPc]::MoveTo([int]$r.x, [int]$r.y) } }
      'click' {
        if ($r.restore) { $u = [JarvisPc]::Cursor(); [void][JarvisPc]::SetCursorPos([int]$r.x, [int]$r.y); Start-Sleep -Milliseconds 25; [JarvisPc]::Click([string]$r.button, [int]$r.count); [void][JarvisPc]::SetCursorPos($u[0], $u[1]) }
        else { [JarvisPc]::MoveTo([int]$r.x, [int]$r.y); Start-Sleep -Milliseconds 60; [JarvisPc]::Click([string]$r.button, [int]$r.count) }
      }
      'drag' {
        if ($r.restore) { $u = [JarvisPc]::Cursor(); [void][JarvisPc]::SetCursorPos([int]$r.x, [int]$r.y); Start-Sleep -Milliseconds 25; [JarvisPc]::Drag([int]$r.x2, [int]$r.y2); [void][JarvisPc]::SetCursorPos($u[0], $u[1]) }
        else { [JarvisPc]::MoveTo([int]$r.x, [int]$r.y); Start-Sleep -Milliseconds 60; [JarvisPc]::Drag([int]$r.x2, [int]$r.y2) }
      }
      'scroll' {
        if ($r.restore) { $u = [JarvisPc]::Cursor(); [void][JarvisPc]::SetCursorPos([int]$r.x, [int]$r.y); Start-Sleep -Milliseconds 20; [JarvisPc]::Wheel([int]$r.clicks); Start-Sleep -Milliseconds 30; [void][JarvisPc]::SetCursorPos($u[0], $u[1]) }
        else { [JarvisPc]::MoveTo([int]$r.x, [int]$r.y); [JarvisPc]::Wheel([int]$r.clicks) }
      }
      'keys' { [JarvisPc]::Keys([int[]]@($r.vks)) }
      'type' { [JarvisPc]::Type([string]$r.text) }
      default { $out.ok = $false; $out.error = 'unknown op' }
    }
    if ($r.op -ne 'shot' -and $r.op -ne 'cursor' -and $r.op -ne 'screen') { $c = [JarvisPc]::Cursor(); $out.cx = $c[0]; $out.cy = $c[1] }
    Reply $out
  } catch {
    Reply @{ id = $id; ok = $false; error = $_.Exception.Message }
  }
}
