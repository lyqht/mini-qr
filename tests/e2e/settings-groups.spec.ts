import { test, expect, type Page } from '@playwright/test'

const LOGO =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 9 9'%3E%3Ccircle cx='4' cy='4' r='4'/%3E%3C/svg%3E"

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

  test('names every group of radios for screen readers', async ({ page }) => {
    await page.goto('/')
    // Logo display only shows with a logo.
    await page.locator('#image-url').fill(LOGO)
    const names: Record<string, string[]> = {
      Content: ['Error correction level'],
      'Shape and background': ['QR code shape'],
      'Dots and corners': ['Dots type', 'Corners Square type', 'Corners Dot type'],
      Logo: ['Logo display']
    }
    for (const [name, radioGroups] of Object.entries(names)) {
      for (const radioGroup of radioGroups) {
        await expect(
          group(page, name).getByRole('group', { name: radioGroup, exact: true })
        ).toBeVisible()
      }
    }
  })

  test('groups the frame settings into the caption and the frame around it', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: /frame settings/i }).click()
    await page.locator('#show-frame').check()
    await page.locator('#frameTextPosition-right').check()

    const settings: Record<string, string[]> = {
      Caption: [
        '#frame-text',
        '#frame-caption-width',
        '#frame-text-color',
        '#frame-font-size',
        '#frame-font-family'
      ],
      'Frame style': [
        '#frame-bg-color',
        '#frame-border-color',
        '#frame-border-width',
        '#frame-border-radius',
        '#frame-padding'
      ]
    }
    for (const [name, selectors] of Object.entries(settings)) {
      for (const selector of selectors) {
        await expect(group(page, name).locator(selector)).toBeVisible()
      }
    }
  })

  test('lines up the shapes and keeps the export buttons still on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 })
    await page.goto('/')
    const left = async (selector: string) => (await page.locator(selector).boundingBox())!.x
    expect(await left('#qr-shape-heart')).toBe(await left('#qr-shape-square'))
    expect(await left('#qr-shape-triangle')).toBe(await left('#qr-shape-circle'))

    const batch = page.getByRole('button', { name: 'Batch export' })
    const before = await batch.boundingBox()
    await batch.click()
    await expect(batch).toHaveAttribute('aria-pressed', 'true')
    expect(await batch.boundingBox()).toEqual(before)
  })

  test('spaces wrapped radios like stacked ones on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    // Logo display only shows with a logo.
    await page.locator('#image-url').fill(LOGO)
    await expect(page.locator('#logo-clear-mode-shape')).toBeVisible()
    const rowGap = async (first: string, second: string) => {
      const [a, b] = await Promise.all(
        [first, second].map((selector) => page.locator(selector).boundingBox())
      )
      return b!.y - a!.y
    }
    const stacked = await rowGap('#errorCorrectionLevel-L', '#errorCorrectionLevel-M')
    const logo = await rowGap('#logo-clear-mode-rectangle', '#logo-clear-mode-shape')
    const shape = await rowGap('#qr-shape-square', '#qr-shape-triangle')
    expect(Math.abs(logo - stacked)).toBeLessThanOrEqual(2)
    expect(Math.abs(shape - stacked)).toBeLessThanOrEqual(2)
  })

  test('picks a radio option with a click anywhere around it', async ({ page }) => {
    await page.goto('/')
    const box = async (id: string) => {
      const option = page.locator('.radio', { has: page.locator(id) })
      await option.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      return (await option.boundingBox())!
    }

    // Just before the option, in the gap after the one before it.
    const heart = await box('#qr-shape-heart')
    await page.mouse.click(heart.x - 4, heart.y + heart.height / 2)
    await expect(page.locator('#qr-shape-heart')).toBeChecked()

    // Just after it.
    const circle = await box('#qr-shape-circle')
    await page.mouse.click(circle.x + circle.width + 4, circle.y + circle.height / 2)
    await expect(page.locator('#qr-shape-circle')).toBeChecked()

    // The far end of a stacked option's row.
    const dots = await box('#dotsOptionsType-dots')
    await page.mouse.click(dots.x + dots.width - 2, dots.y + 2)
    await expect(page.locator('#dotsOptionsType-dots')).toBeChecked()

    // The info button still opens its note instead of picking the option.
    await page.locator('#custom-shape-info').click()
    await expect(page.locator('#qr-shape-circle')).toBeChecked()
  })

  test('keeps the margin narrow when a shape hides the border radius', async ({ page }) => {
    await page.goto('/')
    const before = (await page.locator('#margin').boundingBox())!.width
    await page.locator('#qr-shape-circle').check()
    await expect(page.locator('#border-radius')).toBeHidden()
    expect((await page.locator('#margin').boundingBox())!.width).toBeCloseTo(before, 0)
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
