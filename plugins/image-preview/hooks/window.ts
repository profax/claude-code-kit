// A picture in a window of its own, on Windows and under WSL, by a PowerShell script that takes what
// it needs from the environment. Each plugin installs as a folder of its own, so both carry this
// file; `cargo test -p checks` keeps the two copies the same.

// GDI+ reads PNG, JPEG, GIF, BMP and TIFF but no WebP; the codecs of Windows read that too, so a
// picture GDI+ gives up on goes through them and comes back as a PNG in memory.
export const OPEN_PICTURE = String.raw`
function Open-Picture ($path) {
  try { return [System.Drawing.Image]::FromFile($path) } catch { }
  Add-Type -AssemblyName PresentationCore, WindowsBase
  $file = [System.IO.File]::OpenRead($path)
  try {
    $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create($file, 'None', 'OnLoad')
    $encoder = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
    $encoder.Frames.Add($decoder.Frames[0])
    $memory = New-Object System.IO.MemoryStream
    $encoder.Save($memory)
  } finally {
    $file.Dispose()
  }
  return [System.Drawing.Image]::FromStream($memory)
}
`

// A window by the pointer: Windows Terminal draws no pictures, and a WSLg window does not know
// where the pointer is. Shows IMAGE_PREVIEW_FILE, its longer side IMAGE_PREVIEW_SIZE at most, for
// IMAGE_PREVIEW_LIFE seconds at most. Prints `shown` once the window is up, or a line starting
// with `error`, then a `.` every tenth of a second: the reader wakes on each and can end the
// program, and with no reader left the write fails and it ends itself. The focus and the pointer
// stay with the terminal.
export const WINDOWS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
${OPEN_PICTURE}
$largest = [int]$env:IMAGE_PREVIEW_SIZE
$life = [int]$env:IMAGE_PREVIEW_LIFE
# A window that takes no focus, stays on top and lets the pointer through, and the scale of the
# screen. Compiled once into the temp folder: compiling takes a second. A changed class needs a new
# file name, or the one compiled before loads.
$assembly = Join-Path $env:TEMP 'image-preview-popup-2.dll'
if (-not (Test-Path $assembly)) {
  try {
  Add-Type -OutputAssembly $assembly -OutputType Library -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class ImagePreviewPopup : System.Windows.Forms.Form {
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(System.Drawing.Point point, uint flags);
  [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int kind, out uint x, out uint y);
  // Before any window: a process Windows takes for one that knows no scale gets its windows
  // stretched to the scale, and the picture blurred. Per monitor where Windows has it.
  public static void Sharp() {
    try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch (EntryPointNotFoundException) { }
    SetProcessDPIAware();
  }
  // The scale of the screen at a point in its pixels: 2.0 at 200%.
  public static double ScaleAt(int x, int y) {
    uint dpiX, dpiY;
    try {
      if (GetDpiForMonitor(MonitorFromPoint(new System.Drawing.Point(x, y), 2), 0, out dpiX, out dpiY) == 0) return dpiX / 96.0;
    } catch (DllNotFoundException) { } catch (EntryPointNotFoundException) { }
    using (System.Drawing.Graphics screen = System.Drawing.Graphics.FromHwnd(IntPtr.Zero)) { return screen.DpiX / 96.0; }
  }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override System.Windows.Forms.CreateParams CreateParams {
    get {
      System.Windows.Forms.CreateParams p = base.CreateParams;
      p.ExStyle |= 0x08000000 | 0x00000080 | 0x00000008 | 0x00000020;
      return p;
    }
  }
}
'@
  } catch {
    # Another preview is compiling it this very second: its file is the one loaded.
  }
}
Add-Type -Path $assembly
[ImagePreviewPopup]::Sharp()
try { $image = Open-Picture $env:IMAGE_PREVIEW_FILE } catch { [Console]::Out.WriteLine('error: cannot read the image'); exit 1 }
$cursor = [System.Windows.Forms.Cursor]::Position
$area = [System.Windows.Forms.Screen]::FromPoint($cursor).WorkingArea
# Sizes are in the screen's pixels: the window is as large as at 100%, a picture larger than that
# is drawn from its own pixels, not from fewer.
$scale = [ImagePreviewPopup]::ScaleAt($cursor.X, $cursor.Y)
$largest = $largest * $scale
$fit = [Math]::Min($scale, [Math]::Min($largest / [Math]::Max($image.Width, $image.Height), [Math]::Min($area.Width * 0.7 / $image.Width, $area.Height * 0.7 / $image.Height)))
$pad = [int](6 * $scale)
$gap = [int](18 * $scale)
$width = [int]($image.Width * $fit) + $pad * 2
$height = [int]($image.Height * $fit) + $pad * 2
# Above the pointer and to its right, or below and to its left where there is no room: the pointer
# stays over the terminal.
$x = $cursor.X + $gap
$y = $cursor.Y - $gap - $height
if ($y -lt $area.Top) { $y = $cursor.Y + $gap }
if ($x + $width -gt $area.Right) { $x = $cursor.X - $gap - $width }
$x = [Math]::Max($area.Left, [Math]::Min($x, $area.Right - $width))
$y = [Math]::Max($area.Top, [Math]::Min($y, $area.Bottom - $height))
$form = New-Object ImagePreviewPopup
$form.FormBorderStyle = 'None'
$form.ShowInTaskbar = $false
$form.TopMost = $true
$form.StartPosition = 'Manual'
$form.Bounds = New-Object System.Drawing.Rectangle($x, $y, $width, $height)
$form.BackColor = [System.Drawing.Color]::FromArgb(32, 32, 32)
$form.Padding = New-Object System.Windows.Forms.Padding($pad)
$form.Opacity = 0.99
$box = New-Object System.Windows.Forms.PictureBox
$box.Dock = 'Fill'
$box.SizeMode = 'Zoom'
$box.Image = $image
$form.Controls.Add($box)
$form.add_Shown({ [Console]::Out.WriteLine('shown'); [Console]::Out.Flush() })
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = $life * 1000
$timer.add_Tick({ $form.Close() })
$timer.Start()
$beat = New-Object System.Windows.Forms.Timer
$beat.Interval = 100
$beat.add_Tick({ try { [Console]::Out.WriteLine('.'); [Console]::Out.Flush() } catch { $form.Close() } })
$beat.Start()
[System.Windows.Forms.Application]::Run($form)
`

/** The script as `-EncodedCommand` takes it: UTF-16LE in base64. */
function encodedCommand (script: string) {
  const bytes = new Uint8Array(script.length * 2)
  for (let i = 0; i < script.length; i++) {
    const code = script.charCodeAt(i)
    bytes[i * 2] = code & 0xff
    bytes[i * 2 + 1] = code >> 8
  }
  return bytes.toBase64()
}

/**
 * A PowerShell script run with `env`: no profile, no questions, no script policy. From WSL the
 * variables cross into Windows through WSLENV, the ones in `paths` turned into Windows paths.
 */
export function powershell (script: string, env: Record<string, string>, paths: string[], inherited?: string) {
  const names = Object.keys(env).map(name => (paths.includes(name) ? `${name}/p` : name))
  return {
    argv: ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedCommand(script)],
    env: { ...env, WSLENV: [inherited, ...names].filter(Boolean).join(':') }
  }
}

/** The window of the picture `file`, `size` its longer side at most, gone after `life` seconds. */
export function windowCommand (file: string, size: number, life: number, inherited?: string) {
  const env = { IMAGE_PREVIEW_FILE: file, IMAGE_PREVIEW_SIZE: String(size), IMAGE_PREVIEW_LIFE: String(life) }
  return powershell(WINDOWS, env, ['IMAGE_PREVIEW_FILE'], inherited)
}
