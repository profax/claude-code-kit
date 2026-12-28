import { expect, test } from 'claude-code/testing'

import { thumbnailOf } from './thumbnails'

// As Claude Code 2.1.358 drew them: the window's columns, the terminal's cell, the picture, and the
// thumbnail inside its frame.
const DRAWN: [columns: number, cell: [number, number], picture: [number, number], drawn: [number, number]][] = [
  [172, [22, 48], [2576, 1296], [35, 8]],
  [172, [22, 48], [800, 1600], [9, 8]],
  [172, [22, 48], [3000, 300], [54, 2]],
  [172, [22, 48], [60, 40], [5, 2]],
  [172, [16, 32], [60, 40], [8, 3]],
  [172, [16, 32], [3000, 300], [54, 3]],
  [172, [8, 16], [60, 40], [8, 3]],
  [100, [22, 48], [3000, 300], [30, 1]],
  [60, [22, 48], [1600, 1200], [17, 6]],
  [80, [22, 48], [3000, 300], [24, 1]],
  [201, [22, 48], [3000, 300], [64, 3]]
]

test('a thumbnail takes the cells Claude Code gives it, and two more each way for its frame', () => {
  for (const [columns, [cellWidth, cellHeight], [width, height], [across, down]] of DRAWN) {
    expect(thumbnailOf({ width, height }, columns, { width: cellWidth, height: cellHeight })).toEqual({ columns: across + 2, rows: down + 2 })
  }
})
