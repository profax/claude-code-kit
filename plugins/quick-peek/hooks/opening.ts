// What a click opens: only a file that by its kind is no program, in the program the system has for it.
// Which files those are is a closed list (`isOpenable`), and whether there is a program is asked of the
// system: `xdg-open` without one tries every browser it knows, one that takes over the terminal
// included, and Explorer asks which program to use.
import type { EngineInterface, FsStat } from 'claude-code'

import { isOpenable, isPlainText } from './code'
import { nameOf } from './paths'
import { isCutByExplorer, isCutOff, run, systemOf } from './system'
import { powershell } from './window'

type Engine = EngineInterface

/** The program that opens a file: the start of its command line. */
type Opener = 'open' | 'xdg-open' | 'gio open' | 'explorer.exe'

const OPENERS = new Set<string>(['open', 'xdg-open', 'gio open', 'explorer.exe'] satisfies Opener[])

// The scripts below take pairs, `text` or `other` and a path, and print a line for each: its opener, or
// `-` for none. A text file marked as executable has none: a system that doesn't know its extension goes
// by the mark, and macOS runs a `.bashrc` that has it in the Terminal.

// A file may name a program of its own, the Terminal for one, and keeps it through an archive; a Finder
// alias opens the file it leads to under a name of its own; and macOS takes some files, a `.service` among
// them, for programs. So the program must be the one for files of that type, and the file no alias.
const MAC = String.raw`
ObjC.import('AppKit')
function run (args) {
  const lines = []
  const workspace = $.NSWorkspace.sharedWorkspace
  for (let i = 0; i < args.length; i += 2) {
    const file = $.NSURL.fileURLWithPath(args[i + 1])
    const about = file.resourceValuesForKeysError($(['NSURLContentTypeKey', 'NSURLIsAliasFileKey']), null)
    if (about.isNil()) {
      lines.push('-')
      continue
    }
    const type = about.objectForKey('NSURLContentTypeKey')
    const isOwn = ObjC.unwrap(about.objectForKey('NSURLIsAliasFileKey')) === false
    const app = workspace.URLForApplicationToOpenURL(file)
    const usual = type.isNil() ? type : workspace.URLForApplicationToOpenContentType(type)
    const isMarked = args[i] === 'text' && $.NSFileManager.defaultManager.isExecutableFileAtPath(args[i + 1])
    lines.push(isOwn && !isMarked && !app.isNil() && !usual.isNil() && ObjC.unwrap(app.path) === ObjC.unwrap(usual.path) ? 'open' : '-')
  }
  return lines.join('\n')
}
`

// A type is guessed from the contents where the name says nothing, so a program may hide under a name:
// only types that are no program pass. A program that needs a terminal can't be started from here.
const LINUX = String.raw`
windowed () (
  dirs=$XDG_DATA_HOME:$HOME/.local/share:$XDG_DATA_DIRS:/usr/local/share:/usr/share
  IFS=:; set -f
  for dir in $dirs; do
    for entry in "$dir/applications/$1" "$dir/applications/$(printf %s "$1" | sed 's|-|/|')"; do
      [ -r "$entry" ] || continue
      ! grep -qi '^Terminal=true' "$entry"
      exit
    done
  done
  exit 1
)
while [ $# -gt 1 ]; do
  opener=-
  if [ "$1" = other ] || [ ! -x "$2" ]; then
    type=$(xdg-mime query filetype "$2" 2>/dev/null)
    type=$(printf %s "$type" | sed 's/;.*//')
    case $type in
      text/x-shellscript|text/x-script.*) ;;
      text/*|image/*|audio/*|video/*|application/pdf|application/rtf|application/ogg|application/json|application/*+json|application/xml|application/*+xml|\
      application/toml|application/yaml|application/x-yaml|application/sql|application/x-sql|application/x-zerosize|application/x-matroska|\
      application/vnd.openxmlformats-officedocument.*)
        app=$(xdg-mime query default "$type" 2>/dev/null)
        if [ -n "$app" ]; then
          windowed "$app" && opener=xdg-open
        else
          # GLib also takes the program of a wider type: that of plain text for a source file.
          app=$(LC_ALL=C gio mime "$type" 2>/dev/null | sed -n 's/^Default application for .*: //p')
          [ -n "$app" ] && windowed "$app" && opener='gio open'
        fi ;;
    esac
  fi
  echo "$opener"
  shift 2
done
`

// The name of the program for each extension, where the user or the system has chosen one: Windows goes
// by the extension alone. 0x400 leaves out its own "Pick an app", 4 asks for the program's name.
const WINDOWS = String.raw`
$ErrorActionPreference = 'Stop'
$shell = Add-Type -PassThru -Name Assoc -Namespace QuickPeek -MemberDefinition '[DllImport("shlwapi.dll", CharSet = CharSet.Unicode)] public static extern int AssocQueryStringW(int flags, int kind, string name, string verb, System.Text.StringBuilder text, ref int length);'
foreach ($extension in $env:QUICK_PEEK_EXTENSIONS.Split(' ')) {
  $length = 1024
  $text = New-Object System.Text.StringBuilder $length
  if ($shell::AssocQueryStringW(0x400, 4, $extension, $null, $text, [ref]$length) -eq 0) { 'explorer.exe' } else { '-' }
}
`
// The system's answer takes a quarter of a second, PowerShell's a few, and a busy machine's far longer.
const ASK_MS = 60_000
const KEPT = 500

// By path and time of change, whether a click opens the file, or the asking under way.
const known = new Map<string, boolean | Promise<void>>()
// By extension, the answer on Windows, where it depends on nothing else.
const extensions = new Map<string, Opener | undefined>()

/** Forgets what has a program: a session starts. */
export function forgetOpeners () {
  known.clear()
  extensions.clear()
}

const extensionOf = (path: string) => nameOf(path).toLowerCase().match(/.\.([^.]+)$/)?.[1]

/** Whether the file at `path` is one to open by its name, and by the name of the file a link leads to. */
async function isSafe ($: Engine, path: string) {
  if (!isOpenable(path)) return false
  const stat = await $.fs.stat(path, { resolve: true }).catch(error => {
    if (isCutOff(error)) throw error
    return undefined
  })
  return stat?.kind === 'file' && stat.realPath !== undefined && isOpenable(stat.realPath)
}

/** What `argv` prints for each of `count` files; throws when it fails: that is no answer to keep. */
async function answersOf ($: Engine, argv: string[], count: number, env?: Record<string, string>) {
  const ran = await run($, argv, { timeoutMs: ASK_MS, ...(env && { env }) })
  const lines = ran?.exitCode === 0 ? ran.stdout.trim().split(/\r?\n/) : []
  if (lines.length !== count) throw new Error(`no answer about programs from ${argv[0]}`)
  return lines.map(line => (OPENERS.has(line) ? (line as Opener) : undefined))
}

/** The opener of each of `paths`; none for a file a click must not open, or that no program is for. */
async function openersOf ($: Engine, paths: string[]): Promise<Map<string, Opener | undefined>> {
  const openers = new Map<string, Opener | undefined>()
  const safe: string[] = []
  await Promise.all(paths.map(async path => { if (await isSafe($, path)) safe.push(path) }))
  if (safe.length === 0) return openers
  const system = await systemOf($)
  if (system === 'macos' || system === 'linux') {
    const pairs = safe.flatMap(path => [isPlainText(path) ? 'text' : 'other', path])
    const argv = system === 'macos' ? ['osascript', '-l', 'JavaScript', '-e', MAC, ...pairs] : ['sh', '-c', LINUX, 'sh', ...pairs]
    const answers = await answersOf($, argv, safe.length)
    safe.forEach((path, i) => openers.set(path, answers[i]))
    return openers
  }
  // A name without an extension has no program on Windows.
  const whole = safe.filter(path => !isCutByExplorer(path))
  const asked = [...new Set(whole.flatMap(path => extensionOf(path) ?? []))].filter(extension => !extensions.has(extension))
  if (asked.length > 0) {
    const { argv, env } = powershell(WINDOWS, { QUICK_PEEK_EXTENSIONS: asked.map(extension => `.${extension}`).join(' ') }, [], await $.env.get('WSLENV'))
    const answers = await answersOf($, argv, asked.length, env)
    answers.forEach((answer, i) => extensions.set(asked[i]!, answer))
  }
  for (const path of whole) openers.set(path, extensions.get(extensionOf(path) ?? ''))
  return openers
}

/** The command that opens the file at `path` as it is now; none where the click shows it instead. */
export async function openerOf ($: Engine, path: string) {
  const openers = await openersOf($, [path]).catch(error => {
    if (isCutOff(error)) throw error
    return undefined
  })
  return openers?.get(path)?.split(' ')
}

/**
 * Whether a click opens each of `files`, for their cards; undefined for one while the system is being
 * asked, and `ready` is called once it has answered. Where asking failed, as on a machine too busy to run
 * PowerShell, the next drawing asks again.
 */
export function openings ($: Engine, files: { path: string; stat: FsStat }[], ready: () => void): (boolean | undefined)[] {
  const keyOf = (file: { path: string; stat: FsStat }) => `${file.path}\n${file.stat.mtimeMs}`
  const asked = files.filter(file => file.stat.kind === 'file' && isOpenable(file.path) && !known.has(keyOf(file)))
  if (asked.length > 0) {
    const asking = openersOf($, [...new Set(asked.map(file => file.path))]).catch(error => (isCutOff(error) ? 'cut off' : 'failed')).then(openers => {
      for (const file of asked) {
        if (known.get(keyOf(file)) !== asking) continue
        if (typeof openers === 'string') known.delete(keyOf(file))
        else known.set(keyOf(file), openers.get(file.path) !== undefined)
      }
      // Cut off with its drawing, it is asked again at once; a failure would only repeat.
      if (openers !== 'failed') ready()
    })
    for (const file of asked) {
      if (known.size >= KEPT) known.delete(known.keys().next().value!)
      known.set(keyOf(file), asking)
    }
  }
  return files.map(file => {
    if (file.stat.kind !== 'file' || !isOpenable(file.path)) return false
    const opening = known.get(keyOf(file))
    return typeof opening === 'boolean' ? opening : undefined
  })
}
