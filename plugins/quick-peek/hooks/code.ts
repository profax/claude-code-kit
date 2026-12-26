// A code or text file is shown by its lines, anything else by a card without them, and so is a file
// that keeps secrets. What a file is, is told by its name; the engine colors the lines (Code, by
// the file's path).
import type { FsStat } from 'claude-code'

import { nameOf } from './paths'
import { printable } from './printable'

/** What the card shows of a file: its lines from `first` on, control characters marked. */
export type Excerpt = { first: number; source: string; rows: number }

// Lines shown before the one the path names (a third of the card at most), what a tab becomes,
// and the longest line kept.
const CONTEXT = 3
const TAB = '  '
const LINE_CHARS = 240

// Code and text no system runs: a click may open these in their program.
const PLAIN = new Set(('ts mts cts tsx json jsonc json5 jsonl html htm xhtml plist vue svelte astro ' +
  'css scss sass less md markdown mdx pyi go rs c h cpp cc cxx hpp cs java kt kts swift dart scala m mm zig ' +
  'yml yaml toml ini cfg conf properties sql txt text log csv tsv nix kdl timer patch diff').split(' '))
// Text a click must not open. Some system runs a script opened by its name (Windows a .js, macOS a
// .command, Adobe's script editor a .jsx), macOS takes a .service for a program, Word opens a document with
// macros saved as .xml, and an .env may hold secrets.
const GUARDED = new Set('js jsx xml mjs cjs py rb php lua sh bash zsh fish service env'.split(' '))
// The rest of what a click opens. Not here since they may carry macros: .doc, .xls, .ppt and .rtf, whose
// names don't tell, .docm and its like, and OpenDocument files. Not .key, a slide show or a secret.
const DOCUMENTS = new Set(('png jpg jpeg gif webp bmp tif tiff heic heif avif svg ico pdf docx xlsx pptx ' +
  'mp4 m4v mov mkv webm avi wmv mpg mpeg mp3 m4a aac wav flac ogg oga opus aif aiff wma').split(' '))
const NAMES = new Set(['dockerfile', 'containerfile', 'makefile', 'gnumakefile', 'gemfile', 'rakefile', '.bashrc', '.zshrc',
  '.profile', '.gitignore', '.dockerignore', '.npmignore', '.prettierignore', '.gitattributes', '.editorconfig', '.npmrc',
  '.nvmrc', 'license', 'codeowners', 'procfile'])

// Files that keep keys and passwords by convention, and the samples of them that keep none. A card
// is seen by whoever sees the screen, and a recording keeps it.
const SECRETS = new Set(['.npmrc', '.pypirc', '.netrc', '.git-credentials', '.pgpass'])
// .env, .env.local, prod.env and direnv's .envrc.
const ENV = /^\.env(rc$|[^a-z]|$)|\.env$/
const SAMPLES = /(^|[._-])(example|sample|template|dist)(\.env)?$/

/** Whether the file keeps secrets by its name. */
function isSecret (name: string) {
  return SECRETS.has(name) || (ENV.test(name) && !SAMPLES.test(name))
}

/** Whether the file is code or text, by its name. An SVG is a picture, not text; a secret is neither. */
export function isText (path: string) {
  const name = nameOf(path).toLowerCase()
  if (isSecret(name)) return false
  if (NAMES.has(name) || name.startsWith('.env') || name.startsWith('dockerfile.') || name.endsWith('.dockerfile')) return true
  const dot = name.lastIndexOf('.')
  return dot > 0 && (PLAIN.has(name.slice(dot + 1)) || GUARDED.has(name.slice(dot + 1)))
}

/** Whether the file is, by its name, code or text that no system takes for a program. */
export function isPlainText (path: string) {
  const name = nameOf(path).toLowerCase()
  if (isSecret(name)) return false
  const dot = name.lastIndexOf('.')
  return NAMES.has(name) || (dot > 0 && PLAIN.has(name.slice(dot + 1)))
}

/**
 * Whether the file is of a kind that is no program, by its name: what is not on the lists isn't. A colon
 * in a Windows name names a stream of another file.
 */
export function isOpenable (path: string) {
  const name = nameOf(path).toLowerCase()
  if (/^(?:[a-z]:|\\\\)/i.test(path) && name.includes(':')) return false
  const dot = name.lastIndexOf('.')
  return isPlainText(path) || (dot > 0 && DOCUMENTS.has(name.slice(dot + 1)))
}

/**
 * `rows` lines of `text`: the first ones, or from a few before `line`. Tabs become spaces, the
 * shared indent is dropped, a long line is cut, a control character is U+FFFD. Nothing for an empty
 * file or for what is not text (a NUL).
 */
export function excerptOf (text: string, line: number | undefined, rows: number): Excerpt | undefined {
  if (text.trim() === '' || text.includes('\u0000') || (text.slice(0, 4096).match(/�/g)?.length ?? 0) > 8) return undefined
  const all = text.split(/\r?\n/)
  if (all.length > 1 && all.at(-1) === '') all.pop()
  const mark = line !== undefined && line >= 1 && line <= all.length ? line : 0
  const first = mark > 0 ? Math.max(1, Math.min(mark - Math.min(CONTEXT, Math.floor(rows / 3)), all.length - rows + 1)) : 1
  const shown = all.slice(first - 1, first - 1 + rows).map(row => row.replaceAll('\t', TAB).trimEnd())
  while (shown.length > 1 && shown.at(-1) === '' && first + shown.length - 1 !== mark) shown.pop()
  const indent = Math.min(...shown.filter(row => row !== '').map(row => row.length - row.trimStart().length))
  return { first, source: printable(shown.map(row => row.slice(indent).slice(0, LINE_CHARS)).join('\n')), rows: shown.length }
}
