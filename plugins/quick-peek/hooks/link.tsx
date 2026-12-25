// A part of a path in a reply: underlined with the path's other parts while the pointer is on any
// of them, and on a click it tells the hooks module to show the path in the file manager (with Alt,
// to open it; the other way round for a `file:` address). The underline and the card by the path
// are the terminal's own doing, with no hook involved. Where a window shows the file's picture, it
// also tells when the pointer comes and goes.
import type { ClientModule } from 'claude-code'

const REPEAT_MS = 50

/**
 * The part of the path, the whole path and the line it names, the hover group of the path's parts,
 * and the style of the text around it.
 */
type Props = { label: string; path: string; line?: number; isAddress?: boolean; isWindowed?: boolean; scope: string; bold?: boolean; italic?: boolean; strike?: boolean }

const Link: ClientModule<Props, { isPressed?: boolean; isOver?: boolean }> = (props, surface) => {
  surface.onPointer(event => {
    // A click is the left button released over the part it was pressed on.
    if (event.type === 'down') {
      if (event.button === 'left') surface.setState({ ...surface.state, isPressed: true })
      return
    }
    if (event.type === 'up') {
      // An area not laid out yet (0 by 0) says nothing of where the pointer is.
      const isInside = surface.columns === 0 || (event.x >= 0 && event.y >= 0 && event.x < surface.columns && event.y < surface.rows)
      if (surface.state?.isPressed && isInside) {
        surface.post({ path: props.path, ...(props.line !== undefined && { line: props.line }), isClicked: true, ...(event.alt && { isAlt: true }), ...(props.isAddress && { isAddress: true }) })
      }
      surface.setState({ ...surface.state, isPressed: false })
      return
    }
    if (!props.isWindowed) return
    const isOver = event.type !== 'leave'
    if (isOver === (surface.state?.isOver ?? false)) return
    surface.post({ path: props.path, isOver })
    surface.setState({ ...surface.state, isOver })
    // Going straight from one path to the next, the leave and the enter post in one frame, and the
    // later replaces the other: the enter says so again a frame on.
    if (isOver) {
      const stop = surface.every(REPEAT_MS, () => {
        stop()
        if (surface.state?.isOver) surface.post({ path: props.path, isOver: true })
      })
    }
  })
  const { Text } = surface.elements
  return (
    <Text color="permission" bold={props.bold} italic={props.italic} strikethrough={props.strike} hover={{ scope: props.scope, underline: true }}>
      {props.label}
    </Text>
  )
}

export default Link
