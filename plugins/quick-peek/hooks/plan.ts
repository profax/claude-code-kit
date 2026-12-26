// A reply read for its paths: which lead somewhere, and how the plugin draws the reply with them
// as links.
import type { EngineInterface, FsStat } from 'claude-code'

import { isViewed, viewedFolders } from './beside'
import { excerptOf, isText } from './code'
import type { Excerpt } from './code'
import { blocks, inline, items, markerOf } from './markdown'
import type { Item, Run } from './markdown'
import { lineOf, pathOfFileUrl, pathOfSpan, pathsIn, resolve } from './paths'
import type { Found } from './paths'
import { isPage, isPicture, isWindowed, pictureAt, showingOf } from './picture'
import type { Picture } from './picture'
import { openings } from './opening'
import { printable } from './printable'

type Engine = EngineInterface

/**
 * A path in a reply that leads somewhere: where, what is there, the line it names, the card's lines
 * or picture, or the file `window` a window by the pointer shows; `isViewed`, Claude Code can show it
 * beside the transcript; `isOpened`, else a click opens it in its program, unknown while the system is asked.
 */
export type Target = { path: string; stat: FsStat; line?: number; code?: Excerpt; picture?: Picture; window?: string; isViewed?: boolean; isOpened?: boolean }
export type DrawnItem = { marker: string; runs: Run[]; children: DrawnItem[]; gap: number }
/**
 * A part of a reply: drawn by the engine's Markdown, or by the plugin with its paths as links. A
 * Markdown part of paragraphs and lists alone carries them as the plugin reads them, to count its
 * lines the way the plugin wraps its own: the height of anything else the engine draws is unknown.
 */
export type Part =
  | { kind: 'markdown'; text: string; gap: number; measure?: Measured[] }
  | { kind: 'paragraph'; runs: Run[]; gap: number }
  | { kind: 'list'; items: DrawnItem[]; gap: number }
export type Measured = { kind: 'paragraph'; runs: Run[]; gap: number } | { kind: 'list'; items: DrawnItem[]; gap: number }
/** How the plugin draws a reply: its parts, and the paths `Run.link` points into. */
export type Plan = { parts: Part[]; targets: Target[] }

// How long to trust that a path exists or does not, and a reply's plan: a reply is drawn often.
const FOUND_MS = 30_000
const MISSING_MS = 3_000
const PLAN_MS = 10_000
// How many plans and excerpts are kept.
const KEPT = 300
const CODE_BYTES = 1024 * 1024
// The most bytes of pictures in a reply where the terminal is sent them, shared by its pictures.
const SENT_BYTES = 512 * 1024
// The most of a file's lines a card shows.
const CARD_LINES = 8

const stats = new Map<string, { stat: FsStat | null; at: number }>()
const plans = new Map<string, { plan: Plan | null; at: number }>()
const excerpts = new Map<string, Excerpt | null>()

/** Forgets every path, excerpt and plan: a session starts, maybe in another folder. */
export function forgetPlans () {
  plans.clear()
  stats.clear()
  excerpts.clear()
}

/** What is at `path`, a file or a folder; null for nothing or anything else. */
async function statOf ($: Engine, path: string) {
  const now = Date.now()
  const known = stats.get(path)
  if (known && now - known.at < (known.stat ? FOUND_MS : MISSING_MS)) return known.stat
  const stat = await $.fs.stat(path).catch(() => null)
  stats.set(path, { stat: stat && stat.kind !== 'other' ? stat : null, at: now })
  return stats.get(path)!.stat
}

/** The card's lines from a code or text file; read again once the file changes. */
async function excerptAt ($: Engine, path: string, stat: FsStat, line: number | undefined) {
  if (!isText(path) || stat.kind !== 'file' || stat.size > CODE_BYTES) return null
  const key = `${path}\n${stat.size}\n${stat.mtimeMs}\n${line ?? 0}`
  const known = excerpts.get(key)
  if (known !== undefined) return known
  const text = await $.fs.read(path).catch(() => undefined)
  const excerpt = typeof text === 'string' ? excerptOf(text, line, CARD_LINES) ?? null : null
  if (excerpts.size >= KEPT) excerpts.delete(excerpts.keys().next().value!)
  excerpts.set(key, excerpt)
  return excerpt
}

/** A run cut at its paths: each path a run of its own, linked to its target. */
function link (run: Run, found: { start: number; end: number; link: number }[]): Run[] {
  const out: Run[] = []
  let at = 0
  for (const { start, end, link } of found) {
    if (start > at) out.push({ text: run.text.slice(at, start), style: run.style })
    out.push({ text: run.text.slice(start, end), style: run.style, link })
    at = end
  }
  if (at < run.text.length) out.push({ text: run.text.slice(at), style: run.style })
  return out
}

/**
 * The plugin draws the paragraphs and lists that hold a path leading somewhere; the engine's Markdown
 * draws the other blocks and what lies between. Null when no path leads anywhere: the engine draws
 * the reply.
 */
export async function planOf ($: Engine, reply: string): Promise<Plan | null> {
  const text = printable(reply)
  // A reply names paths from the project's root, or from the folder the shell has moved to: both
  // are tried.
  const cwd = await $.session.cwd()
  const root = await $.session.root().catch(() => cwd)
  const key = `${cwd}\n${root}\n${text}`
  const known = plans.get(key)
  if (known && Date.now() - known.at < PLAN_MS) return known.plan

  // Windows names the home folder in USERPROFILE.
  const home = (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))
  type Pending = { run: Run; found: { start: number; end: number; paths: string[]; line?: number }[] }
  const pending: Pending[] = []
  // A link to a `file:` address, or a code span that is one, names the path whole; another link none.
  const namedIn = (run: Run): Found[] => {
    const address = run.style.href ?? (run.style.code ? run.text.trim() : undefined)
    const target = address === undefined ? undefined : pathOfFileUrl(address)
    if (target !== undefined) return [{ start: 0, end: run.text.length, target, isAddress: true }]
    if (run.style.href !== undefined) return []
    if (!run.style.code) return pathsIn(run.text)
    const span = pathOfSpan(run.text)
    return span === undefined ? [] : [{ start: 0, end: run.text.length, target: span }]
  }
  const runsOf = (source: string) =>
    inline(source).map(run => {
      const found: Pending['found'] = []
      for (const { start, end, target, isAddress } of namedIn(run)) {
        const paths = [...new Set([cwd, root].flatMap(base => resolve(target, base, home) ?? []))]
        const line = isAddress ? undefined : lineOf(run.text.slice(start, end))
        if (paths.length > 0) found.push({ start, end, paths, ...(line !== undefined && { line }) })
      }
      const entry = { run, found }
      pending.push(entry)
      return entry
    })

  type Drafted = { kind: 'markdown'; text: string; gap: number } | { kind: 'paragraph'; runs: Pending[]; gap: number } | { kind: 'list'; items: DraftItem[]; gap: number }
  type DraftItem = { marker: string; runs: Pending[]; children: DraftItem[]; gap: number }
  const draftItems = (list: Item[], depth: number): DraftItem[] =>
    list.map(item => ({ marker: markerOf(item, depth), runs: runsOf(item.text), children: draftItems(item.children, depth + 1), gap: item.gap }))
  const cut = blocks(text)
  const drafted: Drafted[] = cut.map(block =>
    block.kind === 'paragraph' ? { kind: 'paragraph', runs: runsOf(block.text), gap: block.gap }
      : block.kind === 'list' ? { kind: 'list', items: draftItems(items(block.text), 0), gap: block.gap }
        : { kind: 'markdown', text: block.text, gap: block.gap })

  const paths = [...new Set(pending.flatMap(entry => entry.found.flatMap(found => found.paths)))]
  const found = new Map((await Promise.all(paths.map(async path => [path, await statOf($, path)] as const))).filter(([, stat]) => stat !== null) as [string, FsStat][])
  const targets: Target[] = []
  const finish = (runs: Pending[]) =>
    runs.flatMap(({ run, found: named }) => {
      const kept = named.flatMap(({ paths: candidates, ...entry }) => {
        const path = candidates.find(candidate => found.has(candidate))
        return path === undefined ? [] : [{ ...entry, link: targets.push({ path, stat: found.get(path)!, ...(entry.line !== undefined && { line: entry.line }) }) - 1 }]
      })
      return link(run, kept)
    })
  const hasLink = (runs: Run[]) => runs.some(run => run.link !== undefined)
  const finishItems = (list: DraftItem[]): DrawnItem[] => list.map(item => ({ marker: item.marker, runs: finish(item.runs), children: finishItems(item.children), gap: item.gap }))
  const anyLinked = (list: DrawnItem[]): boolean => list.some(item => hasLink(item.runs) || anyLinked(item.children))

  const parts: Part[] = []
  drafted.forEach((draft, i) => {
    let part: Part = { kind: 'markdown', text: cut[i]!.text, gap: draft.gap }
    if (draft.kind === 'paragraph') {
      const runs = finish(draft.runs)
      part = hasLink(runs) ? { kind: 'paragraph', runs, gap: draft.gap } : { ...part, measure: [{ kind: 'paragraph', runs, gap: draft.gap }] }
    } else if (draft.kind === 'list') {
      const list = finishItems(draft.items)
      part = anyLinked(list) ? { kind: 'list', items: list, gap: draft.gap } : { ...part, measure: [{ kind: 'list', items: list, gap: draft.gap }] }
    }
    // Neighboring engine blocks go as one Markdown, with the same blank lines between them.
    const last = parts.at(-1)
    if (part.kind === 'markdown' && last?.kind === 'markdown') {
      last.text += '\n'.repeat(part.gap + 1) + part.text
      if (last.measure && part.measure) last.measure.push(...part.measure)
      else delete last.measure
    } else parts.push(part)
  })
  // A failure here is a call cut off with its drawing: the plan is kept out of the cache, to ask again.
  let isWaiting = false
  if (targets.length > 0) {
    const folders = await viewedFolders($, cwd, root).catch(() => undefined)
    if (folders === undefined) isWaiting = true
    else for (const target of targets) if (isViewed(target.path, target.line, target.stat, folders)) target.isViewed = true
  }
  const ready = () => {
    plans.delete(key)
    $.ui.invalidate('ui.render')
  }
  // Asked for a viewed file too: a narrow terminal has no room for the view.
  openings($, targets, ready).forEach((isOpened, i) => {
    if (isOpened === undefined) isWaiting = true
    else targets[i]!.isOpened = isOpened
  })
  await Promise.all(targets.map(async target => {
    const code = await excerptAt($, target.path, target.stat, target.line)
    if (code) target.code = code
  }))
  // A picture still being written leaves the plan out of the cache: the reply is drawn again once
  // the picture is there.
  // A page named with a line is wanted for that line.
  const isShown = (target: Target) => isPicture(target.path) || (isPage(target.path) && target.line === undefined)
  const showing = targets.some(isShown) ? await showingOf($) : 'none'
  if (showing !== 'none') {
    const room = showing === 'bytes' ? Math.floor(SENT_BYTES / targets.filter(isShown).length) : undefined
    for (const target of targets) {
      if (showing === 'window' && !isPage(target.path)) {
        if (isWindowed(target.path) && target.stat.kind === 'file') target.window = target.path
        continue
      }
      const picture = isShown(target) ? pictureAt($, target.path, target.stat, ready, room) : null
      if (picture) {
        if (showing === 'window') target.window = picture.file
        else target.picture = picture
        delete target.code
      }
      if (picture === undefined) isWaiting = true
    }
  }
  const plan = targets.length > 0 ? { parts, targets } : null
  if (isWaiting) return plan
  if (plans.size >= KEPT) plans.delete(plans.keys().next().value!)
  plans.set(key, { plan, at: Date.now() })
  return plan
}
