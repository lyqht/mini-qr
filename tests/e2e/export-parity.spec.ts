import { test as base, expect, type Page } from '@playwright/test'
import { Buffer } from 'buffer'
import fs from 'fs'
import sharp from 'sharp'

/**
 * The preview is HTML/CSS and the export is an SVG drawn by the QR library, so
 * the two can drift apart. These tests render a config in the app, export it,
 * and compare the exported image with a screenshot of the preview.
 *
 * Every combination of every option would be billions of cases, so the cases
 * are an all-pairs set: each value of each option meets each value of every
 * other option in at least one case. They are exported as PNG; a few named
 * cases at the end cover what the matrix can't.
 *
 * The comparison tolerates anti-aliasing and shifts of a few pixels, so it
 * finds anything that moved, changed size or changed colour, but not a subtle
 * difference inside small text.
 */

// The size the preview draws the QR at (PREVIEW_QR_SIZE in the library).
const PREVIEW_QR_SIZE = 200
// How long the app waits after the last keystroke before it takes up the data.
const DATA_DEBOUNCE = 500

// The app loads these caption fonts from Google Fonts; the key is the
// font-family that selects one, the value the name it is requested by.
const WEB_FONTS: Record<string, string> = {
  "'Lato', sans-serif": 'Lato',
  "'Pacifico', cursive": 'Pacifico'
}
// What a test gets in place of any of them, so that no test depends on Google
// Fonts being reachable: a monospace font installed on the machine, which
// looks nothing like the fallback a caption gets when the font is missing.
const WEB_FONT_SOURCES = [
  'Liberation Mono',
  'DejaVu Sans Mono',
  'Courier New',
  'CourierNewPSMT',
  'Menlo-Regular'
]
  .map((name) => `local('${name}')`)
  .join(', ')

const svgLogo = (width: number, height: number) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
      `<rect width="${width}" height="${height}" fill="#f59e0b"/>` +
      `<rect x="10" y="10" width="${width - 20}" height="${height - 20}" fill="#2563eb"/></svg>`
  )

// Not percent-encoded beyond the minimum: the parentheses of `url(#fade)`
// stay in the data URL, as they can in any pasted image URL.
const FRAME_BACKGROUND =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100" viewBox="0 0 300 100">' +
      '<defs><linearGradient id="fade"><stop offset="0" stop-color="#f59e0b"/>' +
      '<stop offset="1" stop-color="#2563eb"/></linearGradient></defs>' +
      '<rect width="300" height="100" fill="url(#fade)"/>' +
      '<rect x="10" y="10" width="280" height="80" fill="none" stroke="#111827" stroke-width="6"/></svg>'
  )

const LOGOS = {
  none: '',
  square: svgLogo(120, 120),
  wide: svgLogo(300, 100),
  tall: svgLogo(100, 250)
}

const QR_OPTIONS = {
  size: ['200x200', '500x500', '1000x1000', '900x600'],
  data: [
    'https://github.com/lyqht/mini-qr',
    'https://github.com/lyqht/mini-qr — An app to create beautiful QR codes with custom dots, corners, frames, colours and logos.'
  ],
  margin: [0, 4],
  dots: ['square', 'dots', 'rounded', 'extra-rounded', 'classy', 'classy-rounded'],
  cornerSquare: ['square', 'dot', 'extra-rounded'],
  cornerDot: ['square', 'dot'],
  errorCorrection: ['L', 'M', 'Q', 'H'],
  radius: ['0px', '24px', '100px'],
  background: ['#ffffff', 'transparent', '#fde68a'],
  logo: ['none', 'square', 'wide', 'tall'],
  logoMargin: [0, 5, 12],
  logoSize: [0.2, 0.4, 0.5]
} as const

const FRAME_OPTIONS = {
  position: ['top', 'bottom', 'left', 'right'],
  text: [
    'Scan me',
    'Scan this code with your phone camera to open the project page',
    'First line\nSecond line'
  ],
  fontSize: ['14px', '18px', '32px'],
  fontFamily: ['', 'Georgia, serif', "'Lato', sans-serif"],
  padding: ['0px', '16px', '40px'],
  borderWidth: ['0px', '1px', '8px'],
  borderRadius: ['0px', '8px', '40px'],
  captionWidth: [150, 200, 400],
  colors: ['light', 'dark'],
  backgroundImage: ['none', 'image']
} as const

type Options = Record<string, readonly unknown[]>
type Case<T extends Options> = { [K in keyof T]: T[K][number] }

/** A small set of cases in which every pair of option values occurs together. */
function allPairs<T extends Options>(options: T): Case<T>[] {
  const names = Object.keys(options)
  const pairKey = (i: number, a: number, j: number, b: number) => `${i}:${a}|${j}:${b}`
  const uncovered = new Set<string>()
  names.forEach((first, i) =>
    names.slice(i + 1).forEach((second, offset) => {
      for (let a = 0; a < options[first].length; a++) {
        for (let b = 0; b < options[second].length; b++) {
          uncovered.add(pairKey(i, a, i + 1 + offset, b))
        }
      }
    })
  )
  // Seeded, so the cases are the same on every run.
  let seed = 1
  const random = (limit: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * limit)
  }
  const pairsOf = (picks: number[]) =>
    picks.flatMap((a, i) => picks.slice(i + 1).map((b, offset) => pairKey(i, a, i + 1 + offset, b)))
  const cases: Case<T>[] = []
  while (uncovered.size > 0) {
    // Each candidate contains a pair that is still missing; keep the one that
    // adds the most.
    const [first, second] = [...uncovered][0].split('|').map((part) => part.split(':').map(Number))
    let best: number[] = []
    let bestGain = 0
    for (let attempt = 0; attempt < 60; attempt++) {
      const picks = names.map((name) => random(options[name].length))
      picks[first[0]] = first[1]
      picks[second[0]] = second[1]
      const gain = pairsOf(picks).filter((key) => uncovered.has(key)).length
      if (gain > bestGain) [best, bestGain] = [picks, gain]
    }
    pairsOf(best).forEach((key) => uncovered.delete(key))
    cases.push(
      Object.fromEntries(names.map((name, i) => [name, options[name][best[i]]])) as Case<T>
    )
  }
  return cases
}

type QrCase = Case<typeof QR_OPTIONS>
// The named cases at the end choose their caption and font freely.
type FrameCase = Omit<Case<typeof FRAME_OPTIONS>, 'text' | 'fontFamily'> & {
  text: string
  fontFamily: string
}

function toConfig(qr: QrCase, frame?: FrameCase, shape?: string) {
  const [width, height] = qr.size.split('x').map(Number)
  const dark = frame?.colors === 'dark'
  return {
    props: {
      data: qr.data,
      ...(shape && { shape }),
      image: LOGOS[qr.logo],
      width,
      height,
      margin: qr.margin,
      dotsOptions: { color: '#111827', type: qr.dots },
      cornersSquareOptions: { color: '#111827', type: qr.cornerSquare },
      cornersDotOptions: { color: '#b91c1c', type: qr.cornerDot },
      imageOptions: { margin: qr.logoMargin, imageSize: qr.logoSize },
      qrOptions: { errorCorrectionLevel: qr.errorCorrection }
    },
    style: { borderRadius: qr.radius, background: qr.background },
    frame: frame && {
      text: frame.text,
      position: frame.position,
      captionWidth: frame.captionWidth,
      style: {
        textColor: dark ? '#ffffff' : '#000000',
        backgroundColor: dark ? '#1e3a8a' : '#ffffff',
        borderColor: dark ? '#f59e0b' : '#000000',
        borderWidth: frame.borderWidth,
        borderRadius: frame.borderRadius,
        padding: frame.padding,
        fontSize: frame.fontSize,
        ...(frame.fontFamily && { fontFamily: frame.fontFamily }),
        ...(frame.backgroundImage === 'image' && { backgroundImage: FRAME_BACKGROUND })
      }
    }
  }
}

type Config = ReturnType<typeof toConfig>
type Rgb = { r: number; g: number; b: number }

/** Answers the app's requests to Google Fonts with an installed font. */
async function serveWebFontsLocally(page: Page) {
  await page.route('https://fonts.googleapis.com/**', (route) => {
    // css2?family=Lato:wght@400;600 asks for the family "Lato".
    const family = new URL(route.request().url()).searchParams.get('family')?.split(':')[0]
    return route.fulfill({
      contentType: 'text/css',
      headers: { 'access-control-allow-origin': '*' },
      body: `@font-face { font-family: '${family}'; src: ${WEB_FONT_SOURCES}; }`
    })
  })
}

// Where a case leaves its config for the app's next start.
const NEXT_CONFIG = 'export-parity-config'

/**
 * One page for all the cases a worker runs. Each case starts the app anew in
 * it, which is a good deal quicker than in a new page of its own.
 */
const test = base.extend<object, { appPage: Page }>({
  appPage: [
    async ({ browser }, use) => {
      // Twice the pixels, so the preview is at least as sharp as what it is
      // compared with.
      const page = await browser.newPage({
        viewport: { width: 1600, height: 1400 },
        deviceScaleFactor: 2
      })
      await serveWebFontsLocally(page)
      // The page's clock is ours to move, see showConfig; otherwise it runs
      // as usual.
      await page.clock.install()
      // Before the app starts, put the config where the app keeps its own.
      await page.addInitScript((key) => {
        const config = window.sessionStorage.getItem(key)
        if (config) {
          localStorage.clear()
          localStorage.setItem('qrCodeConfig', config)
        }
      }, NEXT_CONFIG)
      await page.goto('/')
      await use(page)
      await page.close()
    },
    { scope: 'worker' }
  ]
})

/** Starts the app with the config, the way a saved config is restored. */
async function showConfig(page: Page, config: Config, backdrop: Rgb) {
  await page.evaluate(
    ([key, stored]) => window.sessionStorage.setItem(key, stored),
    [NEXT_CONFIG, JSON.stringify(config)]
  )
  await page.reload()
  await page.locator('#data').fill(config.props.data)
  await expect(page.locator('#download-qr-image-button-png')).toBeEnabled()
  // The app takes up the data after a debounce. Rather than wait and hope
  // that its timer has fired by then, move the clock past it, which fires it.
  await page.clock.fastForward(DATA_DEBOUNCE)
  // The app saves its state as it changes, so the data shows up there. Had it
  // not arrived, a framed preview and its export would both show the default
  // data, and match.
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('qrCodeConfig')!).props.data))
    .toBe(config.props.data)
  // A web font for the caption is fetched once the caption uses it. Without
  // it the preview and the export would agree on a fallback font, and the
  // test would pass without testing the font.
  const webFont = WEB_FONTS[config.frame?.style.fontFamily ?? '']
  if (webFont) {
    const loaded = () =>
      page.evaluate(
        (family) =>
          [...document.fonts].some(
            (face) => face.family.replace(/['"]/g, '') === family && face.status === 'loaded'
          ),
        webFont
      )
    await expect.poll(loaded, { message: `the web font ${webFont} is loaded` }).toBe(true)
  }
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(({ r, g, b }) => {
    const preview = document.getElementById('element-to-export')!
    for (let el = preview.parentElement; el; el = el.parentElement) {
      // A flat, known colour behind the preview, to lay under the export too.
      el.style.setProperty('background', 'transparent', 'important')
      el.style.setProperty('box-shadow', 'none', 'important')
      // A wide framed preview is shown scaled down inside a clipping box;
      // show it at its natural size.
      if (el.style.transform) el.style.transform = 'none'
      if (el.style.overflow === 'hidden') {
        Object.assign(el.style, { overflow: 'visible', width: 'auto', height: 'auto' })
      }
    }
    document.documentElement.style.setProperty('background', `rgb(${r}, ${g}, ${b})`, 'important')
    // Sit on whole pixels, so the screenshot isn't a fraction of a pixel off.
    const box = preview.getBoundingClientRect()
    Object.assign(preview.style, {
      position: 'relative',
      left: `${Math.round(box.x) - box.x}px`,
      top: `${Math.round(box.y) - box.y}px`
    })
  }, backdrop)
}

// Both images are compared at this width at most.
const COMPARE_WIDTH = 480
// A pixel may be this many pixels away from its counterpart...
const REACH = 3
// ...and this far off in any colour channel (0–255).
const TOLERANCE = 40

/**
 * The share of pixels that differ between two images of the same thing, after
 * scaling both to the same width. A pixel differs when its colour is outside
 * the range the other image has within REACH pixels of it.
 */
async function difference(first: Buffer, second: Buffer, backdrop: Rgb) {
  const [a, b] = await Promise.all([sharp(first).metadata(), sharp(second).metadata()])
  const width = Math.min(COMPARE_WIDTH, a.width, b.width)
  const heights = [a, b].map((meta) => Math.round((width * meta.height) / meta.width))
  const height = Math.min(...heights)
  // The last row of a screenshot can lie partly outside an element whose
  // height is a fraction of a pixel, so it isn't compared itself. It still
  // counts as a neighbour of the rows above it, like any other row.
  const compared = width * (height - 1)
  const pixels = (image: Buffer, ownHeight: number) =>
    sharp(image)
      .flatten({ background: backdrop })
      .resize(width, ownHeight, { fit: 'fill' })
      .extract({ left: 0, top: 0, width, height })
      .removeAlpha()
      .raw()
      .toBuffer()
  const [left, right] = await Promise.all([pixels(first, heights[0]), pixels(second, heights[1])])

  /** The lowest or highest value of each channel within REACH pixels. */
  const spread = (source: Buffer, lowest: boolean) => {
    // One pass along the rows, one along the columns. `lineStart` and `step`
    // are the distances in the buffer between lines and between neighbours.
    const along = (
      input: Buffer,
      lines: number,
      lineStart: number,
      count: number,
      step: number
    ) => {
      const output = Buffer.alloc(input.length)
      for (let line = 0; line < lines; line++) {
        for (let i = 0; i < count; i++) {
          const from = Math.max(0, i - REACH)
          const to = Math.min(count - 1, i + REACH)
          for (let channel = 0; channel < 3; channel++) {
            const start = line * lineStart + channel
            let value = input[start + i * step]
            for (let j = from; j <= to; j++) {
              const near = input[start + j * step]
              if (lowest ? near < value : near > value) value = near
            }
            output[start + i * step] = value
          }
        }
      }
      return output
    }
    return along(along(source, height, width * 3, width, 3), width, 3, height, width * 3)
  }
  const ranges = (image: Buffer) => ({ low: spread(image, true), high: spread(image, false) })
  const [leftRange, rightRange] = [ranges(left), ranges(right)]
  const outside = (value: number, range: { low: Buffer; high: Buffer }, i: number) =>
    value < range.low[i] - TOLERANCE || value > range.high[i] + TOLERANCE
  const marked = Buffer.from(left)
  let differing = 0
  for (let pixel = 0; pixel < compared; pixel++) {
    for (let i = pixel * 3; i < pixel * 3 + 3; i++) {
      if (outside(left[i], rightRange, i) || outside(right[i], leftRange, i)) {
        differing++
        marked.set([255, 0, 255], pixel * 3)
        break
      }
    }
  }
  const png = (raw: Buffer) =>
    sharp(raw, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer()
  return {
    share: differing / compared,
    /** What was compared, with the differing pixels marked, for a failure report. */
    images: async () => ({
      'preview.png': await png(left),
      'export.png': await png(right),
      'difference.png': await png(marked)
    })
  }
}

// Matching renders differ in well under 0.1% of pixels; a logo or a frame a
// few pixels off is many times that. JPG compression smears colour around
// sharp edges, so it gets more room.
const MAX_DIFFERENCE = { png: 0.001, jpg: 0.02 }

const WHITE = { r: 255, g: 255, b: 255 }
const LIGHT_BLUE = { r: 200, g: 220, b: 255 }

/**
 * Declare a test that exports `config` and compares the file with the preview
 * shown on `backdrop`, which is also laid under the export's transparent parts.
 */
function parityTest(
  name: string,
  config: Config,
  { format = 'png', backdrop = LIGHT_BLUE }: { format?: 'png' | 'jpg'; backdrop?: Rgb } = {}
) {
  test(name, async ({ appPage: page }, testInfo) => {
    await showConfig(page, config, backdrop)

    const preview = page.locator('#element-to-export')
    const screenshot = await preview.screenshot({ animations: 'disabled' })
    const previewSize = await preview.evaluate((el: HTMLElement) => ({
      width: el.offsetWidth,
      height: el.offsetHeight
    }))
    const downloading = page.waitForEvent('download')
    await page.locator(`#download-qr-image-button-${format}`).click()
    const exported = fs.readFileSync(await (await downloading).path())

    // The export is the preview scaled so that the QR has the requested size.
    const scale = Math.min(config.props.width, config.props.height) / PREVIEW_QR_SIZE
    const exportSize = await sharp(exported).metadata()
    const sizeRatio = {
      width: exportSize.width / (previewSize.width * scale),
      height: exportSize.height / (previewSize.height * scale)
    }
    const { share, images } = await difference(screenshot, exported, backdrop)

    const sameSize = Math.abs(sizeRatio.width - 1) < 0.005 && Math.abs(sizeRatio.height - 1) < 0.005
    if (!sameSize || share > MAX_DIFFERENCE[format]) {
      const files = { ...(await images()), 'config.json': JSON.stringify(config, null, 2) }
      for (const [file, body] of Object.entries(files)) {
        const path = testInfo.outputPath(file)
        fs.writeFileSync(path, body)
        await testInfo.attach(file, { path })
      }
    }
    expect(sizeRatio, 'size of the export relative to the preview').toEqual({
      width: expect.closeTo(1, 2),
      height: expect.closeTo(1, 2)
    })
    expect(share, 'share of pixels that differ between preview and export').toBeLessThan(
      MAX_DIFFERENCE[format]
    )
  })
}

const BASE_QR: QrCase = {
  size: '1000x1000',
  data: 'https://github.com/lyqht/mini-qr',
  margin: 0,
  dots: 'rounded',
  cornerSquare: 'extra-rounded',
  cornerDot: 'dot',
  errorCorrection: 'Q',
  radius: '24px',
  background: '#ffffff',
  logo: 'none',
  logoMargin: 0,
  logoSize: 0.4
}
const BASE_FRAME: FrameCase = {
  position: 'bottom',
  text: 'Scan me now',
  fontSize: '18px',
  fontFamily: '',
  padding: '16px',
  borderWidth: '1px',
  borderRadius: '8px',
  captionWidth: 200,
  colors: 'light',
  backgroundImage: 'none'
}

test.describe('Export matches the preview', () => {
  test.describe('without a frame', () => {
    allPairs(QR_OPTIONS).forEach((qr, i) => {
      parityTest(`#${i + 1}: ${Object.values(qr).join(', ')}`, toConfig(qr))
    })
  })

  test.describe('with a frame', () => {
    const cases = allPairs({ ...QR_OPTIONS, ...FRAME_OPTIONS })
    cases.forEach((options, i) => {
      // The full set of options is in the config attached to a failure.
      const { size, position, fontSize, padding } = options
      parityTest(
        `#${i + 1}: ${size}, ${position} caption, ${fontSize} font, ${padding} padding`,
        toConfig(options, options)
      )
    })
  })

  // A JPG has no transparency: what is transparent in a PNG takes the QR's
  // background colour, or white when that is transparent too.
  parityTest(
    'JPG fills the rounded corners with the QR background',
    toConfig({ ...BASE_QR, radius: '100px', background: '#fde68a' }),
    { format: 'jpg', backdrop: { r: 253, g: 230, b: 138 } }
  )
  parityTest(
    'JPG fills a transparent background with white',
    toConfig({ ...BASE_QR, background: 'transparent' }, { ...BASE_FRAME, borderRadius: '40px' }),
    { format: 'jpg', backdrop: WHITE }
  )

  // Chinese has no spaces, so the caption can only wrap between characters.
  parityTest(
    'wraps a Chinese caption between characters',
    toConfig(BASE_QR, {
      ...BASE_FRAME,
      text: '扫描此二维码打开项目页面，了解更多关于这个应用的信息。'
    })
  )
  // Arabic with embedded Latin and trailing punctuation exercises RTL base
  // direction (dir="auto" in the preview, direction="rtl" in SVG/Canvas).
  parityTest(
    'lays out an Arabic RTL caption with embedded Latin and punctuation',
    toConfig(BASE_QR, {
      ...BASE_FRAME,
      text: 'امسح رمز QR لفتح صفحة المشروع ومعرفة المزيد!'
    })
  )
  // Large enough for the comparison to tell the font from its fallback.
  parityTest(
    'draws the caption in a web font',
    toConfig(BASE_QR, { ...BASE_FRAME, fontSize: '32px', fontFamily: "'Pacifico', cursive" })
  )
  // A shape draws a smaller code with decoys around it.
  parityTest('draws the code in a heart', toConfig(BASE_QR, undefined, 'heart'))
  parityTest(
    'draws the code in a triangle, in a frame',
    toConfig({ ...BASE_QR, dots: 'dots', margin: 4 }, BASE_FRAME, 'triangle')
  )
})
