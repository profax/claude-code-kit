// A picture a reply names is shown on its card where the terminal draws pictures (Ghostty and
// kitty): first written as a PNG no larger than a card needs, in the plugin's own temp folder, by
// sips on macOS or by ImageMagick. A PDF shows its first page, written by sips on macOS or by
// pdftoppm. An HTML page is shown as it looks: Quick Look draws it on macOS, and Chrome or Chromium
// on Linux, neither with the network. On Windows and under WSL, whose terminal draws no pictures, a
// window by the pointer shows them, and Edge draws the page. Elsewhere, and until it is written, the card shows the name,
// size and age, and a page's first lines.
import type { EngineInterface, FsStat } from 'claude-code'

import { edgeCommand } from './edge'
import { nameOf } from './paths'
import { systemOf } from './system'

type Engine = EngineInterface

/** A picture as the terminal draws it: the PNG written of it, and that PNG's size in pixels. */
export type Picture = { file: string; width: number; height: number }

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
const KEPT = 100
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** How a picture is shown: on the card, in a window by the pointer, or not at all. */
export type Showing = 'card' | 'window' | 'none'

// Per path, size and time of change: the picture, null where none could be written, or the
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
 * How pictures are shown here. Ghostty and kitty draw one from a file; inside tmux their variables
 * are still there, but tmux passes no pictures through. On Windows and under WSL a window shows it,
 * though not over SSH, where it would open on another machine's desktop.
 */
export function showingOf ($: Engine) {
  return (drawing ??= (async (): Promise<Showing> => {
    const [program, term, kittyWindow, tmux, sshConnection, sshTty] = await Promise.all([
      $.env.get('TERM_PROGRAM'), $.env.get('TERM'), $.env.get('KITTY_WINDOW_ID'), $.env.get('TMUX'), $.env.get('SSH_CONNECTION'), $.env.get('SSH_TTY')
    ])
    if (tmux === undefined && (program === 'ghostty' || term === 'xterm-ghostty' || term === 'xterm-kitty' || kittyWindow !== undefined)) return 'card'
    const system = await systemOf($)
    return (system === 'windows' || system === 'wsl') && sshConnection === undefined && sshTty === undefined ? 'window' : 'none'
  })())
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
  })())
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
      const ran = await $.process.run([browser, ...SWITCHES, `--user-data-dir=${profile}`, `--screenshot=${base}.png`, address], { timeoutMs: BROWSER_MS }).catch(() => undefined)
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
    if ((await $.process.run(argv).catch(() => undefined))?.exitCode !== 0) continue
    return pngAt($, out)
  }
  return null
}

/**
 * The picture at `path` as the terminal draws it. Undefined while it is being written, and `ready`
 * is called once it is; null where it can't be.
 */
export function pictureAt ($: Engine, path: string, stat: FsStat, ready: () => void): Picture | null | undefined {
  if (stat.kind !== 'file' || stat.size > MAX_BYTES) return null
  const key = `${path}\n${stat.size}\n${stat.mtimeMs}`
  const known = pictures.get(key)
  if (known instanceof Promise) return undefined
  if (known !== undefined) return known
  if (pictures.size >= KEPT) pictures.delete(pictures.keys().next().value!)
  const writing = (isPage(path) ? inTurn(() => writePage($, path)) : write($, path)).catch(() => null).then(picture => {
    if (pictures.get(key) !== writing) return
    pictures.set(key, picture)
    if (picture) ready()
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
