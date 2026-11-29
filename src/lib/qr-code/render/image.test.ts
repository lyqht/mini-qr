import { describe, expect, it } from 'vitest'
import { computeImagePlacement, resolveEffectiveErrorCorrectionLevel } from './image'
import { buildMatrix } from '../matrix'

describe('resolveEffectiveErrorCorrectionLevel', () => {
  it('leaves the level untouched when no image is set', () => {
    expect(resolveEffectiveErrorCorrectionLevel(false, 'L')).toBe('L')
    expect(resolveEffectiveErrorCorrectionLevel(false, 'M')).toBe('M')
  })

  it('boosts L and M up to Q when an image is set (#309: L/M have too little redundancy for a logo)', () => {
    expect(resolveEffectiveErrorCorrectionLevel(true, 'L')).toBe('Q')
    expect(resolveEffectiveErrorCorrectionLevel(true, 'M')).toBe('Q')
  })

  it('leaves Q and H untouched when an image is set — they already meet the floor', () => {
    expect(resolveEffectiveErrorCorrectionLevel(true, 'Q')).toBe('Q')
    expect(resolveEffectiveErrorCorrectionLevel(true, 'H')).toBe('H')
  })
})

describe('computeImagePlacement safety cap (#309)', () => {
  // Regression guard for a real generated-and-scanned failure: a short URL at
  // level Q with sizeRatio 0.7 hid enough of the matrix that a real QR
  // decoder (jsQR) could no longer read the exported PNG, even though the
  // pre-fix formula allowed sizeRatio up to 1.0.
  it('never hides more than 30% of the matrix width, regardless of sizeRatio', () => {
    const { count } = buildMatrix('https://a.co', 'Q')
    for (const sizeRatio of [0.4, 0.6, 0.8, 1.0]) {
      const placement = computeImagePlacement({
        image: { href: 'logo.png', sizeRatio },
        count,
        moduleSize: 1,
        offset: 0,
        totalSize: count,
        errorCorrectionLevel: 'Q'
      })
      const hiddenAxisDots = placement.size // moduleSize is 1, so size === axis dot count
      expect(hiddenAxisDots / count).toBeLessThanOrEqual(0.3)
    }
  })

  it('does not shrink the previous default (sizeRatio 0.4) footprint for typical data', () => {
    const { count } = buildMatrix('https://mercyhill.managedmissions.com/MyTrip/shanereichart', 'Q')
    const placement = computeImagePlacement({
      image: { href: 'logo.png', sizeRatio: 0.4 },
      count,
      moduleSize: 1,
      offset: 0,
      totalSize: count,
      errorCorrectionLevel: 'Q'
    })
    // Pre-fix this was 11/37 (~29.7%) — comfortably under the new 30% cap,
    // so the default experience is unaffected by the safety clamp.
    expect(placement.size).toBe(11)
  })
})

describe('computeImagePlacement aspect ratio (#329)', () => {
  const { count } = buildMatrix('https://mercyhill.managedmissions.com/MyTrip/shanereichart', 'Q')
  const place = (aspectRatio?: number) =>
    computeImagePlacement({
      image: { href: 'logo.png', sizeRatio: 0.4, aspectRatio },
      count,
      moduleSize: 1,
      offset: 0,
      totalSize: count,
      errorCorrectionLevel: 'Q'
    })
  const hiddenCells = (placement: ReturnType<typeof place>) => {
    let hidden = 0
    for (let r = 0; r < count; r++)
      for (let c = 0; c < count; c++) if (placement.hidesCell(r, c)) hidden++
    return hidden
  }

  it('keeps a wide logo wide and a tall logo tall, within the square limit', () => {
    const square = place()
    const wide = place(3)
    const tall = place(1 / 3)

    expect(wide.width).toBe(square.width)
    expect(wide.height).toBeLessThan(square.height)
    expect(tall.height).toBe(square.height)
    expect(tall.width).toBeLessThan(square.width)
    expect(hiddenCells(wide)).toBe(wide.width * wide.height)
    expect(hiddenCells(wide)).toBeLessThan(hiddenCells(square))
  })

  it('treats a missing or invalid ratio as square', () => {
    const square = place()
    for (const ratio of [undefined, 0, -2, Number.NaN, Number.POSITIVE_INFINITY]) {
      const placement = place(ratio)
      expect(placement.width).toBe(square.width)
      expect(placement.height).toBe(square.height)
    }
  })
})

describe("computeImagePlacement 'wrap' and 'shape'", () => {
  const { count } = buildMatrix('https://mercyhill.managedmissions.com/MyTrip/shanereichart', 'Q')
  type Image = Parameters<typeof computeImagePlacement>[0]['image']
  const place = (image: Partial<Image> = {}) =>
    computeImagePlacement({
      image: { href: 'logo.png', sizeRatio: 1, ...image },
      count,
      moduleSize: 1,
      offset: 0,
      totalSize: count,
      errorCorrectionLevel: 'Q'
    })
  const hiddenCells = (placement: ReturnType<typeof place>) => {
    const hidden: string[] = []
    for (let r = 0; r < count; r++)
      for (let c = 0; c < count; c++) if (placement.hidesCell(r, c)) hidden.push(`${r},${c}`)
    return hidden
  }
  const centre = (count - 1) / 2
  // Masks are rows of '0'/'1' over the logo; draw them from a predicate on [0..1].
  const draw = (opaque: (x: number, y: number) => boolean, size = 24) =>
    Array.from({ length: size }, (_, y) =>
      Array.from({ length: size }, (_, x) =>
        opaque((x + 0.5) / size, (y + 0.5) / size) ? '1' : '0'
      ).join('')
    )
  const ring = draw((x, y) => {
    const d = Math.hypot(x - 0.5, y - 0.5)
    return d <= 0.5 && d >= 0.3
  })
  const corner = draw((x, y) => x < 0.25 || y > 0.75) // an "L": concave, no hole

  it('clear the bounding box until a mask is given', () => {
    const box = hiddenCells(place())
    expect(hiddenCells(place({ hideBackgroundDots: 'wrap' }))).toEqual(box)
    expect(hiddenCells(place({ hideBackgroundDots: 'shape', mask: [] }))).toEqual(box)
    // ...and a mask alone changes nothing: the box mode ignores it.
    expect(hiddenCells(place({ mask: ring }))).toEqual(box)
  })

  it('shape keeps the dots in the holes of the logo, wrap clears them', () => {
    const shape = place({ hideBackgroundDots: 'shape', mask: ring })
    const wrap = place({ hideBackgroundDots: 'wrap', mask: ring })
    expect(shape.hidesCell(centre, centre)).toBe(false)
    expect(wrap.hidesCell(centre, centre)).toBe(true)
    // Both leave the corners of the box, outside the ring, alone.
    const [topLeft] = hiddenCells(place())[0].split(',').map(Number)
    expect(shape.hidesCell(topLeft, topLeft)).toBe(false)
    expect(wrap.hidesCell(topLeft, topLeft)).toBe(false)
  })

  it('wrap fills the concave side of the logo, shape follows it', () => {
    const box = hiddenCells(place()).length
    const wrap = hiddenCells(place({ hideBackgroundDots: 'wrap', mask: corner })).length
    const shape = hiddenCells(place({ hideBackgroundDots: 'shape', mask: corner })).length
    expect(shape).toBeLessThan(wrap)
    expect(wrap).toBeLessThan(box)
  })

  it('keep the orientation of the mask', () => {
    // The "L" covers the left and bottom edges of the box, not the top right.
    const cells = hiddenCells(place()).map((cell) => cell.split(',').map(Number))
    const [top, left] = cells[0]
    const [bottom, right] = cells[cells.length - 1]
    for (const hideBackgroundDots of ['wrap', 'shape'] as const) {
      const shape = place({ hideBackgroundDots, mask: corner })
      expect(shape.hidesCell(top, left)).toBe(true)
      expect(shape.hidesCell(bottom, left)).toBe(true)
      expect(shape.hidesCell(bottom, right)).toBe(true)
      expect(shape.hidesCell(top, right)).toBe(false)
    }
  })

  it('never hide a module the bounding box keeps, at any margin', () => {
    for (const mask of [ring, corner, draw(() => true), draw(() => false)])
      for (const hideBackgroundDots of ['wrap', 'shape'] as const)
        for (const margin of [0, 0.4, 1, 3, 50]) {
          const box = new Set(hiddenCells(place({ margin })))
          const shape = hiddenCells(place({ margin, hideBackgroundDots, mask }))
          expect(shape.filter((cell) => !box.has(cell))).toEqual([])
        }
  })

  it('draw the logo exactly where the box mode does', () => {
    for (const margin of [0, 2]) {
      const { hidesCell: _, ...box } = place({ margin })
      const { hidesCell: __, ...shape } = place({ margin, hideBackgroundDots: 'shape', mask: ring })
      expect(shape).toEqual(box)
    }
  })

  it('apply the margin once: a logo that fills its box clears that box at any margin', () => {
    // The margin shrinks the logo and keeps the dots that far from it, so the
    // two cancel out and the cleared area doesn't grow.
    const full = draw(() => true)
    for (const margin of [0, 0.5, 1, 2.5]) {
      const shape = place({ margin, hideBackgroundDots: 'shape', mask: full })
      expect(hiddenCells(shape)).toEqual(hiddenCells(place({ margin })))
    }
  })

  it('keep the dots the margin away from the shape, no further', () => {
    // A bar across the middle third of the logo, full width.
    const bar = draw((_x, y) => y > 1 / 3 && y < 2 / 3)
    for (const margin of [0, 0.4, 0.8, 1.7]) {
      const shape = place({ margin, hideBackgroundDots: 'shape', mask: bar })
      const logoHeight = shape.height - 2 * margin
      const top = count / 2 - logoHeight / 6
      const bottom = count / 2 + logoHeight / 6
      for (let r = 0; r < count; r++) {
        const overlaps = r + 1 > top && r < bottom
        const gap = Math.max(top - (r + 1), r - bottom)
        expect(shape.hidesCell(r, centre), `row ${r} at margin ${margin}`).toBe(
          overlaps || gap < margin
        )
      }
    }
  })

  it('lay the mask over the logo as drawn, not over the whole box', () => {
    // The margin shrinks a wide logo inside its box and "meet" keeps it
    // centred, so the ends of the box are no longer under the logo.
    const wide = { aspectRatio: 3, margin: 1 }
    const box = place(wide)
    const shape = place({ ...wide, hideBackgroundDots: 'shape', mask: draw(() => true) })
    const firstCol = (count - box.width) / 2
    expect(box.hidesCell(centre, firstCol)).toBe(true)
    expect(shape.hidesCell(centre, firstCol)).toBe(false)
    expect(shape.hidesCell(centre, centre)).toBe(true)
  })
})
