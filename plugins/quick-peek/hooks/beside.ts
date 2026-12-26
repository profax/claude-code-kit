// Claude Code's own view of a file beside the transcript. A plugin can't open it: the engine does, on a
// click on a `file:` link. Where the view can't show the file the engine leaves the click without an
// answer, so a path is drawn as such a link only where the view is known to open.
import type { EngineInterface, FsStat } from 'claude-code'

import { isText } from './code'
import { isPage } from './picture'
import { run } from './system'
import type { System } from './system'

type Engine = EngineInterface

// The first Claude Code with the view.
const SINCE = [2, 1, 335]
// The narrowest terminal the view opens in.
const MIN_COLUMNS = 110
// The view refuses a file of 2 MB and shows one of 780 KB.
const TEXT_BYTES = 1024 * 1024

function isSince (version: string) {
  const found = version.split(/[.-]/).slice(0, 3).map(Number)
  const at = SINCE.findIndex((part, i) => found[i] !== part)
  return at === -1 || found[at]! > SINCE[at]!
}

/**
 * The folders a file must be in, each of them, for the view to show it; none where the session has
 * no view: an older Claude Code, a folder outside Git, VS Code's terminal, or Windows, where it is
 * untried.
 */
export async function viewedFolders ($: Engine, cwd: string, root: string): Promise<string[]> {
  if (!cwd.startsWith('/')) return []
  const [{ version }, repo, program] = await Promise.all([$.session.version(), $.session.repo(), $.env.get('TERM_PROGRAM')])
  return repo !== null && program !== 'vscode' && isSince(version) ? [cwd, root] : []
}

/**
 * Whether a click shows the file at `path` in the view, given the folders `viewedFolders` named: code and
 * text it does. Of a picture the view has only the name and size, and a page is wanted as it looks, but
 * for one named with a `line`.
 */
export function isViewed (path: string, line: number | undefined, stat: FsStat, folders: string[]) {
  if (folders.length === 0 || stat.kind !== 'file') return false
  if (!folders.every(folder => path.startsWith(folder.endsWith('/') ? folder : `${folder}/`))) return false
  return isText(path) && stat.size <= TEXT_BYTES && (line !== undefined || !isPage(path))
}

/** The address of a file's `line` that the engine opens the view at. */
export const addressOf = (path: string, line: number | undefined) =>
  `file://${path.split('/').map(encodeURIComponent).join('/')}${line === undefined ? '' : `#L${line}`}`

let managed: Promise<boolean> | undefined

/** Whether a program answers FileManager1 or D-Bus can start one that does. */
async function isManaged ($: Engine) {
  const names = await Promise.all(['ListNames', 'ListActivatableNames'].map(list =>
    run($, ['dbus-send', '--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', `org.freedesktop.DBus.${list}`], { timeoutMs: 2000 })))
  return names.some(listed => listed?.stdout.includes('"org.freedesktop.FileManager1"'))
}

/**
 * Whether an Alt-click on a link to `addressOf` shows the file in the file manager. The engine answers
 * it, a plugin can't: on Linux and under WSL it asks for FileManager1 over D-Bus and tries nothing else,
 * and Explorer is not there. On Linux learned once until `forgetManager`; throws when cut off.
 */
export async function isAltAnswered ($: Engine, system: System) {
  if (system !== 'linux') return system !== 'wsl'
  return (managed ??= isManaged($).catch(error => {
    managed = undefined
    throw error
  }))
}

/** Makes the next `isAltAnswered` ask again: a session starts. */
export function forgetManager () {
  managed = undefined
}

/** The transcript's columns in a terminal of `columns` with the view open, as the engine shares them out. */
const besideView = (columns: number) => columns - Math.min(90, Math.floor(columns * 0.45), columns - 70)

// The transcript's columns when last wide enough: an open view narrows it, and a second click
// must still change the file in the view.
let wide: number | undefined

/** Whether a terminal whose transcript is `columns` wide now has room for the view. */
export function hasRoom (columns: number) {
  if (columns >= MIN_COLUMNS) {
    wide = columns
    return true
  }
  return wide !== undefined && columns === besideView(wide)
}

export function forgetRoom () {
  wide = undefined
}
