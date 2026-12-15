param([IntPtr]$Window)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class WindowCapture {
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr target, uint flags);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
    public struct Rect { public int Left, Top, Right, Bottom; }
}
'@
$rect = [WindowCapture+Rect]::new()
if (![WindowCapture]::GetWindowRect($Window,[ref]$rect)) { throw 'Cannot locate companion' }
$app = [Drawing.Bitmap]::new(($rect.Right-$rect.Left),($rect.Bottom-$rect.Top))
$graphics = [Drawing.Graphics]::FromImage($app)
$dc = $graphics.GetHdc()
try {
    if (![WindowCapture]::PrintWindow($Window,$dc,2)) { throw 'Window capture failed' }
} finally {
    $graphics.ReleaseHdc($dc)
    $graphics.Dispose()
}
$canvas = [Drawing.Bitmap]::new(1366,768)
$g = [Drawing.Graphics]::FromImage($canvas)
$g.Clear([Drawing.Color]::FromArgb(225,232,248))
$g.DrawImageUnscaled($app,[int]((1366-$app.Width)/2),[int]((768-$app.Height)/2))
$canvas.Save("$PSScriptRoot\out\Companion.png",[Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$app.Dispose()
$canvas.Dispose()
