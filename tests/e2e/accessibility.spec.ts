import { test, expect } from '@playwright/test'
import { Buffer } from 'buffer'

test.describe('Accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await page.goto('/')
  })

  test('each group of radio buttons is one group, with one tab stop', async ({ page }) => {
    const groups = await page.$$eval('input[type=radio]', (radios) =>
      radios.map((radio) => ({ id: radio.id, name: (radio as HTMLInputElement).name }))
    )
    for (const { id, name } of groups) expect.soft(name, `#${id} has a group name`).not.toBe('')

    // Tab leaves the group instead of stepping through its options.
    await page.locator('input[name=dots-type]:checked').focus()
    await page.keyboard.press('Tab')
    await expect(page.locator(':focus')).not.toHaveAttribute('name', 'dots-type')
    // Arrow keys move within it, and choose.
    await page.locator('#dotsOptionsType-rounded').focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('#dotsOptionsType-classy')).toBeFocused()
    await expect(page.locator('#dotsOptionsType-classy')).toBeChecked()
  })

  test('the export mode buttons say which one is on', async ({ page }) => {
    const single = page.getByRole('button', { name: 'Single export' })
    const batch = page.getByRole('button', { name: 'Batch export' })
    await expect(single).toHaveAttribute('aria-pressed', 'true')
    await expect(batch).toHaveAttribute('aria-pressed', 'false')
    await batch.click()
    await expect(single).toHaveAttribute('aria-pressed', 'false')
    await expect(batch).toHaveAttribute('aria-pressed', 'true')
  })

  test('buttons are named after the text they show', async ({ page }) => {
    // Speech control users say what they see to click it.
    await expect(page.getByRole('button', { name: 'Data templates' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^TXT: / })).toBeVisible()
    await expect(
      page.locator('footer').getByRole('button', { name: /^v.* View changelog$/ })
    ).toBeVisible()
  })

  test('each settings section is a single, named region', async ({ page }) => {
    await expect(page.getByRole('region', { name: 'QR code settings' })).toHaveCount(1)
  })

  for (const { name, open, dialog } of [
    { name: 'data templates', open: /^Data templates$/, dialog: 'Data to encode' },
    { name: 'text export', open: /^TXT: /, dialog: 'Export as text' }
  ]) {
    test(`the ${name} pop-up holds the keyboard focus until Escape closes it`, async ({ page }) => {
      const button = page.getByRole('button', { name: open })
      await button.focus()
      await page.keyboard.press('Enter')

      const popUp = page.getByRole('dialog', { name: dialog })
      const focusInside = popUp.locator(':focus')
      await expect(focusInside).toBeVisible()
      const buttons = await popUp.locator('button, input, select, textarea').count()
      for (let i = 0; i <= buttons; i++) {
        await page.keyboard.press('Tab')
        await expect(focusInside).toBeVisible()
      }

      await page.keyboard.press('Escape')
      await expect(popUp).toBeHidden()
      await expect(button).toBeFocused()
    })
  }

  test('clicking next to a pop-up closes it', async ({ page }) => {
    await page.getByRole('button', { name: 'Data templates' }).click()
    const popUp = page.getByRole('dialog', { name: 'Data to encode' })
    await expect(popUp).toBeVisible()
    await page.mouse.click(20, 450)
    await expect(popUp).toBeHidden()
  })

  test('copying as text is announced', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.getByRole('button', { name: /^TXT: / }).click()
    const popUp = page.getByRole('dialog', { name: 'Export as text' })
    await popUp.getByRole('button', { name: 'Copy to clipboard' }).first().click()
    await expect(popUp.locator('[aria-live]')).toHaveText('Copied')
  })

  test('the preset list has a name', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Select QR code preset' }).click()
    await expect(page.getByRole('dialog', { name: 'Select QR code preset' })).toBeVisible()
  })

  test('the Create and Scan buttons say which one is on', async ({ page }) => {
    const create = page.getByRole('button', { name: 'Switch to Create Mode' })
    const scan = page.getByRole('button', { name: 'Switch to Scan Mode' })
    await expect(create).toHaveAttribute('aria-pressed', 'true')
    await expect(scan).toHaveAttribute('aria-pressed', 'false')
    await scan.click()
    await expect(create).toHaveAttribute('aria-pressed', 'false')
    await expect(scan).toHaveAttribute('aria-pressed', 'true')
  })

  test('a batch export is announced, and its preview buttons have names', async ({ page }) => {
    await page.getByRole('button', { name: 'Batch export' }).click()
    const announcement = (text: string) => page.locator('[aria-live].sr-only', { hasText: text })
    const upload = async (csv: string) => {
      const fileChooser = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: /^Upload a CSV file/ }).click()
      await (
        await fileChooser
      ).setFiles({ name: 'data.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
    }

    const rows = [1, 2, 3, 4, 5].map((n) => `https://example.com/${n}`)
    await upload(['url', ...rows].join('\n'))
    await page.getByRole('button', { name: 'Next row' }).click()
    await expect(page.locator('[aria-live]', { hasText: '2 / 5' })).toBeVisible()
    await page.getByRole('button', { name: 'Previous row' }).click()
    await expect(page.locator('[aria-live]', { hasText: '1 / 5' })).toBeVisible()

    await page.locator('#download-qr-image-button-png').click()
    await expect(announcement('Creating QR codes...')).toHaveCount(1)
    await expect(announcement('2 / 5 QR codes have been created.')).toHaveCount(1)
    await expect(announcement('QR codes have been successfully exported.')).toHaveCount(1, {
      timeout: 15000
    })
  })

  test('a scan result and a scan error are announced', async ({ page }) => {
    await page.getByRole('button', { name: 'Switch to Scan Mode' }).click()
    const announcement = page.locator('[aria-live].sr-only')
    const file = page.locator('input[type=file]')
    await file.setInputFiles('tests/e2e/fixtures/frame-bg-blue.png')
    await expect(announcement).toHaveText(/\S/)
    await file.setInputFiles('tests/e2e/fixtures/test-qrcode.png')
    await expect(announcement).toHaveText('QR Code Content: Test QR Data')
  })

  test('the keyboard opens the scan file picker once', async ({ page }) => {
    await page.getByRole('button', { name: 'Switch to Scan Mode' }).click()
    let opened = 0
    page.on('filechooser', () => opened++)
    await page.getByRole('button', { name: /Upload QR Code/ }).focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => opened).toBe(1)
    await page.waitForTimeout(500)
    expect(opened).toBe(1)
  })

  test('the page has one main heading on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    await page.getByRole('button', { name: 'Menu' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  })
})

test.describe('Page language', () => {
  for (const { locale, lang, dir } of [
    { locale: 'fr-FR', lang: 'fr', dir: 'ltr' },
    { locale: 'he-IL', lang: 'he', dir: 'rtl' }
  ]) {
    test.describe(locale, () => {
      test.use({ locale })

      test(`the page says it is in ${lang}, ${dir}`, async ({ page }) => {
        await page.goto('/')
        await expect(page.locator('html')).toHaveAttribute('lang', lang)
        await expect(page.locator('html')).toHaveAttribute('dir', dir)
      })

      test('a QR code made of text is not mirrored', async ({ page }) => {
        await page.goto('/')
        await page.locator('#download-qr-text-button').click()
        await expect(page.getByRole('dialog').locator('pre').first()).toHaveCSS('direction', 'ltr')
      })
    })
  }
})
