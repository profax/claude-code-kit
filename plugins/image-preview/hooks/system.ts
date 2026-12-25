// The system a session runs on, and showing a path with that system's own programs. Each plugin
// installs as a folder of its own, so both carry this file; `cargo test -p checks` keeps the two
// copies the same.
import type { EngineInterface } from 'claude-code'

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

/**
 * Opens `path` in the system's own program for it, or with `isSelecting` shows it selected in the
 * file manager: Explorer on Windows and under WSL, Finder on macOS, and on Linux the manager that
 * answers FileManager1 (Nautilus) or, where none does, the path's folder opened. A program that
 * fails or is missing is left at that.
 */
export async function show ($: Engine, path: string, isSelecting: boolean) {
  const system = await systemOf($)
  if (system === 'windows' || system === 'wsl') {
    const shown = system === 'wsl' ? (await run($, ['wslpath', '-w', path]))?.stdout.trim() : path
    // Explorer takes the path as an argument of its own after `/select,`: quoted in one with it,
    // it opens the Documents folder instead.
    if (shown) await run($, isSelecting ? ['explorer.exe', '/select,', shown] : ['explorer.exe', shown])
    return
  }
  if (system === 'macos') {
    await run($, isSelecting ? ['open', '-R', path] : ['open', path])
    return
  }
  if (!isSelecting) {
    await run($, ['xdg-open', path])
    return
  }
  const uri = `file://${path.split('/').map(encodeURIComponent).join('/')}`
  const shown = await run($, ['dbus-send', '--session', '--print-reply', '--dest=org.freedesktop.FileManager1', '/org/freedesktop/FileManager1', 'org.freedesktop.FileManager1.ShowItems', `array:string:${uri}`, 'string:'])
  if (shown?.exitCode !== 0) await run($, ['xdg-open', path.slice(0, path.lastIndexOf('/')) || '/'])
}
