import { describe, expect, it } from 'vitest'
import { buildSvgExportString, previewFrameWidth, type SvgExportInput } from './svg-export'

function viewBoxOf(svg: string): { width: number; height: number } {
  const m = /viewBox="0 0 ([0-9.]+) ([0-9.]+)"/.exec(svg)
  if (!m) throw new Error('SVG has no viewBox')
  return { width: Number(m[1]), height: Number(m[2]) }
}

function numberAttr(source: string, name: string): number {
  const match = new RegExp(`\\b${name}="([0-9.]+)"`).exec(source)
  if (!match) throw new Error(`Missing ${name} attribute`)
  return Number(match[1])
}

function frameText(svg: string): string {
  const match = /<text\b[^>]*>/.exec(svg)
  if (!match) throw new Error('SVG has no frame text')
  return match[0]
}

function clipRectForSize(svg: string, size: number): string {
  const clipPaths = svg.match(/<clipPath\b[^>]*>.*?<\/clipPath>/g) ?? []
  const match = clipPaths.find(
    (clipPath) => clipPath.includes(`width="${size}"`) && clipPath.includes(`height="${size}"`)
  )
  if (!match) throw new Error(`SVG has no ${size}x${size} clip rect`)
  return match
}

describe('buildSvgExportString frame plumbing', () => {
  const base = {
    options: { data: 'https://example.com', width: 200, height: 200 },
    size: { width: 200, height: 200 }
  }

  it('defaults the side caption column to the QR size', () => {
    const svg = buildSvgExportString({
      ...base,
      frame: { text: 'Scan me', position: 'right', style: { padding: '12px' } }
    })
    // outerW = size + column(200) + gap(16) + 2 × padding + 2 × borderWidth(default 2)
    expect(viewBoxOf(svg).width).toBe(444)
  })

  it('passes captionWidth through to the frame renderer', () => {
    const svg = buildSvgExportString({
      ...base,
      frame: {
        text: 'Scan me',
        position: 'right',
        style: { padding: '12px' },
        captionWidth: 300
      }
    })
    // outerW = size + column(300) + gap(16) + 2 × padding + 2 × borderWidth(default 2)
    expect(viewBoxOf(svg).width).toBe(544)
  })

  it('passes the frame backgroundImage through to the frame renderer', () => {
    const href = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
    const svg = buildSvgExportString({
      ...base,
      frame: {
        text: 'Scan me',
        position: 'bottom',
        style: { padding: '12px', backgroundImage: href }
      }
    })
    expect(svg).toContain(`<image href="${href}"`)
  })

  it('emits no frame background <image> when the style has none', () => {
    const svg = buildSvgExportString({
      ...base,
      frame: { text: 'Scan me', position: 'bottom', style: { padding: '12px' } }
    })
    expect(svg).not.toContain('<image')
  })
})

describe('export scaling (#333)', () => {
  const framed = (size: number): SvgExportInput => ({
    options: {
      data: 'https://example.com',
      width: size,
      height: size,
      image: 'https://example.com/logo.png',
      imageOptions: { margin: 10 }
    },
    size: { width: size, height: size },
    qrBorderRadius: '15px',
    frame: {
      text: 'Scan me',
      position: 'right',
      style: { borderWidth: '1px', borderRadius: '8px', padding: '16px', fontSize: '32px' },
      captionWidth: 200
    }
  })
  const unframed = (size: number): SvgExportInput => ({
    options: { data: 'https://example.com', width: size, height: size },
    size: { width: size, height: size },
    borderRadius: '15px'
  })
  /** The root element's display size, and everything else in the SVG. */
  function parts(svg: string) {
    const root = /^<svg\b[^>]*>/.exec(svg)
    if (!root) throw new Error('SVG has no root element')
    return {
      width: numberAttr(root[0], 'width'),
      height: numberAttr(root[0], 'height'),
      layout: svg.replace(/^(<svg\b[^>]*?) width="[0-9.]+" height="[0-9.]+"/, '$1')
    }
  }

  for (const [name, input] of Object.entries({ framed, unframed })) {
    it(`draws a ${name} export the same at every size, only larger`, () => {
      const small = parts(buildSvgExportString(input(200)))
      const large = parts(buildSvgExportString(input(1000)))

      // Same drawing (frame, caption, logo margin and radii included), shown
      // five times the size.
      expect(large.layout).toBe(small.layout)
      expect(large.width).toBe(small.width * 5)
      expect(large.height).toBe(small.height * 5)
    })
  }

  it('gives the QR the requested size', () => {
    // 230 and 460 are sizes a naive `size / 200 * 200` gets slightly wrong.
    for (const size of [100, 230, 460, 1000]) {
      expect(parts(buildSvgExportString(unframed(size))).width).toBe(size)
    }
  })

  it('uses the frame font size (#337)', () => {
    expect(numberAttr(frameText(buildSvgExportString(framed(1000))), 'font-size')).toBe(32)
  })

  it('rounds the QR corners inside a frame', () => {
    const svg = buildSvgExportString(framed(100))

    expect(numberAttr(clipRectForSize(svg, 200), 'rx')).toBe(15)
    expect(svg).toMatch(/<g transform="translate\([^)]*\)" clip-path="url\(#qr-corner-clip\)">/)
  })

  it('rounds the corners of an unframed export', () => {
    expect(numberAttr(clipRectForSize(buildSvgExportString(unframed(1000)), 200), 'rx')).toBe(15)
  })
})

describe('quiet-zone default (#308)', () => {
  it('omitting margin defaults to the ISO/IEC 18004 minimum of 4 modules', () => {
    const omitted = buildSvgExportString({ options: { data: 'https://example.com' } })
    const explicitFour = buildSvgExportString({
      options: { data: 'https://example.com', margin: 4 }
    })
    expect(omitted).toBe(explicitFour)
  })

  it('an explicit margin of 0 is honoured verbatim, not floored to 4', () => {
    const omitted = buildSvgExportString({ options: { data: 'https://example.com' } })
    const explicitZero = buildSvgExportString({
      options: { data: 'https://example.com', margin: 0 }
    })
    expect(explicitZero).not.toBe(omitted)
  })
})

describe('exporting a shaped code', () => {
  const shaped = {
    options: { data: 'https://example.com', width: 200, height: 200, shape: 'triangle' },
    size: { width: 200, height: 200 },
    outerBackground: '#123456',
    borderRadius: '24px',
    qrBorderRadius: '24px'
  } as SvgExportInput

  it('fills only the shape, leaving the rest transparent, with no rounded corners', () => {
    const svg = buildSvgExportString(shaped)
    expect(svg).not.toMatch(/<rect[^>]*fill="#123456"/)
    expect(svg).toMatch(/<path class="qr-bg" fill="#123456"/)
    expect(svg).not.toContain('<clipPath')
  })

  it("doesn't round a shaped code's corners in a frame either", () => {
    const svg = buildSvgExportString({
      ...shaped,
      frame: { text: 'Scan me', position: 'bottom', style: {} }
    })
    expect(svg).toMatch(/<path class="qr-bg" fill="#123456"/)
    expect(svg).not.toContain('qr-corner-clip')
  })

  it('still fills and rounds a square code as before', () => {
    const svg = buildSvgExportString({
      ...shaped,
      options: { ...shaped.options, shape: undefined }
    } as SvgExportInput)
    expect(svg).toMatch(/<rect[^>]*fill="#123456"/)
    expect(svg).toContain('<clipPath')
  })
})

describe('buildSvgExportString — frameWidth', () => {
  const style = { padding: '16px', borderWidth: '1px' }

  it.each([
    ['top', 234],
    ['bottom', 234],
    ['left', 350],
    ['right', 350]
  ] as const)('sizes the whole image for a %s caption', (position, previewWidth) => {
    const frame = { text: 'Scan me', position, style, captionWidth: 100 }
    expect(previewFrameWidth(frame)).toBe(previewWidth)
    const svg = buildSvgExportString({
      options: { data: 'https://example.com' },
      frame,
      size: { width: 300, height: 300 },
      frameWidth: 777
    } as SvgExportInput)
    const { width, height } = viewBoxOf(svg)
    expect(width).toBe(previewWidth)
    expect(numberAttr(svg, 'width')).toBe(777)
    expect(numberAttr(svg, 'height')).toBeCloseTo((height * 777) / width)
  })
})
