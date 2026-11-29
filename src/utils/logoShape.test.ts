import { describe, expect, it } from 'vitest'
import { keyOutWhite, opaqueMask } from './logoShape'

/** RGBA pixels from rows of characters, one pixel each, via a colour legend. */
function pixels(rows: string[], legend: Record<string, [number, number, number, number]>) {
  return new Uint8ClampedArray([...rows.join('')].flatMap((char) => legend[char]))
}

const legend = {
  '#': [20, 20, 20, 255], // dark, opaque
  w: [250, 250, 250, 255], // white, opaque
  '.': [0, 0, 0, 0] // transparent
} satisfies Record<string, [number, number, number, number]>

describe('opaqueMask', () => {
  it('marks opaque pixels with 1 and transparent ones with 0', () => {
    expect(opaqueMask(pixels(['#.', '.#', '##'], legend), 2, 3)).toEqual(['10', '01', '11'])
  })

  it('downsamples a large image, keeping its aspect ratio and any opaque pixel', () => {
    const width = 192
    const height = 96
    const data = new Uint8ClampedArray(width * height * 4)
    data[3] = 255 // a single opaque pixel in the top-left corner
    const mask = opaqueMask(data, width, height)
    expect(mask).toHaveLength(24)
    expect(mask[0]).toHaveLength(48)
    expect(mask[0][0]).toBe('1')
    expect(mask.join('').replace(/0/g, '')).toBe('1')
  })
})

describe('keyOutWhite', () => {
  it('makes the white background of an opaque image transparent', () => {
    const data = pixels(['w#', '#w'], legend)
    expect(keyOutWhite(data)).toBe(true)
    expect(opaqueMask(data, 2, 2)).toEqual(['01', '10'])
  })

  it('leaves an image that already has transparency alone, white parts included', () => {
    const data = pixels(['w#', '#.'], legend)
    expect(keyOutWhite(data)).toBe(false)
    expect(opaqueMask(data, 2, 2)).toEqual(['11', '10'])
  })

  it('reports an opaque image without any white as unchanged', () => {
    expect(keyOutWhite(pixels(['##'], legend))).toBe(false)
  })
})
