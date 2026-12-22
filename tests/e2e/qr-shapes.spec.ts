import { test, expect, type Page } from '@playwright/test'
import { Buffer } from 'buffer'
import fs from 'fs'
import os from 'os'
import path from 'path'
import sharp from 'sharp'
import JSZip from 'jszip'
import { decode } from './helpers/decode'
import { copyImage, download, screenshotPreview } from './helpers/capture'

const DATA = 'https://github.com/lyqht/mini-qr'
// How long the app waits after the last change to the data before it takes it up.
const DATA_DEBOUNCE = 500

const svg = (body: string, viewBox = '0 0 100 100') =>
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${viewBox}'>${body}</svg>`
const svgUrl = (source: string) => 'data:image/svg+xml,' + encodeURIComponent(source)

// A star drawn as an outline only: its inside is filled in to make the shape.
const STAR_OUTLINE = svgUrl(
  svg(
    "<path d='M50 4 61 37H96L68 58 79 92 50 71 21 92 32 58 4 37H39Z' fill='none' stroke='#000' stroke-width='4'/>"
  )
)
// A bar far wider than it is high: too little room for the code.
const THIN_BAR = svgUrl(svg("<rect width='1000' height='60'/>", '0 0 1000 60'))
const BLOB = svg(
  "<path d='M50 6C78 6 96 26 94 52S72 96 46 94 4 76 6 48 22 6 50 6Z' fill='#7c3aed'/>"
)
// An opaque logo with a white background, as in logo-clear.spec.ts.
const OPAQUE_LOGO = svgUrl(
  svg(
    "<rect width='100' height='100' fill='#ffffff'/><circle cx='50' cy='50' r='40' fill='#1d4ed8'/>"
  )
)

const TOO_LITTLE_ROOM_HINT = 'This shape leaves too little room for the QR code.'
const CANT_READ_REMOTE_HINT = "Can't read this image's shape. Try uploading it."
const NO_TRANSPARENCY_HINT = 'No transparency — treating white as transparent'

// A config file as the app saves it.
function buildConfig(props: Record<string, unknown> = {}, background = '#ffffff') {
  return {
    props: {
      data: DATA,
      width: 600,
      height: 600,
      margin: 0,
      imageOptions: { margin: 0, imageSize: 0.4 },
      dotsOptions: { color: '#111827', type: 'square' },
      cornersSquareOptions: { color: '#111827', type: 'square' },
      cornersDotOptions: { color: '#111827', type: 'square' },
      qrOptions: { errorCorrectionLevel: 'Q' },
      ...props
    },
    style: { borderRadius: '0px', background },
    frame: null
  }
}

let tempDir: string
let fileCount = 0
// A raster version of BLOB: a PNG with transparency.
let blobPng: string

async function loadConfigFile(page: Page, props: Record<string, unknown>, background?: string) {
  const file = path.join(tempDir, `config-${fileCount++}.json`)
  fs.writeFileSync(file, JSON.stringify(buildConfig(props, background)))
  const fileChooserPromise = page.waitForEvent('filechooser')
  await page.locator('#load-qr-code-config-button').click()
  await (await fileChooserPromise).setFiles(file)
}

async function savedConfig(page: Page) {
  return JSON.parse((await download(page, '#save-qr-code-config-button')).toString('utf8'))
}

/**
 * Whether the top-left corner of an image, 5% of it each way, is blank: a
 * square code has a finder there, a rounded shape nothing.
 */
async function isCornerBlank(image: Buffer): Promise<boolean> {
  const { width = 0, height = 0 } = await sharp(image).metadata()
  const size = Math.max(1, Math.round(Math.min(width, height) * 0.05))
  const { data, info } = await sharp(image)
    .flatten({ background: '#ffffff' })
    .extract({ left: 0, top: 0, width: size, height: size })
    .raw()
    .toBuffer({ resolveWithObject: true })
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200) return false
  }
  return true
}

// BLOB on another site, which lets the app read it only once `readable` is set.
const REMOTE_SHAPE = 'https://shapes.test/blob.svg'
async function serveRemoteShape(page: Page) {
  const site = { readable: false, requests: 0 }
  await page.route(
    (url) => url.hostname === 'shapes.test',
    (route) => {
      site.requests++
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: BLOB,
        headers: site.readable
          ? { 'access-control-allow-origin': '*' }
          : { 'access-control-allow-origin': 'https://elsewhere.test' }
      })
    }
  )
  return site
}

const shapeRadio = (page: Page, shape: string) => page.locator(`#qr-shape-${shape}`)
const decoys = (page: Page) => page.locator('#element-to-export path.qr-shape-fill')

test.describe('QR code shapes', () => {
  test.beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-qr-shapes-'))
    const png = await sharp(Buffer.from(BLOB)).resize(300).png().toBuffer()
    blobPng = 'data:image/png;base64,' + png.toString('base64')
  })

  test.afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  test.beforeEach(async ({ page }) => {
    // The page's clock is ours to move past the data's debounce; otherwise
    // it runs as usual.
    await page.clock.install()
    await page.goto('/')
  })

  test.describe('loading a config', () => {
    test('selects Square for a shape it does not offer, a custom one without an image, or none', async ({
      page
    }) => {
      for (const props of [{ shape: 'hexagon' }, { shape: 'custom' }, {}]) {
        await loadConfigFile(page, { shape: 'heart' })
        await expect(shapeRadio(page, 'heart')).toBeChecked()
        await loadConfigFile(page, props)
        await expect(shapeRadio(page, 'square'), JSON.stringify(props)).toBeChecked()
        await expect(decoys(page)).toHaveCount(0)
      }
    })
  })

  test.describe('saving', () => {
    test('saves the shape chosen, and nothing for a square', async ({ page }) => {
      await shapeRadio(page, 'heart').check()
      expect((await savedConfig(page)).props).toMatchObject({ shape: 'heart' })
      await shapeRadio(page, 'square').check()
      const props = (await savedConfig(page)).props
      expect(props).not.toHaveProperty('shape')
      expect(props).not.toHaveProperty('shapeOptions')
      // Custom without an image (spaces don't count) is drawn as a square, and saved as one.
      await shapeRadio(page, 'custom').check()
      await page.locator('#shape-image-url').fill('  ')
      const customProps = (await savedConfig(page)).props
      expect(customProps).not.toHaveProperty('shape')
      expect(customProps).not.toHaveProperty('shapeOptions')
    })

    test("saves a custom shape's image, not the shape read from it", async ({ page }) => {
      await loadConfigFile(page, { shape: 'custom', shapeOptions: { image: STAR_OUTLINE } })
      await expect(shapeRadio(page, 'custom')).toBeChecked()
      await expect(page.locator('#shape-image-url')).toHaveValue(STAR_OUTLINE)
      await expect(decoys(page)).toHaveCount(1)
      const props = (await savedConfig(page)).props
      expect(props.shape).toBe('custom')
      expect(props.shapeOptions).toEqual({ image: STAR_OUTLINE })

      // Local storage too, written whenever a setting changes.
      await page.locator('#dots-color').fill('#222222')
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('qrCodeConfig')))
        .toContain('#222222')
      const stored = JSON.parse(
        (await page.evaluate(() => localStorage.getItem('qrCodeConfig'))) ?? 'null'
      )
      expect(stored.props.shapeOptions).toEqual({ image: STAR_OUTLINE })
    })

    test('saves a half-typed image address as a square, so the rest of the config still loads', async ({
      page
    }) => {
      await page.locator('#dots-color').fill('#222222')
      await shapeRadio(page, 'custom').check()
      await page.locator('#shape-image-url').fill('data:')
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('qrCodeConfig')))
        .toContain('#222222')
      await page.reload()
      await expect(page.locator('#dots-color')).toHaveValue('#222222')
      await expect(shapeRadio(page, 'square')).toBeChecked()
    })

    test('stores an uploaded image small, as only its outline is used', async ({ page }) => {
      const file = path.join(tempDir, 'large-shape.png')
      await sharp(Buffer.from(BLOB)).resize(1200).png().toFile(file)
      await shapeRadio(page, 'custom').check()
      const fileChooserPromise = page.waitForEvent('filechooser')
      await page.locator('#upload-shape-image').click()
      await (await fileChooserPromise).setFiles(file)
      await expect(decoys(page)).toHaveCount(1)
      const stored = await page.locator('#shape-image-url').inputValue()
      const { width, height } = await sharp(
        Buffer.from(stored.slice(stored.indexOf(',') + 1), 'base64')
      ).metadata()
      expect([width, height]).toEqual([256, 256])
    })
  })

  test.describe('custom shapes it cannot use', () => {
    test('draws a square for a shape with too little room, and says why', async ({ page }) => {
      await shapeRadio(page, 'custom').check()
      await page.locator('#shape-image-url').fill(THIN_BAR)
      await expect(page.locator('#custom-shape-hint')).toHaveText(TOO_LITTLE_ROOM_HINT)
      await expect(decoys(page)).toHaveCount(0)
    })

    test('draws a square for an image it cannot read, and reads it when Custom is clicked again', async ({
      page
    }) => {
      const site = await serveRemoteShape(page)
      await shapeRadio(page, 'custom').check()
      await page.locator('#shape-image-url').fill(REMOTE_SHAPE)
      await expect(page.locator('#custom-shape-hint')).toHaveText(CANT_READ_REMOTE_HINT)
      await expect(decoys(page)).toHaveCount(0)

      site.readable = true
      await shapeRadio(page, 'custom').click()
      await expect(decoys(page)).toHaveCount(1)
      await expect(page.locator('#custom-shape-hint')).toBeEmpty()
    })

    test('reads an image it could not read again when a config chooses Custom again', async ({
      page
    }) => {
      const site = await serveRemoteShape(page)
      await shapeRadio(page, 'custom').check()
      await page.locator('#shape-image-url').fill(REMOTE_SHAPE)
      await expect(page.locator('#custom-shape-hint')).toHaveText(CANT_READ_REMOTE_HINT)
      await shapeRadio(page, 'square').check()

      site.readable = true
      await loadConfigFile(page, { shape: 'custom', shapeOptions: { image: REMOTE_SHAPE } })
      await expect(decoys(page)).toHaveCount(1)
      await expect(page.locator('#custom-shape-hint')).toBeEmpty()
    })

    test('reads a typed address once typing pauses, not at every keystroke', async ({ page }) => {
      const site = await serveRemoteShape(page)
      site.readable = true
      await shapeRadio(page, 'custom').check()
      await page.locator('#shape-image-url').pressSequentially(REMOTE_SHAPE)
      await expect(decoys(page)).toHaveCount(1)
      expect(site.requests).toBe(1)
    })

    test("draws a square for an address that doesn't say it is an image, and says why", async ({
      page
    }) => {
      await shapeRadio(page, 'custom').check()
      await page.locator('#shape-image-url').fill(blobPng.replace('data:image/png', 'data:'))
      await expect(page.locator('#custom-shape-hint')).toHaveText("Can't read this image's shape.")
      await expect(decoys(page)).toHaveCount(0)
      expect((await savedConfig(page)).props).not.toHaveProperty('shape')
    })

    test('says when it takes the white of an image as the outside', async ({ page }) => {
      await shapeRadio(page, 'custom').check()
      await page.locator('#shape-image-url').fill(OPAQUE_LOGO)
      await expect(page.locator('#custom-shape-hint')).toHaveText(NO_TRANSPARENCY_HINT)
      await expect(decoys(page)).toHaveCount(1)
    })
  })

  test.describe('scanning an export', () => {
    const CASES: { name: string; props: () => Record<string, unknown> }[] = [
      { name: 'circle, square dots', props: () => ({ shape: 'circle' }) },
      {
        name: 'heart, round dots',
        props: () => ({ shape: 'heart', dotsOptions: { color: '#be123c', type: 'dots' } })
      },
      {
        name: 'triangle, extra-rounded dots',
        props: () => ({
          shape: 'triangle',
          dotsOptions: { color: '#111827', type: 'extra-rounded' },
          cornersSquareOptions: { color: '#111827', type: 'extra-rounded' },
          cornersDotOptions: { color: '#111827', type: 'dot' }
        })
      },
      {
        name: 'heart with a logo',
        props: () => ({
          shape: 'heart',
          image: OPAQUE_LOGO,
          qrOptions: { errorCorrectionLevel: 'H' }
        })
      },
      {
        name: 'custom star outline',
        props: () => ({ shape: 'custom', shapeOptions: { image: STAR_OUTLINE } })
      },
      {
        name: 'custom PNG with transparency',
        props: () => ({ shape: 'custom', shapeOptions: { image: blobPng } })
      }
    ]
    for (const { name, props } of CASES) {
      test(name, async ({ page }) => {
        const config = props()
        await loadConfigFile(page, config)
        await expect(shapeRadio(page, config.shape as string)).toBeChecked()
        await expect(decoys(page)).toHaveCount(1)
        // The app takes up the data after a debounce. Rather than wait and
        // hope its timer has fired, move the clock past it; the data then
        // shows up in the config the app saves as it changes.
        await page.clock.fastForward(DATA_DEBOUNCE)
        await expect
          .poll(() =>
            page.evaluate(
              () => JSON.parse(localStorage.getItem('qrCodeConfig') ?? 'null')?.props.data
            )
          )
          .toBe(DATA)
        const png = await download(page, '#download-qr-image-button-png')
        expect(await decode(png)).toEqual({ jsQR: DATA, zxing: DATA })
      })
    }
  })

  // A custom shape is read from its image in the browser, and kept out of the
  // saved config: every way out of the app must still draw it.
  test.describe('drawing a custom shape', () => {
    async function loadCustomShape(page: Page) {
      await loadConfigFile(page, { shape: 'custom', shapeOptions: { image: blobPng } })
      await expect(decoys(page)).toHaveCount(1)
    }

    test('draws it in the preview, copy and every download', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      // A square code has its finder in the corner; the blob leaves it blank.
      await loadConfigFile(page, {})
      await expect(shapeRadio(page, 'square')).toBeChecked()
      expect(await isCornerBlank(await screenshotPreview(page))).toBe(false)

      await loadCustomShape(page)
      const drawn = {
        preview: await screenshotPreview(page),
        copy: await copyImage(page),
        png: await download(page, '#download-qr-image-button-png'),
        jpg: await download(page, '#download-qr-image-button-jpg')
      }
      for (const [output, image] of Object.entries(drawn)) {
        expect.soft(await isCornerBlank(image), output).toBe(true)
      }
      const svg = await download(page, '#download-qr-image-button-svg')
      expect(svg.toString()).toContain('qr-shape-fill')
    })

    test('draws it in batch exports', async ({ page }) => {
      await loadCustomShape(page)
      await page.getByRole('button', { name: /batch export/i }).click()
      const csv = path.join(tempDir, `batch-${fileCount++}.csv`)
      fs.writeFileSync(csv, 'url\nhttps://example.com/batch\n')
      const fileChooserPromise = page.waitForEvent('filechooser')
      await page.locator('button[aria-label*="Choose a CSV file"]').click()
      await (await fileChooserPromise).setFiles(csv)
      await expect(page.locator('text=/\\d+ \\/ \\d+/')).toBeVisible()

      for (const format of ['png', 'jpg', 'svg']) {
        const zip = await JSZip.loadAsync(
          await download(page, `#download-qr-image-button-${format}`)
        )
        const files = Object.values(zip.files).filter((file) => !file.dir)
        expect(files).toHaveLength(1)
        const image = Buffer.from(await files[0].async('uint8array'))
        if (format === 'svg') {
          expect.soft(image.toString(), 'batch svg').toContain('qr-shape-fill')
        } else {
          expect.soft(await isCornerBlank(image), `batch ${format}`).toBe(true)
        }
      }
    })
  })

  test.describe('drawing just the shape', () => {
    const BACKGROUND = '#ffcc00'
    // RGBA of one pixel of an image, x and y as fractions of its size.
    async function pixel(image: Buffer, x: number, y: number) {
      const { data, info } = await sharp(image)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      const i = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 4
      return [...data.subarray(i, i + 4)]
    }

    test('fills only the shape: transparent around it in PNG and SVG, white in JPG', async ({
      page
    }) => {
      // A circle with a margin: its left edge, halfway down, is margin.
      await loadConfigFile(page, { shape: 'circle', margin: 2 }, BACKGROUND)
      await expect(decoys(page)).toHaveCount(1)
      const png = await download(page, '#download-qr-image-button-png')
      expect(await pixel(png, 0.01, 0.01)).toEqual([0, 0, 0, 0])
      expect(await pixel(png, 0.01, 0.5)).toEqual([255, 204, 0, 255])
      const jpg = await download(page, '#download-qr-image-button-jpg')
      const [r, g, b] = await pixel(jpg, 0.01, 0.01)
      expect(Math.min(r, g, b)).toBeGreaterThan(245)
      const svg = (await download(page, '#download-qr-image-button-svg')).toString()
      expect(svg).toMatch(/<path class="qr-bg" fill="#ffcc00"/)
      expect(svg).not.toMatch(/<rect[^>]*fill="#ffcc00"/)
    })

    test('shows just the shape in the preview, with no square or rounded corners', async ({
      page
    }) => {
      const preview = page.locator('#element-to-export')
      await loadConfigFile(page, {}, BACKGROUND)
      await expect(preview).toHaveCSS('background-color', 'rgb(255, 204, 0)')
      await shapeRadio(page, 'heart').check()
      await expect(preview).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      await expect(preview).toHaveCSS('border-radius', '0px')
      await expect(preview.locator('path.qr-bg')).toHaveAttribute('fill', BACKGROUND)
    })

    test('hides Border radius for a shape, which has no corners to round', async ({ page }) => {
      await expect(page.locator('#border-radius')).toBeVisible()
      await shapeRadio(page, 'triangle').check()
      await expect(page.locator('#border-radius')).toBeHidden()
      await shapeRadio(page, 'square').check()
      await expect(page.locator('#border-radius')).toBeVisible()
    })
  })

  test('warns that the export is too small sooner with a shape', async ({ page }) => {
    // At 200 px this code has about 7 px per module as a square, 3 in a triangle.
    await loadConfigFile(page, { width: 200, height: 200 })
    await expect(shapeRadio(page, 'square')).toBeChecked()
    await expect(page.locator('#export-size-warning')).toHaveCount(0)
    await shapeRadio(page, 'triangle').check()
    await expect(page.locator('#export-size-warning')).toBeVisible()
  })

  test("the export-size warning doesn't move the settings", async ({ page }) => {
    // The warning is wider than the preview; it must wrap instead of widening
    // the preview's column, which would push the whole settings column aside.
    await page.setViewportSize({ width: 1400, height: 900 })
    await loadConfigFile(page, { width: 200, height: 200 })
    const settings = page.locator('#qr-shape-settings')
    const before = await settings.boundingBox()
    await shapeRadio(page, 'triangle').check()
    await expect(page.locator('#export-size-warning')).toBeVisible()
    expect(await settings.boundingBox()).toEqual(before)
  })

  test.describe('choosing Custom', () => {
    const field = (page: Page) => page.locator('#custom-shape-field')

    test('scrolls to the image field and flashes it when it is out of view', async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 })
      // Clicked where it is, at the bottom of the page, without scrolling to it first.
      await shapeRadio(page, 'custom').evaluate((radio: HTMLInputElement) => radio.click())
      await expect(field(page)).toBeInViewport({ ratio: 1 })
      await expect(field(page)).toHaveClass(/field-highlight/)
      // The flash ends on its own.
      await expect(field(page)).not.toHaveClass(/field-highlight/, { timeout: 5000 })
    })

    test('leaves the page where it is when the field is already in view', async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 900 })
      await page.locator('#qr-shape-settings').evaluate((el) => el.scrollIntoView())
      const scrollY = await page.evaluate(() => window.scrollY)
      await shapeRadio(page, 'custom').check()
      await expect(field(page)).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
      await expect(field(page)).not.toHaveClass(/field-highlight/)
    })
  })

  test('explains custom shapes on hover', async ({ page }) => {
    const note = page.getByText(/^Use an image of the shape/)
    await expect(
      page.locator('.radio', { has: shapeRadio(page, 'custom') }).locator('#custom-shape-info')
    ).toBeVisible()
    await page.locator('#custom-shape-info').hover()
    await expect(note).toBeVisible()
    await page.mouse.move(0, 0)
    await expect(note).toBeHidden()
  })

  test('shows the quiet-zone tip on the margin only for a code drawn as a square', async ({
    page
  }) => {
    const tip = page.getByText(/^Suggested: 4 modules/)
    await page.locator('#margin').focus()
    await expect(tip).toBeVisible()
    await page.locator('#margin').blur()
    // With a shape, the margin goes around the whole shape, not the code.
    await shapeRadio(page, 'circle').check()
    await page.locator('#margin').focus()
    await expect(tip).toHaveCount(0)
    await page.locator('#margin').blur()
    // A custom shape it can't use is drawn as a square.
    await shapeRadio(page, 'custom').check()
    await page.locator('#shape-image-url').fill(THIN_BAR)
    await expect(page.locator('#custom-shape-hint')).toHaveText(TOO_LITTLE_ROOM_HINT)
    await page.locator('#margin').focus()
    await expect(tip).toBeVisible()
  })

  for (const [name, shape] of [
    ['Game day circle', 'circle'],
    ['Valentine heart', 'heart'],
    ['Safety triangle', 'triangle'],
    ['Speech bubble', 'custom']
  ]) {
    test(`the ${name} preset draws its shape and scans at its own size`, async ({ page }) => {
      await page.locator('#data').fill(DATA)
      await page.getByLabel('Select QR code preset').first().click()
      await page
        .getByRole('group', { name: 'Shapes' })
        .getByRole('option', { name, exact: true })
        .click()
      await expect(shapeRadio(page, shape)).toBeChecked()
      await expect(page.locator('#export-size-warning')).toBeHidden()
      // The new data and a custom shape's image each take a moment to load.
      await expect
        .poll(async () => {
          const png = await download(page, '#download-qr-image-button-png')
          return (await isCornerBlank(png)) && (await decode(png)).jsQR
        })
        .toBe(DATA)
    })
  }

  test('a design without a background leaves a colour to turn it back on with', async ({
    page
  }) => {
    await loadConfigFile(page, {}, 'transparent')
    await expect(page.locator('#with-background')).not.toBeChecked()
    await page.locator('#with-background').check()
    await expect(page.locator('#background-color')).toHaveValue('#ffffff')
    // Another preset brings its own background.
    await page.locator('#with-background').uncheck()
    await page.getByLabel('Select QR code preset').first().click()
    await page.getByRole('option', { name: 'Safety triangle', exact: true }).click()
    await expect(page.locator('#with-background')).toBeChecked()
    await expect(page.locator('#background-color')).toHaveValue('#facc15')
  })

  test('Try example fills in the address of a shape and draws it', async ({ page }) => {
    // It comes with the app, so it also works on a network without internet access.
    await page.route(/^https:/, (route) => route.abort())
    await shapeRadio(page, 'custom').check()
    await page.getByRole('button', { name: 'Try example' }).click()
    await expect(page.locator('#shape-image-url')).toHaveValue(/^http:.*\/shapes\/tux\.svg$/)
    await expect.poll(async () => isCornerBlank(await screenshotPreview(page))).toBe(true)
    await expect(page.locator('#custom-shape-hint')).toBeEmpty()
  })

  test('the dice picks another preset each time, and stays in place', async ({ page }) => {
    const dice = page.getByRole('button', { name: 'Randomize style' })
    const preset = page.getByRole('combobox', { name: 'Select QR code preset' })
    const before = await dice.boundingBox()
    let name = await preset.innerText()
    for (let i = 0; i < 6; i++) {
      await dice.click()
      await expect(preset).not.toHaveText(name)
      name = await preset.innerText()
      expect((await dice.boundingBox())!.x).toBe(before!.x)
    }
  })

  test('the dice leaves the frame and the page where they are', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Frame settings' }).click()
    await page.locator('#show-frame').check()
    await page.locator('#frame-text').fill('Our own caption')
    const dice = page.getByRole('button', { name: 'Randomize style' })
    await dice.scrollIntoViewIfNeeded()
    const before = await dice.boundingBox()
    for (let i = 0; i < 4; i++) {
      await dice.click()
      expect(await dice.boundingBox()).toEqual(before)
    }
    await expect(page.locator('#show-frame')).toBeChecked()
    await expect(page.locator('#frame-text')).toHaveValue('Our own caption')
  })
})

test('picking a preset draws its custom shape at once, without a plain square first', async ({
  page
}) => {
  await page.goto('/')
  const select = page.getByLabel('Select QR code preset').first()
  for (const name of ['Open house', 'Purple bell']) {
    // Every drawing of the preview, as it changes.
    await page.evaluate(() => {
      const preview = document.querySelector('#element-to-export')!
      const drawn = new Set<string>()
      Object.assign(window, { drawn })
      new window.MutationObserver(() => drawn.add(preview.querySelector('svg')!.outerHTML)).observe(
        preview,
        { childList: true, subtree: true }
      )
    })
    await select.click()
    await page.getByRole('option', { name, exact: true }).click()
    await expect(select).toHaveText(name)
    await page.waitForTimeout(500)
    const count = await page.evaluate(
      () => (window as unknown as { drawn: Set<string> }).drawn.size
    )
    expect(count, name).toBe(1)
  }
})
