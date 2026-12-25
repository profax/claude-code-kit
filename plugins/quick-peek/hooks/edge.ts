// An HTML page drawn by Edge, which Windows 11 comes with, on Windows and under WSL.
import { powershell } from './window'

/**
 * Has Edge write the page IMAGE_PREVIEW_FILE as the PNG IMAGE_PREVIEW_OUT_NAME in
 * IMAGE_PREVIEW_OUT_DIR, with the switches IMAGE_PREVIEW_SWITCHES, one to a line, in
 * IMAGE_PREVIEW_MS milliseconds at most. Edge works in a folder of Windows' own, which it locks
 * files in, and that folder is removed.
 */
export const EDGE = String.raw`
$ErrorActionPreference = 'Stop'
$edge = @('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA') | ForEach-Object { [Environment]::GetEnvironmentVariable($_) } | Where-Object { $_ } |
  ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { [Console]::Error.WriteLine('Edge is not installed'); exit 1 }
$path = $env:IMAGE_PREVIEW_FILE.Replace('\', '/')
# A drive's file is file:///C:/x, a file of a WSL distro file://wsl.localhost/Ubuntu/x.
$parts = $path.TrimStart('/').Split('/')
$rest = ($parts | Select-Object -Skip 1 | ForEach-Object { [Uri]::EscapeDataString($_) }) -join '/'
$address = $(if ($path.StartsWith('//')) { 'file://' } else { 'file:///' }) + $parts[0] + '/' + $rest
$work = Join-Path $env:TEMP ('quick-peek-' + [Guid]::NewGuid().ToString('N'))
[System.IO.Directory]::CreateDirectory($work) | Out-Null
try {
  $shot = Join-Path $work 'page.png'
  $switches = $env:IMAGE_PREVIEW_SWITCHES.Split([char]10) + @('--user-data-dir="' + $work + '\profile"', '--screenshot="' + $shot + '"', $address)
  $process = Start-Process -FilePath $edge -ArgumentList $switches -PassThru
  if (-not $process.WaitForExit([int]$env:IMAGE_PREVIEW_MS)) { & taskkill.exe /T /F /PID $process.Id | Out-Null }
  if (-not (Test-Path $shot)) { [Console]::Error.WriteLine('Edge drew no page'); exit 1 }
  [System.IO.Directory]::CreateDirectory($env:IMAGE_PREVIEW_OUT_DIR) | Out-Null
  Copy-Item $shot (Join-Path $env:IMAGE_PREVIEW_OUT_DIR $env:IMAGE_PREVIEW_OUT_NAME) -Force
} finally {
  # Edge's last processes let go of the profile a moment after it ends.
  foreach ($try in 1..20) {
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path $work)) { break }
    Start-Sleep -Milliseconds 250
  }
}
`.replace('\\${', '${')

/** Edge writing the page `file` as `name` in the folder `dir`, run with `switches` for at most `ms`. */
export function edgeCommand (file: string, dir: string, name: string, switches: string[], ms: number, inherited?: string) {
  const env = { IMAGE_PREVIEW_FILE: file, IMAGE_PREVIEW_OUT_DIR: dir, IMAGE_PREVIEW_OUT_NAME: name, IMAGE_PREVIEW_SWITCHES: switches.join('\n'), IMAGE_PREVIEW_MS: String(ms) }
  return powershell(EDGE, env, ['IMAGE_PREVIEW_FILE', 'IMAGE_PREVIEW_OUT_DIR'], inherited)
}
