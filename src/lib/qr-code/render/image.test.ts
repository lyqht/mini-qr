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

describe("computeImagePlacement 'shape'", () => {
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
  // The ring with a gap `gap` wide (a fraction of the logo) at the top, like a
  // "C" turned on its side, drawn finely enough that a pixel is a quarter of a
  // module.
  const ringWithGap = (gap: number) =>
    draw((x, y) => {
      const d = Math.hypot(x - 0.5, y - 0.5)
      return d <= 0.5 && d >= 0.3 && !(y < 0.5 && Math.abs(x - 0.5) < gap / 2)
    }, 48)

  // At sizeRatio 1 the logo fills an 11×11 box. Without a margin, each pixel of
  // an 11×11 mask then covers exactly one module, so these pictures ('#' =
  // opaque) read as the modules the logo covers, and as the modules hidden.
  const BOX = 11
  const boxStart = (count - BOX) / 2
  const picture = (rows: string) => rows.trim().split(/\s+/)
  const shapeOf = (rows: string[]) => {
    const placement = place({
      hideBackgroundDots: 'shape',
      mask: rows.map((row) => row.replace(/#/g, '1').replace(/\./g, '0'))
    })
    return Array.from({ length: BOX }, (_, r) =>
      Array.from({ length: BOX }, (_, c) =>
        placement.hidesCell(boxStart + r, boxStart + c) ? '#' : '.'
      ).join('')
    )
  }

  it('clears the bounding box until a mask is given', () => {
    const box = hiddenCells(place())
    expect(hiddenCells(place({ hideBackgroundDots: 'shape' }))).toEqual(box)
    expect(hiddenCells(place({ hideBackgroundDots: 'shape', mask: [] }))).toEqual(box)
    // ...and a mask alone changes nothing: the box mode ignores it.
    expect(hiddenCells(place({ mask: ring }))).toEqual(box)
  })

  it('keeps the dots in an open hole, inside a "U"', () => {
    const u = picture(`
      ...........
      .##.....##.
      .##.....##.
      .##.....##.
      .##.....##.
      .##.....##.
      .##.....##.
      .##.....##.
      ..##...##..
      ...#####...
      ...........
    `)
    expect(shapeOf(u)).toEqual(u)
  })

  it('keeps the dots in a hole that opens on any side of the box', () => {
    // Touching the box on three sides, the hole can only be reached through
    // the fourth.
    const rotate = (rows: string[]) =>
      rows.map((_, r) =>
        rows
          .map((row) => row[r])
          .reverse()
          .join('')
      )
    let openRight = picture(`
      ###########
      #..........
      #..........
      #..........
      #..........
      #..........
      #..........
      #..........
      #..........
      #..........
      ###########
    `)
    for (let turn = 0; turn < 4; turn++, openRight = rotate(openRight)) {
      expect(shapeOf(openRight), `turned ${turn * 90}°`).toEqual(openRight)
    }
    // Closed on all four sides, it is cleared.
    const frame = openRight.map((row, r) =>
      r === 0 || r === BOX - 1 ? row : `${row.slice(0, -1)}#`
    )
    expect(shapeOf(frame)).toEqual(Array(BOX).fill('#'.repeat(BOX)))
  })

  it('clears a closed hole, inside an "O"', () => {
    const o = picture(`
      ...........
      ...#####...
      ..##...##..
      .##.....##.
      .##.....##.
      .##.....##.
      .##.....##.
      .##.....##.
      ..##...##..
      ...#####...
      ...........
    `)
    expect(shapeOf(o)).toEqual(
      picture(`
        ...........
        ...#####...
        ..#######..
        .#########.
        .#########.
        .#########.
        .#########.
        .#########.
        ..#######..
        ...#####...
        ...........
      `)
    )
  })

  it('treats modules that touch only at a corner as a closed wall', () => {
    const diamond = picture(`
      .....#.....
      ....#.#....
      ...#...#...
      ..#.....#..
      .#.......#.
      #.........#
      .#.......#.
      ..#.....#..
      ...#...#...
      ....#.#....
      .....#.....
    `)
    expect(shapeOf(diamond)).toEqual(
      picture(`
        .....#.....
        ....###....
        ...#####...
        ..#######..
        .#########.
        ###########
        .#########.
        ..#######..
        ...#####...
        ....###....
        .....#.....
      `)
    )
  })

  it('clears the holes of the logo but not its corners', () => {
    // A ring: its corners keep their dots, its middle doesn't.
    const shape = place({ hideBackgroundDots: 'shape', mask: ring })
    expect(shape.hidesCell(centre, centre)).toBe(true)
    expect(shape.hidesCell(boxStart, boxStart)).toBe(false)
  })

  it('opens a hole only through a gap a module fits through', () => {
    // A gap of half a module leaves no column of free modules, so the middle
    // would be an island of dots.
    const narrow = place({ hideBackgroundDots: 'shape', mask: ringWithGap(0.5 / BOX) })
    expect(narrow.hidesCell(centre, centre)).toBe(true)
    // Three modules wide, the middle keeps its dots, and so does the way out.
    const wide = place({ hideBackgroundDots: 'shape', mask: ringWithGap(3 / BOX) })
    expect(wide.hidesCell(centre, centre)).toBe(false)
    expect(wide.hidesCell(boxStart, centre)).toBe(false)
  })

  it('keeps the orientation of the mask', () => {
    // The "L" covers the left and bottom edges of the box, not the top right.
    const cells = hiddenCells(place()).map((cell) => cell.split(',').map(Number))
    const [top, left] = cells[0]
    const [bottom, right] = cells[cells.length - 1]
    const shape = place({ hideBackgroundDots: 'shape', mask: corner })
    expect(shape.hidesCell(top, left)).toBe(true)
    expect(shape.hidesCell(bottom, left)).toBe(true)
    expect(shape.hidesCell(bottom, right)).toBe(true)
    expect(shape.hidesCell(top, right)).toBe(false)
  })

  it('never hides a module the bounding box keeps, nor leaves an island of dots, at any margin', () => {
    // The gaps in the rings are 2.2 to 3.3 modules wide: open without a
    // margin, closed by a large enough one.
    const gaps = [0.2, 0.25, 0.3].map(ringWithGap)
    const masks = [ring, ...gaps, corner, draw(() => true), draw(() => false)]
    for (const mask of masks)
      for (const margin of [0, 0.4, 0.7, 1, 1.5, 3, 50]) {
        const box = new Set(hiddenCells(place({ margin })))
        const shape = place({ margin, hideBackgroundDots: 'shape', mask })
        expect(hiddenCells(shape).filter((cell) => !box.has(cell))).toEqual([])
        // Every dot that is kept connects to a module outside the box.
        const reachable = new Set<string>()
        const pending = [[0, 0]]
        for (let next = pending.pop(); next; next = pending.pop()) {
          const [r, c] = next
          const key = `${r},${c}`
          if (r < 0 || c < 0 || r >= count || c >= count) continue
          if (reachable.has(key) || shape.hidesCell(r, c)) continue
          reachable.add(key)
          pending.push([r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1])
        }
        expect(reachable.size + hiddenCells(shape).length).toBe(count * count)
      }
  })

  it('draws the logo exactly where the box mode does', () => {
    for (const margin of [0, 2]) {
      const { hidesCell: _, ...box } = place({ margin })
      const { hidesCell: __, ...shape } = place({ margin, hideBackgroundDots: 'shape', mask: ring })
      expect(shape).toEqual(box)
    }
  })

  it('applies the margin once: a logo that fills its box clears that box at any margin', () => {
    // The margin shrinks the logo and keeps the dots that far from it, so the
    // two cancel out and the cleared area doesn't grow.
    const full = draw(() => true)
    for (const margin of [0, 0.5, 1, 2.5]) {
      const shape = place({ margin, hideBackgroundDots: 'shape', mask: full })
      expect(hiddenCells(shape)).toEqual(hiddenCells(place({ margin })))
    }
  })

  it('keeps the dots the margin away from the shape, no further', () => {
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

  it('lays the mask over the logo as drawn, not over the whole box', () => {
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
