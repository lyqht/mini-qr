import { describe, expect, it } from 'vitest'
import {
  isSvgLogo,
  keyOutWhite,
  labelImageDataUrl,
  opaqueMask,
  readImageShape,
  readLogoShape,
  shrinkShapeImage
} from './logoShape'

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

/** The RGBA pixels of an image, at its natural size. */
async function pixelsOf(src: string) {
  const img = new Image()
  img.src = src
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** A PNG data URL of a `size` × `size` opaque image: white left, dark right. */
function halvesPng(size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = '#111827'
  ctx.fillRect(size / 2, 0, size / 2, size)
  return canvas.toDataURL('image/png')
}

describe('readLogoShape', () => {
  // Opaque: white on the left half, blue on the right. With a viewBox and no
  // size of its own, the browser gives it a small natural size.
  const HALVES_SVG =
    'data:image/svg+xml,' +
    encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>" +
        "<rect width='100' height='100' fill='#ffffff'/>" +
        "<rect x='50' width='50' height='100' fill='#1d4ed8'/></svg>"
    )

  it('reads the mask of an opaque logo with its white keyed out', async () => {
    const shape = await readLogoShape(HALVES_SVG, 600)
    expect(shape?.mask).toHaveLength(48)
    expect(shape?.mask[24]).toBe('0'.repeat(24) + '1'.repeat(24))
  })

  it('draws the keyed copy of an SVG at the size asked for, with sharp edges', async () => {
    for (const size of [600, 2000]) {
      const shape = await readLogoShape(HALVES_SVG, size)
      const keyed = await pixelsOf(shape!.keyedImage!)
      expect([keyed.width, keyed.height]).toEqual([size, size])
      // Along a row, the alpha goes from clear to solid within a pixel or two.
      // A copy scaled up from the natural size would smear the edge over several.
      const row = (size / 2) * keyed.width * 4
      const alphas = Array.from({ length: keyed.width }, (_, x) => keyed.data[row + x * 4 + 3])
      expect(alphas[size / 2 - 10]).toBe(0)
      expect(alphas[size / 2 + 10]).toBe(255)
      expect(alphas.filter((alpha) => alpha > 0 && alpha < 255).length).toBeLessThanOrEqual(2)
    }
  })

  it('keeps the keyed copy of a small image that is not an SVG at its own size', async () => {
    const shape = await readLogoShape(halvesPng(64), 600)
    const keyed = await pixelsOf(shape!.keyedImage!)
    expect([keyed.width, keyed.height]).toEqual([64, 64])
  })

  it('scales the keyed copy of a large image that is not an SVG down', async () => {
    const shape = await readLogoShape(halvesPng(2048), 600)
    const keyed = await pixelsOf(shape!.keyedImage!)
    expect([keyed.width, keyed.height]).toEqual([1024, 1024])
  })

  it('tells an SVG by its address', () => {
    for (const src of [
      HALVES_SVG,
      'data:image/svg+xml;base64,PHN2Zy8+',
      'https://example.com/logo.svg',
      'https://example.com/logo.SVG?v=2#top'
    ]) {
      expect(isSvgLogo(src), src).toBe(true)
    }
    for (const src of [
      'data:image/png;base64,AAAA',
      'https://example.com/logo.png',
      'https://example.com/logo.png?from=logo.svg',
      'https://example.com/svg'
    ]) {
      expect(isSvgLogo(src), src).toBe(false)
    }
  })

  it("resolves null for an image that doesn't load", async () => {
    expect(await readLogoShape('data:image/png;base64,AAAA', 600)).toBeNull()
  })
})

describe('readImageShape', () => {
  const svg = (body: string) =>
    'data:image/svg+xml,' +
    encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 50'>${body}</svg>`)

  it('reads the opaque pixels of an image with transparency, at 256 on its longest edge', async () => {
    const shape = await readImageShape(svg("<rect width='50' height='50'/>"))
    expect(shape?.keyed).toBe(false)
    expect(shape?.mask).toHaveLength(128)
    expect(shape?.mask[0]).toBe('1'.repeat(128) + '0'.repeat(128))
  })

  it('takes the white of an image without transparency as the outside', async () => {
    const shape = await readImageShape(halvesPng(256))
    expect(shape?.keyed).toBe(true)
    expect(shape?.mask[0]).toBe('0'.repeat(128) + '1'.repeat(128))
  })

  it('reads an SVG drawn at 256, its anti-aliased edge no fatter than the shape', async () => {
    const shape = await readImageShape(svg("<circle cx='50' cy='25' r='20'/>"))
    const area = Math.PI * (0.2 * 256) ** 2
    const inside = shape!.mask.join('').replace(/0/g, '').length
    expect(Math.abs(inside - area) / area).toBeLessThan(0.02)
  })

  it("resolves null for an image that doesn't load", async () => {
    expect(await readImageShape('data:image/png;base64,AAAA')).toBeNull()
  })
})

describe('shrinkShapeImage', () => {
  it('redraws a large raster image at 256 on its longest edge', async () => {
    const { width, height } = await pixelsOf(await shrinkShapeImage(halvesPng(1024)))
    expect([width, height]).toEqual([256, 256])
  })

  it('keeps a small image, an SVG and an image that does not load as they are', async () => {
    const vector = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>"
    for (const src of [halvesPng(64), vector, 'data:image/png;base64,AAAA']) {
      expect(await shrinkShapeImage(src)).toBe(src)
    }
  })
})

describe('labelImageDataUrl', () => {
  const untyped = (bytes: string) => 'data:application/octet-stream;base64,' + window.btoa(bytes)
  const png = '\x89PNG\r\n\x1a\n\0\0\0\rIHDR'

  it('labels an upload without an image type by its first bytes', () => {
    for (const [bytes, type] of [
      [png, 'image/png'],
      ['\xff\xd8\xff\xe0\0\x10JFIF', 'image/jpeg'],
      ['GIF89a\x01\0\x01\0', 'image/gif'],
      ['RIFF\x24\0\0\0WEBPVP8 ', 'image/webp'],
      ['\0\0\0\x1cftypavif\0\0\0\0', 'image/avif']
    ]) {
      expect(labelImageDataUrl(untyped(bytes)), type).toBe(
        `data:${type};base64,${window.btoa(bytes)}`
      )
    }
    // A file the browser can't type at all, in case one says so with no type.
    expect(labelImageDataUrl('data:;base64,' + window.btoa(png))).toBe(
      'data:image/png;base64,' + window.btoa(png)
    )
  })

  it('keeps any other data URL as it is: typed, not a raster image, or not base64', () => {
    const svg = "<svg xmlns='http://www.w3.org/2000/svg'/>"
    for (const src of [
      'data:image/png;base64,' + window.btoa('GIF89a'),
      'data:text/html;base64,' + window.btoa(png),
      untyped('plain text'),
      untyped(svg),
      'data:application/octet-stream;base64,not*base64',
      'data:,' + svg
    ]) {
      expect(labelImageDataUrl(src)).toBe(src)
    }
  })
})
