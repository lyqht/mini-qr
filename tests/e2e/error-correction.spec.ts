import { test, expect, type Page } from '@playwright/test'
import { Buffer } from 'buffer'
import JSZip from 'jszip'
import { download } from './helpers/capture'
import { errorCorrectionLevelOf } from './helpers/decode'

const SHORT = 'https://example.com'
const LONG = `https://example.com/?q=${'a'.repeat(180)}`

const level = (page: Page, name: 'L' | 'M' | 'Q' | 'H') =>
  page.locator(`#errorCorrectionLevel-${name}`)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test.describe('Single export', () => {
  test('switches to the suggested level when the data field loses focus', async ({ page }) => {
    await expect(level(page, 'Q')).toBeChecked()
    await page.locator('#data').fill(LONG)
    await expect(level(page, 'Q')).toBeChecked()
    await page.locator('#data').blur()
    await expect(level(page, 'M')).toBeChecked()

    await page.locator('#data').fill(SHORT)
    await page.locator('#data').blur()
    await expect(level(page, 'H')).toBeChecked()
  })

  test('keeps a level picked afterwards, until the data changes', async ({ page }) => {
    await page.locator('#data').fill(SHORT)
    // Picking a level is also what takes the focus off the field.
    await level(page, 'L').click()
    await expect(level(page, 'L')).toBeChecked()

    await page.locator('#data').focus()
    await page.locator('#data').blur()
    await expect(level(page, 'L')).toBeChecked()

    const select = page.getByLabel('Select QR code preset').first()
    await select.click()
    await page.getByRole('option', { name: 'Open house', exact: true }).click()
    await expect(select).toHaveText('Open house')
    await expect(page.locator('#qr-shape-custom')).toBeChecked()
    await expect(level(page, 'L')).toBeChecked()

    await page.locator('#data').fill(LONG)
    await page.locator('#data').blur()
    await expect(level(page, 'M')).toBeChecked()
  })

  test('never suggests a level that a logo would raise', async ({ page }) => {
    const select = page.getByLabel('Select QR code preset').first()
    await select.click()
    await page.getByRole('option', { name: 'lyqht', exact: true }).click()
    await expect(page.locator('#image-url')).not.toHaveValue('')
    await page.locator('#data').fill(LONG)
    await page.locator('#data').blur()
    await expect(level(page, 'Q')).toBeChecked()
    await expect(level(page, 'Q')).toHaveAttribute('aria-describedby', 'recommended-text')
  })

  test('uses the suggested level for data from a template', async ({ page }) => {
    await page.getByRole('button', { name: 'Data templates' }).click()
    await page.locator('#dataType').selectOption('url')
    await page.locator('#urlData').fill(LONG)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('#data')).toHaveValue(LONG)
    await expect(level(page, 'M')).toBeChecked()
  })

  test('a loaded config keeps its own level', async ({ page }) => {
    await page.locator('#data').fill(SHORT)
    await level(page, 'L').click()
    const config = await download(page, '#save-qr-code-config-button')
    await level(page, 'H').click()

    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.locator('#load-qr-code-config-button').click()
    await (
      await fileChooserPromise
    ).setFiles({ name: 'config.json', mimeType: 'application/json', buffer: config })
    await expect(level(page, 'L')).toBeChecked()
  })
})

test.describe('Batch export', () => {
  const uploadRows = async (page: Page) => {
    await page.getByRole('button', { name: 'Batch export' }).click()
    await page.locator('input[type="file"]').setInputFiles({
      name: 'batch.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(`url,frameText,fileName\n${SHORT},,short\n${LONG},,long\n`)
    })
    await expect(page.getByText('1 / 2')).toBeVisible()
  }
  const exportedLevels = async (page: Page) => {
    const zip = await JSZip.loadAsync(await download(page, '#download-qr-image-button-png'))
    const levelIn = async (file: string) =>
      errorCorrectionLevelOf(await zip.file(file)!.async('nodebuffer'))
    return { short: await levelIn('short.png'), long: await levelIn('long.png') }
  }

  test('uses the suggested level for each row', async ({ page }) => {
    await page.locator('#width').fill('600')
    await uploadRows(page)
    await expect(level(page, 'H')).toBeChecked()
    await page.getByRole('button', { name: '>', exact: true }).click()
    await expect(level(page, 'M')).toBeChecked()
    expect(await exportedLevels(page)).toEqual({ short: 'H', long: 'M' })
  })

  test('uses a level picked after the upload for every row', async ({ page }) => {
    await page.locator('#width').fill('600')
    await uploadRows(page)
    await level(page, 'Q').click()
    await page.getByRole('button', { name: '>', exact: true }).click()
    await expect(level(page, 'Q')).toBeChecked()
    expect(await exportedLevels(page)).toEqual({ short: 'Q', long: 'Q' })
  })
})
