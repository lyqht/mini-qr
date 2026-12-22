import { test, expect, type Page } from '@playwright/test'

/**
 * The QR code settings are split into bordered, titled groups, so it is easier
 * to see what there is to configure.
 */
const group = (page: Page, name: string) =>
  page.locator('#settings').getByRole('group', { name, exact: true })

test.describe('QR code settings groups', () => {
  test('puts each setting in its group, from the whole code to its details', async ({ page }) => {
    await page.goto('/')

    await expect(page.locator('#settings h4')).toHaveText([
      'Content',
      'Shape and background',
      'Dots and corners',
      'Logo'
    ])

    const settings: Record<string, string[]> = {
      Content: ['#data', '#errorCorrectionLevel-H'],
      'Shape and background': [
        '#qr-shape-square',
        '#with-background',
        '#background-color',
        '#border-radius',
        '#margin'
      ],
      'Dots and corners': [
        '#dots-color',
        '#corners-square-color',
        '#corners-dot-color',
        '#dotsOptionsType-dots',
        '#cornersSquareOptionsType-dot',
        '#cornersDotOptionsType-dot'
      ],
      Logo: ['#image-url', '#image-size', '#image-margin']
    }
    for (const [name, selectors] of Object.entries(settings)) {
      for (const selector of selectors) {
        await expect(group(page, name).locator(selector)).toBeVisible()
      }
    }
  })

  test('Simple mode shows only the groups with a chosen field', async ({ page }) => {
    await page.goto('/')
    await page.locator('#view-mode-simple').click()

    await expect(group(page, 'Content')).toBeVisible()
    for (const name of ['Shape and background', 'Dots and corners', 'Logo']) {
      await expect(group(page, name)).toBeHidden()
    }

    await page.locator('#customize-fields-button').click()
    await page.getByRole('checkbox', { name: 'Dots color' }).check()
    await page.getByRole('button', { name: 'Done' }).click()

    await expect(group(page, 'Dots and corners')).toBeVisible()
    await expect(group(page, 'Logo')).toBeHidden()
  })

  test('hides the shape group when its only chosen field does not apply', async ({ page }) => {
    await page.goto('/')
    await page.locator('#view-mode-simple').click()
    await page.locator('#customize-fields-button').click()
    await page.getByRole('checkbox', { name: 'Border radius (px)' }).check()
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(group(page, 'Shape and background')).toBeVisible()

    // Border radius only rounds a square.
    await page.locator('#view-mode-full').click()
    await page.locator('#qr-shape-circle').check()
    await page.locator('#view-mode-simple').click()
    await expect(group(page, 'Shape and background')).toBeHidden()
  })

  for (const width of [320, 390]) {
    test(`fits a ${width}px wide phone`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await page.goto('/')
      await expect(group(page, 'Logo')).toBeVisible()
      const overflow = await page
        .locator('#app')
        .evaluate((app) => app.scrollWidth - app.clientWidth)
      expect(overflow).toBe(0)
    })
  }
})
