import { test, expect, type Page } from '@playwright/test'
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
type FrameCase = Case<typeof FRAME_OPTIONS>

function toConfig(qr: QrCase, frame?: FrameCase) {
  const [width, height] = qr.size.split('x').map(Number)
  const dark = frame?.colors === 'dark'
  return {
    props: {
      data: qr.data,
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

/** Loads the config into the app the way a saved config is restored. */
async function showConfig(page: Page, config: Config, backdrop: Rgb) {
  await page.addInitScript((stored) => {
    localStorage.clear()
    localStorage.setItem('qrCodeConfig', JSON.stringify(stored))
  }, config)
  await page.goto('/')
  await page.locator('#data').fill(config.props.data)
  await expect(page.locator('#download-qr-image-button-png')).toBeEnabled()
  await page.waitForTimeout(500) // the preview re-renders on a debounce
  // A web font for the caption is fetched once the caption uses it.
  await page.waitForLoadState('networkidle')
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
  // The last row of a screenshot can lie partly outside an element whose
  // height is a fraction of a pixel, so it is left out.
  const height = Math.min(...heights) - 1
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
  const spread = (source: Buffer, pick: (...values: number[]) => number) => {
    const along = (input: Buffer, horizontal: boolean) => {
      const output = Buffer.alloc(input.length)
      const [lines, count] = horizontal ? [height, width] : [width, height]
      const at = (line: number, i: number) => (horizontal ? line * width + i : i * width + line) * 3
      for (let line = 0; line < lines; line++) {
        for (let i = 0; i < count; i++) {
          for (let channel = 0; channel < 3; channel++) {
            let value = input[at(line, i) + channel]
            for (let j = Math.max(0, i - REACH); j <= Math.min(count - 1, i + REACH); j++) {
              value = pick(value, input[at(line, j) + channel])
            }
            output[at(line, i) + channel] = value
          }
        }
      }
      return output
    }
    return along(along(source, true), false)
  }
  const outside = (image: Buffer, other: Buffer) => {
    const low = spread(other, Math.min)
    const high = spread(other, Math.max)
    return image.map((value, i) =>
      value < low[i] - TOLERANCE || value > high[i] + TOLERANCE ? 1 : 0
    )
  }
  const leftOutside = outside(left, right)
  const rightOutside = outside(right, left)
  const marked = Buffer.from(left)
  let differing = 0
  for (let pixel = 0; pixel < width * height; pixel++) {
    const channels = [0, 1, 2].map((channel) => pixel * 3 + channel)
    if (channels.some((i) => leftOutside[i] || rightOutside[i])) {
      differing++
      marked.set([255, 0, 255], pixel * 3)
    }
  }
  const png = (raw: Buffer) =>
    sharp(raw, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer()
  return {
    share: differing / (width * height),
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
  test(name, async ({ page }, testInfo) => {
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
  // Twice the pixels, so the preview is at least as sharp as what it is
  // compared with.
  test.use({ viewport: { width: 1600, height: 1400 }, deviceScaleFactor: 2 })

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

  // Large enough for the comparison to tell a script font from its fallback.
  // Without access to Google Fonts both sides fall back and this passes anyway.
  parityTest(
    'draws the caption in a web font',
    toConfig(BASE_QR, { ...BASE_FRAME, fontSize: '32px', fontFamily: "'Pacifico', cursive" })
  )
})
