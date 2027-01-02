import { test, expect, type Page } from '@playwright/test'
import { Buffer } from 'buffer'
import { download } from './helpers/capture'
import { serveWebFontsLocally } from './helpers/fonts'

/**
 * A snapshot of the PNG each built-in preset exports. After a change to a
 * preset, or a new one, run this file with `--update-snapshots`.
 */

const QR_CODE_PRESETS = [
  'Plain',
  'PayNow',
  'Game day circle',
  'Valentine heart',
  'Safety triangle',
  'Review star',
  'Purple bell',
  'Open house',
  'Map pin',
  'Speech bubble',
  'Coffee cup',
  'lyqht',
  'GeeksHacking',
  'GovTech - Stack Community',
  'Hackomania 2025',
  'Padlet',
  'Pejuang Kode',
  'SP Digital',
  'Supabase Green',
  'Supabase Purple',
  'UIlicious',
  'Vercel Dark',
  'Vercel Light',
  'Vite Conf 2023',
  'Vue I18n',
  'VueJS'
]

const FRAME_PRESETS = [
  'Plain',
  'Plain dark',
  'Menu Frame',
  'Payment Frame',
  'PayNow Frame',
  'Ticket Frame',
  'WiFi Frame',
  'Review Frame',
  'Wedding Frame'
]

// How long the app waits after a change to the data before it takes it up.
const DATA_DEBOUNCE = 500

// Some presets load their logo from another site. They get this one instead, so
// that the snapshots don't depend on those sites.
const STAND_IN_LOGO =
  "<svg xmlns='http://www.w3.org/2000/svg' width='100' height='100'>" +
  "<rect width='100' height='100' fill='#f59e0b'/><circle cx='50' cy='50' r='30' fill='#2563eb'/></svg>"

/** Exports a PNG once the export stops changing: data and images load after a preset is picked. */
async function exportSettled(page: Page): Promise<Buffer> {
  let png = await download(page, '#download-qr-image-button-png')
  await expect
    .poll(
      async () => {
        const previous = png
        png = await download(page, '#download-qr-image-button-png')
        return png.equals(previous)
      },
      { intervals: [DATA_DEBOUNCE + 100] }
    )
    .toBe(true)
  return png
}

// Strict enough to notice a slightly different colour, or another type of corner dot.
const SNAPSHOT_OPTIONS = { threshold: 0.02, maxDiffPixels: 10 }

const fileName = (preset: string) => `${preset.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`

test.beforeEach(async ({ page }) => {
  await page.route(/^https:/, (route) =>
    route.request().resourceType() === 'image' || route.request().resourceType() === 'fetch'
      ? route.fulfill({
          contentType: 'image/svg+xml',
          headers: { 'access-control-allow-origin': '*' },
          body: STAND_IN_LOGO
        })
      : route.abort()
  )
  await serveWebFontsLocally(page)
  await page.goto('/')
})

test.describe('QR code presets', () => {
  // No text is drawn, so the export is the same on every platform.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    testInfo.snapshotSuffix = ''
  })

  test('every preset in the list has a snapshot', async ({ page }) => {
    await page.getByLabel('Select QR code preset').first().click()
    const names = await page
      .getByRole('group', { name: /^(Default|Payments|Shapes|Community)$/ })
      .getByRole('option')
      .allInnerTexts()
    expect(names.map((name) => name.trim()).sort()).toEqual([...QR_CODE_PRESETS].sort())
  })

  for (const name of QR_CODE_PRESETS) {
    test(`exports ${name}`, async ({ page }) => {
      const select = page.getByLabel('Select QR code preset').first()
      await select.click()
      await page.getByRole('option', { name, exact: true }).click()
      await expect(select).toHaveText(name)
      expect(await exportSettled(page)).toMatchSnapshot(fileName(name), SNAPSHOT_OPTIONS)
    })
  }
})

// Their caption is drawn in a font of the system, also in place of a web font, so
// each platform has its own snapshots.
test.describe('frame presets', () => {
  test.beforeEach(async ({ page }) => {
    await page.getByRole('button', { name: /frame settings/i }).click()
    await page.locator('#show-frame').check()
  })

  test('every preset in the list has a snapshot', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Select frame preset' }).click()
    const names = await page.getByRole('option').allInnerTexts()
    expect(names.map((name) => name.trim()).sort()).toEqual([...FRAME_PRESETS].sort())
  })

  for (const name of FRAME_PRESETS) {
    test(`exports ${name}`, async ({ page }) => {
      const select = page.getByRole('combobox', { name: 'Select frame preset' })
      await select.click()
      await page.getByRole('option', { name, exact: true }).click()
      await expect(select).toHaveText(name)
      expect(await exportSettled(page)).toMatchSnapshot(fileName(name), {
        ...SNAPSHOT_OPTIONS,
        // Fonts are smoothed slightly differently from one Linux machine to another.
        maxDiffPixels: undefined,
        maxDiffPixelRatio: 0.01
      })
    })
  }
})
