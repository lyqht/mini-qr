import { afterEach, describe, expect, it, vi } from 'vitest'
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

  function lines(svg: string): string[] {
    return [...svg.matchAll(/<tspan[^>]*>(.*?)<\/tspan>/g)].map((m) => m[1])
  }

  it('treats \\r\\n and \\r as line breaks, like \\n', () => {
    expect(lines(framed('bottom', 'one\r\ntwo\rthree').svg)).toEqual(['one', 'two', 'three'])
  })

  it('collapses runs of spaces and tabs into one space, like the preview', () => {
    expect(lines(framed('bottom', '  Scan\t\tthis   code  ').svg)).toEqual(['Scan this code'])
  })

  it('wraps Chinese, Japanese and Korean text, which has no spaces', () => {
    const samples = [
      '扫描此二维码打开项目页面了解更多关于这个应用的信息和功能',
      'このQRコードをスキャンしてプロジェクトページを開き詳細を確認してください',
      '이QR코드를스캔하여프로젝트페이지를열고자세한정보를확인해보세요'
    ]
    for (const text of samples) {
      const wrapped = lines(framed('bottom', text).svg)
      expect(wrapped.length).toBeGreaterThan(1)
      expect(wrapped.join('')).toBe(text)
    }
  })

  it('keeps closing punctuation off the start of a line', () => {
    const text = '扫描此二维码打开项目页面了解更多。关于这个应用的信息和功能。'
    for (const width of [100, 120, 150, 180, 200]) {
      for (const line of lines(framed('right', text, width).svg)) {
        expect(line, `at ${width}px`).not.toMatch(/^[。、]/)
      }
    }
    // Closing curly quotes stay attached to the preceding CJK character.
    expect(lines(framed('right', '你好“世界”再见', 60).svg)).toEqual(['你好“世', '界”再见'])
    expect(lines(framed('right', '你好‘世界’再见', 60).svg)).toEqual(['你好‘世', '界’再见'])
  })

  it('keeps opening punctuation off the end of a line, including before Latin text', () => {
    expect(lines(framed('right', '扫描（QR）码', 60).svg)).toEqual(['扫描', '（QR）码'])
    expect(lines(framed('right', '扫描「2026」年', 50).svg)).toEqual(['扫描', '「2026」', '年'])
    expect(lines(framed('right', '扫描“QR”码', 40).svg)).toEqual(['扫描', '“QR”', '码'])
    const text = '扫描此二维码「打开项目页面」了解更多「关于这个应用」的信息'
    for (const width of [80, 100, 120, 150, 180, 200]) {
      for (const line of lines(framed('right', text, width).svg)) {
        expect(line, `at ${width}px`).not.toMatch(/[（「“]$/)
      }
    }
  })

  it('wraps after CJK punctuation between Latin tokens without splitting English contractions', () => {
    expect(lines(framed('right', 'PNG、JPG、SVG', 90).svg)).toEqual(['PNG、JPG、', 'SVG'])
    expect(lines(framed('right', 'PNG？」JPG', 60).svg)).toEqual(['PNG？」', 'JPG'])
    expect(lines(framed('right', 'don’t', 40).svg)).toEqual(['don’t'])
  })

  it('does not fuse CJK and Latin across a space after opening punctuation', () => {
    expect(lines(framed('right', '「 你abcde', 50).svg)).toEqual(['「 你', 'abcde'])
  })

  it('keeps punctuation attached across a space', () => {
    expect(lines(framed('right', '你好 。再见', 20).svg)).toEqual(['你', '好 。', '再', '见'])
    expect(lines(framed('right', '「 你好', 20).svg)).toEqual(['「 你', '好'])
  })

  it('sets direction="rtl" for RTL captions based on the first strong character', () => {
    const rtlSamples = [
      'امسح رمز QR الآن!',
      'סרוק קוד QR!',
      'برای اطلاعات بیشتر اسکن کنید',
      '2026 امسح الرمز!',
      '👋 مرحبا',
      '\u200fQR 2026'
    ]
    for (const text of rtlSamples) {
      expect(framed('bottom', text).svg, text).toContain('direction="rtl"')
    }

    const ltrSamples = ['Scan me', 'QR امسح', '12345!', '\u200eمرحبا', '扫描二维码']
    for (const text of ltrSamples) {
      expect(framed('bottom', text).svg, text).not.toContain('direction="rtl"')
    }
  })

  it('wraps RTL captions on word boundaries without splitting Persian ZWNJ or Hebrew gershayim', () => {
    const arabic = 'امسح رمز QR لفتح صفحة المشروع ومعرفة المزيد!'
    const wrappedArabic = lines(framed('right', arabic, 140).svg)
    expect(wrappedArabic.length).toBeGreaterThan(1)
    expect(wrappedArabic.join(' ')).toBe(arabic)

    const persian = 'می‌خواهم کتاب‌ها را بخوانم'
    const wrappedPersian = lines(framed('right', persian, 100).svg)
    expect(wrappedPersian.join(' ')).toBe(persian)
    expect(wrappedPersian.some((line) => line.includes('می‌خواهم'))).toBe(true)

    const hebrew = 'סרוק קוד צה”ל עכשיו'
    const wrappedHebrew = lines(framed('right', hebrew, 80).svg)
    expect(wrappedHebrew.join(' ')).toBe(hebrew)
    expect(wrappedHebrew.some((line) => line.includes('צה”ל'))).toBe(true)
  })

  it('does not count zero-width combining marks toward headless line width', () => {
    // 5 base letters + 5 combining marks: headless width should equal 5 letters (54px),
    // not 10 (108px), so both words fit a 120px column on one line.
    const vocalized = 'مَرْحَبًا شُكْرًا'
    expect(lines(framed('right', vocalized, 120).svg)).toEqual([vocalized])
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

  it('takes another gap when given one', () => {
    // A direct caller drawing a larger QR can set the gap to match.
    expect(framed({ textPosition: 'right', gap: 48 }).width).toBe(200 + 48 + 200 + 24 + 4)
    expect(framed({ gap: 48 }).height).toBe(200 + 48 + 28 + 24 + 4)
    expect(framed({ gap: 0 }).height).toBe(200 + 28 + 24 + 4)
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

  it('overflows an over-long RTL word from the right edge of its column', () => {
    const columnLeft = 2 + 12 + 200 + 16
    const columnRight = columnLeft + 100
    const longRtl = 'ا'.repeat(15)
    const lines = tspans(
      framed({ textPosition: 'right', captionWidth: 100, text: `مرحبا ${longRtl}` }).svg
    )
    expect(lines.map((line) => line.text)).toEqual(['مرحبا', longRtl])
    expect(lines[0].x).toBe(columnLeft + 50)
    // 15 characters are 162 wide: centred on that width from the column's right edge.
    expect(lines[1].x).toBeCloseTo(columnRight - 81)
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

describe('measuring the caption with the browser', () => {
  // These tests run without a browser, so they hand frame.ts a canvas of their
  // own. It keeps its canvas for good, hence a fresh copy of it per test.
  type Metrics = Record<string, number>
  async function withCanvas(context: {
    font?: string
    direction?: string
    measureText(text: string): Metrics
  }) {
    vi.resetModules()
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
    const { renderFramed } = await import('./frame')
    return (frame: Partial<FrameConfig>) =>
      renderFramed({
        ...baseConfig('bottom'),
        frame: { text: 'Scan me', textPosition: 'bottom', ...frame }
      })
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })
  const firstBaseline = (svg: string) => Number(/<tspan x="[^"]*" y="([^"]*)"/.exec(svg)?.[1])
  // Where the caption starts: below border, padding, QR and gap.
  const top = 2 + 12 + 200 + 16

  it("uses the font's own height where the browser reports it", async () => {
    const framed = await withCanvas({
      measureText: (text) => ({
        width: text.length * 10,
        fontBoundingBoxAscent: 17,
        fontBoundingBoxDescent: 5
      })
    })
    // 22 in a line of 28 leaves 3 above, then 17 down to the baseline.
    expect(firstBaseline(framed({}).svg)).toBe(top + 3 + 17)
  })

  it('uses the height of sample text where the browser reports only that', async () => {
    // Text without glyphs has no height, so the sample has to be real text.
    const framed = await withCanvas({
      measureText: (text) => ({
        width: text.length * 10,
        actualBoundingBoxAscent: text ? 13 : 0,
        actualBoundingBoxDescent: text ? 4 : 0
      })
    })
    // 17 in a line of 28 leaves 5 whole pixels above, then 13 to the baseline.
    expect(firstBaseline(framed({}).svg)).toBe(top + 5 + 13)
  })

  it('estimates what the canvas does not report at all', async () => {
    const framed = await withCanvas({ measureText: () => ({}) })
    const { svg, width } = framed({ textPosition: 'right', captionWidth: 100, text: 'one two' })
    expect(svg).not.toContain('NaN')
    // As without a browser: 1 em above the baseline and 0.2 em below it…
    expect(firstBaseline(framed({}).svg)).toBe(top + 3 + 18)
    // …and 0.6 em per character, so "one two" (75.6) fits a column of 100.
    expect(svg.match(/<tspan/g)).toHaveLength(1)
    expect(width).toBe(200 + 16 + 100 + 24 + 4)
  })

  it('does not measure in the font of an earlier caption when its own is invalid', async () => {
    // Like a real canvas, this one ignores a font it can't parse.
    let font = '10px sans-serif'
    const framed = await withCanvas({
      get font() {
        return font
      },
      set font(value: string) {
        if (!value.includes('!')) font = value
      },
      measureText: (text) => ({
        width: text.length * (font.includes('Wide') ? 40 : 5),
        fontBoundingBoxAscent: 17,
        fontBoundingBoxDescent: 5
      })
    })
    const lines = (fontFamily: string) =>
      framed({ text: 'one two three', fontFamily }).svg.match(/<tspan/g)?.length
    expect(lines('Wide')).toBe(3)
    expect(lines('!not a font')).toBe(lines('sans-serif'))
    expect(lines('sans-serif')).toBe(1)
  })

  it('sets canvas direction to match RTL and LTR captions when measuring', async () => {
    const directions: (string | undefined)[] = []
    const ctx = {
      direction: 'ltr' as string | undefined,
      measureText(text: string) {
        directions.push(ctx.direction)
        return { width: text.length * 10, fontBoundingBoxAscent: 17, fontBoundingBoxDescent: 5 }
      }
    }
    const framed = await withCanvas(ctx)
    framed({ text: 'امسح الرمز!' })
    expect(directions.every((d) => d === 'rtl')).toBe(true)
    directions.length = 0
    framed({ text: 'Scan me' })
    expect(directions.every((d) => d === 'ltr')).toBe(true)
  })
})
