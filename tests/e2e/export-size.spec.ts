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

  // The code is square, so one setting sizes it: Width, next to the exports.
  test('Width sets the size of every export', async ({ page }) => {
    await expect(page.locator('#height')).toHaveCount(0)
    await page.locator('#width').fill('500')

    const png = await download(page, '#download-qr-image-button-png')
    expect(await sizeOf(png)).toEqual({ width: 500, height: 500 })
    const jpg = await download(page, '#download-qr-image-button-jpg')
    expect(await sizeOf(jpg)).toEqual({ width: 500, height: 500 })
    const svg = (await download(page, '#download-qr-image-button-svg')).toString('utf8')
    expect(svg).toMatch(/^<svg\b[^>]*? width="500" height="500"/)

    // A saved config keeps a height, the same as the width, for older versions.
    const config = JSON.parse((await download(page, '#save-qr-code-config-button')).toString())
    expect(config.props).toMatchObject({ width: 500, height: 500 })
  })

  test('a config with a different height loads at the smaller size, as it was drawn', async ({
    page
  }) => {
    const config = JSON.parse((await download(page, '#save-qr-code-config-button')).toString())
    config.props.width = 600
    config.props.height = 300
    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.locator('#load-qr-code-config-button').click()
    await (
      await fileChooserPromise
    ).setFiles({
      name: 'config.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(config))
    })
    await expect(page.locator('#width')).toHaveValue('300')
    const png = await download(page, '#download-qr-image-button-png')
    expect(await sizeOf(png)).toEqual({ width: 300, height: 300 })
  })
})

test('starts at 300px, large enough that no built-in shape warns the export may not scan', async ({
  page
}) => {
  await page.goto('/')
  await expect(page.locator('#width')).toHaveValue('300')
  const png = await download(page, '#download-qr-image-button-png')
  expect(await sizeOf(png)).toEqual({ width: 300, height: 300 })
  for (const shape of ['square', 'circle', 'heart', 'triangle']) {
    await page.locator(`#qr-shape-${shape}`).check()
    await expect(page.locator('#export-size-warning'), shape).toBeHidden()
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

  test('are drawn under the footer, like their labels', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await page.goto('/')
    const footer = page.locator('footer')
    await expect(footer).toBeVisible()
    const footerBox = (await footer.boundingBox())!
    const radio = page.locator('#dotsOptionsType-dots')
    await radio.scrollIntoViewIfNeeded()
    const radioBox = (await radio.boundingBox())!
    const targetY = footerBox.y + footerBox.height / 2
    await page.locator('#app').evaluate((app, by) => app.scrollBy(0, by), radioBox.y - targetY)

    // The footer lets clicks through, so let it take them to see what is on top.
    await footer.evaluate((el) => (el.style.pointerEvents = 'auto'))
    const box = (await radio.boundingBox())!
    const isFooterOnTop = await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x, y)?.closest('footer'),
      [box.x + box.width / 2, box.y + box.height / 2]
    )
    expect(isFooterOnTop).toBe(true)
  })
})

test('the warning waits until the width is entered', async ({ page }) => {
  await page.goto('/')
  const warning = page.locator('#export-size-warning')
  const width = page.locator('#width')
  await width.fill('20')
  await expect(page.locator('#width')).toBeFocused()
  await expect(warning).toHaveCount(0)
  await width.blur()
  await expect(warning).toContainText('At 20px')
  // Nor does it change or go away while a new width is typed.
  await width.fill('500')
  await expect(warning).toContainText('At 20px')
  await width.blur()
  await expect(warning).toHaveCount(0)
  // Leaving the field by pressing a button still presses that button.
  await width.fill('20')
  expect(await sizeOf(await download(page, '#download-qr-image-button-png'))).toEqual({
    width: 20,
    height: 20
  })
  await expect(warning).toBeVisible()
})

test('on a phone, the preview stays clear of the handle and the Export label', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const sheet = page.locator('#drawer-preview-container')
  const code = (await sheet.locator('[role="img"]').boundingBox())!
  const handle = (await sheet.locator('.rounded-full').first().boundingBox())!
  const label = (await sheet.getByText('Export', { exact: true }).boundingBox())!
  expect(code.y - (handle.y + handle.height)).toBeGreaterThanOrEqual(6)
  expect(code.y + code.height).toBeLessThanOrEqual(label.y)
})

test('the sidebar shows its last button with a frame on, clear of the footer', async ({ page }) => {
  await page.setViewportSize({ width: 1492, height: 822 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Frame settings' }).click()
  await page.locator('#show-frame').check()
  const report = page.locator('#main-content-container').getByRole('link', {
    name: 'Report an issue'
  })
  const footer = page.locator('footer')
  await expect(footer).toBeVisible()
  const expectInView = async () => {
    const box = (await report.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
    expect(box.x + box.width).toBeLessThan((await footer.boundingBox())!.x)
  }
  await expectInView()

  // On a shorter window it scrolls there.
  await page.setViewportSize({ width: 1280, height: 600 })
  await page.locator('#main-content-container').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expectInView()
})
