// A picture read by Windows' own codecs, on Windows and under WSL.
import { OPEN_PICTURE, powershell } from './window'

// Reads a picture with what every Windows has, for a machine without ImageMagick: writes
// IMAGE_PREVIEW_FILE as IMAGE_PREVIEW_FORMAT (`bmp` or `png`) to IMAGE_PREVIEW_OUT_NAME in
// IMAGE_PREVIEW_OUT_DIR, its longer side IMAGE_PREVIEW_SIDE (`n` stretched or shrunk to it, `n>`
// only shrunk, none as it is). The folder comes apart from the name because WSLENV carries over
// only a path that exists.
export const READER = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
${OPEN_PICTURE}
$image = Open-Picture $env:IMAGE_PREVIEW_FILE
$side = "$env:IMAGE_PREVIEW_SIDE"
$scale = 1.0
if ($side) {
  $scale = [int]$side.TrimEnd('>') / [Math]::Max($image.Width, $image.Height)
  if ($side.EndsWith('>')) { $scale = [Math]::Min(1.0, $scale) }
}
$width = [Math]::Max(1, [int]($image.Width * $scale))
$height = [Math]::Max(1, [int]($image.Height * $scale))
$bitmap = New-Object System.Drawing.Bitmap($width, $height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$graphics.DrawImage($image, 0, 0, $width, $height)
$graphics.Dispose()
[System.IO.Directory]::CreateDirectory($env:IMAGE_PREVIEW_OUT_DIR) | Out-Null
$format = if ($env:IMAGE_PREVIEW_FORMAT -eq 'png') { [System.Drawing.Imaging.ImageFormat]::Png } else { [System.Drawing.Imaging.ImageFormat]::Bmp }
$bitmap.Save((Join-Path $env:IMAGE_PREVIEW_OUT_DIR $env:IMAGE_PREVIEW_OUT_NAME), $format)
`

/** Windows reading `file` into `name` in the folder `dir`, as `READER` says. */
export function readerCommand (file: string, dir: string, name: string, format: 'bmp' | 'png', side: string | undefined, inherited?: string) {
  const env = { IMAGE_PREVIEW_FILE: file, IMAGE_PREVIEW_OUT_DIR: dir, IMAGE_PREVIEW_OUT_NAME: name, IMAGE_PREVIEW_FORMAT: format, IMAGE_PREVIEW_SIDE: side ?? '' }
  return powershell(READER, env, ['IMAGE_PREVIEW_FILE', 'IMAGE_PREVIEW_OUT_DIR'], inherited)
}
