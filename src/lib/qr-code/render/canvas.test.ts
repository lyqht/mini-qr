import { describe, expect, it } from 'vitest'
import { rasterizeSvg } from './canvas'

const SIMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50" width="50" height="50">
  <rect x="0" y="0" width="50" height="50" fill="#ffffff"/>
  <rect x="10" y="10" width="30" height="30" fill="#000000"/>
</svg>`

function makeSolidPngDataUri(color: string, size = 8): string {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  const ctx = c.getContext('2d')!
  ctx.fillStyle = color
  ctx.fillRect(0, 0, size, size)
  return c.toDataURL('image/png')
}

const SVG_WITH_BROKEN_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 50 50" width="50" height="50">
  <rect x="0" y="0" width="50" height="50" fill="#ffffff"/>
  <image href="https://invalid.example.invalid/does-not-exist.png" x="20" y="20" width="10" height="10"/>
</svg>`

describe('rasterizeSvg', () => {
  it('returns a PNG blob with image/png mime', async () => {
    const blob = await rasterizeSvg({
      svgString: SIMPLE_SVG,
      width: 100,
      height: 100,
      mimeType: 'image/png'
    })
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBeGreaterThan(0)
  })

  it('rounds a fractional size to whole pixels rather than dropping the fraction', async () => {
    const blob = await rasterizeSvg({
      svgString: SIMPLE_SVG,
      width: 230.6,
      height: 115.4,
      mimeType: 'image/png'
    })
    const bitmap = await createImageBitmap(blob)
    expect([bitmap.width, bitmap.height]).toEqual([231, 115])
  })

  it('returns a JPEG blob with image/jpeg mime and white background applied', async () => {
    const blob = await rasterizeSvg({
      svgString: SIMPLE_SVG,
      width: 100,
      height: 100,
      mimeType: 'image/jpeg',
      quality: 0.9,
      background: '#ffffff'
    })
    expect(blob.type).toBe('image/jpeg')
    expect(blob.size).toBeGreaterThan(0)
  })

  it('rasterises the centre logo onto the canvas when the SVG references one', async () => {
    const width = 100
    const height = 100
    const red = makeSolidPngDataUri('#ff0000')
    const svgWithLogo = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 50 50" width="50" height="50">
      <rect x="0" y="0" width="50" height="50" fill="#ffffff"/>
      <image href="${red}" xlink:href="${red}" x="20" y="20" width="10" height="10"/>
    </svg>`
    const blob = await rasterizeSvg({
      svgString: svgWithLogo,
      width,
      height,
      mimeType: 'image/png'
    })
    expect(blob.type).toBe('image/png')

    // Decode the rasterised PNG and verify the centre is red — i.e. the
    // <image> was drawn onto the canvas after the SVG, not lost.
    const bitmap = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    // Logo is at viewBox (20,20) size 10x10 in a 50x50 viewBox scaled to
    // 100x100, so it covers canvas pixels (40,40)..(60,60). Sample the centre.
    const { data } = ctx.getImageData(50, 50, 1, 1)
    const [r, g, b] = data
    expect(r).toBeGreaterThan(200)
    expect(g).toBeLessThan(40)
    expect(b).toBeLessThan(40)
  })

  it('accounts for parent <g transform="translate(...)"> when placing the logo', async () => {
    // Simulates the framed layout: QR fragment (with <image>) wrapped in a
    // translate group, then the whole thing inside a larger outer SVG.
    const red = makeSolidPngDataUri('#ff0000')
    const framedSvg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 60 80" width="60" height="80">
      <rect x="0" y="0" width="60" height="80" fill="#ffffff"/>
      <g transform="translate(5, 5)">
        <rect x="0" y="0" width="50" height="50" fill="#dddddd"/>
        <image href="${red}" xlink:href="${red}" x="20" y="20" width="10" height="10"/>
      </g>
    </svg>`
    const width = 120
    const height = 160
    const blob = await rasterizeSvg({
      svgString: framedSvg,
      width,
      height,
      mimeType: 'image/png'
    })
    const bitmap = await createImageBitmap(blob)
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    // Logo is at viewBox (25, 25) size 10x10 (after translate(5,5) + x=20,y=20).
    // ViewBox 60x80 → canvas 120x160, so scale 2x. Logo centre at viewBox (30, 30) → canvas (60, 60).
    const { data } = ctx.getImageData(60, 60, 1, 1)
    const [r, g, b] = data
    expect(r).toBeGreaterThan(200)
    expect(g).toBeLessThan(40)
    expect(b).toBeLessThan(40)
  })

  it('still draws an external centre logo when a data: frame background <image> precedes it', async () => {
    // Frame background images are inlined data: URIs and render fine inside
    // the sandboxed SVG; the centre logo may still be an external URL that the
    // sandbox refuses to fetch. The overlay extraction must skip past the
    // data: image and lift the external one. A blob: URL stands in for an
    // external URL here — like http(s), it is blocked inside an SVG loaded
    // via <img> but loads fine as a direct Image.
    const redBg = makeSolidPngDataUri('#ff0000')
    const greenLogoBlob = await (await fetch(makeSolidPngDataUri('#00ff00'))).blob()
    const greenLogoUrl = URL.createObjectURL(greenLogoBlob)
    try {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 50 50" width="50" height="50">
        <rect x="0" y="0" width="50" height="50" fill="#ffffff"/>
        <image href="${redBg}" x="0" y="0" width="50" height="50"/>
        <image href="${greenLogoUrl}" x="20" y="20" width="10" height="10"/>
      </svg>`
      const blob = await rasterizeSvg({
        svgString: svg,
        width: 100,
        height: 100,
        mimeType: 'image/png'
      })
      const bitmap = await createImageBitmap(blob)
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      // Logo covers canvas (40,40)..(60,60); centre must be the logo's green,
      // not the background image's red.
      const { data } = ctx.getImageData(50, 50, 1, 1)
      const [r, g, b] = data
      expect(g).toBeGreaterThan(200)
      expect(r).toBeLessThan(40)
      expect(b).toBeLessThan(40)
    } finally {
      URL.revokeObjectURL(greenLogoUrl)
    }
  })

  it('still produces a blob when the centre logo URL fails to load', async () => {
    const blob = await rasterizeSvg({
      svgString: SVG_WITH_BROKEN_LOGO,
      width: 100,
      height: 100,
      mimeType: 'image/png'
    })
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBeGreaterThan(0)
  })

  describe('frame caption', () => {
    async function pixelsOf(blob: Blob) {
      const bitmap = await createImageBitmap(blob)
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      return ctx.getImageData(0, 0, canvas.width, canvas.height)
    }
    type Pixels = Awaited<ReturnType<typeof pixelsOf>>
    const darkPixels = (image: Pixels, x0: number, y0: number, x1: number, y1: number) => {
      let count = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) if (image.data[(y * image.width + x) * 4] < 128) count++
      }
      return count
    }
    // The way frame.ts writes its caption, class included.
    const CAPTION = 'class="qr-frame-caption" text-anchor="middle"'
    const FONT = 'font-family="&quot;Arial&quot;, sans-serif" fill="#000000"'
    const captioned = (lines: string, attrs = `${CAPTION} ${FONT}`) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" width="100" height="50">` +
      `<rect x="0" y="0" width="100" height="50" fill="#ffffff"/>` +
      `<text x="50" y="20" font-size="16" ${attrs}>${lines}</text></svg>`

    it('draws the caption lines where the SVG puts them, scaled to the output', async () => {
      const blob = await rasterizeSvg({
        svgString: captioned('<tspan x="50" y="20">HHHH</tspan><tspan x="50" y="40">HHHH</tspan>'),
        width: 200,
        height: 100,
        mimeType: 'image/png'
      })
      const image = await pixelsOf(blob)
      // Baselines at y = 20 and 40 in the SVG, so 40 and 80 here: ink sits just
      // above each of them, around the horizontal centre, and nowhere else.
      expect(darkPixels(image, 60, 16, 140, 40)).toBeGreaterThan(100)
      expect(darkPixels(image, 60, 56, 140, 80)).toBeGreaterThan(100)
      expect(darkPixels(image, 0, 0, 200, 12)).toBe(0)
      expect(darkPixels(image, 0, 44, 200, 54)).toBe(0)
      expect(darkPixels(image, 0, 0, 30, 100)).toBe(0)
    })

    it('unescapes the caption text', async () => {
      const plain = await rasterizeSvg({
        svgString: captioned('<tspan x="50" y="20">&amp;</tspan>'),
        width: 200,
        height: 100,
        mimeType: 'image/png'
      })
      // "&amp;" is one glyph wide, not five.
      const image = await pixelsOf(plain)
      expect(darkPixels(image, 80, 0, 120, 100)).toBeGreaterThan(20)
      expect(darkPixels(image, 0, 0, 70, 100)).toBe(0)
    })

    it('leaves text that is not marked as the frame caption in the SVG', async () => {
      // Centred text in lines placed by dy, as another SVG might have it. Taken
      // for the caption, both lines would be drawn at x = 0, y = 0.
      const blob = await rasterizeSvg({
        svgString: captioned(
          '<tspan x="50" dy="0">HHHH</tspan><tspan x="50" dy="20">HHHH</tspan>',
          `text-anchor="middle" ${FONT}`
        ),
        width: 200,
        height: 100,
        mimeType: 'image/png'
      })
      // Drawn by the SVG itself: on the baselines at y = 20 and 40 (40 and 80
      // here), around the horizontal centre.
      const image = await pixelsOf(blob)
      expect(darkPixels(image, 60, 16, 140, 40)).toBeGreaterThan(100)
      expect(darkPixels(image, 60, 56, 140, 80)).toBeGreaterThan(100)
      expect(darkPixels(image, 0, 0, 50, 100)).toBe(0)
      expect(darkPixels(image, 0, 0, 200, 12)).toBe(0)
    })

    it('draws a caption with an empty font-family or fill in the defaults', async () => {
      const blob = await rasterizeSvg({
        svgString: captioned(
          '<tspan x="50" y="20">HHHH</tspan>',
          `${CAPTION} font-family="" fill=""`
        ),
        width: 200,
        height: 100,
        mimeType: 'image/png'
      })
      // Black, and at its own size: 16px (32 here) makes "HHHH" some 90 wide.
      // At a canvas's default 10px it would stay within 30 of the centre.
      const image = await pixelsOf(blob)
      expect(darkPixels(image, 60, 16, 140, 40)).toBeGreaterThan(100)
      expect(darkPixels(image, 58, 0, 68, 100)).toBeGreaterThan(0)
      expect(darkPixels(image, 132, 0, 142, 100)).toBeGreaterThan(0)
    })

    it('draws an RTL caption with right-to-left base direction', async () => {
      // Under LTR, "HH" sits on the left and trailing "!" on the right.
      // Under RTL, UAX #9 puts the trailing neutral run ("      !") on the
      // left and "HH" on the right — using ASCII glyphs so the test does not
      // depend on an installed Arabic/Hebrew font.
      const line = '<tspan x="50" y="20">HH      !</tspan>'
      const ltr = await pixelsOf(
        await rasterizeSvg({
          svgString: captioned(line),
          width: 200,
          height: 100,
          mimeType: 'image/png'
        })
      )
      const rtl = await pixelsOf(
        await rasterizeSvg({
          svgString: captioned(line, `${CAPTION} ${FONT} direction="rtl"`),
          width: 200,
          height: 100,
          mimeType: 'image/png'
        })
      )
      expect(darkPixels(ltr, 0, 0, 100, 50)).toBeGreaterThan(darkPixels(ltr, 100, 0, 200, 50) * 2)
      expect(darkPixels(rtl, 100, 0, 200, 50)).toBeGreaterThan(darkPixels(rtl, 0, 0, 100, 50) * 2)
    })
  })
})
