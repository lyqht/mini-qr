import { describe, expect, it } from 'vitest'
import {
  buildShapeFill,
  layoutShape,
  prepareShape,
  canvasModules,
  shapeGridSize,
  shapeOutlinePath,
  type PreparedShape,
  type ShapeLayout
} from './shapes'
import { buildMatrix } from '../matrix'
import type { QRShape } from '../types'

function prepared(shape: QRShape): PreparedShape {
  const result = prepareShape(shape)
  if (!result) throw new Error('no shape')
  return result
}

/** A mask of `width` × `height` cells, '1' where `inside(x, y)`. */
function mask(width: number, height: number, inside: (x: number, y: number) => boolean) {
  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => (inside(x, y) ? '1' : '0')).join('')
  )
}

describe('prepareShape', () => {
  it('has no shape for a square, or none at all', () => {
    expect(prepareShape(undefined)).toBeNull()
    expect(prepareShape('square')).toBeNull()
  })

  it('leaves the code as much room as the maths says each built-in shape has', () => {
    // The largest square in a circle, the implicit heart and an equilateral
    // triangle resting on its base, as a share of the shape's width.
    expect(prepared('circle').squareSide).toBeCloseTo(Math.SQRT1_2, 2)
    expect(prepared('heart').squareSide).toBeCloseTo(0.623, 2)
    expect(prepared('triangle').squareSide).toBeCloseTo(
      Math.sqrt(3) / 2 / (1 + Math.sqrt(3) / 2),
      2
    )
  })

  it('places that square where it belongs in each shape', () => {
    const circle = prepared('circle')
    expect([circle.squareX, circle.squareY].map((v) => +v.toFixed(2))).toEqual([0.5, 0.5])
    // Off the middle: in the heart, up in its wide half; in the triangle, on its base.
    expect(prepared('heart').squareX).toBeCloseTo(0.5, 2)
    expect(prepared('heart').squareY).toBeLessThan(0.45)
    const triangle = prepared('triangle')
    expect(triangle.squareX).toBeCloseTo(0.5, 2)
    expect(triangle.squareY + triangle.squareSide / 2).toBeGreaterThan(0.99 - 0.134)
  })

  it('knows the inside of each built-in shape', () => {
    for (const name of ['circle', 'heart', 'triangle'] as const) {
      const shape = prepared(name)
      expect(shape.contains(shape.squareX, shape.squareY), name).toBe(true)
      expect(shape.contains(0.01, 0.01), name).toBe(false)
    }
    expect(prepared('circle').contains(0.99, 0.5)).toBe(true)
    // The notch between the heart's lobes, and the triangle's top corners.
    expect(prepared('heart').contains(0.5, 0.03)).toBe(false)
    expect(prepared('triangle').contains(0.1, 0.2)).toBe(false)
  })

  it('works on a mask the same way, fitting it to the canvas without its empty border', () => {
    // A block in the corner of an empty mask fills the canvas once trimmed.
    const shape = prepared({ mask: mask(40, 30, (x, y) => x >= 25 && y >= 15) })
    expect(shape.squareSide).toBe(1)
    expect([shape.squareX, shape.squareY]).toEqual([0.5, 0.5])
    expect(shape.contains(0.5, 0.5)).toBe(true)
  })

  it("keeps a mask's own proportions, centred in the canvas", () => {
    // Twice as wide as high: centred vertically, the square as high as the shape.
    const shape = prepared({ mask: mask(20, 10, () => true) })
    expect(shape.squareSide).toBe(0.5)
    expect(shape.squareY).toBe(0.5)
    expect(shape.contains(0.5, 0.2)).toBe(false)
    expect(shape.contains(0.5, 0.3)).toBe(true)
  })

  it('takes the square nearest the middle among equal ones', () => {
    const shape = prepared({ mask: mask(30, 10, () => true) })
    expect(shape.squareX).toBeCloseTo(0.5, 2)
  })

  it('fills enclosed holes, so an outline works like its silhouette', () => {
    const ring = mask(40, 40, (x, y) => {
      const d = Math.hypot(x - 19.5, y - 19.5)
      return d <= 20 && d >= 18
    })
    const disc = mask(40, 40, (x, y) => Math.hypot(x - 19.5, y - 19.5) <= 20)
    expect(prepared({ mask: ring }).squareSide).toBe(prepared({ mask: disc }).squareSide)
  })

  it('leaves an open gap open', () => {
    // A 'U': its gap reaches the edge, so it stays outside.
    const u = mask(30, 30, (x, y) => x < 10 || x >= 20 || y >= 20)
    expect(prepared({ mask: u }).contains(0.5, 0.2)).toBe(false)
  })

  it('reads missing cells of short rows as outside', () => {
    const shape = prepared({ mask: ['1111', '11', '1111', '1111'] })
    expect(shape.contains(0.9, 0.3)).toBe(false)
    expect(shape.squareSide).toBe(0.5)
  })

  it('falls back to a square for a mask with nothing in it', () => {
    expect(prepareShape({ mask: [] })).toBeNull()
    expect(prepareShape({ mask: ['000', '000'] })).toBeNull()
  })

  it('falls back to a square for a shape with too little room for the code', () => {
    expect(prepareShape({ mask: mask(31, 10, () => true) })).toBeNull()
    expect(prepareShape({ mask: mask(30, 10, () => true) })).not.toBeNull()
  })
})

function layout(shape: QRShape, count: number): ShapeLayout {
  const result = layoutShape(shape, count)
  if (!result) throw new Error('no layout')
  return result
}

const CUSTOM: Record<string, QRShape> = {
  'off-centre with an empty border': { mask: mask(60, 50, (x, y) => x > 30 && y > 25) },
  'wide ellipse': {
    mask: mask(80, 50, (x, y) => ((x - 39.5) / 40) ** 2 + ((y - 24.5) / 25) ** 2 <= 1)
  },
  'two blobs': {
    mask: mask(70, 40, (x, y) => Math.hypot(x - 20, y - 20) < 19 || Math.hypot(x - 55, y - 20) < 10)
  },
  // A 'C': concave, its opening on the right.
  concave: {
    mask: mask(
      60,
      60,
      (x, y) => Math.hypot(x - 29.5, y - 29.5) < 30 && !(x > 40 && Math.abs(y - 29.5) < 8)
    )
  }
}
const SHAPES: [string, QRShape][] = [
  ['circle', 'circle'],
  ['heart', 'heart'],
  ['triangle', 'triangle'],
  ...Object.entries(CUSTOM)
]

describe('layoutShape', () => {
  for (const [name, shape] of SHAPES) {
    it(`puts every code of every size inside the ${name}, centred on its largest square`, () => {
      const prepared = prepareShape(shape) as PreparedShape
      for (let version = 1; version <= 40; version++) {
        const count = 17 + 4 * version
        const { gridSize, codeRow, codeCol, inShape } = layout(shape, count)
        const label = `${name}, version ${version}`
        expect((gridSize - count) % 2, label).toBe(0)
        expect(shapeGridSize(shape, count), label).toBe(gridSize)
        // The code's corners lie inside the shape (just inside them, to stay off the edge).
        const e = 1e-9
        for (const [r, c] of [
          [codeRow + e, codeCol + e],
          [codeRow + e, codeCol + count - e],
          [codeRow + count - e, codeCol + e],
          [codeRow + count - e, codeCol + count - e]
        ]) {
          expect(prepared.contains(c / gridSize, r / gridSize), label).toBe(true)
        }
        // So do its cells, going by the grid.
        for (const r of [codeRow, codeRow + count - 1]) {
          for (let c = codeCol; c < codeCol + count; c++) {
            expect(inShape[r * gridSize + c], label).toBe(1)
          }
        }
        // Within half a module of the square's centre, both ways.
        expect(Math.abs(codeCol + count / 2 - prepared.squareX * gridSize), label).toBeLessThan(
          0.5 + e
        )
        expect(Math.abs(codeRow + count / 2 - prepared.squareY * gridSize), label).toBeLessThan(
          0.5 + e
        )
      }
    })
  }

  it("gives a code drawn as a plain square its own size as the grid's", () => {
    expect(shapeGridSize('square', 21)).toBe(21)
    expect(shapeGridSize(undefined, 21)).toBe(21)
    expect(shapeGridSize({ mask: mask(31, 10, () => true) }, 21)).toBe(21)
  })

  it('centres the code in a circle exactly', () => {
    for (const count of [21, 25, 57, 177]) {
      const { gridSize, codeRow, codeCol } = layout('circle', count)
      expect([codeRow, codeCol]).toEqual([(gridSize - count) / 2, (gridSize - count) / 2])
    }
  })

  it('marks the cells of the shape: a circle fills about π/4 of its grid', () => {
    const { gridSize, inShape } = layout('circle', 57)
    const share = inShape.reduce((sum, cell) => sum + cell, 0) / (gridSize * gridSize)
    expect(share).toBeCloseTo(Math.PI / 4, 1)
    expect(inShape[0]).toBe(0)
  })
})

function setup(shape: QRShape, data = 'https://github.com/lyqht/mini-qr') {
  const { matrix, count } = buildMatrix(data, 'Q')
  const layout = layoutShape(shape, count) as ShapeLayout
  return { matrix, count, layout, fill: buildShapeFill(layout, matrix, count) }
}

describe('buildShapeFill', () => {
  it('fills the same cells every time', () => {
    const a = setup('heart')
    expect(buildShapeFill(a.layout, a.matrix, a.count)).toEqual(a.fill)
  })

  for (const shape of ['circle', 'heart', 'triangle'] as const) {
    it(`keeps the decoys in the ${shape}, off the code and clear of its finders`, () => {
      const { count, layout, fill } = setup(shape)
      const { gridSize, codeRow, codeCol, inShape } = layout
      const finders = [
        [codeRow, codeCol],
        [codeRow, codeCol + count - 7],
        [codeRow + count - 7, codeCol]
      ]
      for (let r = 0; r < gridSize; r++) {
        for (let c = 0; c < gridSize; c++) {
          if (!fill[r][c]) continue
          const at = `${shape} (${r}, ${c})`
          expect(inShape[r * gridSize + c], at).toBe(1)
          const inCode = r >= codeRow && r < codeRow + count && c >= codeCol && c < codeCol + count
          expect(inCode, at).toBe(false)
          for (const [fr, fc] of finders) {
            const nearFinder = r >= fr - 1 && r <= fr + 7 && c >= fc - 1 && c <= fc + 7
            expect(nearFinder, at).toBe(false)
          }
        }
      }
    })
  }

  it("runs right up to the code's edge away from the finders", () => {
    const { count, layout, fill } = setup('circle')
    const { codeRow, codeCol } = layout
    // The column just right of the code, below the top-right finder's border.
    let touching = 0
    for (let r = codeRow + 8; r < codeRow + count; r++) if (fill[r][codeCol + count]) touching++
    expect(touching).toBeGreaterThan(0)
  })

  it("is about as dense as the code's own dark modules", () => {
    const { matrix, count, layout, fill } = setup('triangle', 'x'.repeat(300))
    const codeDensity = matrix.flat().filter(Boolean).length / (count * count)
    let candidates = 0
    let filled = 0
    const { gridSize, codeRow, codeCol, inShape } = layout
    for (let r = 0; r < gridSize; r++) {
      for (let c = 0; c < gridSize; c++) {
        const inCode = r >= codeRow && r < codeRow + count && c >= codeCol && c < codeCol + count
        if (!inShape[r * gridSize + c] || inCode) continue
        candidates++
        if (fill[r][c]) filled++
      }
    }
    expect(filled / candidates).toBeCloseTo(codeDensity, 1)
  })
})

describe('shapeOutlinePath', () => {
  /** The points of each loop of a path, as [x, y] pairs. */
  function loopsOf(d: string): number[][][] {
    return d
      .split('Z')
      .filter(Boolean)
      .map((loop) => [...loop.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map(([, x, y]) => [+x, +y]))
  }

  it('is empty for a code drawn as a plain square', () => {
    expect(shapeOutlinePath(undefined, 0, 0, 100)).toBe('')
    expect(shapeOutlinePath('square', 0, 0, 100)).toBe('')
    expect(shapeOutlinePath({ mask: ['0'] }, 0, 0, 100)).toBe('')
  })

  it("follows a rectangle's edges exactly, fitted into the square", () => {
    const [loop] = loopsOf(shapeOutlinePath({ mask: ['1111', '1111'] }, 10, 20, 40))
    expect(loop.map(String).sort()).toEqual(['10,30', '10,50', '50,30', '50,50'])
  })

  it('smooths the pixel steps of a circle into its curve', () => {
    const loops = loopsOf(shapeOutlinePath('circle', 0, 0, 512))
    expect(loops).toHaveLength(1)
    // Far fewer points than the ~2000 pixel corners around it, all on the circle.
    expect(loops[0].length).toBeLessThan(300)
    for (const [x, y] of loops[0]) {
      expect(Math.abs(Math.hypot(x - 256, y - 256) - 256)).toBeLessThan(2)
    }
  })

  it('draws one loop for each separate part, and none for holes', () => {
    const twoSquares = mask(7, 3, (x) => x !== 3)
    expect(loopsOf(shapeOutlinePath({ mask: twoSquares }, 0, 0, 7))).toHaveLength(2)
    const ring = mask(9, 9, (x, y) => x === 0 || y === 0 || x === 8 || y === 8)
    expect(loopsOf(shapeOutlinePath({ mask: ring }, 0, 0, 9))).toHaveLength(1)
  })
})

describe('canvasModules', () => {
  it('is the code and its margin for a plain square', () => {
    expect(canvasModules(undefined, 25, 2)).toBe(29)
    expect(canvasModules('square', 25, 0)).toBe(25)
  })

  it("adds half a module of edge on each side of a shape's grid, inside the margin", () => {
    const grid = shapeGridSize('heart', 25)
    expect(canvasModules('heart', 25, 0)).toBe(grid + 1)
    expect(canvasModules('heart', 25, 2)).toBe(grid + 5)
  })
})
