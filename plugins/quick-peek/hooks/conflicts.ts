// Another plugin installed by the same name as one of the kit's, from another marketplace: Claude
// Code loads one plugin by a name, so the two get in each other's way. The user is asked once
// whether to keep only this kit's copy, by the kit's other plugin if the one concerned didn't load;
// the other goes only on their yes, and "Keep both" is remembered.
// Each plugin installs as a folder of its own, so both carry this file; `cargo test -p checks`
// keeps the two copies the same.
import type { EngineInterface } from 'claude-code'

type Engine = EngineInterface

/** The marketplace this kit's plugins come from. */
const KIT = 'claude-code-kit'
/** The kit's plugins: each asks for the other when a plugin of its name loaded in its place. */
const NAMES = ['image-preview', 'quick-peek']
const REMOVE = 'Remove the other'
const KEEP = 'Keep both'
/** The store key of the plugins the user chose to keep beside the kit's. */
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
 * Whether the kit's plugin `name` said in the session's state that it loaded. Claude Code takes only
 * literal names there, and `never` since each plugin's contract types its own key alone.
 */
async function hasLoaded ($: Engine, name: string): Promise<boolean> {
  const { value } = name === 'image-preview'
    ? await $.state.get({ plugin: 'image-preview', key: 'isLoaded' } as never)
    : await $.state.get({ plugin: 'quick-peek', key: 'isLoaded' } as never)
  return value === true
}

/** Asks about each of `others`, plugins from other marketplaces; `question` words it. */
async function askAbout ($: Engine, others: Listed[], question: (id: string) => string) {
  if (others.length === 0) return
  const kept: unknown[] = await $.store.get(KEPT).then(value => (Array.isArray(value) ? (value as unknown[]) : []), () => [])
  for (const other of others) {
    if (kept.includes(other.id)) continue
    const answer = await $.ui.ask(question(other.id), { header: 'Plugins', options: [REMOVE, KEEP] }).catch(() => undefined)
    if (answer === KEEP) {
      kept.push(other.id)
      await $.store.set(KEPT, kept).catch(() => undefined)
    } else if (answer === REMOVE) {
      const out = await $.process.run(['claude', 'plugin', 'uninstall', other.id, '--scope', other.scope]).catch(() => undefined)
      $.ui.toast(out?.exitCode === 0 ? `Removed ${other.id}. Restart Claude Code to load the copy from ${KIT}.` : `Couldn't remove ${other.id}. Run: claude plugin uninstall ${other.id} --scope ${other.scope}`)
    }
  }
}

/**
 * Asks about each enabled plugin of this one's name from another marketplace, and of the kit's other
 * plugin's name when that one is enabled but didn't load, so it can't ask. Once per Claude Code
 * process: a /clear starts a session too. The caller first says in the state that it loaded: the list
 * takes a second, so by its end the kit's other plugin has said so too. Never throws; a dialog dismissed asks again next time.
 */
export async function checkConflicts ($: Engine) {
  if (checked) return
  checked = true
  const enabled = (await installed($)).filter(plugin => plugin.enabled)
  const othersOf = (name: string) => enabled.filter(plugin => plugin.id.startsWith(`${name}@`) && plugin.id !== `${name}@${KIT}`)
  const own = $.plugin.name
  await askAbout($, othersOf(own), id => `${id} is installed too. Claude Code loads one plugin named ${own}, so the two get in each other's way. Remove ${id}?`)
  for (const name of NAMES) {
    if (name === own || !enabled.some(plugin => plugin.id === `${name}@${KIT}`)) continue
    const others = othersOf(name)
    // A state that can't be read is no proof that the plugin didn't load.
    if (others.length === 0 || await hasLoaded($, name).catch(() => true)) continue
    await askAbout($, others, id => `Claude Code didn't load ${name} from ${KIT} because ${id} has the same name. Remove ${id}? If you keep both, ${name} from ${KIT} still won't load.`)
  }
}

/** Lets the next `checkConflicts` ask again, for tests: a new Claude Code process. */
export function forgetConflicts () {
  checked = false
}
