// The window that shows a file's picture by the pointer on Windows and under WSL, where the terminal
// draws none: open while the pointer is on the path.
import type { EngineInterface } from 'claude-code'

import { windowCommand } from './window'

type Engine = EngineInterface

// The window's longer side at most, in pixels at a scale of 100%, and how long it stays, in seconds.
const SIZE = 800
const LIFE = 120
// How long after a window failed to open the next is tried.
const RETRY_MS = 5 * 60 * 1000

let popup: { target: string; isOpen: boolean } | undefined
let isOff = false

/** Closes the window, or only the one of `target`. */
export function closeWindow (target?: string) {
  if (!popup || (target !== undefined && popup.target !== target)) return
  popup.isOpen = false
  popup = undefined
}

/**
 * Keeps a window with the picture `file` up until `closeWindow`: the program prints a `.` ten times
 * a second, the loop wakes and sees the window closed, and leaving the loop ends the program. Gives
 * why there is no window, for the debug log, when one could not open.
 */
export async function openWindow ($: Engine, target: string, file: string): Promise<string | undefined> {
  if (popup?.target === target || isOff) return undefined
  closeWindow()
  const opening = { target, isOpen: true }
  popup = opening
  let isShown = false
  let said = ''
  const inherited = await $.env.get('WSLENV')
  if (!opening.isOpen) return undefined
  try {
    for await (const { text } of $.process.spawn(windowCommand(file, SIZE, LIFE, inherited))) {
      if (said.length < 2000) said += text
      if (/^shown\r?$/m.test(text)) isShown = true
      if (!opening.isOpen) break
    }
  } catch (error) {
    said += error instanceof Error ? error.message : String(error)
  }
  if (popup === opening) popup = undefined
  if (isShown || !opening.isOpen) return undefined
  isOff = true
  // A module unloaded meanwhile ends the wait: nothing is left to turn back on.
  void $.clock.sleep(RETRY_MS).then(() => { isOff = false }, () => undefined)
  return said.trim().slice(0, 300) || 'the program could not start'
}

/** Closes the window and lets the next one be tried at once: a session starts or ends. */
export function forgetWindow () {
  closeWindow()
  isOff = false
}
