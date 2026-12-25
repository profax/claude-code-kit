// Another plugin installed by the same name as this one, from another marketplace: Claude Code
// loads one plugin by a name, so the two get in each other's way. The user is asked once whether
// to keep only this kit's copy; the other goes only on their yes, and "Keep both" is remembered.
// Each plugin installs as a folder of its own, so both carry this file; `cargo test -p checks`
// keeps the two copies the same.
import type { EngineInterface } from 'claude-code'

type Engine = EngineInterface

/** The marketplace this kit's plugins come from. */
const KIT = 'claude-code-kit'
const REMOVE = 'Remove the other'
const KEEP = 'Keep both'
/** The store key of the plugins the user chose to keep beside this one. */
const KEPT = 'conflicts.kept'

/** A plugin as `claude plugin list --json` lists it. */
type Listed = { id: string; scope: string; enabled: boolean }

let checked = false

/** The installed plugins, or none when the list can't be had or read. */
async function installed ($: Engine): Promise<Listed[]> {
  const out = await $.process.run(['claude', 'plugin', 'list', '--json']).catch(() => undefined)
  if (out?.exitCode !== 0) return []
  try {
    const list: unknown = JSON.parse(out.stdout)
    return Array.isArray(list) ? list.filter((item): item is Listed => typeof item?.id === 'string' && typeof item.scope === 'string' && typeof item.enabled === 'boolean') : []
  } catch {
    return []
  }
}

/**
 * Asks about each enabled plugin of this one's name from another marketplace, once per Claude Code
 * process: a /clear starts a session too. Never throws; a dialog dismissed asks again next time.
 */
export async function checkConflicts ($: Engine) {
  if (checked) return
  checked = true
  const name = $.plugin.name
  const others = (await installed($)).filter(plugin => plugin.enabled && plugin.id.startsWith(`${name}@`) && plugin.id !== `${name}@${KIT}`)
  if (others.length === 0) return
  const kept: unknown[] = await $.store.get(KEPT).then(value => (Array.isArray(value) ? (value as unknown[]) : []), () => [])
  for (const other of others) {
    if (kept.includes(other.id)) continue
    const answer = await $.ui.ask(`${other.id} is installed too. Claude Code loads one plugin named ${name}, so the two get in each other's way. Keep only the copy from ${KIT}?`, { header: 'Plugins', options: [REMOVE, KEEP] }).catch(() => undefined)
    if (answer === KEEP) {
      kept.push(other.id)
      await $.store.set(KEPT, kept).catch(() => undefined)
    } else if (answer === REMOVE) {
      const out = await $.process.run(['claude', 'plugin', 'uninstall', other.id, '--scope', other.scope]).catch(() => undefined)
      $.ui.toast(out?.exitCode === 0 ? `Removed ${other.id}. Restart Claude Code to load the copy from ${KIT}.` : `Couldn't remove ${other.id}. Run: claude plugin uninstall ${other.id} --scope ${other.scope}`)
    }
  }
}

/** Lets the next `checkConflicts` ask again, for tests: a new Claude Code process. */
export function forgetConflicts () {
  checked = false
}
