// A picture a reply names is shown on its card where the terminal draws pictures (Ghostty, kitty
// and iTerm2, and tmux that passes them on): first written as a PNG no larger than a card needs, in the plugin's own temp folder, by
// sips on macOS or by ImageMagick. A PDF shows its first page, written by sips on macOS or by
// pdftoppm. An HTML page is shown as it looks: WebKit draws it on macOS, or else Quick Look, and Chrome or Chromium
// on Linux, none with the network. On Windows and under WSL, whose terminal draws no pictures, a
// window by the pointer shows them, and Edge draws the page. Elsewhere, and until it is written, the card shows the name,
// size and age, and a page's first lines.
import type { EngineInterface, FsStat } from 'claude-code'

import { edgeCommand } from './edge'
import { nameOf } from './paths'
import { isCutOff, run, systemOf } from './system'
import { graphicsOf } from './terminal'
import { WEBKIT } from './webkit'

type Engine = EngineInterface

/**
 * A picture as the terminal draws it: the PNG written of it, that PNG's size in pixels, and the PNG
 * itself in base64 for a terminal that is sent the bytes.
 */
export type Picture = { file: string; width: number; height: number; png?: string }

const EXTENSIONS = new Set('png jpg jpeg gif webp bmp tif tiff heic heif avif pdf'.split(' '))
// What the window reads itself; a page it is given as the PNG Edge wrote.
const WINDOW_EXTENSIONS = new Set('png jpg jpeg gif webp bmp tif tiff'.split(' '))
const PAGES = new Set(['html', 'htm', 'xhtml'])
const BROWSERS = ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser']
// The side of the square of a page a browser draws, in the page's own pixels.
const PAGE_SIDE = 1280
// How long a browser may take: a second on an idle machine, half a minute on a busy one. Under Edge
// PowerShell also starts and removes Edge's folder.
const BROWSER_MS = 60_000
const EDGE_MS = BROWSER_MS + 20_000
// A page is drawn as soon as a reply names it, so it must not reach the network: every address goes
// to a proxy that isn't there, this machine's too, and WebRTC, which passes a proxy by, may send
// nothing around it.
const OFFLINE = ['--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp']
// The longer side written, in pixels: a card is at most a hundred columns wide, and a column is
// about 16 pixels on a high-density screen.
const SIDE = 1600
// A larger file is left alone: reading it would keep the machine busy for a card.
const MAX_BYTES = 64 * 1024 * 1024
// What ImageMagick may take to read a picture: a crafted one could otherwise fill the memory or
// the disk, or keep it busy for good.
const LIMITS = ['-limit', 'memory', '256MiB', '-limit', 'map', '512MiB', '-limit', 'area', '128MP', '-limit', 'disk', '1GiB', '-limit', 'time', '30']
// A picture sent smaller than this, its longer side in pixels, tells nothing on a card.
const MIN_SIDE = 160
const KEPT = 100
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * How a picture is shown: on the card, from its file or by its bytes, in a window by the pointer, or
 * not at all.
 */
export type Showing = 'file' | 'bytes' | 'window' | 'none'

// Per path, size, time of change and bytes allowed: the picture, null where none could be written, or the
// writing under way.
const pictures = new Map<string, Picture | null | Promise<void>>()
let drawing: Promise<Showing> | undefined
let folder: Promise<string> | undefined
let written = 0
// The pages, drawn one at a time: a reply may name twenty, and each takes a browser of its own.
let drawingPages: Promise<unknown> = Promise.resolve()

/** Forgets the pictures and what the terminal draws: a session starts, maybe in another terminal. */
export function forgetPictures () {
  pictures.clear()
  drawing = undefined
  folder = undefined
}

/** The file's extension in lower case, or '' where its name has none. */
function extensionOf (path: string) {
  const name = nameOf(path).toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1) : ''
}

/** Whether the file is a picture by its name; a PDF is one, shown by its first page. */
export const isPicture = (path: string) => EXTENSIONS.has(extensionOf(path))

/** Whether the file is an HTML page by its name. */
export const isPage = (path: string) => PAGES.has(extensionOf(path))

const isPdf = (path: string) => extensionOf(path) === 'pdf'

/** Whether the window shows the file as it is, by its name. */
export const isWindowed = (path: string) => WINDOW_EXTENSIONS.has(extensionOf(path))

/**
 * How pictures are shown here. On Windows and under WSL a window shows them, unless the terminal reads
 * them itself, though not over SSH, where it would open on another machine's desktop.
 */
export function showingOf ($: Engine) {
  return (drawing ??= (async (): Promise<Showing> => {
    const [graphics, system, sshConnection, sshTty] = await Promise.all([graphicsOf($), systemOf($), $.env.get('SSH_CONNECTION'), $.env.get('SSH_TTY')])
    const canWindow = (system === 'windows' || system === 'wsl') && sshConnection === undefined && sshTty === undefined
    return graphics !== 'file' && canWindow ? 'window' : graphics
  })().catch(error => {
    drawing = undefined
    throw error
  }))
}

/**
 * `<CLAUDE_CODE_TMPDIR or /tmp>/claude-<uid>/quick-peek/<session>`, made once; on Windows
 * `<CLAUDE_CODE_TMPDIR or %TEMP%>\claude\quick-peek\<session>`, which the program that writes there
 * makes. Each session has a folder of its own, since each numbers its pictures from 1.
 */
function folderOf ($: Engine) {
  return (folder ??= (async () => {
    const [named, session] = await Promise.all([$.env.get('CLAUDE_CODE_TMPDIR'), $.session.id()])
    if ((await systemOf($)) === 'windows') return `${(named || (await $.env.get('TEMP')) || '').replace(/[\\/]+$/, '')}\\claude\\quick-peek\\${session}`
    const uid = (await $.process.run(['id', '-u'])).stdout.trim()
    const path = `${(named || '/tmp').replace(/\/+$/, '')}/claude-${uid}/quick-peek/${session}`
    if ((await $.process.run(['mkdir', '-p', path])).exitCode !== 0) throw new Error(`can't create ${path}`)
    return path
  })().catch(error => {
    folder = undefined
    throw error
  }))
}

/** A PNG's width and height from its header; undefined for anything else. */
function sizeOfPng (bytes: Uint8Array) {
  if (bytes.length < 24 || PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

/** The PNG at `file` with its size; null where there is none. */
async function pngAt ($: Engine, file: string): Promise<Picture | null> {
  const bytes = await $.fs.read(file, { as: 'bytes' }).catch(() => undefined)
  const size = bytes && sizeOfPng(Uint8Array.fromBase64(bytes.base64))
  return size && size.width > 0 && size.height > 0 ? { file, ...size } : null
}

// What a browser draws a page with, whichever it is.
const SWITCHES = [
  '--headless', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
  '--disable-background-networking', '--hide-scrollbars', ...OFFLINE, `--window-size=${PAGE_SIDE},${PAGE_SIDE}`,
  // Two seconds of the page's own time for its scripts, which pass at once.
  '--virtual-time-budget=2000'
]

/** Runs `draw` once the pages asked for before it are done. */
function inTurn (draw: () => Promise<Picture | null>) {
  const drawn = drawingPages.then(draw)
  drawingPages = drawn.catch(() => undefined)
  return drawn
}

/** Writes the HTML page at `path` as a PNG of how it looks at its top. Null where nothing draws it. */
async function writePage ($: Engine, path: string): Promise<Picture | null> {
  const system = await systemOf($)
  const dir = await folderOf($)
  const name = String(++written)
  if (system === 'windows' || system === 'wsl') {
    const { argv, env } = edgeCommand(path, dir, `${name}.png`, SWITCHES, BROWSER_MS, await $.env.get('WSLENV'))
    const ran = await $.process.run(argv, { env, timeoutMs: EDGE_MS })
    return ran.exitCode === 0 ? pngAt($, `${dir}${system === 'windows' ? '\\' : '/'}${name}.png`) : null
  }
  const base = `${dir}/${name}`
  if (system === 'macos') {
    const ran = await run($, ['osascript', '-l', 'JavaScript', '-e', WEBKIT, path, `${base}.png`, base, String(PAGE_SIDE), String(SIDE)], { timeoutMs: BROWSER_MS })
    const picture = ran?.exitCode === 0 ? await pngAt($, `${base}.png`) : null
    if (picture) return picture
    // Quick Look names the PNG after the page, so each page has a folder of its own.
    if ((await $.process.run(['mkdir', '-p', base])).exitCode !== 0) return null
    await $.process.run(['qlmanage', '-t', '-s', String(SIDE), '-o', base, path])
    return pngAt($, `${base}/${nameOf(path)}.png`)
  }
  const profile = `${base}.profile`
  const address = `file://${path.split('/').map(encodeURIComponent).join('/')}`
  try {
    for (const browser of BROWSERS) {
      // One browser's failure, or its time running out, leaves the next to try.
      const ran = await run($, [browser, ...SWITCHES, `--user-data-dir=${profile}`, `--screenshot=${base}.png`, address], { timeoutMs: BROWSER_MS })
      const picture = ran?.exitCode === 0 ? await pngAt($, `${base}.png`) : null
      if (picture) return picture
    }
    return null
  } finally {
    await $.process.run(['rm', '-rf', profile]).catch(() => undefined)
  }
}

/** Writes the picture at `path` as a PNG, by the first program that manages it. Null when none does. */
async function write ($: Engine, path: string): Promise<Picture | null> {
  const system = await systemOf($)
  if (system === 'windows') return null
  const base = `${await folderOf($)}/${++written}`
  const out = `${base}.png`
  const readers = [
    ...(system === 'macos' ? [['sips', '-s', 'format', 'png', '-Z', String(SIDE), path, '--out', out]] : []),
    // ImageMagick hands a PDF to Ghostscript, which is not run on a file a reply names; pdftoppm
    // writes `<base>.png` of the first page alone.
    ...(isPdf(path)
      ? [['pdftoppm', '-png', '-f', '1', '-l', '1', '-singlefile', '-scale-to', String(SIDE), path, base]]
      // `[0]`: the first frame of an animation, or the first page of a TIFF.
      : ['magick', 'convert'].map(name => [name, ...LIMITS, `${path}[0]`, '-resize', `${SIDE}x${SIDE}>`, `PNG:${out}`]))
  ]
  for (const argv of readers) {
    if ((await run($, argv))?.exitCode !== 0) continue
    return pngAt($, out)
  }
  return null
}

/** Writes the PNG `file` as `out`, `side` pixels its longer side. False where no program manages it. */
async function shrink ($: Engine, file: string, out: string, side: number) {
  const readers = [
    ...((await systemOf($)) === 'macos' ? [['sips', '-s', 'format', 'png', '-Z', String(side), file, '--out', out]] : []),
    ...['magick', 'convert'].map(name => [name, ...LIMITS, file, '-resize', `${side}x${side}>`, `PNG:${out}`])
  ]
  for (const argv of readers) if ((await run($, argv))?.exitCode === 0) return true
  return false
}

/** `picture` with its bytes, at most `room` of them, made smaller until they fit. Null where they can't. */
async function sent ($: Engine, picture: Picture, room: number): Promise<Picture | null> {
  let file = picture.file
  let side = Math.max(picture.width, picture.height)
  for (;;) {
    const { size } = await $.fs.stat(file)
    if (size <= room) return { ...picture, file, png: (await $.fs.read(file, { as: 'bytes' })).base64 }
    // A PNG's bytes go with its area, and a little more to a pixel in a smaller one.
    side = Math.floor(side * Math.min(0.9, 0.95 * Math.sqrt(room / size)))
    if (side < MIN_SIDE) return null
    file = picture.file.replace(/\.png$/, `.${side}.png`)
    if (!(await shrink($, picture.file, file, side))) return null
  }
}

/**
 * The picture at `path` as the terminal draws it, with its bytes where `room`, the most of them, is
 * given. Undefined while it is being written, and `ready` is called once it is; null where it can't
 * be.
 */
export function pictureAt ($: Engine, path: string, stat: FsStat, ready: () => void, room?: number): Picture | null | undefined {
  if (stat.kind !== 'file' || stat.size > MAX_BYTES) return null
  const key = `${path}\n${stat.size}\n${stat.mtimeMs}\n${room ?? ''}`
  const known = pictures.get(key)
  if (known instanceof Promise) return undefined
  if (known !== undefined) return known
  if (pictures.size >= KEPT) pictures.delete(pictures.keys().next().value!)
  const drawn = isPage(path) ? inTurn(() => writePage($, path)) : write($, path)
  const writing = drawn.then(picture => (picture && room !== undefined ? sent($, picture, room) : picture)).catch(error => (isCutOff(error) ? undefined : null)).then(picture => {
    if (pictures.get(key) !== writing) return
    // Cut off with the drawing that asked for it, it is written again for the next.
    if (picture === undefined) pictures.delete(key)
    else pictures.set(key, picture)
    if (picture !== null) ready()
  })
  pictures.set(key, writing)
  return undefined
}

/**
 * The cells a picture of `width` by `height` pixels takes within `columns` by `rows`, a cell twice
 * as tall as it is wide.
 */
export function fit (width: number, height: number, columns: number, rows: number) {
  let wide = Math.max(1, columns)
  let tall = Math.max(1, Math.round((wide * height) / width / 2))
  if (tall > rows) {
    tall = Math.max(1, rows)
    wide = Math.max(1, Math.min(columns, Math.round((tall * 2 * width) / height)))
  }
  return { columns: wide, rows: tall }
}
