import { describe, expect, it } from 'vitest'
import { renderFramed } from './frame'
import {
  DEFAULT_CONFIG,
  type FrameConfig,
  type ResolvedQRCodeConfig,
  type TextPosition
} from './types'

function baseConfig(textPosition: TextPosition): ResolvedQRCodeConfig {
  return {
    data: 'https://example.com',
    size: 200,
    margin: 0,
    errorCorrectionLevel: 'Q',
    dots: { ...DEFAULT_CONFIG.dots },
    cornerSquares: { ...DEFAULT_CONFIG.cornerSquares },
    cornerDots: { ...DEFAULT_CONFIG.cornerDots },
    background: { ...DEFAULT_CONFIG.background },
    frame: { text: 'Scan me', textPosition }
  }
}

describe('renderFramed', () => {
  it('emits no frame chrome when frame is absent', () => {
    const { svg, width, height } = renderFramed({
      ...baseConfig('bottom'),
      frame: undefined
    })
    expect(width).toBe(200)
    expect(height).toBe(200)
    expect(svg).not.toContain('<text')
  })

  it('places the caption with text content preserved (UTF-8 safe)', () => {
    const utf8 = 'Xin chào — 你好 — 👋'
    const { svg } = renderFramed({
      ...baseConfig('bottom'),
      frame: { text: utf8, textPosition: 'bottom' }
    })
    expect(svg).toContain(utf8)
  })

  it.each(['top', 'bottom', 'left', 'right'] as const)(
    'composes a translated <g> for textPosition=%s',
    (position) => {
      const { svg } = renderFramed(baseConfig(position))
      expect(svg).toMatch(/<g transform="translate\([0-9.]+, [0-9.]+\)">/)
      expect(svg).toContain('<text')
      expect(svg).toContain('Scan me')
    }
  )

  it('grows outer dimensions when a frame is present', () => {
    const { width, height } = renderFramed(baseConfig('bottom'))
    expect(width).toBeGreaterThanOrEqual(200)
    expect(height).toBeGreaterThan(200) // caption pushes height
  })

  describe('frame background image', () => {
    const BG_HREF = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='

    function framedWithBgImage() {
      return renderFramed({
        ...baseConfig('bottom'),
        frame: { text: 'Scan me', textPosition: 'bottom', backgroundImage: BG_HREF }
      })
    }

    it('emits no background <image> when backgroundImage is absent', () => {
      const { svg } = renderFramed(baseConfig('bottom'))
      expect(svg).not.toContain('<image')
    })

    it('draws the background image covering the frame inside its border', () => {
      const { svg, width, height } = framedWithBgImage()
      const imageTag = svg.match(/<image\b[^>]*\/>/)?.[0]
      expect(imageTag).toBeDefined()
      expect(imageTag).toContain(`href="${BG_HREF}"`)
      // The preview's background-size: cover sizes the image to the padding
      // box, so the default 2px border is left out on every side.
      expect(imageTag).toContain('x="2" y="2"')
      expect(imageTag).toContain(`width="${width - 4}"`)
      expect(imageTag).toContain(`height="${height - 4}"`)
      // cover (not stretch), like the preview's background-size: cover
      expect(imageTag).toContain('preserveAspectRatio="xMidYMid slice"')
    })

    it('clips the background image to the rounded border rect', () => {
      const { svg } = framedWithBgImage()
      expect(svg).toMatch(/<clipPath id="([^"]+)">.*rx="8".*<\/clipPath>/)
      const clipId = svg.match(/<clipPath id="([^"]+)">/)?.[1]
      expect(svg).toContain(`clip-path="url(#${clipId})"`)
    })

    it('layers the background image above the fill rect and below the QR group', () => {
      const { svg } = framedWithBgImage()
      const rectIdx = svg.indexOf('<rect')
      const imageIdx = svg.indexOf('<image')
      const qrGroupIdx = svg.indexOf('<g transform=')
      expect(rectIdx).toBeGreaterThanOrEqual(0)
      expect(imageIdx).toBeGreaterThan(rectIdx)
      expect(qrGroupIdx).toBeGreaterThan(imageIdx)
    })

    it('escapes the href attribute', () => {
      const { svg } = renderFramed({
        ...baseConfig('bottom'),
        frame: {
          text: 'Scan me',
          textPosition: 'bottom',
          backgroundImage: 'https://example.com/bg.png?a=1&b="2"'
        }
      })
      expect(svg).toContain('a=1&amp;b=&quot;2&quot;')
    })
  })

  it('escapes special characters in caption text', () => {
    const { svg } = renderFramed({
      ...baseConfig('bottom'),
      frame: { text: '<not-a-tag>', textPosition: 'bottom' }
    })
    expect(svg).not.toContain('<not-a-tag>')
    expect(svg).toContain('&lt;not-a-tag&gt;')
  })

  it.each(['top', 'bottom', 'left', 'right'] as const)(
    'reserves border width on every side for textPosition=%s',
    (position) => {
      const { svg, width, height } = renderFramed({
        ...baseConfig(position),
        frame: {
          text: 'SCAN ME',
          textPosition: position,
          borderWidth: 20,
          padding: 0
        }
      })
      // QR translate offset must be at least borderWidth on the QR-side axes.
      const m = /<g transform="translate\(([0-9.]+), ([0-9.]+)\)">/.exec(svg)
      expect(m).not.toBeNull()
      const tx = Number(m![1])
      const ty = Number(m![2])
      if (position === 'top') {
        // QR is below caption; top inset is caption + bw, left inset is bw
        expect(tx).toBeGreaterThanOrEqual(20)
      } else if (position === 'bottom') {
        expect(tx).toBeGreaterThanOrEqual(20)
        expect(ty).toBeGreaterThanOrEqual(20)
      } else if (position === 'left') {
        expect(ty).toBeGreaterThanOrEqual(20)
      } else {
        // right: QR sits on the left, caption on the right
        expect(tx).toBeGreaterThanOrEqual(20)
        expect(ty).toBeGreaterThanOrEqual(20)
      }
      // Outer canvas grew to accommodate borders on both perpendicular sides.
      if (position === 'top' || position === 'bottom') {
        expect(width).toBeGreaterThanOrEqual(200 + 40)
      } else {
        expect(height).toBeGreaterThanOrEqual(200 + 40)
      }
    }
  )
})

describe('caption wrapping', () => {
  // Mirrors the preview (QRCodeFrame.vue): side captions render in a fixed
  // column (captionWidth px, defaulting to the QR size), top/bottom captions
  // wrap within the QR width. Default frame padding is 12, border width 2 (the
  // border is reserved on every side, hence the +4 in exact-width asserts),
  // and the QR and the caption are 16 apart.
  const LONG = 'The quick brown fox jumps over the lazy dog and keeps on running far away'

  function framed(position: TextPosition, text: string, captionWidth?: number) {
    return renderFramed({
      ...baseConfig(position),
      frame: { text, textPosition: position, captionWidth }
    })
  }

  function tspanCount(svg: string): number {
    return (svg.match(/<tspan/g) || []).length
  }

  it('wraps a long side caption into the column instead of growing the frame width', () => {
    const { svg, width } = framed('right', LONG)
    // default column = QR size: outerW = size + gap(16) + 200 + 2 × padding + 2 × bw
    expect(width).toBe(444)
    expect(tspanCount(svg)).toBeGreaterThan(1)
  })

  it('sizes the side caption column by captionWidth (px)', () => {
    const { width } = framed('right', LONG, 300)
    // outerW = 200 + 16 + 300 + 24 + 4
    expect(width).toBe(544)
  })

  it('grows the frame height when a wrapped side caption is taller than the QR', () => {
    const tall = 'word '.repeat(60).trim()
    const { height } = framed('right', tall, 100)
    expect(height).toBeGreaterThan(200 + 24 + 4)
  })

  it('wraps top/bottom captions within the QR width without widening the frame', () => {
    const { svg, width } = framed('bottom', LONG)
    // outerW = size + 2 × padding + 2 × bw, regardless of caption length
    expect(width).toBe(228)
    expect(tspanCount(svg)).toBeGreaterThan(1)
  })

  it('keeps short captions on a single line', () => {
    const { svg } = framed('bottom', 'Scan me')
    expect(tspanCount(svg)).toBe(1)
  })

  it('gives a single over-long word its own line without hanging', () => {
    const word = 'a'.repeat(80)
    const { svg } = framed('right', word)
    expect(svg).toContain(word)
    expect(tspanCount(svg)).toBe(1)
  })

  it('preserves explicit blank lines between paragraphs', () => {
    const { svg } = framed('bottom', 'one\n\ntwo')
    expect(tspanCount(svg)).toBe(3)
  })
})

describe('laying the frame out like the preview', () => {
  // Default frame padding is 12 and border width 2; the QR is 200. The gap
  // between QR and caption is 16 and a line is 28 tall at the default 18px
  // font. Without a browser a character counts as 0.6 em wide (10.8 here) and
  // the font as 1 em above the baseline plus 0.2 em below.
  function framed(frame: Partial<FrameConfig>) {
    const textPosition = frame.textPosition ?? 'bottom'
    return renderFramed({
      ...baseConfig(textPosition),
      frame: { text: 'Scan me', textPosition, ...frame }
    })
  }
  const tspans = (svg: string) =>
    [...svg.matchAll(/<tspan x="([0-9.]+)" y="([0-9.]+)">([^<]*)<\/tspan>/g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      text: m[3]
    }))

  it('puts a fixed gap, not the padding, between the QR and the caption', () => {
    for (const padding of [0, 12, 40]) {
      const side = framed({ textPosition: 'right', padding })
      // outerW = QR + gap + column(200) + 2 × padding + 2 × border
      expect(side.width).toBe(200 + 16 + 200 + 2 * padding + 4)
      // outerH = QR + gap + one line + 2 × padding + 2 × border
      expect(framed({ padding }).height).toBe(200 + 16 + 28 + 2 * padding + 4)
    }
  })

  it('makes the lines as tall as the font size asks for', () => {
    const lines = (fontSize: number) => tspans(framed({ text: 'one\ntwo', fontSize }).svg)
    const pitch = (fontSize: number) => lines(fontSize)[1].y - lines(fontSize)[0].y
    expect(pitch(18)).toBeCloseTo(28)
    expect(pitch(36)).toBeCloseTo(56)
    expect(framed({ text: 'one\ntwo', fontSize: 36 }).height).toBeCloseTo(200 + 16 + 112 + 24 + 4)
  })

  it("centres the font's own height in each line", () => {
    // Caption starts below border + padding + QR + gap. The font is 21.6 tall
    // in a 28 tall line: 3 whole pixels above it, then 18 down to the baseline.
    const top = 2 + 12 + 200 + 16
    expect(tspans(framed({}).svg)[0].y).toBe(top + 3 + 18)
  })

  it('gives a blank line its own position', () => {
    const lines = tspans(framed({ text: 'one\n\nthree' }).svg)
    expect(lines.map((line) => line.text)).toEqual(['one', '', 'three'])
    expect(lines[2].y - lines[0].y).toBeCloseTo(56)
  })

  it('starts a word that is too wide at the edge of its column', () => {
    // Column 100 wide starting at border + padding + QR + gap, centre 50 in.
    const columnLeft = 2 + 12 + 200 + 16
    const lines = tspans(
      framed({ textPosition: 'right', captionWidth: 100, text: 'short extraordinarily' }).svg
    )
    expect(lines.map((line) => line.text)).toEqual(['short', 'extraordinarily'])
    expect(lines[0].x).toBe(columnLeft + 50)
    // 15 characters are 162 wide: centred on that width from the column edge.
    expect(lines[1].x).toBeCloseTo(columnLeft + 81)
  })

  it('draws no caption line for a caption without text', () => {
    const { svg, height } = framed({ text: '  ' })
    expect(tspans(svg)).toEqual([])
    expect(height).toBe(200 + 16 + 24 + 4)
  })

  it('keeps the outer corner radius of the border at borderRadius', () => {
    const rect = /<rect\b[^>]*\/>/.exec(framed({ borderWidth: 8, borderRadius: 20 }).svg)?.[0]
    // The stroke is centred on the rect, so its own radius is 4 smaller.
    expect(rect).toContain('rx="16" ry="16"')
    const square = /<rect\b[^>]*\/>/.exec(framed({ borderWidth: 8, borderRadius: 2 }).svg)?.[0]
    expect(square).toContain('rx="0" ry="0"')
  })

  it('covers the frame with a background image of a known aspect ratio', () => {
    const image = (ratio: number) => {
      const { svg, width, height } = framed({
        backgroundImage: 'data:image/png;base64,AAAA',
        backgroundImageAspectRatio: ratio,
        borderWidth: 0
      })
      const tag = /<image\b[^>]*\/>/.exec(svg)?.[0] ?? ''
      const attr = (name: string) => Number(new RegExp(` ${name}="(-?[0-9.]+)"`).exec(tag)?.[1])
      return {
        frame: { width, height },
        x: attr('x'),
        y: attr('y'),
        w: attr('width'),
        h: attr('height')
      }
    }
    // A wide image fills the height and overhangs left and right, centred.
    const wide = image(3)
    expect(wide.h).toBeCloseTo(wide.frame.height)
    expect(wide.w).toBeCloseTo(wide.frame.height * 3)
    expect(wide.x).toBeCloseTo((wide.frame.width - wide.w) / 2)
    expect(wide.y).toBeCloseTo(0)
    // A tall image fills the width and overhangs top and bottom.
    const tall = image(0.2)
    expect(tall.w).toBeCloseTo(tall.frame.width)
    expect(tall.h).toBeCloseTo(tall.frame.width / 0.2)
    expect(tall.y).toBeCloseTo((tall.frame.height - tall.h) / 2)
  })
})
