import { test, expect, type Page } from '@playwright/test'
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

test.describe('Export size with a frame', () => {
  const load = async (page: Page, config: unknown) => {
    const fileChooserPromise = page.waitForEvent('filechooser')
    await page.locator('#load-qr-code-config-button').click()
    await (
      await fileChooserPromise
    ).setFiles({
      name: 'config.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(config))
    })
  }
  const saveConfig = async (page: Page) =>
    JSON.parse((await download(page, '#save-qr-code-config-button')).toString())

  test.beforeEach(async ({ page }) => {
    await page.goto('/')
    await page.locator('#data').fill('https://github.com/lyqht/mini-qr')
    await page.getByRole('button', { name: /frame settings/i }).click()
    await page.locator('#show-frame').check()
  })

  test('Frame width sets the width of every export, wherever the caption is', async ({ page }) => {
    const frameWidth = page.getByLabel('Frame width (px)')
    const qrWidth = page.getByLabel('QR code width (px)')
    await expect(frameWidth).toHaveValue('300')
    await expect(qrWidth).toBeDisabled()
    await frameWidth.fill('700')

    for (const [position, qr] of [
      ['top', '598'],
      ['bottom', '598'],
      ['left', '311'],
      ['right', '311']
    ]) {
      await page.locator(`#frameTextPosition-${position}`).check()
      await expect(qrWidth).toHaveValue(qr)
      const png = await download(page, '#download-qr-image-button-png')
      expect((await sizeOf(png)).width, position).toBe(700)
      const jpg = await download(page, '#download-qr-image-button-jpg')
      expect((await sizeOf(jpg)).width, position).toBe(700)
      const svg = (await download(page, '#download-qr-image-button-svg')).toString('utf8')
      expect(svg, position).toMatch(/^<svg\b[^>]*? width="700" /)
    }

    // The image keeps its width when the frame goes.
    await page.locator('#show-frame').uncheck()
    await expect(page.getByLabel('Width (px)', { exact: true })).toHaveValue('700')
    await expect(page.getByLabel('Width (px)', { exact: true })).toBeEnabled()
  })

  test('a saved config keeps the frame width', async ({ page }) => {
    await page.locator('#frameTextPosition-right').check()
    await page.locator('#frame-width').fill('801')
    const config = await saveConfig(page)
    expect(config.frame.width).toBe(801)
    expect(config.props.width).toBe(356)

    await page.locator('#frame-width').fill('300')
    await load(page, config)
    await expect(page.locator('#frame-width')).toHaveValue('801')
  })

  test('a config from before the frame width exports at the size it did', async ({ page }) => {
    const config = await saveConfig(page)
    delete config.frame.width
    config.props.width = config.props.height = 400
    await load(page, config)
    await expect(page.locator('#width')).toHaveValue('400')
    await expect(page.locator('#frame-width')).toHaveValue('468')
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
  // The frame opens at once, so that its final height is measured.
  await page.emulateMedia({ reducedMotion: 'reduce' })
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

  // A shorter window has room for it once the header has scrolled away.
  await page.setViewportSize({ width: 1492, height: 770 })
  await page.locator('#app').evaluate((el) => el.scrollTo(0, 400))
  await expect
    .poll(() =>
      page.locator('#main-content-container').evaluate((el) => el.scrollHeight - el.clientHeight)
    )
    .toBe(0)
  await expectInView()

  // On an even shorter one it scrolls there.
  await page.setViewportSize({ width: 1280, height: 600 })
  // Retried, as the sidebar takes up the new height just after the window has it.
  await expect(async () => {
    await page.locator('#main-content-container').evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expectInView()
  }).toPass({ timeout: 5000 })
})
