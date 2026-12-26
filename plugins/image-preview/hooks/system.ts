// The system a session runs on, and showing a path with that system's own programs. Each plugin
// installs as a folder of its own, so both carry this file; `cargo test -p checks` keeps the two
// copies the same.
import type { EngineInterface } from 'claude-code'

import { powershell } from './window'

type Engine = EngineInterface

export type System = 'linux' | 'macos' | 'windows' | 'wsl'

/** Whether the engine cut a call off: it does with those of a drawing once the row is drawn again. */
export const isCutOff = (error: unknown) => error instanceof Error && / aborted$/.test(error.message)

/** Runs `argv`. Undefined where it can't be run; a run cut off says nothing of the program, and throws. */
export function run ($: Engine, argv: string[], options?: { env?: Record<string, string>; timeoutMs?: number }) {
  return $.process.run(argv, options).catch(error => {
    if (isCutOff(error)) throw error
    return undefined
  })
}

// A folder every Mac has and no other system does.
const MAC_FOLDER = '/System/Library/CoreServices'

let known: Promise<System> | undefined

async function ask ($: Engine): Promise<System> {
  const [os, distro] = await Promise.all([$.env.get('OS'), $.env.get('WSL_DISTRO_NAME')])
  if (os === 'Windows_NT') return 'windows'
  if (distro !== undefined) return 'wsl'
  // A program may not answer on a busy Mac, and taken for Linux it would have no click work.
  if ((await $.fs.stat(MAC_FOLDER).catch(() => undefined))?.kind === 'dir') return 'macos'
  return (await run($, ['uname', '-s']))?.stdout.trim() === 'Darwin' ? 'macos' : 'linux'
}

/**
 * The system, learned once until `forgetSystem`: from `OS`, the distro's name, a Mac's own folder
 * and `uname`. Claude Code 2.1.325 has no `$.session.info()`, and a module that calls it does not
 * load there at all. Throws when its own question is cut off; asked by a caller that was, the
 * others ask again.
 */
export async function systemOf ($: Engine): Promise<System> {
  for (;;) {
    const isOwn = known === undefined
    const asking = (known ??= ask($))
    try {
      return await asking
    } catch (error) {
      if (known === asking) known = undefined
      if (isOwn) throw error
    }
  }
}

/** Makes the next `systemOf` learn the system again: a session starts. */
export function forgetSystem () {
  known = undefined
}

// Explorer cuts its command line at commas, puts in variables and reads `%20` as a space, inside a path
// too: a click on `setup.cmd,notes.txt` runs `setup.cmd`. Such a path is never opened, and is shown by the
// system's call for that, which takes it as it is.
const CUT = /[,%"]/

/** Whether Explorer would take the Windows path for another. */
export const isCutByExplorer = (path: string) => CUT.test(path)

const SELECT = String.raw`
$ErrorActionPreference = 'Stop'
$shell = Add-Type -PassThru -Name Select -Namespace ClaudeCodeKit -MemberDefinition '[DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] public static extern void SHParseDisplayName(string path, IntPtr bind, out IntPtr item, uint asked, out uint found); [DllImport("shell32.dll", PreserveSig = false)] public static extern void SHOpenFolderAndSelectItems(IntPtr item, uint count, IntPtr items, uint flags);'
$item = [IntPtr]::Zero
$found = [uint32]0
$shell::SHParseDisplayName($env:EXPLORER_PATH, [IntPtr]::Zero, [ref]$item, 0, [ref]$found)
$shell::SHOpenFolderAndSelectItems($item, 0, [IntPtr]::Zero, 0)
`

/** Shows a Windows path in Explorer: opened when `isOpening`, else selected in its folder. */
async function showInExplorer ($: Engine, path: string, isOpening: boolean) {
  if (isCutByExplorer(path)) {
    const { argv, env } = powershell(SELECT, { EXPLORER_PATH: path }, [], await $.env.get('WSLENV'))
    await run($, argv, { env })
    return
  }
  // Explorer takes the path as an argument of its own after `/select,`: quoted in one with it,
  // it opens the Documents folder instead.
  await run($, isOpening ? ['explorer.exe', path] : ['explorer.exe', '/select,', path])
}

// On a Linux desktop it doesn't know, `xdg-open` runs until the program it opened is closed, and a run's
// time limit would end both. Left on its own, it is watched for two seconds, for how it failed.
const LEFT = `nohup "$@" >/dev/null 2>&1 &
i=0
while [ $i -lt 20 ]; do
  kill -0 $! 2>/dev/null || { wait $!; exit; }
  sleep 0.1
  i=$((i + 1))
done`

/**
 * Opens `path` in the system's own program for it (on Linux by `opener`, a command), or with
 * `isSelecting` shows it selected in the file manager: Explorer on Windows and under WSL, Finder on macOS,
 * and on Linux the manager that answers FileManager1 (Nautilus) or, where none does, the path's folder
 * opened. A path that can't be opened, as with no program for it, is shown in the file manager. Explorer
 * doesn't tell: with no program for a file it asks the user for one. A file manager that fails or is
 * missing is left at that.
 */
export async function show ($: Engine, path: string, isSelecting: boolean, opener = ['xdg-open']) {
  const system = await systemOf($)
  if (system === 'windows' || system === 'wsl') {
    const shown = system === 'wsl' ? (await run($, ['wslpath', '-w', path]))?.stdout.trim() : path
    if (shown) await showInExplorer($, shown, !isSelecting)
    return
  }
  const open = (argv: string[]) => run($, ['sh', '-c', LEFT, 'sh', ...argv])
  if (!isSelecting) {
    const opened = await (system === 'macos' ? run($, ['open', path]) : open([...opener, path]))
    // One that didn't answer in time may still open it.
    if (opened === undefined || opened.exitCode === 0) return
  }
  if (system === 'macos') {
    await run($, ['open', '-R', path])
    return
  }
  const uri = `file://${path.split('/').map(encodeURIComponent).join('/')}`
  const shown = await run($, ['dbus-send', '--session', '--print-reply', '--dest=org.freedesktop.FileManager1', '/org/freedesktop/FileManager1', 'org.freedesktop.FileManager1.ShowItems', `array:string:${uri}`, 'string:'])
  if (shown?.exitCode !== 0) await open(['xdg-open', path.slice(0, path.lastIndexOf('/')) || '/'])
}
