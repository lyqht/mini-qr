import type { QRShape, QRShapeName } from '../types'
import { keepConnected } from './image'
import { finderOrigins, type Matrix } from './neighbors'

/**
 * A shape leaving the code less than this share of its width is drawn as a
 * square: the code would come out too small to scan. The triangle, the tightest
 * built-in shape, leaves it 0.46.
 */
const MIN_SHAPE_CODE_FRACTION = 1 / 3

/**
 * A shape, ready to lay a code out in. Coordinates are fractions of the side
 * of the square canvas the shape is fitted into, centred, its longest edge
 * spanning the canvas.
 */
export interface PreparedShape {
  /** Whether the point (u, v) is inside the shape. */
  contains(u: number, v: number): boolean
  /** Side of the largest axis-aligned square inside the shape. */
  squareSide: number
  /** Centre of that square. */
  squareX: number
  squareY: number
  /**
   * The shape's outline: closed loops of points (u, v, u, v, …) in the same
   * fractions, smoothed from the mask's pixel steps.
   */
  outline: number[][]
}

/**
 * Where a code goes in its shape. The shape is laid over a grid of modules the
 * size of the code's own; the code takes `count` × `count` of its cells.
 */
export interface ShapeLayout {
  /** Cells across the grid the shape is drawn on. */
  gridSize: number
  /** Grid cell of the code's top-left module. */
  codeRow: number
  codeCol: number
  /** Row-major, `gridSize` × `gridSize`, 1 = the cell is in the shape. */
  inShape: Uint8Array
}

interface Mask {
  width: number
  height: number
  /** Row-major, 1 = inside. */
  cells: Uint8Array
}

// Built-in shapes are inside tests over a unit square (u to the right, v down).
// They are trimmed to their bounding box like any mask, so they needn't fill
// the square exactly.
const BUILT_IN: Record<Exclude<QRShapeName, 'square'>, (u: number, v: number) => boolean> = {
  circle: (u, v) => (u - 0.5) ** 2 + (v - 0.5) ** 2 <= 0.25,
  // The implicit heart (x² + y² − 1)³ − x²y³ ≤ 0, point down.
  heart: (u, v) => {
    const x = (u - 0.5) * 2.6
    const y = (0.5 - v) * 2.6 + 0.1
    const a = x * x + y * y - 1
    return a * a * a - x * x * y * y * y <= 0
  },
  // Equilateral, base at the bottom.
  triangle: (u, v) => {
    const height = Math.sqrt(3) / 2
    const top = (1 - height) / 2
    if (v < top || v > top + height) return false
    return Math.abs(u - 0.5) <= ((v - top) / height) * 0.5
  }
}

// Resolution built-in shapes are drawn at: fine enough that their edges don't
// step even on the largest codes.
const BUILT_IN_SIZE = 512

// The work is done once per shape: per built-in shape, and per mask array.
const cache = new WeakMap<object, PreparedShape | null>()

/**
 * The shape to lay a code out in, or null when the code is drawn as a plain
 * square: for 'square', an empty mask, or a shape with too little room for the
 * code. Built-in shapes and masks go through the same steps.
 */
export function prepareShape(shape: QRShape | undefined): PreparedShape | null {
  if (!shape || shape === 'square') return null
  const source = typeof shape === 'string' ? BUILT_IN[shape] : shape.mask
  if (!source) return null
  let prepared = cache.get(source)
  if (prepared === undefined) {
    prepared = prepareMask(typeof source === 'function' ? rasterize(source) : maskFromRows(source))
    cache.set(source, prepared)
  }
  return prepared
}

function rasterize(inside: (u: number, v: number) => boolean): Mask {
  const size = BUILT_IN_SIZE
  const cells = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      cells[y * size + x] = inside((x + 0.5) / size, (y + 0.5) / size) ? 1 : 0
    }
  }
  return { width: size, height: size, cells }
}

function maskFromRows(rows: string[]): Mask {
  const height = rows.length
  let width = 0
  for (const row of rows) width = Math.max(width, row.length)
  const cells = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const row = rows[y]
    for (let x = row.indexOf('1'); x !== -1; x = row.indexOf('1', x + 1)) cells[y * width + x] = 1
  }
  return { width, height, cells }
}

function prepareMask(mask: Mask): PreparedShape | null {
  const trimmed = trim(mask)
  if (!trimmed) return null
  const { width, height } = trimmed
  // Enclosed holes count as inside, so an outline works like its silhouette:
  // only the cells the edge of the mask can reach stay outside.
  const cells = keepConnected(trimmed.cells, height, width).map((outside) => 1 - outside)
  // Fit the shape centred into the canvas, its longest edge spanning it.
  const side = Math.max(width, height)
  const offsetX = (side - width) / 2
  const offsetY = (side - height) / 2
  const square = largestSquare({ width, height, cells })
  const squareSide = square.size / side
  if (squareSide < MIN_SHAPE_CODE_FRACTION) return null
  return {
    contains(u, v) {
      const x = Math.floor(u * side - offsetX)
      const y = Math.floor(v * side - offsetY)
      return x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] === 1
    },
    squareSide,
    squareX: (square.x + square.size / 2 + offsetX) / side,
    squareY: (square.y + square.size / 2 + offsetY) / side,
    outline: traceOutline(cells, width, height).map((loop) =>
      loop.map((n, i) => (n + (i % 2 ? offsetY : offsetX)) / side)
    )
  }
}

// How far a smoothed outline may stray from the mask's pixel edges, in pixels.
// About the depth of a pixel step, so it smooths the steps away and no more.
const OUTLINE_TOLERANCE = 1

/**
 * The boundaries of a mask's inside cells, as closed loops of corner points
 * (x, y, x, y, …) in cells, smoothed. Each loop keeps the inside on the same
 * side, so filling them all with the nonzero rule fills the mask.
 */
function traceOutline(cells: Uint8Array, width: number, height: number): number[][] {
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] === 1
  // Every cell edge between inside and outside, directed clockwise around the
  // inside, keyed by its start corner. A corner two loops touch at has two.
  const corner = (x: number, y: number) => y * (width + 1) + x
  const next = new Map<number, number[]>()
  const addEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const from = corner(x1, y1)
    const list = next.get(from)
    if (list) list.push(corner(x2, y2))
    else next.set(from, [corner(x2, y2)])
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside(x, y)) continue
      if (!inside(x, y - 1)) addEdge(x, y, x + 1, y)
      if (!inside(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1)
      if (!inside(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1)
      if (!inside(x - 1, y)) addEdge(x, y + 1, x, y)
    }
  }
  const loops: number[][] = []
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const points: number[] = []
      let at = start
      do {
        points.push(at % (width + 1), Math.floor(at / (width + 1)))
        at = next.get(at)!.pop()!
      } while (at !== start)
      loops.push(simplifyLoop(points, OUTLINE_TOLERANCE))
    }
  }
  return loops.filter((loop) => loop.length >= 6)
}

/** A closed loop with the points that stray less than `tolerance` from it dropped (Ramer–Douglas–Peucker). */
function simplifyLoop(points: number[], tolerance: number): number[] {
  const n = points.length / 2
  if (n < 4) return points
  // Split at the point furthest from the first, so each half is an open line.
  let far = 0
  let farDistance = -1
  for (let i = 1; i < n; i++) {
    const d = (points[2 * i] - points[0]) ** 2 + (points[2 * i + 1] - points[1]) ** 2
    if (d > farDistance) {
      far = i
      farDistance = d
    }
  }
  const keep = new Uint8Array(n + 1)
  keep[0] = keep[far] = keep[n] = 1
  const x = (i: number) => points[2 * (i % n)]
  const y = (i: number) => points[2 * (i % n) + 1]
  const stack: [number, number][] = [
    [0, far],
    [far, n]
  ]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const dx = x(b) - x(a)
    const dy = y(b) - y(a)
    const length = Math.hypot(dx, dy) || 1
    let worst = -1
    let worstDistance = tolerance
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (x(i) - x(a)) - dx * (y(i) - y(a))) / length
      if (d > worstDistance) {
        worst = i
        worstDistance = d
      }
    }
    if (worst >= 0) {
      keep[worst] = 1
      stack.push([a, worst], [worst, b])
    }
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(x(i), y(i))
  return out
}

/**
 * An SVG path of the shape's outline, fitted into the square at (`x`, `y`)
 * with sides `side` long: where a code drawn in this shape puts its shape.
 * Empty for a code drawn as a plain square.
 */
export function shapeOutlinePath(
  shape: QRShape | undefined,
  x: number,
  y: number,
  side: number
): string {
  const prepared = prepareShape(shape)
  if (!prepared) return ''
  const round = (n: number) => Math.round(n * 100) / 100
  return prepared.outline
    .map((loop) => {
      let d = ''
      for (let i = 0; i < loop.length; i += 2) {
        d += `${i ? 'L' : 'M'}${round(x + loop[i] * side)} ${round(y + loop[i + 1] * side)}`
      }
      return d + 'Z'
    })
    .join('')
}

/** The mask cut down to the bounding box of its inside cells, or null if it has none. */
function trim(mask: Mask): Mask | null {
  const { width, height, cells } = mask
  let left = width
  let right = -1
  let top = height
  let bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!cells[y * width + x]) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
  }
  if (right < 0) return null
  const w = right - left + 1
  const h = bottom - top + 1
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    out.set(cells.subarray((top + y) * width + left, (top + y) * width + left + w), y * w)
  }
  return { width: w, height: h, cells: out }
}

/**
 * The largest axis-aligned square of inside cells (the maximal-square dynamic
 * programme), the one nearest the mask's centre among equals. `x`, `y` is its
 * top-left cell.
 */
function largestSquare(mask: Mask): { x: number; y: number; size: number } {
  const { width, height, cells } = mask
  // Side of the largest square ending at each cell.
  const sizes = new Uint16Array(width * height)
  let best = { x: 0, y: 0, size: 0 }
  let bestDistance = Infinity
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (!cells[i]) continue
      const size =
        x > 0 && y > 0 ? 1 + Math.min(sizes[i - width], sizes[i - 1], sizes[i - width - 1]) : 1
      sizes[i] = size
      if (size < best.size) continue
      const distance = (x + 1 - size / 2 - width / 2) ** 2 + (y + 1 - size / 2 - height / 2) ** 2
      if (size > best.size || distance < bestDistance) {
        best = { x: x + 1 - size, y: y + 1 - size, size }
        bestDistance = distance
      }
    }
  }
  return best
}

/**
 * Modules of room a shape's background keeps past its grid on every side: the
 * dots along its edge reach up to half a module past the outline, and the
 * background reaches that far too, so neither is cut off at the image's edge.
 */
export const SHAPE_EDGE_MODULES = 0.5

/**
 * Modules across the whole image of a code of `count` modules with `margin`
 * modules around it: its shape's grid and the shape's edge, or the code itself
 * for a plain square, and the margin on both sides.
 */
export function canvasModules(shape: QRShape | undefined, count: number, margin: number): number {
  const prepared = prepareShape(shape)
  return prepared
    ? gridSizeIn(prepared, count) + 2 * (margin + SHAPE_EDGE_MODULES)
    : count + 2 * margin
}

/**
 * Cells across what a code of `count` modules is drawn on: its shape's grid
 * (ShapeLayout.gridSize), or `count` for a plain square. Unlike layoutShape it
 * looks at no cell, so it is cheap to call on every edit.
 */
export function shapeGridSize(shape: QRShape | undefined, count: number): number {
  const prepared = prepareShape(shape)
  return prepared ? gridSizeIn(prepared, count) : count
}

function gridSizeIn(prepared: PreparedShape, count: number): number {
  // One module of room more than the code needs absorbs the rounding of its
  // position to whole cells, so it stays inside the square. An even difference
  // keeps a centred code exactly centred.
  const gridSize = Math.ceil((count + 1) / prepared.squareSide)
  return (gridSize - count) % 2 ? gridSize + 1 : gridSize
}

/**
 * Lays a code of `count` modules out in its shape: centred on the largest
 * square inside the shape, on a grid just large enough for it to fit there.
 * Null when the code is drawn as a plain square.
 */
export function layoutShape(shape: QRShape | undefined, count: number): ShapeLayout | null {
  const prepared = prepareShape(shape)
  if (!prepared) return null
  const gridSize = gridSizeIn(prepared, count)
  const place = (centre: number) =>
    Math.min(gridSize - count, Math.max(0, Math.round(centre * gridSize - count / 2)))
  // A cell is in the shape when at least half of it is, going by 4 × 4 samples.
  const inShape = new Uint8Array(gridSize * gridSize)
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      let inside = 0
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          if (prepared.contains((c + (j + 0.5) / 4) / gridSize, (r + (i + 0.5) / 4) / gridSize)) {
            inside++
          }
        }
      }
      inShape[r * gridSize + c] = inside >= 8 ? 1 : 0
    }
  }
  return { gridSize, codeRow: place(prepared.squareY), codeCol: place(prepared.squareX), inShape }
}

// Fixed, so the same layout always gets the same decoys: the preview and every
// export match.
const SEED = 0x5eed

/**
 * Which cells of the shape's grid get a decoy dot: cells in the shape, outside
 * the code, at random, as densely as the code's own dark modules so the two
 * read as one texture.
 *
 * The cells within one module of a finder pattern stay empty. Scanners find a
 * finder by its 1:1:3:1:1 runs of dark and light, and a decoy touching its outer
 * edge lengthens the first run: with no gap at all, almost no shaped code
 * decodes. Everywhere else the decoys run right up to the code.
 */
export function buildShapeFill(layout: ShapeLayout, matrix: Matrix, count: number): Matrix {
  const { gridSize, codeRow, codeCol, inShape } = layout
  let dark = 0
  for (const row of matrix) for (const cell of row) if (cell) dark++
  const density = dark / (count * count)
  const random = mulberry32(SEED)
  const inCode = (r: number, c: number) =>
    r >= codeRow && r < codeRow + count && c >= codeCol && c < codeCol + count
  // Each finder (7 × 7) with a one-module border: 9 × 9 from one module above and left of it.
  const guards = finderOrigins(count).map((o) => ({
    top: codeRow + o.row - 1,
    left: codeCol + o.col - 1
  }))
  const inGuard = (r: number, c: number) =>
    guards.some((g) => r >= g.top && r <= g.top + 8 && c >= g.left && c <= g.left + 8)
  const fill: Matrix = []
  for (let r = 0; r < gridSize; r++) {
    const row: boolean[] = []
    for (let c = 0; c < gridSize; c++) {
      row.push(
        inShape[r * gridSize + c] === 1 && !inCode(r, c) && !inGuard(r, c) && random() < density
      )
    }
    fill.push(row)
  }
  return fill
}

/** A small seeded pseudo-random generator (mulberry32): numbers in [0, 1). */
function mulberry32(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
