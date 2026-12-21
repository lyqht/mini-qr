import { test, expect } from '@playwright/test'
import { Buffer } from 'buffer'
import sharp from 'sharp'
import { download } from './helpers/capture'

const sizeOf = async (image: Buffer) => {
  const { width, height } = await sharp(image).metadata()
  return { width, height }
}

test.describe('Export size', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.locator('#data').fill('https://github.com/lyqht/mini-qr')
    await expect(page.locator('#download-qr-image-button-png')).toBeEnabled()
  })

  // The code is square and exported at the smaller of Width and Height, so
  // each field on its own has to change the export.
  for (const field of ['width', 'height']) {
    test(`changing ${field} alone changes the exported image`, async ({ page }) => {
      await page.locator(`#${field}`).fill('500')
      await expect(page.locator('#width')).toHaveValue('500')
      await expect(page.locator('#height')).toHaveValue('500')

      const png = await download(page, '#download-qr-image-button-png')
      expect(await sizeOf(png)).toEqual({ width: 500, height: 500 })
      const jpg = await download(page, '#download-qr-image-button-jpg')
      expect(await sizeOf(jpg)).toEqual({ width: 500, height: 500 })
      const svg = (await download(page, '#download-qr-image-button-svg')).toString('utf8')
      expect(svg).toMatch(/^<svg\b[^>]*? width="500" height="500"/)
    })
  }
})

test.describe('Radio buttons', () => {
  test('take a single click while showing through the footer', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await page.goto('/')
    const footer = page.locator('footer')
    await expect(footer).toBeVisible()
    const footerBox = (await footer.boundingBox())!

    // Scroll the radio into the footer's strip, beside the footer's links.
    const radio = page.locator('#dotsOptionsType-dots')
    await expect(radio).not.toBeChecked()
    await radio.scrollIntoViewIfNeeded()
    const radioBox = (await radio.boundingBox())!
    const targetY = footerBox.y + footerBox.height / 2
    await page.locator('#app').evaluate((app, by) => app.scrollBy(0, by), radioBox.y - targetY)
    const box = (await radio.boundingBox())!
    expect(box.y).toBeGreaterThan(footerBox.y)

    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(radio).toBeChecked()
  })
})
