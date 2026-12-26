// Mod tests, run against the engine itself: `claude plugin test .`
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, RenderElement } from 'claude-code'

import { addressOf, forgetRoom, hasRoom } from './beside'
import { excerptOf, isText } from './code'
import { forgetConflicts } from './conflicts'
import { blocks, inline, items, wrap } from './markdown'
import { EDGE } from './edge'
import { WEBKIT } from './webkit'
import { lineOf, pathOfSpan, pathsIn, resolve } from './paths'

const VIDEO = '/Users/ana/videos/borrador.mp4'
const FOLDER = '/Users/ana/videos'
const README = '/project/app/README.md'
const SOURCE = '/project/app/src/app.ts'
const WIN_HOME = 'C:\\Users\\ana'
const WIN_ROOT = 'C:\\project\\app'
const WIN_VIDEO = 'C:\\Users\\ana\\videos\\borrador.mp4'
const WIN_README = 'C:\\project\\app\\README.md'
const WIN_SOURCE = 'C:\\project\\app\\src\\app.ts'
const WIN_PHOTO = 'C:\\Users\\ana\\avatar.jpg'
const WIN_PAGE = 'C:\\project\\app\\index.html'
const SCRIPT = '/Users/ana/bin/deploy.command'
const BINARY = '/project/app/target/release/app'
const WIN_SETUP = 'C:\\Users\\ana\\setup.exe'
const ENV = '/project/app/.env'
const PHOTO = '/Users/ana/Pictures/avatar.jpg'
const LONG_PHOTO = '/Users/ana/Pictures/team-offsite-in-the-mountains-before-sunrise.jpg'
const PAPER = '/Users/ana/Documents/invoice.pdf'
const PAGE = '/Users/ana/site/our team#1.html'
const CODE = ['import { run } from \'./run\'', '', '// Starts it', 'export async function start (port: number) {', '  const server = await run(port)', '  return server', '}', ''].join('\n')
const SCREEN = { columns: 60, rows: 40, isFullscreen: true }

/**
 * Everything beneath the plugin: the session (its folder lost when `cwdError` is given), the files that
 * are there, the programs it runs (those in `failing` exit 1, and `uname` gives no answer), the size in `pixels` of every picture
 * they write and its bytes by its file in `pngBytes`, what `tmux` says of itself, the programs in `cutOff`
 * whose first run the engine cuts off, the engine's `version`, whether the folder is in Git, what the engine draws, and the lines the plugin logs.
 * More `files` are there, each with the path it leads to, a folder where that ends in a slash. The system has a
 * program for every file but those whose names end in one of `without`; on Linux it is started by `opener`.
 */
function world (on: On, { env = {}, cwd, cwdError, failing = [], platform = 'linux', plugins = [], pixels = [600, 800], pngBytes = () => 1024, tmux, cutOff = [], version = '2.1.325', isRepo = true, manager = 'ListActivatableNames', files = {}, without = [], opener = 'xdg-open', askingMs = 0 }: { askingMs?: number; manager?: 'ListNames' | 'ListActivatableNames' | 'none'; files?: Record<string, string>; without?: string[]; opener?: string; version?: string; isRepo?: boolean; cutOff?: string[]; pngBytes?: (file: string) => number; tmux?: string; env?: Record<string, string>; cwd?: string; cwdError?: string; failing?: string[]; platform?: 'linux' | 'macos' | 'windows' | 'wsl'; plugins?: object[] | 'never'; pixels?: [number, number] } = {}) {
  const clock = mock.clock(on, { now: 0 })
  const isWindows = platform === 'windows'
  // Windows names the home folder in USERPROFILE and the system in OS; it has no HOME.
  mock.env(on, { ...(isWindows ? { USERPROFILE: WIN_HOME, OS: 'Windows_NT' } : { HOME: '/Users/ana' }), ...(platform === 'wsl' && { WSL_DISTRO_NAME: 'Ubuntu' }), ...env })
  const there: Record<string, 'file' | 'dir'> = isWindows
    ? { [WIN_VIDEO]: 'file', [WIN_README]: 'file', [WIN_SOURCE]: 'file', [WIN_SETUP]: 'file', [WIN_PHOTO]: 'file', [WIN_PAGE]: 'file' }
    : { [VIDEO]: 'file', [FOLDER]: 'dir', [README]: 'file', [SOURCE]: 'file', [SCRIPT]: 'file', [BINARY]: 'file', [ENV]: 'file', [PHOTO]: 'file', [LONG_PHOTO]: 'file', [PAPER]: 'file', [PAGE]: 'file' }
  for (const [path, real] of Object.entries(files)) there[path] = real.endsWith('/') ? 'dir' : 'file'
  const root = isWindows ? WIN_ROOT : '/project/app'
  const runs: string[][] = []
  const runEnvs: Record<string, string>[] = []
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => (cwdError !== undefined ? { deny: cwdError } : { value: cwd ?? root }))
  on('session.id', () => ({ value: 's-1' }))
  on('session.root', () => ({ value: root }))
  on('session.version', () => ({ value: { version, base: version } }))
  on('session.repo', () => ({ value: isRepo ? { root, remote: null, internal: false, name: null } : null }))
  const cut = new Set(cutOff)
  on('process.run', ($, e) => {
    if (cut.delete(e.argv[0]!)) return { deny: `$.process.run(${e.argv[0]}) aborted` }
    // `uname` only tells the plugin which system it is on; Windows has none.
    if (e.argv[0] === 'uname') {
      if (isWindows) return { deny: 'ENOENT: uname' }
      if (failing.includes('uname')) return { deny: 'uname: no answer within 30000 ms' }
      return { value: { exitCode: 0, stdout: platform === 'macos' ? 'Darwin\n' : 'Linux\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv[0] === 'tmux') return { value: { exitCode: tmux === undefined ? 127 : 0, stdout: `${tmux ?? ''}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    // Of the names D-Bus lists, only the file manager's matters here.
    if (e.argv[0] === 'dbus-send' && e.argv.at(-1)!.startsWith('org.freedesktop.DBus.List')) {
      const isListed = !failing.includes('dbus-send') && e.argv.at(-1) === `org.freedesktop.DBus.${manager}`
      return { value: { exitCode: 0, stdout: `   array [\n      string "org.freedesktop.DBus"\n${isListed ? '      string "org.freedesktop.FileManager1"\n' : ''}   ]\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    if (e.argv.includes(WEBKIT)) {
      runs.push(['webkit', ...e.argv.slice(5)])
      return { value: { exitCode: failing.includes('webkit') ? 1 : 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    // What has a program is only asked: a line for each file, or for each extension on Windows.
    const pairs = e.argv[0] === 'osascript' ? e.argv.slice(5) : e.argv[0] === 'sh' && e.argv[2]!.includes('xdg-mime') ? e.argv.slice(4) : undefined
    const extensions = e.init?.env?.QUICK_PEEK_EXTENSIONS
    if (pairs || extensions !== undefined) {
      if (failing.includes(e.argv[0]!)) return { value: { exitCode: 1, stdout: '', stderr: 'out of memory', isStdoutTruncated: false, isStderrTruncated: false } }
      const names = pairs ? pairs.filter((_, i) => i % 2 === 1) : extensions!.split(' ')
      const program = !pairs ? 'explorer.exe' : platform === 'macos' ? 'open' : opener
      const lines = names.map(name => (without.some(end => name.endsWith(end)) ? '-' : program))
      const answer = { value: { exitCode: 0, stdout: `${lines.join('\n')}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      return askingMs > 0 ? clock.sleep(askingMs).then(() => answer) : answer
    }
    // On Linux a shell leaves a program on its own: the command after the script is what counts.
    if (e.argv[0] === 'sh' && e.argv[2]!.includes('nohup')) {
      runs.push(e.argv.slice(4))
      return { value: { exitCode: failing.includes(e.argv[4]!) ? 1 : 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    // The list of plugins only tells the plugin what is installed; `never`: it doesn't come.
    const isList = e.argv.join(' ') === 'claude plugin list --json'
    if (!isList || plugins === 'never') {
      runs.push([...e.argv])
      runEnvs.push({ ...e.init?.env })
    }
    if (isList && plugins === 'never') return new Promise<never>(() => {})
    const stdout = e.argv[0] === 'wslpath' ? `\\\\wsl.localhost\\Ubuntu${e.argv[2]!.replaceAll('/', '\\')}\n` : e.argv[0] === 'id' ? '501\n' : isList ? JSON.stringify(plugins) : ''
    return { value: { exitCode: failing.includes(e.argv[0]!) ? 1 : 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  // A host that is not Windows takes a Windows path for a relative one and puts its own working
  // folder before it: the world looks at the path the plugin asked about.
  const asked = (path: string) => path.replace(/^\/.*\/(?=[A-Za-z]:\\)/, '')
  on('fs.stat', ($, e) => {
    const path = asked(e.path)
    if (path.endsWith('.png')) return { value: { kind: 'file' as const, size: pngBytes(path), mtimeMs: 0, isLink: false, realPath: path } }
    const kind = platform === 'macos' && path === '/System/Library/CoreServices' ? 'dir' : there[path]
    if (!kind) return { deny: `ENOENT: ${path}` }
    return { value: { kind, size: path === SOURCE || path === WIN_SOURCE || path.endsWith('.html') ? CODE.length : path === ENV ? 29 : 12 * 1024 * 1024, mtimeMs: 0, isLink: (files[path] ?? path) !== path, realPath: files[path] ?? path } }
  })
  on('fs.read', ($, e) => {
    const path = asked(e.path)
    if (path === SOURCE || path === WIN_SOURCE || path === PAGE || path === WIN_PAGE) return { value: CODE }
    if (path === ENV) return { value: 'API_TOKEN=sk-live-0123456789\n' }
    // The PNG a reader wrote, by default of a portrait photo: only its header's size matters here.
    if (path.endsWith('.png')) return { value: { base64: pngHeader(...pixels, pngBytes(path)) } }
    return { deny: `ENOENT: ${e.path}` }
  })
  // The window by the pointer: says it is shown, then a `.` every tenth of a second until it is ended.
  const windows: { env: Record<string, string>; isEnded: boolean }[] = []
  on('process.spawn', async function * ($, e) {
    const opened = { env: { ...e.env }, isEnded: false }
    windows.push(opened)
    try {
      if (failing.includes('window')) {
        yield { stream: 'stdout' as const, text: 'error: no display\r\n' }
        return { value: { code: 1, signal: null } }
      }
      yield { stream: 'stdout' as const, text: 'shown\r\n' }
      for (;;) {
        await clock.sleep(100)
        yield { stream: 'stdout' as const, text: '.\r\n' }
      }
    } finally {
      opened.isEnded = true
    }
  })
  on('ui.render', ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box key="engine" />
  })
  const logs: { text: string; to: string }[] = []
  on('ui.log', ($, e) => {
    logs.push({ text: e.text, to: e.to })
    return { value: undefined }
  })
  return { clock, runs, runEnvs, windows, logs }
}

/** A PNG's signature and header chunk, which name its size. */
function pngHeader (width: number, height: number, length: number) {
  const bytes = new Uint8Array(Math.max(33, length))
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes.toBase64()
}

const startSession = ($: Engine, cwd = '/project/app') => $.session.start({ cwd, surface: 'terminal', isInteractive: true })
const reply = ($: Engine, text: string, viewport: { columns: number; rows: number; isFullscreen: boolean } = SCREEN) =>
  $.ui.mount({ plugin: 'quick-peek', surface: 'terminal', component: 'AssistantMessage', requestId: 'a-1', props: { text, isFirstOfReply: true }, viewport })

test('finds absolute, home, relative and bare paths, and cuts what a sentence adds', () => {
  const found = (text: string) => pathsIn(text).map(({ start, end, target }) => [text.slice(start, end), target])
  expect(found('Lo dejé en /Users/ana/x.mp4. Y en ~/notas.md, ¿vale?')).toEqual([['/Users/ana/x.mp4', '/Users/ana/x.mp4'], ['~/notas.md', '~/notas.md']])
  expect(found('Mira src/app.ts:42 y README.md (la raíz).')).toEqual([['src/app.ts:42', 'src/app.ts'], ['README.md', 'README.md']])
  expect(found('see https://example.com/a/b.html and/or 1/2')).toEqual([['and/or', 'and/or'], ['1/2', '1/2']])
  expect(found('a word, then this')).toEqual([])
  expect(pathOfSpan('~/My Videos/a b.mp4')).toBe('~/My Videos/a b.mp4')
  expect(pathOfSpan('npm run build')).toBeUndefined()
  expect(resolve('../b/./c.txt', '/project/app', '/Users/ana')).toBe('/project/b/c.txt')
  expect(resolve('~/x', '/project/app', '/Users/ana')).toBe('/Users/ana/x')
})

test('a path with a line names it; a file of code or text is known by its name', () => {
  expect(lineOf('src/app.ts:42')).toBe(42)
  expect(lineOf('src/app.ts:42:7.')).toBe(42)
  expect(lineOf('src/app.ts')).toBeUndefined()
  expect(['a.ts', 'b.tsx', 'c.html', 'd.css', 'e.json', 'f.md', 'Dockerfile', '.env.example', 'g.nix', 'h.kdl', 'i.svg', 'j.mp4', 'Makefile.bak'].map(isText)).toEqual([true, true, true, true, true, true, true, true, true, true, false, false, false])
})

test('a file that keeps secrets by its name shows no lines; its sample does', () => {
  expect(['.env', '.env.local', '.ENV.production', '.npmrc', '.pypirc', '.netrc', '.git-credentials', '.pgpass'].map(isText)).toEqual(Array(8).fill(false))
  expect(['.env.example', '.env.sample', '.env.template', '.env.dist'].map(isText)).toEqual([true, true, true, true])
})

test('an .env file named for what it is for shows no lines; its sample does', () => {
  expect(['prod.env', 'app.prod.env', 'Staging.ENV', '.env-prod', '.env_prod', '.envrc'].filter(isText)).toEqual([])
  expect(['example.env', 'app.example.env', 'app-sample.env', '.env-example', 'env.ts', 'environment.md'].filter(name => !isText(name))).toEqual([])
})

test('the card of a .env file names it and shows none of its lines', async ($, on) => {
  world(on)
  await startSession($)
  const ui = await reply($, `Put the key in ${ENV}`)
  expect(await ui.find({ key: 'path:0:0' })).toMatchObject({ props: { props: { label: ENV, path: ENV } } })
  expect(await ui.find({ type: 'Text', text: / \.env · 29 B · / })).toBeDefined()
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  expect(await ui.find({ text: /sk-live/ })).toBeUndefined()
})

/** Clicks the first link of `ui`, with Alt held or not. */
async function press (ui: Awaited<ReturnType<typeof reply>>, alt: boolean) {
  await ui.pointer({ type: 'down', x: 2, y: 0, button: 'left', ...(alt && { alt }), in: 'path:0:0' })
  await ui.pointer({ type: 'up', x: 2, y: 0, button: 'left', ...(alt && { alt }), in: 'path:0:0' })
}

/**
 * What a click on `path`, a path or an address in a reply of its own, runs, then an Alt-click, and what its
 * card says of a click.
 */
async function clicked ($: Engine, w: ReturnType<typeof world>, path: string, viewport = SCREEN) {
  const ui = await reply($, `See \`${path}\``, viewport)
  await w.clock.settle()
  const title = String((await ui.find({ type: 'Text', text: / · .* ago/ }))?.text ?? '')
  const ran: string[][][] = []
  for (const alt of [false, true]) {
    const before = w.runs.length
    await press(ui, alt)
    await w.clock.settle()
    ran.push(w.runs.slice(before))
  }
  await ui.unmount()
  return { click: ran[0]!, altClick: ran[1]!, says: title.trim().split(' ago · ')[1] }
}

const OPENS = 'click: open, Alt-click: show in folder'
const SHOWS = 'click: show in folder'
// Too narrow for the view beside the transcript, wide enough for a card's whole title.
const NARROW = { columns: 105, rows: 40, isFullscreen: true }

test('a click opens a page, a picture, a document, a recording and text in its program; an alt-click shows it', async ($, on) => {
  const names = ['page.html', 'photo.PNG', 'drawing.svg', 'paper.pdf', 'letter.docx', 'sheet.xlsx', 'talk.pptx', 'clip.mp4', 'song.mp3', 'notes.md', 'main.rs', 'data.json', 'Makefile', 'v1.command.txt']
  const paths = names.flatMap(name => [`/Users/ana/${name}`, `/project/app/${name}`])
  const w = world(on, { platform: 'macos', files: Object.fromEntries(paths.map(path => [path, path])) })
  await startSession($)
  for (const path of [...paths, `file://${PAPER}`, 'file:///project/app/main.rs']) {
    const file = path.replace('file://', '')
    expect({ path, ...(await clicked($, w, path, NARROW)) }).toEqual({ path, click: [['open', file]], altClick: [['open', '-R', file]], says: OPENS })
  }
})

test('a click never opens what may be a program, whatever its name pretends to be, nor a folder or a secret', async ($, on) => {
  const names = [
    'run.command', 'run.sh', 'tool.py', 'app.js', 'app.mjs', 'game.lua', 'setup.exe', 'setup.msi', 'Tool.jar', 'x.desktop', 'x.url', 'x.webloc', 'nightly.service',
    'binary', 'archive.zip', 'disk.dmg', 'a.unknown', 'invoice.pdf.exe', 'notes.txt.command', 'dockerfile.command', '.env.command',
    'macro.docm', 'macro.xlsm', 'old.doc', 'old.xls', 'text.odt', 'spec.rtf', 'word.xml', 'Button.jsx', '.env', '.env.local', 'prod.env', '.npmrc', 'server.pem', 'id.key'
  ]
  const files: Record<string, string> = Object.fromEntries(names.map(name => [`/Users/ana/${name}`, `/Users/ana/${name}`]))
  // Links named as text, and folders named as files.
  Object.assign(files, {
    '/Users/ana/link.txt': '/Users/ana/run.command', '/Users/ana/link.md': '/Users/ana/binary', '/Users/ana/link.json': '/Users/ana/.env',
    '/Users/ana/Tool.app': '/Users/ana/Tool.app/', '/Users/ana/notes.txt': '/Users/ana/notes.txt/', '/Users/ana/folder': '/Users/ana/folder/'
  })
  const w = world(on, { platform: 'macos', files })
  await startSession($)
  for (const path of [...Object.keys(files), 'file:///Users/ana/run.command', 'file:///Users/ana/link.txt']) {
    const shown = [['open', '-R', path.replace('file://', '')]]
    expect({ path, ...(await clicked($, w, path, NARROW)) }).toEqual({ path, click: shown, altClick: shown, says: SHOWS })
  }
})

test('a link to a file that a click opens is opened too', async ($, on) => {
  const w = world(on, { platform: 'macos', files: { '/Users/ana/latest.md': '/Users/ana/notes/2.txt' } })
  await startSession($)
  expect((await clicked($, w, '/Users/ana/latest.md')).click).toEqual([['open', '/Users/ana/latest.md']])
})

for (const platform of ['macos', 'linux', 'windows', 'wsl'] as const) {
  test(`on ${platform} a file no program is for is shown in the file manager, and its card says so`, async ($, on) => {
    const path = platform === 'windows' ? `${WIN_HOME}\\movie.mkv` : '/Users/ana/movie.mkv'
    const w = world(on, { platform, files: { [path]: path }, without: ['.mkv'] })
    await startSession($, platform === 'windows' ? WIN_ROOT : undefined)
    const { click, altClick, says } = await clicked($, w, path, NARROW)
    expect(says).toBe(SHOWS)
    expect(click).toEqual(altClick)
    expect(click.at(-1)!.slice(0, platform === 'linux' ? 1 : 2)).toEqual({ macos: ['open', '-R'], linux: ['dbus-send'], windows: ['explorer.exe', '/select,'], wsl: ['explorer.exe', '/select,'] }[platform])
  })
}

for (const [platform, program, manager] of [['macos', 'open', 'open'], ['linux', 'xdg-open', 'dbus-send']] as const) {
  test(`on ${platform} a file its program fails to open is shown in the file manager`, async ($, on) => {
    const w = world(on, { platform, failing: [program] })
    await startSession($)
    const { click } = await clicked($, w, VIDEO)
    expect(click.map(argv => argv[0])).toEqual([program, manager])
  })
}

test('on Linux a file only GLib has a program for is opened by it', async ($, on) => {
  const w = world(on, { opener: 'gio open' })
  await startSession($)
  expect((await clicked($, w, VIDEO)).click).toEqual([['gio', 'open', VIDEO]])
})

for (const platform of ['windows', 'wsl'] as const) {
  test(`${platform === 'wsl' ? 'under WSL' : 'on Windows'} a path Explorer would cut at its comma, and run the first part of, is only shown, by the system's own call`, async ($, on) => {
    const path = platform === 'windows' ? `${WIN_HOME}\\setup.cmd,notes.txt` : '/Users/ana/setup.cmd,notes.txt'
    const w = world(on, { platform, files: { [path]: path } })
    await startSession($, platform === 'windows' ? WIN_ROOT : undefined)
    const { click, altClick, says } = await clicked($, w, path, NARROW)
    expect(says).toBe(SHOWS)
    for (const ran of [click, altClick]) {
      expect(ran.filter(argv => argv[0] === 'explorer.exe')).toEqual([])
      expect(ran.at(-1)![0]).toBe('powershell.exe')
    }
    expect(w.runEnvs.at(-1)!.EXPLORER_PATH).toMatch(/setup\.cmd,notes\.txt$/)
  })
}

test('a card says nothing of a click until the system has said whether it has a program for the file', async ($, on) => {
  const w = world(on, { platform: 'macos', askingMs: 1000 })
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO}`, NARROW)
  expect(await ui.find({ type: 'Text', text: /borrador\.mp4 · 12\.0 MB · \d+[smhd] ago *$/ })).toBeDefined()
  await w.clock.advance(1000)
  expect(await ui.find({ type: 'Text', text: /ago · click: open, Alt-click: show in folder/ })).toBeDefined()
})

test('on Windows a click on an .exe selects it in Explorer', async ($, on) => {
  const w = world(on, { platform: 'windows' })
  await startSession($, WIN_ROOT)
  expect(await clicked($, w, WIN_SETUP)).toMatchObject({ click: [['explorer.exe', '/select,', WIN_SETUP]], altClick: [['explorer.exe', '/select,', WIN_SETUP]] })
})

test('on Linux a click on a script selects it in the file manager', async ($, on) => {
  const w = world(on)
  await startSession($)
  const { click } = await clicked($, w, SCRIPT)
  expect(click).toHaveLength(1)
  expect(click[0]![0]).toBe('dbus-send')
  expect(click[0]).toContain(`array:string:file://${SCRIPT}`)
})

test('a preview shows the first lines, or those around the one named, the shared indent cut', () => {
  expect(excerptOf(CODE, undefined, 3)).toEqual({ first: 1, rows: 3, source: "import { run } from './run'\n\n// Starts it" })
  expect(excerptOf(CODE, 5, 3)).toEqual({ first: 4, rows: 3, source: 'export async function start (port: number) {\n  const server = await run(port)\n  return server' })
  expect(excerptOf('    a\n\tb\n      c', undefined, 5)!.source).toBe('  a\nb\n    c')
  // Past its end, the line names nothing; a file with a NUL, or none, shows no lines.
  expect(excerptOf(CODE, 99, 3)).toMatchObject({ first: 1 })
  expect(excerptOf('G\u0000\u0000x', undefined, 3)).toBeUndefined()
  expect(excerptOf('\n  \n', undefined, 3)).toBeUndefined()
})

test('a preview marks each control character, which would cost the reply its links', () => {
  // Claude Code drops a whole drawing that holds a control character, an escape sequence included.
  expect(excerptOf('a\u001b[31mred\u001b[0m\n\u000cpage\rend\u007f', undefined, 5)!.source).toBe('a�[31mred�[0m\n�page�end�')
})

test('a reply with a control character in it keeps its links', async ($, on) => {
  world(on)
  await startSession($)
  const ui = await reply($, 'Mira src/app.ts \u001b[1mya\u0007')
  expect(await ui.find({ key: 'card:0:0' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /�\[1mya�/ })).toBeDefined()
})

test('an address stays a link as the engine makes it: bare, or alone in a code span, and without what a sentence adds', () => {
  const links = (text: string) => inline(text).filter(run => run.style.href !== undefined).map(run => [run.text, run.style.href, run.style.code === true])
  expect(links('open http://localhost:4337/a.html, then `https://example.com/x?q=1`.')).toEqual([
    ['http://localhost:4337/a.html', 'http://localhost:4337/a.html', false],
    ['https://example.com/x?q=1', 'https://example.com/x?q=1', true]
  ])
  expect(links('(see https://en.wikipedia.org/wiki/Foo_(bar)) and https://example.com/b).')).toEqual([
    ['https://en.wikipedia.org/wiki/Foo_(bar)', 'https://en.wikipedia.org/wiki/Foo_(bar)', false],
    ['https://example.com/b', 'https://example.com/b', false]
  ])
  // A code span with more than an address in it, and a scheme the engine does not link, stay text.
  expect(links('`curl http://localhost:4337` and ftp://example.com/a and xhttp://a.b')).toEqual([])
})

test('a reply the plugin draws keeps its addresses as links', async ($, on) => {
  world(on)
  await startSession($)
  const ui = await reply($, 'Mira src/app.ts en http://localhost:4337/a.html o `https://example.com/x` y <https://example.com/y>')
  expect(await ui.find({ key: 'card:0:0' })).toBeDefined()
  const hrefs = (await ui.findAll({ type: 'Link' })).map(link => link.props.href)
  expect(hrefs).toEqual(['http://localhost:4337/a.html', 'https://example.com/x', 'https://example.com/y'])
  // Colored as the engine colors its links: blue for the theme, a code span's own color in one.
  expect(await ui.find({ type: 'Text', text: 'http://localhost:4337/a.html' })).toMatchObject({ props: { color: 'remember' } })
  expect(await ui.find({ type: 'Text', text: 'https://example.com/x' })).toMatchObject({ props: { color: 'permission' } })
})

test('wraps as the engine does: a path that does not fit moves down; one longer than a row is cut after a folder', () => {
  const rows = (text: string, width: number) => wrap([{ text, style: {}, link: 0 }], width).map(row => row.map(run => run.text).join(''))
  expect(wrap(inline('see **this** and /a/very/long/path'), 16).map(row => row.map(run => run.text))).toEqual([['see ', 'this', ' and /a/'], ['very/long/path']])
  expect(rows('/Users/ana/videos/borrador-final.mp4', 20)).toEqual(['/Users/ana/videos/', 'borrador-final.mp4'])
  expect(rows('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij'])
})

test('cuts a reply into blocks: a list of another kind is a list of its own; a fence stays whole', () => {
  const text = 'Intro:\n\n- a\n- b\n\n1. uno\n2. dos\n\n```\n/Users/ana/x\n\n```\nfin'
  expect(blocks(text).map(block => [block.kind, block.gap])).toEqual([['paragraph', 0], ['list', 1], ['list', 1], ['other', 1], ['paragraph', 0]])
  const [first] = items('- **A**: x\n  - nested\n- B\n  more')
  expect(first).toMatchObject({ text: '**A**: x', children: [{ text: 'nested' }] })
  expect(items('- B\n  more')[0]!.text).toBe('B\nmore')
})

test('a path that leads somewhere is a link; the blocks without one are the engine\'s Markdown', async ($, on) => {
  world(on)
  await startSession($)
  const ui = await reply($, `## Hecho\n\nEl vídeo: \`${VIDEO}\`\n\nY ${FOLDER}/nada.mp4 no está.\n\n- uno\n- dos con README.md`)
  expect(await ui.find({ key: 'engine' })).toBeUndefined()
  expect(await ui.find({ type: 'Markdown', text: '## Hecho' })).toBeDefined()
  expect(await ui.find({ key: 'path:0:0' })).toMatchObject({ type: 'Client', props: { props: { label: VIDEO, path: VIDEO } } })
  expect(await ui.find({ type: 'Text', text: 'El vídeo: ' })).toBeDefined()
  // A path that is not there stays as written: its paragraph is the engine's.
  expect(await ui.find({ type: 'Markdown', text: /nada\.mp4 no está/ })).toBeDefined()
  expect(await ui.find({ key: 'path:1:0' })).toMatchObject({ props: { props: { label: 'README.md', path: README } } })
  expect(await ui.find({ type: 'Text', text: '-' })).toBeDefined()
})

test('after a `cd` into a folder of the project, a relative path leads from there or else from the project', async ($, on) => {
  world(on, { cwd: '/project/app/src' })
  await startSession($)
  const ui = await reply($, 'Mira `src/app.ts`, app.ts y README.md')
  expect(await ui.find({ key: 'path:0:0' })).toMatchObject({ props: { props: { label: 'src/app.ts', path: SOURCE } } })
  expect(await ui.find({ key: 'path:1:0' })).toMatchObject({ props: { props: { label: 'app.ts', path: SOURCE } } })
  expect(await ui.find({ key: 'path:2:0' })).toMatchObject({ props: { props: { label: 'README.md', path: README } } })
})

test('a reply the plugin fails to read is the engine\'s, and the cause goes to the debug log once', async ($, on) => {
  const w = world(on, { cwdError: 'the session has no folder' })
  await startSession($)
  const ui = await reply($, `Mira ${VIDEO}`)
  await ui.redraw({ text: `Mira ${VIDEO}`, isFirstOfReply: true })
  expect(await ui.find({ key: 'engine' })).toBeDefined()
  expect(w.logs.filter(line => line.text.includes('the session has no folder'))).toEqual([{ text: expect.stringContaining('the session has no folder'), to: 'debug' }])
})

test('a reply naming no path that is there is the engine\'s, and so is one off fullscreen', async ($, on) => {
  world(on)
  await startSession($)
  const missing = await reply($, 'Nada que ver en /no/existe.txt')
  expect(await missing.find({ key: 'engine' })).toBeDefined()
  await missing.unmount()
  expect(await (await reply($, `Mira ${VIDEO}`, { ...SCREEN, isFullscreen: false })).find({ key: 'engine' })).toBeDefined()
})

test('a path a row cannot hold is drawn in parts, each its own link', async ($, on) => {
  world(on)
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO}`, { ...SCREEN, columns: 22 })
  expect(await ui.find({ key: 'path:0:0' })).toMatchObject({ props: { props: { label: '/Users/ana/', path: VIDEO } } })
  expect(await ui.find({ key: 'path:0:1' })).toMatchObject({ props: { props: { label: 'videos/borrador.mp4', path: VIDEO } } })
})

test('every part of a path is underlined with no pointer on it, and a command in a code span is not', async ($, on) => {
  world(on)
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO} \`npm test\``, { ...SCREEN, columns: 22 })
  for (const part of ['path:0:0', 'path:0:1']) expect(await ui.drawn({ in: part })).toMatchObject({ type: 'Text', props: { underline: true } })
  const command = (await ui.find({ type: 'Text', text: /npm test/ })) as { props: { underline?: boolean } } | undefined
  expect(command).toBeDefined()
  expect(command!.props.underline).not.toBe(true)
})

test('a reply with a link keeps the blank row the engine draws above each block of a reply', async ($, on) => {
  world(on)
  await startSession($)
  for (const isFirstOfReply of [true, false]) {
    const ui = await $.ui.mount({ plugin: 'quick-peek', surface: 'terminal', component: 'AssistantMessage', requestId: `a-${isFirstOfReply}`, props: { text: `Listo: ${VIDEO}`, isFirstOfReply }, viewport: SCREEN })
    expect(await ui.drawn()).toMatchObject({ props: { flexDirection: 'row', marginTop: 1 } })
    await ui.unmount()
  }
})

for (const [platform, sign] of [['macos', '⏺'], ['linux', '●'], ['wsl', '●']] as const) {
  test(`a reply with a link starts with the sign the engine puts before a reply on ${platform}`, async ($, on) => {
    world(on, { platform })
    await startSession($)
    const ui = await reply($, 'Mira src/app.ts')
    expect(await ui.find({ type: 'Text', text: sign })).toBeDefined()
  })
}

test('a file address names its path: percent-encoded or not, and on Windows from its drive; on another host it names none', () => {
  const found = (text: string) => pathsIn(text).map(({ start, end, target, isAddress }) => [text.slice(start, end), target, isAddress === true])
  expect(found('Abre file:///Users/ana/videos/borrador.mp4. Y file:///Users/ana/my%20doc.pdf')).toEqual([
    ['file:///Users/ana/videos/borrador.mp4', '/Users/ana/videos/borrador.mp4', true],
    ['file:///Users/ana/my%20doc.pdf', '/Users/ana/my doc.pdf', true]
  ])
  expect(found('file:///C:/Users/ana/a.txt')).toEqual([['file:///C:/Users/ana/a.txt', 'C:/Users/ana/a.txt', true]])
  expect(found('file://server/share/a.txt and file://localhost/Users/ana/x.mp4')).toEqual([['file://localhost/Users/ana/x.mp4', '/Users/ana/x.mp4', true]])
})

test('a file address is a link to its path whichever way it is written, and a click opens it; an alt-click shows it in the file manager', async ($, on) => {
  const w = world(on)
  await startSession($)
  const ui = await reply($, `Listo: file://${VIDEO}, [el vídeo](file://${VIDEO}) y <file://${VIDEO}>`)
  expect(await ui.find({ key: 'path:0:0' })).toMatchObject({ props: { props: { label: `file://${VIDEO}`, path: VIDEO } } })
  expect(await ui.find({ key: 'path:1:0' })).toMatchObject({ props: { props: { label: 'el vídeo', path: VIDEO } } })
  expect(await ui.find({ key: 'path:2:0' })).toMatchObject({ props: { props: { label: `file://${VIDEO}`, path: VIDEO } } })
  await ui.resize({ columns: VIDEO.length, rows: 1, in: 'path:0:0' })
  await press(ui, false)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['xdg-open', VIDEO])
  expect(w.runs.find(argv => argv[0] === 'dbus-send')).toBeUndefined()
  await press(ui, true)
  await w.clock.settle()
  expect(w.runs.find(argv => argv[0] === 'dbus-send')).toContain(`array:string:file://${VIDEO}`)
})

/** Answers the plugin's questions with `answer`, and keeps them. */
function answering (on: On, answer: string) {
  const asked: string[] = []
  on('tool.call', ($, e, next) => {
    if (e.tool !== 'AskUserQuestion') return next(e)
    const { questions } = e as unknown as { questions: { question: string }[] }
    const question = questions[0]!.question
    asked.push(question)
    return { result: { questions, answers: { [question]: answer } } }
  })
  return asked
}

const OTHER = { id: 'quick-peek@better-claude', scope: 'user', enabled: true }
const OURS = { id: 'quick-peek@claude-code-kit', scope: 'user', enabled: true }

test('another plugin of the same name is named to the user, and goes on their yes', async ($, on) => {
  const w = world(on, { plugins: [OURS, OTHER, { id: 'image-preview@better-claude', scope: 'user', enabled: true }] })
  forgetConflicts()
  mock.store(on)
  const asked = answering(on, 'Remove the other')
  await startSession($)
  await w.clock.settle()
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain('quick-peek@better-claude')
  expect(w.runs).toContainEqual(['claude', 'plugin', 'uninstall', 'quick-peek@better-claude', '--scope', 'user'])
})

test('a plugin the user keeps beside this one is not asked about again', async ($, on) => {
  const w = world(on, { plugins: [OURS, OTHER] })
  forgetConflicts()
  mock.store(on, { 'conflicts.kept': ['quick-peek@better-claude'] })
  const asked = answering(on, 'Remove the other')
  await startSession($)
  await w.clock.settle()
  expect(asked).toEqual([])
  expect(w.runs.find(argv => argv[1] === 'plugin' && argv[2] === 'uninstall')).toBeUndefined()
})

test('keeping both is remembered; a disabled plugin of the same name is no conflict', async ($, on) => {
  const w = world(on, { plugins: [OURS, OTHER, { id: 'quick-peek@elsewhere', scope: 'project', enabled: false }] })
  forgetConflicts()
  mock.store(on)
  const asked = answering(on, 'Keep both')
  await startSession($)
  await w.clock.settle()
  expect(asked).toHaveLength(1)
  expect(w.runs.find(argv => argv[1] === 'plugin' && argv[2] === 'uninstall')).toBeUndefined()
  // The next Claude Code process does not ask again.
  forgetConflicts()
  await startSession($)
  await w.clock.settle()
  expect(asked).toHaveLength(1)
})

const NEIGHBOR = { id: 'image-preview@claude-code-kit', scope: 'user', enabled: true }
const IN_ITS_PLACE = { id: 'image-preview@better-claude', scope: 'project', enabled: true }

/** Whether a state event is about the word of the kit's plugin `name` that it loaded; the contract here types this plugin's own keys alone. */
const isRef = (e: object, name: string) => (e as { plugin: string }).plugin === name && (e as { key: string }).key === 'isLoaded'

/** The kit's other plugin loaded, as it says itself in its state. */
function neighborLoaded (on: On) {
  on('state.get', ($, e, next) => (isRef(e, 'image-preview') ? { value: { value: true, version: 1 } } : next(e)))
}

test("when another plugin loaded in place of the kit's other one, this one asks for it", async ($, on) => {
  const w = world(on, { plugins: [OURS, IN_ITS_PLACE, NEIGHBOR] })
  forgetConflicts()
  mock.store(on)
  const asked = answering(on, 'Remove the other')
  await startSession($)
  await w.clock.settle()
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain("Claude Code didn't load image-preview from claude-code-kit")
  expect(asked[0]).toContain('image-preview@better-claude')
  expect(w.runs).toContainEqual(['claude', 'plugin', 'uninstall', 'image-preview@better-claude', '--scope', 'project'])
})

test("keeping both for the kit's other plugin is remembered", async ($, on) => {
  const w = world(on, { plugins: [OURS, IN_ITS_PLACE, NEIGHBOR] })
  forgetConflicts()
  mock.store(on)
  const asked = answering(on, 'Keep both')
  await startSession($)
  await w.clock.settle()
  forgetConflicts()
  await startSession($)
  await w.clock.settle()
  expect(asked).toHaveLength(1)
  expect(w.runs.find(argv => argv[1] === 'plugin' && argv[2] === 'uninstall')).toBeUndefined()
})

test("the kit's other plugin asks for itself when it loaded", async ($, on) => {
  const w = world(on, { plugins: [OURS, OTHER, NEIGHBOR, IN_ITS_PLACE] })
  forgetConflicts()
  mock.store(on)
  neighborLoaded(on)
  const asked = answering(on, 'Keep both')
  await startSession($)
  await w.clock.settle()
  // Its own question still comes: the check ran.
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain('quick-peek@better-claude')
})

test("no question for the kit's other plugin when it is turned off", async ($, on) => {
  const w = world(on, { plugins: [OURS, OTHER, { ...NEIGHBOR, enabled: false }, IN_ITS_PLACE] })
  forgetConflicts()
  mock.store(on)
  const asked = answering(on, 'Keep both')
  await startSession($)
  await w.clock.settle()
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain('quick-peek@better-claude')
})

test("the plugin says it loaded, so that the kit's other one doesn't ask for it", async ($, on) => {
  const w = world(on, { plugins: [OURS] })
  forgetConflicts()
  const said: unknown[] = []
  on('state.set', ($, e, next) => {
    if (isRef(e, 'quick-peek')) said.push(e.value)
    return next(e)
  })
  await startSession($)
  await w.clock.settle()
  expect(said).toEqual([true])
})

test('a session starts without waiting for the list of plugins', async ($, on) => {
  const w = world(on, { plugins: 'never' })
  forgetConflicts()
  await startSession($)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['claude', 'plugin', 'list', '--json'])
})

test('a question that failed is asked again: the card says nothing of a click, and the click shows the file', async ($, on) => {
  const failing = ['powershell.exe']
  const w = world(on, { platform: 'windows', failing })
  await startSession($, WIN_ROOT)
  const altClick = [['explorer.exe', '/select,', WIN_VIDEO]]
  expect(await clicked($, w, WIN_VIDEO, NARROW)).toEqual({ click: altClick, altClick, says: undefined })
  failing.pop()
  expect(await clicked($, w, WIN_VIDEO, NARROW)).toEqual({ click: [['explorer.exe', WIN_VIDEO]], altClick, says: OPENS })
})

test('a click opens the path; an alt-click asks the file manager to select it', async ($, on) => {
  const w = world(on)
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO}`)
  await ui.resize({ columns: VIDEO.length, rows: 1, in: 'path:0:0' })
  await press(ui, true)
  await w.clock.settle()
  expect(w.runs.find(argv => argv[0] === 'dbus-send')).toContain(`array:string:file://${VIDEO}`)
  await press(ui, false)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['xdg-open', VIDEO])
  // Let go away from where it went down, it is no click.
  const before = w.runs.length
  await ui.pointer({ type: 'down', x: 2, y: 0, button: 'left', in: 'path:0:0' })
  await ui.pointer({ type: 'up', x: 2, y: 5, button: 'left', in: 'path:0:0' })
  await w.clock.settle()
  expect(w.runs.slice(before)).toEqual([])
})

test('on macOS a click opens the path; an alt-click selects it in Finder', async ($, on) => {
  const w = world(on, { platform: 'macos' })
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO}`)
  await press(ui, true)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['open', '-R', VIDEO])
  await press(ui, false)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['open', VIDEO])
  // A stock Mac has neither program.
  expect(w.runs.filter(argv => argv[0] === 'xdg-open' || argv[0] === 'dbus-send')).toEqual([])
})

test('on a Mac too busy to answer `uname` a click still opens the path', async ($, on) => {
  // Taken for Linux, a Mac was asked for `dbus-send` and `xdg-open`, which it lacks, and no click did
  // anything until the session ended.
  const w = world(on, { platform: 'macos', failing: ['uname'] })
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO}`)
  await press(ui, false)
  await w.clock.settle()
  expect(w.runs).toEqual([['open', VIDEO]])
})

test('each path carries a card the terminal reveals over it', async ($, on) => {
  const w = world(on)
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO}`)
  await w.clock.settle()
  expect(await ui.find({ key: 'card:0:0' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /borrador\.mp4 · 12\.0 MB · \d+[smhd] ago · click: open/ })).toBeDefined()
})

type Shown = { first: number; last: number; of: number }
const shownAt = ($: Engine, requestId: string, text: string, onScreen: Shown | undefined, viewport = SCREEN) =>
  $.ui.mount({ plugin: 'quick-peek', surface: 'terminal', component: 'AssistantMessage', requestId, props: { text, isFirstOfReply: true, onScreen }, viewport })
/**
 * The card's rows from its path's row (negative above it), title and lines of code; a card set
 * against the reply's foot is counted from the path's row in a reply one line tall.
 */
async function cardRows (ui: Awaited<ReturnType<typeof shownAt>>) {
  const card = (await ui.findAll({ type: 'Box' })).find(box => box.props.position === 'absolute')!
  const code = await ui.find({ type: 'Code' })
  const lines = code ? String(code.props.source).split('\n').length : 0
  const top = (card.props.top as number | undefined) ?? 1 - (card.props.bottom as number) - 1 - lines
  return { top, bottom: top + 1 + lines, lines }
}

test('the first reply at the top of the screen opens its card under the path, never over it', async ($, on) => {
  world(on)
  await startSession($)
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', { first: 0, last: 0, of: 1 })
  expect(await cardRows(ui)).toEqual({ top: 1, bottom: 9, lines: 7 })
  // The rows drawn after it would paint over the card: it moves below them.
  await shownAt($, 'a-2', 'Nada que ver aquí', { first: 0, last: 1, of: 2 })
  expect(await cardRows(ui)).toEqual({ top: 3, bottom: 11, lines: 7 })
})

test('a card with room on neither side keeps its title on the reply\'s blank row, off the logo', async ($, on) => {
  world(on)
  await startSession($)
  // A reply's blank row and its one line under the logo of a screen 14 rows tall: the logo above, the prompt box below.
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', { first: 0, last: 1, of: 2 }, { ...SCREEN, rows: 14 })
  expect(await cardRows(ui)).toMatchObject({ top: -1, lines: 0 })
})

test('the last reply on a full screen keeps its card over the path, whole', async ($, on) => {
  world(on)
  await startSession($)
  await shownAt($, 'a-0', 'Nada que ver aquí', { first: 10, last: 37, of: 38 })
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', { first: 0, last: 0, of: 1 })
  expect(await cardRows(ui)).toEqual({ top: -8, bottom: 0, lines: 7 })
})

test('a card under its path lies over the rows drawn after it, whole', async ($, on) => {
  // Seen in Ghostty: the turn's "Churned for 0s" line and the next prompt, drawn after the reply,
  // painted over the card. The row under it draws the card again, over itself, shown with it.
  world(on)
  await startSession($)
  await shownAt($, 'a-0', 'Nada que ver aquí', { first: 7, last: 9, of: 10 })
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', { first: 0, last: 0, of: 1 })
  const below = await shownAt($, 'a-2', 'Nada que ver aquí', { first: 0, last: 29, of: 30 })
  expect(await cardRows(ui)).toEqual({ top: 1, bottom: 9, lines: 7 })
  const copy = (await below.findAll({ type: 'Box' })).find(box => box.props.position === 'absolute')!
  expect(copy.props.display).toBe('none')
  // From the foot of the row under the reply, 30 lines down from the path: the card's 8 rows start
  // one line under the path.
  expect(copy.props.bottom).toBe(30 + 1 - 1 - 8)
  // As wide as the reply, the card starts at its first column, past the bullet.
  expect(copy.props.left).toBe(2)
  expect(await below.find({ type: 'Code' })).toBeDefined()
})

/** Every element of `tree`, in the order the terminal paints them. */
function painted (tree: RenderElement): { type?: string; props?: Record<string, unknown>; text?: unknown }[] {
  const node = tree as { type?: string; props?: Record<string, unknown>; children?: unknown[] }
  return [node, ...(node.children ?? []).flatMap(child => (child !== null && typeof child === 'object' ? painted(child as RenderElement) : []))]
}

test('a card under its path lies over the reply\'s own lines below it, the engine\'s Markdown too', async ($, on) => {
  // Seen in Ghostty: a reply ending in a paragraph without a path, which the engine draws, painted
  // over the card; only the card's rows on the reply's blank lines showed.
  world(on)
  await startSession($)
  // The reply's top scrolled away: no room over the path.
  const ui = await shownAt($, 'a-1', '| a | b |\n|---|---|\n| 1 | 2 |\n\nMira src/app.ts\n\nY nada más.\n\nNada que ver aquí.', { first: 2, last: 8, of: 9 })
  const order = painted(await ui.drawn())
  const last = order.findLastIndex(node => node.type === 'Markdown')
  const card = order.findLastIndex(node => node.type === 'Box' && node.props?.position === 'absolute')
  expect(card).toBeGreaterThan(last)
  // From the top of the path's paragraph, the blank line before it included: the card's title on
  // the line under the path, whatever height the engine gave the table above.
  expect(order[card]!.props).toMatchObject({ top: 2, left: 0 })
})

test('a card under the transcript stands against the reply\'s foot, whatever height the engine gave a table above the path', async ($, on) => {
  // The engine draws the table in three lines, the plugin counts it as one: counted from the path,
  // the card stood two lines below the transcript's last.
  world(on)
  await startSession($)
  const ui = await shownAt($, 'a-1', '| a | b |\n|---|---|\n| 1 | 2 |\n\nMira src/app.ts', { first: 0, last: 4, of: 5 })
  const card = (await ui.findAll({ type: 'Box' })).find(box => box.props.position === 'absolute')!
  expect(card.props.top).toBeUndefined()
  // Its 8 rows right under the reply's foot.
  expect(card.props.bottom).toBe(-8)
})

test('a row drawn after a reply draws its card again when the engine draws a table above the path and a paragraph under it', async ($, on) => {
  // The paragraph is drawn by the engine but counted by the plugin, as it wraps its own: all the
  // lines the plugin did not count are the table's, above the path.
  world(on)
  await startSession($)
  await shownAt($, 'a-1', '| a | b |\n|---|---|\n| 1 | 2 |\n\nMira src/app.ts\n\nY nada más.', { first: 2, last: 6, of: 7 })
  const below = await shownAt($, 'a-2', 'Nada que ver aquí', { first: 0, last: 29, of: 30 })
  const copy = (await below.findAll({ type: 'Box' })).find(box => box.props.position === 'absolute')
  // The path two lines over the reply's foot, the card's 8 rows from the line under it.
  expect(copy?.props.bottom).toBe(30 + 2 + 1 - 1 - 8)
})

test('as the rows above scroll away, a card that no longer fits over its path is drawn again shorter', async ($, on) => {
  world(on)
  await startSession($)
  const above = await shownAt($, 'a-0', 'Nada que ver aquí', { first: 0, last: 9, of: 10 })
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', { first: 0, last: 1, of: 2 })
  expect(await cardRows(ui)).toEqual({ top: -8, bottom: 0, lines: 7 })
  await above.redraw({ text: 'Nada que ver aquí', isFirstOfReply: true, onScreen: { first: 7, last: 9, of: 10 } })
  expect(await cardRows(ui)).toEqual({ top: -4, bottom: 0, lines: 3 })
})

test('rows that left the screen unannounced, on a jump to the top or in the ctrl+o view, take no room from a card', async ($, on) => {
  const w = world(on)
  await startSession($)
  // The engine tells of a row that scrolls over the screen's edge, not of one it stops drawing.
  const gone = await Promise.all(['b-0', 'b-1', 'b-2'].map(id => shownAt($, id, 'Nada que ver aquí', { first: 0, last: 19, of: 20 })))
  for (const row of gone) await row.unmount()
  await shownAt($, 'a-0', 'Nada que ver aquí', { first: 10, last: 37, of: 38 })
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', { first: 0, last: 0, of: 1 })
  await w.clock.advance(1000)
  expect(await cardRows(ui)).toEqual({ top: -8, bottom: 0, lines: 7 })
})

test('in a resumed session a card under the transcript clears its last reply, prompts between them counted', async ($, on) => {
  // Seen in Claude Code 2.1.325 and 2.1.358: a resumed session is drawn whole and in order, then the
  // prompts and the last replies again, now with their place on screen, then the session starts, and
  // only then is the first reply drawn again. The card's title lay over the last reply.
  world(on)
  const promptAt = (requestId: string, text: string, onScreen?: Shown) =>
    $.ui.mount({ plugin: 'quick-peek', surface: 'terminal', component: 'UserMessage', requestId, props: { text, origin: { kind: 'unclassified' }, isExpanded: false, onScreen }, viewport: SCREEN })
  const replyTo = (text: string, onScreen: Shown) => ({ text, isFirstOfReply: true, onScreen })
  const prompts = [await promptAt('m-1', 'Una pregunta')]
  const first = await shownAt($, 'a-1', 'Mira src/app.ts', undefined)
  prompts.push(await promptAt('m-2', 'Otra pregunta'))
  const last = await shownAt($, 'a-2', 'Nada que ver aquí', undefined)
  const place = { first: 0, last: 1, of: 2 }
  for (const [i, prompt] of prompts.entries()) await prompt.redraw({ text: ['Una pregunta', 'Otra pregunta'][i]!, origin: { kind: 'unclassified' }, isExpanded: false, onScreen: place })
  await last.redraw(replyTo('Nada que ver aquí', { first: 0, last: 3, of: 4 }))
  await startSession($)
  await first.redraw(replyTo('Mira src/app.ts', place))
  // Under the second prompt's 2 lines and the last reply's 4.
  expect(await cardRows(first)).toEqual({ top: 7, bottom: 15, lines: 7 })
})

/** The copies of other replies' cards a row draws over itself: where each stands against the row's foot. */
const copiesOf = async (row: Awaited<ReturnType<typeof shownAt>>) =>
  (await row.findAll({ type: 'Box' })).filter(box => box.props.position === 'absolute').map(box => box.props.bottom)

test('a row drawn before the reply above it is drawn again with that reply\'s card, and without it once the card has left', async ($, on) => {
  // Seen in Claude Code 2.1.358 after a reload of the plugin and after a scroll: a row was drawn while
  // the reply above it was still being read. The card had holes where the row lay over it, or showed twice.
  const w = world(on)
  const drawings = new Map<string, number>()
  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    drawings.set(e.requestId, (drawings.get(e.requestId) ?? 0) + 1)
    return next(e)
  })
  await startSession($)
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', undefined)
  const below = await shownAt($, 'a-2', 'Nada que ver aquí', { first: 0, last: 19, of: 20 })
  expect(await copiesOf(below)).toEqual([])
  await ui.redraw({ text: 'Mira src/app.ts', isFirstOfReply: true, onScreen: { first: 0, last: 0, of: 1 } })
  await w.clock.settle()
  expect(await cardRows(ui)).toEqual({ top: 1, bottom: 9, lines: 7 })
  expect(await copiesOf(below)).toEqual([20 + 1 - 1 - 8])
  // With room over its path the card moves there, and no row under the reply draws it any more.
  await shownAt($, 'a-0', 'Nada que ver aquí', { first: 10, last: 19, of: 20 })
  await w.clock.settle()
  expect(await cardRows(ui)).toMatchObject({ top: -8, bottom: 0 })
  expect(await copiesOf(below)).toEqual([])
  // The drawings end: looking at the rows again, which draws those asked for, draws none.
  const drawn = [...drawings]
  for (let i = 0; i < 5; i++) {
    await cardRows(ui)
    await copiesOf(below)
  }
  expect([...drawings]).toEqual(drawn)
})

test('a drawing of a reply that moves no card asks for no other, the rows under it gone without a word or not', async ($, on) => {
  // Each drawing asked for draws the reply again: one that asks each time would never end.
  const w = world(on)
  let asked = 0
  on('ui.invalidate', ($, e, next) => {
    asked++
    return next(e)
  })
  await startSession($)
  const place = { text: 'Mira src/app.ts', isFirstOfReply: true, onScreen: { first: 0, last: 0, of: 1 } }
  const ui = await shownAt($, 'a-1', place.text, place.onScreen)
  const below = await shownAt($, 'a-2', 'Nada que ver aquí', { first: 0, last: 19, of: 20 })
  expect(await copiesOf(below)).toEqual([20 + 1 - 1 - 8])
  const drawAgain = async () => {
    await ui.redraw(place)
    await w.clock.settle()
    const before = asked
    for (let i = 0; i < 3; i++) await ui.redraw(place)
    return asked - before
  }
  expect(await drawAgain()).toBe(0)
  await below.unmount()
  await shownAt($, 'a-0', 'Nada que ver aquí', { first: 10, last: 19, of: 20 })
  // The card moves off the row that is gone, which is asked for once.
  expect(asked).toBeGreaterThan(0)
  expect(await drawAgain()).toBe(0)
  expect(await cardRows(ui)).toMatchObject({ top: -8, bottom: 0 })
})

test('after a /clear the rows that filled the screen are gone, and the card opens under the path', async ($, on) => {
  world(on)
  on('session.end', ($, e) => ({ sessionId: e.sessionId }))
  await startSession($)
  const gone = await shownAt($, 'a-0', 'Nada que ver aquí', { first: 10, last: 37, of: 38 })
  // The engine drops the row and tells no plugin.
  await gone.unmount()
  await $.session.end({ reason: 'clear', sessionId: 's-1', resume: { id: 's-1' } })
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', { first: 0, last: 0, of: 1 })
  expect(await cardRows(ui)).toEqual({ top: 1, bottom: 9, lines: 7 })
})

test('the card of a file of code shows its first lines, colored by the engine', async ($, on) => {
  const w = world(on)
  await startSession($)
  const ui = await reply($, 'Mira src/app.ts y el vídeo ' + VIDEO)
  await w.clock.settle()
  expect(await ui.find({ type: 'Code' })).toMatchObject({ props: { path: SOURCE } })
  expect(await ui.find({ key: 'card:0:0' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /app\.ts · \d+ B · \d+[smhd] ago · click: open/ })).toBeDefined()
})

test('in Ghostty the card of a picture shows the picture under its name, shrunk to a PNG first', async ($, on) => {
  const w = world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' } })
  await startSession($)
  const ui = await reply($, `Saved: ${PHOTO}`)
  await w.clock.settle()
  const png = '/tmp/claude-501/quick-peek/s-1/1.png'
  expect(w.runs).toContainEqual(['sips', '-s', 'format', 'png', '-Z', '1600', PHOTO, '--out', png])
  expect(await ui.find({ type: 'Text', text: /avatar\.jpg · 12\.0 MB · / })).toBeDefined()
  // A portrait 600 by 800 in cells twice as tall as wide: 24 rows take 36 columns.
  expect(await ui.find({ type: 'Image' })).toMatchObject({ props: { source: { file: png, format: 'png' }, columns: 36, rows: 24 } })
})

const ITERM = { TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.7.10' }
const bytesOf = (base64: string) => Uint8Array.fromBase64(base64).length
const sentIn = async (ui: Awaited<ReturnType<typeof reply>>) =>
  (await ui.findAll({ type: 'Image' })).map(image => bytesOf((image.props.source as { png: string }).png))

for (const [name, env, tmux] of [
  ['in iTerm2', ITERM, undefined],
  ['in Ghostty inside tmux that passes pictures on', { TERM_PROGRAM: 'tmux', TMUX: '/tmp/tmux-501/default,1,0', TMUX_PANE: '%0' }, 'ghostty 1.3.1\ton\t1\t0\t0']
] as const) {
  test(`${name} the card of a picture sends the picture itself`, async ($, on) => {
    const w = world(on, { platform: 'macos', env, tmux })
    await startSession($)
    const ui = await reply($, `Saved: ${PHOTO}`)
    await w.clock.settle()
    expect(await ui.find({ type: 'Image' })).toMatchObject({ props: { columns: 36, rows: 24 } })
    expect(await sentIn(ui)).toEqual([1024])
  })
}

for (const program of ['uname', 'tmux', 'sips']) {
  test(`a run of ${program} cut off with the drawing that asked for it is made again for the next`, async ($, on) => {
    const env = { TMUX: '/tmp/tmux-501/default,1,0', TMUX_PANE: '%0' }
    const w = world(on, { platform: 'macos', env, tmux: 'ghostty 1.3.1\ton\t1\t0\t0', cutOff: [program] })
    await startSession($)
    const first = await reply($, `Saved: ${PHOTO}`)
    await w.clock.settle()
    await first.unmount()
    const next = await reply($, `Saved: ${PHOTO}`)
    await w.clock.settle()
    expect(await sentIn(next)).toEqual([1024])
    // A Mac taken for Linux would read it with ImageMagick.
    expect(w.runs.filter(argv => argv[0] === 'magick')).toEqual([])
  })
}

test('a picture too large to send is written smaller until it fits, and without a fit the card has none', async ($, on) => {
  const w = world(on, { platform: 'macos', env: ITERM, pixels: [1200, 1600], pngBytes: file => Math.floor(Number(/\.(\d+)\.png$/.exec(file)?.[1] ?? 1600) ** 2 * 0.9) })
  await startSession($)
  const ui = await reply($, `Saved: ${PHOTO}`)
  await w.clock.settle()
  const sides = w.runs.filter(argv => argv[0] === 'sips').map(argv => Number(argv[5]))
  expect(sides).toHaveLength(2)
  expect(sides[1]).toBeGreaterThan(700)
  expect(await sentIn(ui)).toEqual([Math.floor(sides[1]! ** 2 * 0.9)])
  await ui.unmount()
  // Two pictures share the room.
  const both = await reply($, `Saved: ${PHOTO} ${LONG_PHOTO}`)
  await w.clock.settle()
  const sent = await sentIn(both)
  expect(sent.length).toBeGreaterThan(1)
  expect(Math.max(...sent)).toBeLessThanOrEqual(256 * 1024)
  await both.unmount()
  const many = await reply($, `Saved: ${`${PHOTO} `.repeat(40)}`)
  await w.clock.settle()
  expect(await sentIn(many)).toEqual([])
  expect(await many.find({ type: 'Text', text: /avatar\.jpg · 12\.0 MB/ })).toBeDefined()
})

test('a path cut into many parts sends its picture on as many cards as one drawing may hold', async ($, on) => {
  const w = world(on, { platform: 'macos', env: ITERM, pngBytes: () => 400 * 1024 })
  await startSession($)
  // The path takes four lines; past 2 MiB of pictures the engine would draw nothing of the reply.
  const ui = await reply($, `Saved: ${LONG_PHOTO}`, { ...SCREEN, columns: 22 })
  await w.clock.settle()
  expect((await ui.findAll({ type: 'Client' })).length).toBeGreaterThan(2)
  expect(await sentIn(ui)).toEqual([400 * 1024, 400 * 1024])
})

/** The width of the card, its title, what it says of clicks under that, and the size of the picture on it. */
async function pictureCard ($: Engine, w: ReturnType<typeof world>, path: string, viewport = SCREEN) {
  await startSession($)
  const ui = await reply($, `Saved: ${path}`, viewport)
  await w.clock.settle()
  const card = (await ui.findAll({ type: 'Box' })).find(box => box.props.position === 'absolute')!
  const title = await ui.find({ type: 'Text', text: / · 12\.0 MB/ })
  const image = await ui.find({ type: 'Image' })
  const hints = (await ui.findAll({ type: 'Text', text: /^ (Alt-)?click: / })).map(line => line.text)
  return { width: card.props.width, top: card.props.top, title: title!.text.trim(), hints: hints.map(line => line.trim()), widths: hints.map(line => line.length), columns: image!.props.columns, rows: image!.props.rows }
}

test('the card of a picture is as wide as the picture: its title drops what does not fit', async ($, on) => {
  const { width, title, columns } = await pictureCard($, world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' } }), PHOTO)
  expect({ width, columns }).toEqual({ width: 36, columns: 36 })
  expect(title).toMatch(/^avatar\.jpg · 12\.0 MB · \d+d ago$/)
})

test('a picture too narrow for a title that names the clicks has them on a line of their own', async ($, on) => {
  const card = await pictureCard($, world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' }, pixels: [1600, 1600] }), PHOTO)
  expect(card).toMatchObject({ width: 48, columns: 48, rows: 24, hints: [OPENS], widths: [48], top: -26 })
  expect(card.title).toMatch(/^avatar\.jpg · 12\.0 MB · \d+d ago$/)
})

test('over a narrower picture the click and the Alt-click have a line each', async ($, on) => {
  const card = await pictureCard($, world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' } }), PHOTO)
  expect(card).toMatchObject({ width: 36, columns: 36, hints: OPENS.split(', '), widths: [36, 36] })
  expect(card.top).toBe(-3 - Number(card.rows))
})

// Seen in Ghostty: a picture took 30 columns, and its card said nothing of an Alt-click.
for (const height of [480, 540, 1200]) {
  test(`the card of a picture 300 pixels by ${height} names the Alt-click too`, async ($, on) => {
    const card = await pictureCard($, world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' }, pixels: [300, height] }), PHOTO)
    expect(card.hints).toEqual(OPENS.split(', '))
  })
}

test('a picture wide enough for the whole title has no line for the clicks', async ($, on) => {
  const card = await pictureCard($, world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' }, pixels: [3000, 800] }), PHOTO, NARROW)
  expect(card).toMatchObject({ hints: [], top: -1 - Number(card.rows) })
  expect(card.title.endsWith(` ago · ${OPENS}`)).toBe(true)
})

test('a long name over a picture is cut in its middle, and the kind of file and its size stay', async ($, on) => {
  const { width, title, columns } = await pictureCard($, world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' } }), LONG_PHOTO)
  expect({ width, columns }).toEqual({ width: 36, columns: 36 })
  expect(title).toMatch(/^team-o.*….*\.jpg · 12\.0 MB$/)
})

test('a picture narrower than a name keeps the name readable beside it', async ($, on) => {
  const { width, title, columns, hints } = await pictureCard($, world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' }, pixels: [100, 800] }), PHOTO)
  expect({ width, columns, hints }).toEqual({ width: 27, columns: 6, hints: OPENS.split(', ') })
  expect(title).toBe('avatar.jpg · 12.0 MB')
})

for (const platform of ['macos', 'linux'] as const) {
  test(`in Ghostty the card of a PDF shows its first page, on ${platform} by ${platform === 'macos' ? 'sips' : 'pdftoppm'}`, async ($, on) => {
    const w = world(on, { platform, env: { TERM_PROGRAM: 'ghostty' } })
    await startSession($)
    const ui = await reply($, `Saved: ${PAPER}`)
    await w.clock.settle()
    const image = (await ui.find({ type: 'Image' })) as { props: { source: { file: string } } } | undefined
    const png = image?.props.source.file ?? ''
    expect(png).toMatch(/^\/tmp\/claude-501\/quick-peek\/s-1\/\d+\.png$/)
    expect(w.runs).toContainEqual(platform === 'macos'
      ? ['sips', '-s', 'format', 'png', '-Z', '1600', PAPER, '--out', png]
      : ['pdftoppm', '-png', '-f', '1', '-l', '1', '-singlefile', '-scale-to', '1600', PAPER, png.slice(0, -'.png'.length)])
    // Ghostscript, which ImageMagick hands a PDF to, is not run on what a reply names.
    expect(w.runs.filter(argv => argv[0] === 'magick' || argv[0] === 'convert')).toEqual([])
    expect(await ui.find({ type: 'Text', text: /invoice\.pdf · 12\.0 MB · / })).toBeDefined()
  })
}

test('in Ghostty the card of an HTML page shows the page 1280 pixels wide, as WebKit draws it, not its code', async ($, on) => {
  const w = world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' }, pixels: [1600, 1600] })
  await startSession($)
  const ui = await reply($, `Saved: \`${PAGE}\``)
  await w.clock.settle()
  const base = '/tmp/claude-501/quick-peek/s-1/1'
  expect(w.runs).toContainEqual(['webkit', PAGE, `${base}.png`, base, '1280', '1600'])
  expect(w.runs.filter(argv => argv[0] === 'qlmanage')).toEqual([])
  expect(await ui.find({ type: 'Image' })).toMatchObject({ props: { source: { file: `${base}.png` }, columns: 48, rows: 24 } })
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
})

test('a page is drawn with no script run and nothing loaded but files', () => {
  expect(WEBKIT).toContain('allowsContentJavaScript = false')
  expect(WEBKIT).toContain("{ trigger: { 'url-filter': '.*' }, action: { type: 'block' } }")
  expect(WEBKIT).toContain("['file:', 'data:', 'about:']")
})

test('a page WebKit does not draw is drawn by Quick Look', async ($, on) => {
  const w = world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' }, pixels: [1600, 1600], failing: ['webkit'] })
  await startSession($)
  const ui = await reply($, `Saved: \`${PAGE}\``)
  await w.clock.settle()
  const folder = '/tmp/claude-501/quick-peek/s-1/1'
  expect(w.runs).toContainEqual(['qlmanage', '-t', '-s', '1600', '-o', folder, PAGE])
  expect(await ui.find({ type: 'Image' })).toMatchObject({ props: { source: { file: `${folder}/our team#1.html.png` }, columns: 48, rows: 24 } })
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
})

test('on Linux a browser draws an HTML page without the network, and its profile is removed', async ($, on) => {
  const w = world(on, { env: { TERM_PROGRAM: 'ghostty' }, failing: ['google-chrome-stable', 'google-chrome'], pixels: [1280, 1280] })
  await startSession($)
  const ui = await reply($, `Saved: \`${PAGE}\``)
  await w.clock.settle()
  const ran = w.runs.find(argv => argv[0] === 'chromium')!
  expect(ran.at(-1)).toBe('file:///Users/ana/site/our%20team%231.html')
  expect(ran).toContain('--proxy-server=http://127.0.0.1:9')
  expect(ran).toContain('--proxy-bypass-list=<-loopback>')
  expect(ran).toContain('--webrtc-ip-handling-policy=disable_non_proxied_udp')
  expect(w.runs).toContainEqual(['rm', '-rf', '/tmp/claude-501/quick-peek/s-1/1.profile'])
  expect(await ui.find({ type: 'Image' })).toBeDefined()
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
})

test('an HTML page shows its lines where no browser draws it, and where the reply names a line', async ($, on) => {
  const w = world(on, { env: { TERM_PROGRAM: 'ghostty' }, failing: ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser'] })
  await startSession($)
  const bare = await reply($, `Saved: \`${PAGE}\``)
  await w.clock.settle()
  expect(await bare.find({ type: 'Code' })).toBeDefined()
  expect(await bare.find({ type: 'Image' })).toBeUndefined()
  const browsers = () => w.runs.filter(argv => argv[0] === 'chromium').length
  const before = browsers()
  expect(before).toBeGreaterThan(0)
  await bare.unmount()
  const named = await reply($, `See \`${PAGE}:4\``)
  await w.clock.settle()
  expect(await named.find({ type: 'Code' })).toBeDefined()
  expect(browsers()).toBe(before)
})

// With a window open and nothing else ticking, the mocked clock takes over a second of real time for
// each step.
const SLOW = { timeoutMs: 30_000 }
const point = (ui: Awaited<ReturnType<typeof reply>>, type: 'enter' | 'leave', target = 'path:0:0') => ui.pointer({ type, x: 2, y: 0, in: target })

test('on Windows a window by the pointer shows a picture while the pointer is on its path, and a click closes it', SLOW, async ($, on) => {
  const w = world(on, { platform: 'windows', env: { TEMP: 'C:\\Temp' } })
  await startSession($, WIN_ROOT)
  const ui = await reply($, `Saved: ${WIN_PHOTO}`)
  expect(w.windows).toHaveLength(0)
  await point(ui, 'enter')
  await w.clock.advance(100)
  expect(w.windows.map(opened => opened.env.IMAGE_PREVIEW_FILE)).toEqual([WIN_PHOTO])
  await point(ui, 'leave')
  await w.clock.advance(200)
  expect(w.windows[0]!.isEnded).toBe(true)
  await point(ui, 'enter')
  await w.clock.advance(100)
  expect(w.windows).toHaveLength(2)
  await press(ui, false)
  await w.clock.advance(200)
  expect(w.windows[1]!.isEnded).toBe(true)
})

for (const platform of ['windows', 'wsl'] as const) {
  test(`${platform === 'wsl' ? 'under WSL' : 'on Windows'} Edge draws an HTML page without the network, and the window shows it`, SLOW, async ($, on) => {
    const w = world(on, { platform, env: platform === 'wsl' ? { WSLENV: 'WT_SESSION' } : { TEMP: 'C:\\Temp' } })
    await startSession($, platform === 'wsl' ? '/project/app' : WIN_ROOT)
    const page = platform === 'wsl' ? PAGE : WIN_PAGE
    const ui = await reply($, `Saved: \`${page}\``)
    await w.clock.settle()
    const env = w.runEnvs[w.runs.findIndex(argv => argv[0] === 'powershell.exe')]!
    expect(env).toMatchObject({ IMAGE_PREVIEW_FILE: page, IMAGE_PREVIEW_OUT_DIR: platform === 'wsl' ? '/tmp/claude-501/quick-peek/s-1' : 'C:\\Temp\\claude\\quick-peek\\s-1', IMAGE_PREVIEW_OUT_NAME: '1.png' })
    expect(env.IMAGE_PREVIEW_SWITCHES!.split('\n')).toContain('--proxy-server=http://127.0.0.1:9')
    if (platform === 'wsl') expect(env.WSLENV).toBe('WT_SESSION:IMAGE_PREVIEW_FILE/p:IMAGE_PREVIEW_OUT_DIR/p:IMAGE_PREVIEW_OUT_NAME:IMAGE_PREVIEW_SWITCHES:IMAGE_PREVIEW_MS')
    expect(await ui.find({ type: 'Code' })).toBeUndefined()
    await point(ui, 'enter')
    await w.clock.advance(100)
    expect(w.windows.map(opened => opened.env.IMAGE_PREVIEW_FILE)).toEqual([platform === 'wsl' ? '/tmp/claude-501/quick-peek/s-1/1.png' : 'C:\\Temp\\claude\\quick-peek\\s-1\\1.png'])
  })
}

test('going from one path to the next ends the first window and opens the next', SLOW, async ($, on) => {
  const w = world(on, { platform: 'wsl' })
  await startSession($)
  const ui = await reply($, `Saved: ${PHOTO} ${LONG_PHOTO}`)
  await point(ui, 'enter')
  await w.clock.advance(100)
  await point(ui, 'leave')
  await point(ui, 'enter', 'path:1:0')
  await w.clock.advance(200)
  expect(w.windows.map(opened => [opened.env.IMAGE_PREVIEW_FILE, opened.isEnded])).toEqual([[PHOTO, true], [LONG_PHOTO, false]])
})

test('a window that can not open is said in the debug log and tried again after five minutes', SLOW, async ($, on) => {
  const w = world(on, { platform: 'wsl', failing: ['window'] })
  await startSession($)
  const ui = await reply($, `Saved: ${PHOTO}`)
  const visit = async () => {
    await point(ui, 'enter')
    await w.clock.advance(100)
    await point(ui, 'leave')
    await w.clock.advance(100)
  }
  await visit()
  await visit()
  expect(w.windows).toHaveLength(1)
  expect(w.logs.filter(line => line.to === 'debug' && line.text.includes('error: no display'))).toHaveLength(1)
  await w.clock.advance(5 * 60 * 1000)
  await visit()
  expect(w.windows).toHaveLength(2)
})

test('over SSH no window opens: it would be on another machine\'s desktop', SLOW, async ($, on) => {
  const w = world(on, { platform: 'wsl', env: { SSH_CONNECTION: '10.0.0.2 50000 10.0.0.1 22' } })
  await startSession($)
  const ui = await reply($, `Saved: ${PHOTO}`)
  await point(ui, 'enter')
  await w.clock.advance(100)
  expect(w.windows).toHaveLength(0)
})

test('Edge is looked for in each folder Windows installs it in, and its own folder goes when it is done', () => {
  for (const name of ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA']) expect(EDGE).toContain(`'${name}'`)
  expect(EDGE.indexOf('Remove-Item $work')).toBeGreaterThan(EDGE.indexOf('} finally {'))
})

test('the card of a panorama, low at full width, stands right over its path', async ($, on) => {
  const w = world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' }, pixels: [1600, 160] })
  await startSession($)
  const ui = await reply($, `Saved: ${PHOTO}`)
  await w.clock.settle()
  // 58 columns, the reply's width, take 3 rows: with the title and the line for the clicks the card is 5 rows tall.
  expect(await ui.find({ type: 'Image' })).toMatchObject({ props: { columns: 58, rows: 3 } })
  const card = (await ui.findAll({ type: 'Box' })).find(box => box.props.position === 'absolute')!
  expect(card.props.top).toBe(-5)
})

/** The rows of the picture on the card in `ui`, and the card's top from its path's row. */
async function pictureRows (ui: Awaited<ReturnType<typeof shownAt>>) {
  const card = (await ui.findAll({ type: 'Box' })).find(box => box.props.position === 'absolute')!
  const image = await ui.find({ type: 'Image' })
  return { top: card.props.top, rows: image?.props.rows }
}

test('a picture that fits on the reply\'s own lines smaller stays on them, and no row under the reply draws it again', async ($, on) => {
  // Seen in Ghostty: the engine draws what a Stop hook said under the reply and tells no plugin of
  // it. The row under that drew the card again, as many lines too low as the hook's words took.
  const w = world(on, { platform: 'macos', env: { TERM_PROGRAM: 'ghostty' } })
  await startSession($)
  await shownAt($, 'a-0', 'Nada que ver aquí', { first: 7, last: 9, of: 10 })
  const text = [`Saved: ${PHOTO}`, ...Array.from({ length: 10 }, () => 'Nada más.')].join('\n\n')
  const ui = await shownAt($, 'a-1', text, { first: 0, last: 21, of: 22 })
  // Seven lines of the hook's, then the last row.
  const below = await shownAt($, 'a-2', 'Nada que ver aquí', { first: 0, last: 1, of: 2 })
  await w.clock.settle()
  expect(await pictureRows(ui)).toEqual({ top: 1, rows: 17 })
  expect((await below.findAll({ type: 'Box' })).filter(box => box.props.position === 'absolute')).toEqual([])
})

test('a card does not reach under its reply while the rows the plugin knows of do not fill the screen', async ($, on) => {
  // The transcript fills the screen, so the engine draws something else there, maybe right under
  // the reply: where the rows after it stand is not known.
  world(on)
  await startSession($)
  await shownAt($, 'a-0', 'Nada que ver aquí', { first: 7, last: 9, of: 10 })
  const ui = await shownAt($, 'a-1', 'Mira src/app.ts', { first: 0, last: 1, of: 2 })
  const below = await shownAt($, 'a-2', 'Nada que ver aquí', { first: 0, last: 21, of: 22 })
  expect(await cardRows(ui)).toEqual({ top: -4, bottom: 0, lines: 3 })
  expect((await below.findAll({ type: 'Box' })).filter(box => box.props.position === 'absolute')).toEqual([])
})

test('a picture keeps a card without the picture where the terminal draws none', async ($, on) => {
  const w = world(on, { platform: 'macos', env: { TERM_PROGRAM: 'Apple_Terminal' } })
  await startSession($)
  const ui = await reply($, `Saved: ${PHOTO}`)
  await w.clock.settle()
  expect(await ui.find({ type: 'Text', text: /avatar\.jpg · 12\.0 MB · / })).toBeDefined()
  expect(await ui.find({ type: 'Image' })).toBeUndefined()
  expect(w.runs.filter(argv => argv[0] === 'sips')).toEqual([])
})

test('a card writes every cell it covers, in a light theme as in a dark one', async ($, on) => {
  // The transcript shows through every cell a card leaves unwritten, and an inverse title is a
  // black bar on a light theme. Lines on the terminal's own background run into the transcript, so
  // the card has the fill the theme gives a prompt.
  world(on)
  await startSession($)
  const ui = await reply($, 'Mira src/app.ts')
  const card = (await ui.findAll({ type: 'Box' })).find(box => box.props.position === 'absolute')!
  expect(card.props.backgroundColor).toBe('userMessageBackground')
  const width = card.props.width as number
  const title = await ui.find({ type: 'Text', text: /app\.ts · / })
  expect(title!.props.inverse).toBeUndefined()
  expect(title!.props.backgroundColor).toBe('subtle')
  // A title wider than the card is cut at its edge.
  expect(String(title!.text).length).toBeGreaterThanOrEqual(width)
  const gutter = await ui.find({ type: 'Text', text: /^ *1 \n/ })
  const code = await ui.find({ type: 'Code' })
  expect(code!.props.startLine).toBeUndefined()
  const numbers = String(gutter!.text).split('\n')
  const lines = String(code!.props.source).split('\n')
  expect(numbers.map(number => number.trim())).toEqual(['1', '2', '3', '4', '5', '6', '7'])
  expect(lines.map((line, i) => numbers[i]!.length + line.length)).toEqual(lines.map(() => width))
  expect(lines.map(line => line.trimEnd())).toEqual(CODE.trimEnd().split('\n'))
})


test('where no file manager answers, an alt-click opens the folder the path is in', async ($, on) => {
  const w = world(on, { failing: ['dbus-send'] })
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO}`)
  await press(ui, true)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['xdg-open', FOLDER])
})

test('a reply with a long run of punctuation is read in linear time', () => {
  // The rows are read while the reply is drawn: a slow reading holds the screen.
  const started = performance.now()
  expect(pathsIn(`see /${'.'.repeat(40000)}x`)).toHaveLength(1)
  expect(performance.now() - started).toBeLessThan(250)
})

test('finds the paths Windows writes: from a drive, with either slash, relative, from home', () => {
  const found = (text: string) => pathsIn(text).map(({ start, end, target }) => [text.slice(start, end), target])
  expect(found('Saved to C:\\Users\\ana\\x.mp4. And D:/work/notes.md, see?')).toEqual([['C:\\Users\\ana\\x.mp4', 'C:\\Users\\ana\\x.mp4'], ['D:/work/notes.md', 'D:/work/notes.md']])
  expect(found('Look at src\\app.ts:42 and .\\docs\\plan.md and ~\\notes.md')).toEqual([['src\\app.ts:42', 'src\\app.ts'], ['.\\docs\\plan.md', '.\\docs\\plan.md'], ['~\\notes.md', '~\\notes.md']])
  expect(pathOfSpan('C:\\My Videos\\a b.mp4')).toBe('C:\\My Videos\\a b.mp4')
  expect(pathOfSpan('C:\\project\\app\\src\\app.ts:12')).toBe('C:\\project\\app\\src\\app.ts')
  expect(lineOf('C:\\project\\app\\src\\app.ts:12')).toBe(12)
  expect(isText('C:\\project\\app\\src\\app.ts')).toBe(true)
  expect(isText('C:\\project\\app.ts\\clip.mp4')).toBe(false)
})

test('in a Windows folder a path lands the Windows way, whichever slash it was written with', () => {
  expect(resolve('src/app.ts', WIN_ROOT, WIN_HOME)).toBe(WIN_SOURCE)
  expect(resolve('src\\app.ts', WIN_ROOT, WIN_HOME)).toBe(WIN_SOURCE)
  expect(resolve('..\\b\\.\\c.txt', WIN_ROOT, WIN_HOME)).toBe('C:\\project\\b\\c.txt')
  expect(resolve('~/videos/borrador.mp4', WIN_ROOT, WIN_HOME)).toBe(WIN_VIDEO)
  expect(resolve('~\\videos\\borrador.mp4', WIN_ROOT, WIN_HOME)).toBe(WIN_VIDEO)
  expect(resolve('C:/project/app/README.md', 'D:\\work', WIN_HOME)).toBe(WIN_README)
  // No drive named: the working folder's.
  expect(resolve('\\project\\app\\README.md', WIN_ROOT, WIN_HOME)).toBe(WIN_README)
  // Off Windows a backslash is a character of a name like any other.
  expect(resolve('a\\b', '/project/app', '/Users/ana')).toBe('/project/app/a\\b')
})

test('on Windows a path is a link, its card named by the file, and a click opens it; an alt-click selects it in Explorer', async ($, on) => {
  const w = world(on, { platform: 'windows' })
  await startSession($, WIN_ROOT)
  const ui = await reply($, `Done: \`${WIN_VIDEO}\`\n\nAnd src/app.ts with README.md`)
  expect(await ui.find({ key: 'path:0:0' })).toMatchObject({ type: 'Client', props: { props: { label: WIN_VIDEO, path: WIN_VIDEO } } })
  expect(await ui.find({ key: 'path:1:0' })).toMatchObject({ props: { props: { label: 'src/app.ts', path: WIN_SOURCE } } })
  expect(await ui.find({ key: 'path:2:0' })).toMatchObject({ props: { props: { label: 'README.md', path: WIN_README } } })
  await w.clock.settle()
  expect(await ui.find({ type: 'Text', text: / borrador\.mp4 · 12\.0 MB · .* · click: open, / })).toBeDefined()
  expect(await ui.find({ type: 'Code' })).toMatchObject({ props: { path: WIN_SOURCE } })

  await press(ui, true)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['explorer.exe', '/select,', WIN_VIDEO])
  await press(ui, false)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['explorer.exe', WIN_VIDEO])
  expect(w.runs.filter(argv => argv[0] === 'xdg-open' || argv[0] === 'dbus-send' || argv[0] === 'open')).toEqual([])
})

test('under WSL a click opens the path by Windows\' Explorer, and an alt-click selects it there, named the way Windows reaches the distro', async ($, on) => {
  const w = world(on, { platform: 'wsl' })
  await startSession($)
  const ui = await reply($, `Listo: ${VIDEO}`)
  await press(ui, true)
  await w.clock.settle()
  const windows = `\\\\wsl.localhost\\Ubuntu${VIDEO.replaceAll('/', '\\')}`
  expect(w.runs).toContainEqual(['explorer.exe', '/select,', windows])
  await press(ui, false)
  await w.clock.settle()
  expect(w.runs).toContainEqual(['explorer.exe', windows])
  expect(w.runs.filter(argv => argv[0] === 'xdg-open' || argv[0] === 'dbus-send')).toEqual([])
})

const WIDE = { columns: 150, rows: 40, isFullscreen: true }
const addressesIn = async (ui: Awaited<ReturnType<typeof reply>>) => (await ui.findAll({ type: 'Link' })).map(link => link.props.href)

test('a file of the project is a link Claude Code opens beside the transcript, at the line named', async ($, on) => {
  world(on, { version: '2.1.335' })
  await startSession($)
  const ui = await reply($, 'Look at src/app.ts:4 and `src/app.ts`', WIDE)
  expect(await addressesIn(ui)).toEqual([`file://${SOURCE}#L4`, `file://${SOURCE}`])
  expect(await ui.find({ key: 'path:0:0' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /app\.ts · .* · click: open beside, Alt-click: show in folder/ })).toBeDefined()
  expect((await ui.findAll({ type: 'Text' })).filter(text => text.props.underline === true)).toHaveLength(2)
})

test('under WSL the card of a file that opens beside the transcript does not name Alt-click, which does nothing there', async ($, on) => {
  world(on, { platform: 'wsl', version: '2.1.335' })
  await startSession($)
  const wide = await reply($, 'See src/app.ts', WIDE)
  expect(await addressesIn(wide)).toEqual([`file://${SOURCE}`])
  expect(await wide.find({ type: 'Text', text: /app\.ts · .* · click: open beside *$/ })).toBeDefined()
  expect(await wide.find({ type: 'Text', text: /Alt-click/ })).toBeUndefined()
})

for (const [manager, isNamed] of [['ListActivatableNames', true], ['ListNames', true], ['none', false]] as const) {
  test(`on Linux the card names Alt-click ${isNamed ? `with a file manager in ${manager}` : 'only with a file manager that answers it'}`, async ($, on) => {
    world(on, { version: '2.1.335', manager })
    await startSession($)
    const ui = await reply($, 'See src/app.ts', WIDE)
    expect(await addressesIn(ui)).toEqual([`file://${SOURCE}`])
    expect(await ui.find({ type: 'Text', text: isNamed ? /click: open beside, Alt-click: show in folder/ : /click: open beside *$/ })).toBeDefined()
  })
}

test('a path the view would not open is a link of the plugin\'s own', async ($, on) => {
  world(on, { version: '2.1.358' })
  await startSession($)
  // Outside the project, a folder, a file without an extension, one that keeps secrets, one too large.
  for (const path of [PAGE, FOLDER, BINARY, ENV, README]) {
    const ui = await reply($, `See \`${path}\``, WIDE)
    expect(await ui.find({ key: 'path:0:0' })).toBeDefined()
    expect(await addressesIn(ui)).toEqual([])
    await ui.unmount()
  }
})

for (const [name, options, viewport] of [
  ['in Claude Code 2.1.334', { version: '2.1.334' }, WIDE],
  ['outside Git', { version: '2.1.358', isRepo: false }, WIDE],
  ['in the terminal of VS Code', { version: '2.1.358', env: { TERM_PROGRAM: 'vscode' } }, WIDE],
  ['in 109 columns', { version: '2.1.358' }, { ...WIDE, columns: 109 }]
] as const) {
  test(`${name} a click on a file of the project opens it in its program`, async ($, on) => {
    const w = world(on, options)
    await startSession($)
    const ui = await reply($, 'See src/app.ts', viewport)
    expect(await ui.find({ key: 'path:0:0' })).toBeDefined()
    expect(await addressesIn(ui)).toEqual([])
    await ui.unmount()
    expect((await clicked($, w, 'src/app.ts', viewport)).click).toEqual([['xdg-open', SOURCE]])
  })
}

test('beside an open view the paths still open in it; in a terminal made that narrow by hand they do not', () => {
  // The transcript's columns in a terminal of each width, before the view opens and beside it.
  for (const [columns, beside] of [[110, 70], [111, 70], [120, 70], [135, 75], [150, 83], [180, 99], [220, 130]] as const) {
    forgetRoom()
    expect([hasRoom(columns), hasRoom(beside), hasRoom(60)]).toEqual([true, true, false])
  }
  forgetRoom()
  expect(hasRoom(83)).toBe(false)
})

test('a click shows a project\'s code beside the transcript, a page only at a line, and opens a picture in its program', async ($, on) => {
  const files = Object.fromEntries(['page.html', 'photo.png', 'photo.webp', 'drawing.svg'].map(name => [`/project/app/${name}`, `/project/app/${name}`]))
  const w = world(on, { platform: 'macos', version: '2.1.358', files })
  await startSession($)
  const ui = await reply($, `See file://${SOURCE} and page.html:42`, WIDE)
  expect(await addressesIn(ui)).toEqual([`file://${SOURCE}`, 'file:///project/app/page.html#L42'])
  await ui.unmount()
  for (const path of Object.keys(files)) expect({ path, ...(await clicked($, w, path, WIDE)) }).toEqual({ path, click: [['open', path]], altClick: [['open', '-R', path]], says: OPENS })
})

test('an address keeps a space and a hash of the name apart from the line', () => {
  expect(addressOf('/project/a b#1.md', 7)).toBe('file:///project/a%20b%231.md#L7')
})
