import { test, expect, type Page } from '@playwright/test'
import { Buffer } from 'buffer'
import fs from 'fs'
import os from 'os'
import path from 'path'
import sharp from 'sharp'
import jsQR from 'jsqr'
import JSZip from 'jszip'
// A CommonJS package: Node's ES module loader only sees its default export.
import zxing from '@zxing/library'

const { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } = zxing

// imageOptions.hideBackgroundDots, as the "Clear logo space" options show it.
const MODES = [
  { value: false, label: 'None' },
  { value: true, label: 'Rectangle' },
  { value: 'shape', label: 'Shape' }
] as const

// An opaque logo: a blue disc with a white cross, on a white square. With
// nothing cleared, it covers the dots behind it.
const OPAQUE_LOGO =
  'data:image/svg+xml,' +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'>" +
      "<rect width='100' height='100' fill='#ffffff'/>" +
      "<circle cx='50' cy='50' r='40' fill='#1d4ed8'/>" +
      "<path d='M50 28v44M28 50h44' stroke='#ffffff' stroke-width='12'/></svg>"
  )

interface ConfigOptions {
  data?: string
  errorCorrectionLevel?: 'Q' | 'H'
  imageSize?: number
  // Written to the file as it is, or left out when `omit` is set.
  hideBackgroundDots?: unknown
  omitHideBackgroundDots?: boolean
  background?: string
}

// A config file as the app saves it.
function buildConfig(options: ConfigOptions = {}) {
  const imageOptions: Record<string, unknown> = { margin: 0, imageSize: options.imageSize ?? 0.4 }
  if (!options.omitHideBackgroundDots) {
    imageOptions.hideBackgroundDots = options.hideBackgroundDots
  }
  return {
    props: {
      data: options.data ?? 'https://example.com/',
      image: OPAQUE_LOGO,
      width: 300,
      height: 300,
      margin: 0,
      imageOptions,
      dotsOptions: { color: '#111827', type: 'square' },
      cornersSquareOptions: { color: '#111827', type: 'square' },
      cornersDotOptions: { color: '#111827', type: 'square' },
      qrOptions: { errorCorrectionLevel: options.errorCorrectionLevel ?? 'Q' }
    },
    style: { borderRadius: '0px', background: options.background ?? '#ffffff' },
    frame: null
  }
}

let tempDir: string
let fileCount = 0

async function loadConfigFile(page: Page, options: ConfigOptions) {
  const file = path.join(tempDir, `config-${fileCount++}.json`)
  fs.writeFileSync(file, JSON.stringify(buildConfig(options)))
  const fileChooserPromise = page.waitForEvent('filechooser')
  await page.locator('#load-qr-code-config-button').click()
  await (await fileChooserPromise).setFiles(file)
}

const modeRadio = (page: Page, label: string) => page.locator(`#logo-clear-mode-${label}`)

async function download(page: Page, button: string): Promise<Buffer> {
  const downloadPromise = page.waitForEvent('download')
  await page.locator(button).click()
  return fs.readFileSync(await (await downloadPromise).path())
}

/** Clicks Copy and returns the PNG it put on the clipboard. */
async function copyImage(page: Page): Promise<Buffer> {
  // Empty the clipboard first, so an earlier copy can't be read back.
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await page.locator('#copy-qr-image-button').click()
  let png: number[] | null = null
  await expect
    .poll(async () => {
      png = await page.evaluate(async () => {
        for (const item of await navigator.clipboard.read()) {
          if (!item.types.includes('image/png')) continue
          return Array.from(new Uint8Array(await (await item.getType('image/png')).arrayBuffer()))
        }
        return null
      })
      return png !== null
    })
    .toBe(true)
  return Buffer.from(png ?? [])
}

/**
 * The preview, without its outermost pixels: it can sit at a fractional
 * position, and the screenshot then takes in a column of the page around it.
 */
async function screenshotPreview(page: Page): Promise<Buffer> {
  const screenshot = await page.locator('#element-to-export').screenshot()
  const { width = 0, height = 0 } = await sharp(screenshot).metadata()
  return sharp(screenshot)
    .extract({ left: 1, top: 1, width: width - 2, height: height - 2 })
    .png()
    .toBuffer()
}

/** Pixels whose red, green and blue are all 240 or more, in any image sharp reads. */
async function countWhitePixels(image: Buffer): Promise<number> {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true })
  let white = 0
  for (let i = 0; i < data.length; i += info.channels) {
    if (data[i] >= 240 && data[i + 1] >= 240 && data[i + 2] >= 240) white++
  }
  return white
}

/**
 * Reads a PNG with jsQR and with ZXing; null for a decoder that finds nothing.
 * The exports here have no margin, so a quiet zone is added first, as any
 * printed or displayed code has one.
 */
async function decode(png: Buffer): Promise<{ jsQR: string | null; zxing: string | null }> {
  const { width = 0 } = await sharp(png).metadata()
  const quiet = Math.round(width / 8)
  const image = sharp(png)
    .flatten({ background: '#ffffff' })
    .extend({ top: quiet, bottom: quiet, left: quiet, right: quiet, background: '#ffffff' })
  const rgba = await image.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const grey = await image.clone().toColourspace('b-w').raw().toBuffer({ resolveWithObject: true })

  const fromJsQR = jsQR(new Uint8ClampedArray(rgba.data), rgba.info.width, rgba.info.height)
  let fromZxing: string | null = null
  try {
    const luminance = new RGBLuminanceSource(
      new Uint8ClampedArray(grey.data),
      grey.info.width,
      grey.info.height
    )
    fromZxing = new QRCodeReader()
      .decode(new BinaryBitmap(new HybridBinarizer(luminance)))
      .getText()
  } catch {
    // ZXing throws when it finds no code.
  }
  return { jsQR: fromJsQR?.data ?? null, zxing: fromZxing }
}

test.describe('Clear logo space', () => {
  // Each worker gets its own directory, so one worker's cleanup can't race
  // another's tests.
  test.beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-qr-logo-clear-'))
  })

  test.afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true })
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test.describe('loading a config', () => {
    for (const mode of MODES) {
      test(`selects ${mode.label} for hideBackgroundDots: ${JSON.stringify(mode.value)}`, async ({
        page
      }) => {
        // Start from a different mode, so the load has something to change.
        const other = mode.value === false ? true : false
        await loadConfigFile(page, { hideBackgroundDots: other })
        await expect(modeRadio(page, other ? 'Rectangle' : 'None')).toBeChecked()

        await loadConfigFile(page, { hideBackgroundDots: mode.value })
        await expect(modeRadio(page, mode.label)).toBeChecked()
      })
    }

    test('selects Rectangle for a value it does not offer, or none', async ({ page }) => {
      const cases: [string, ConfigOptions][] = [
        ['"foo"', { hideBackgroundDots: 'foo' }],
        ['1', { hideBackgroundDots: 1 }],
        ['null', { hideBackgroundDots: null }],
        ['no hideBackgroundDots', { omitHideBackgroundDots: true }]
      ]
      for (const [name, options] of cases) {
        await loadConfigFile(page, { hideBackgroundDots: false })
        await expect(modeRadio(page, 'None'), `before ${name}`).toBeChecked()

        await loadConfigFile(page, options)
        await expect(modeRadio(page, 'Rectangle'), name).toBeChecked()
        for (const label of ['None', 'Shape']) {
          await expect(modeRadio(page, label), name).not.toBeChecked()
        }
      }
    })

    test('reads the setting from local storage the same way', async ({ page }) => {
      const restore = async (options: ConfigOptions) => {
        await page.evaluate(
          (config) => localStorage.setItem('qrCodeConfig', JSON.stringify(config)),
          buildConfig(options)
        )
        await page.reload()
      }
      await restore({ hideBackgroundDots: false })
      await expect(modeRadio(page, 'None')).toBeChecked()
      await restore({ hideBackgroundDots: 'foo' })
      await expect(modeRadio(page, 'Rectangle')).toBeChecked()
    })
  })

  // The config that is saved holds the user's settings (qrCodeProps). What is
  // drawn adds what Shape derives from the logo (renderedQRCodeProps): its mask
  // and, for an opaque logo, a copy with the white made transparent. That copy
  // is how these tests tell the two apart: on a tinted background, Rectangle
  // shows the logo's white square, while anything drawn with Shape has no
  // white at all. An output with white in it would be drawn without Shape.
  test.describe('keeping the saved config apart from what is drawn', () => {
    const TINT = '#fde68a'
    const NO_TRANSPARENCY_HINT = 'No transparency — treating white as transparent'

    async function loadShape(page: Page) {
      await loadConfigFile(page, { hideBackgroundDots: 'shape', background: TINT })
      await expect(modeRadio(page, 'Shape')).toBeChecked()
      // Shape has read the logo and made its copy.
      await expect(page.getByText(NO_TRANSPARENCY_HINT)).toBeVisible()
    }

    function expectSavedAsLoaded(config: ReturnType<typeof buildConfig>, where: string) {
      expect(config.props.image, where).toBe(OPAQUE_LOGO)
      expect(config.props.imageOptions, where).toMatchObject({ hideBackgroundDots: 'shape' })
      expect(config.props.imageOptions, where).not.toHaveProperty('mask')
    }

    test('saves the setting, not what Shape derives from the logo', async ({ page }) => {
      await loadShape(page)

      const file = await download(page, '#save-qr-code-config-button')
      expectSavedAsLoaded(JSON.parse(file.toString('utf8')), 'downloaded config')

      // Local storage is written whenever a setting changes: change one now
      // that Shape has read the logo.
      await page.locator('#dots-color').fill('#222222')
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('qrCodeConfig')))
        .toContain('#222222')
      const stored = await page.evaluate(() => localStorage.getItem('qrCodeConfig'))
      expectSavedAsLoaded(JSON.parse(stored ?? 'null'), 'local storage')
    })

    test('draws Shape in the preview, copy and every download', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      const draw = async () => ({
        preview: await screenshotPreview(page),
        copy: await copyImage(page),
        png: await download(page, '#download-qr-image-button-png'),
        jpg: await download(page, '#download-qr-image-button-jpg'),
        svg: await download(page, '#download-qr-image-button-svg')
      })

      await loadConfigFile(page, { hideBackgroundDots: true, background: TINT })
      await expect(modeRadio(page, 'Rectangle')).toBeChecked()
      await page.waitForTimeout(800) // Let the preview settle
      const rectangle = await draw()
      await loadShape(page)
      await page.waitForTimeout(800)
      const shape = await draw()

      for (const output of Object.keys(shape) as (keyof typeof shape)[]) {
        // Rectangle draws the logo as it is, white square and all...
        expect
          .soft(await countWhitePixels(rectangle[output]), `${output} with Rectangle`)
          .toBeGreaterThan(100)
        // ...and Shape draws its copy without the white.
        expect.soft(await countWhitePixels(shape[output]), `${output} with Shape`).toBe(0)
      }
    })

    test('draws Shape in batch exports', async ({ page }) => {
      await loadShape(page)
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
        expect(files[0].name).toMatch(new RegExp(`\\.${format}$`))
        const image = Buffer.from(await files[0].async('uint8array'))
        expect.soft(await countWhitePixels(image), `batch ${format}`).toBe(0)
      }
    })
  })

  test.describe('scanning an export with an opaque logo', () => {
    const DATA = [
      'https://example.com/',
      'https://example.com/a/longer/path/to/push/the/code/up/a/few/versions?utm_source=e2e&utm_medium=qr'
    ]
    // The default logo size, and the largest the editor allows.
    const SIZES = [0.4, 0.5]

    // Codes with a logo are encoded at Q or better (L and M are raised to Q),
    // so Q and H are every level a code with a logo can have.
    for (const errorCorrectionLevel of ['Q', 'H'] as const) {
      for (const mode of MODES) {
        test(`${mode.label} at ${errorCorrectionLevel}`, async ({ page }) => {
          for (const imageSize of SIZES) {
            for (const data of DATA) {
              await loadConfigFile(page, {
                data,
                errorCorrectionLevel,
                imageSize,
                hideBackgroundDots: mode.value
              })
              await expect(page.locator('#data')).toHaveValue(data)
              await expect(modeRadio(page, mode.label)).toBeChecked()
              if (mode.value === 'shape') {
                // Shape follows the logo once its pixels are read. The logo is
                // opaque, so its white is treated as transparent.
                await expect(
                  page.getByText('No transparency — treating white as transparent')
                ).toBeVisible()
              }
              await page.waitForTimeout(800) // Let the debounced data reach the export

              const downloadPromise = page.waitForEvent('download')
              await page.locator('#download-qr-image-button-png').click()
              const download = await downloadPromise
              const png = fs.readFileSync(await download.path())

              expect
                .soft(await decode(png), `logo size ${imageSize}, ${data.length} characters`)
                .toEqual({ jsQR: data, zxing: data })
            }
          }
        })
      }
    }
  })
})
