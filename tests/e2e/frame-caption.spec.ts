import { test, expect, type Page } from '@playwright/test'

async function openFrameSettings(page: Page) {
  await page.getByRole('button', { name: /frame settings/i }).click()
}

async function enableSideCaption(page: Page) {
  await openFrameSettings(page)
  const showFrameCheckbox = page.locator('#show-frame')
  await expect(showFrameCheckbox).toBeVisible()
  await showFrameCheckbox.check()
  await page.locator('#frameTextPosition-right').check()
}

/** Natural width of the preview caption column — unaffected by FitScaleBox's
 *  visual transform, and the same measurement the export pipeline uses. */
function captionWidth(page: Page) {
  return page.locator('#element-to-export p').evaluate((el) => (el as HTMLElement).offsetWidth)
}

test.describe('Frame caption settings', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test('groups caption settings accessibly in the order Text → Position', async ({ page }) => {
    await enableSideCaption(page)

    const captionGroup = page.getByRole('group', { name: 'Caption', exact: true })
    await expect(captionGroup).toBeVisible()
    await expect(captionGroup.locator('#frame-text')).toBeVisible()
    await expect(captionGroup.locator('fieldset legend')).toHaveText('Position')

    const textY = (await captionGroup.locator('#frame-text').boundingBox())!.y
    const positionY = (await captionGroup.locator('#frameTextPosition-top').boundingBox())!.y
    expect(textY).toBeLessThan(positionY)
  })

  test('shows the Caption width input only for side captions', async ({ page }) => {
    await enableSideCaption(page)
    await expect(page.locator('#frame-caption-width')).toBeVisible()

    await page.locator('#frameTextPosition-bottom').check()
    await expect(page.locator('#frame-caption-width')).toHaveCount(0)
  })

  test('sets the width of the caption', async ({ page }) => {
    await enableSideCaption(page)

    await expect(page.locator('#frame-caption-width')).toHaveValue('200')
    expect(await captionWidth(page)).toBe(200)

    await page.locator('#frame-caption-width').fill('300')
    await expect.poll(() => captionWidth(page)).toBe(300)
  })

  test('rejects out-of-range caption widths and keeps the last valid value', async ({ page }) => {
    await enableSideCaption(page)
    const input = page.locator('#frame-caption-width')

    await input.fill('300')
    await expect.poll(() => captionWidth(page)).toBe(300)

    await input.fill('900')
    await expect(page.locator('#frame-caption-width-error')).toContainText('between 50 and 600 px')
    expect(await captionWidth(page)).toBe(300)

    await input.fill('')
    await expect(page.locator('#frame-caption-width-error')).toBeVisible()
    expect(await captionWidth(page)).toBe(300)

    await input.fill('400')
    await expect(page.locator('#frame-caption-width-error')).toHaveCount(0)
    await expect.poll(() => captionWidth(page)).toBe(400)
  })

  test('a wide frame leaves the sidebar and the settings where they are', async ({ page }) => {
    await openFrameSettings(page)
    await page.locator('#show-frame').check()
    const frame = page.locator('#element-to-export')
    const column = page.locator('#main-content')
    const settings = page.locator('#settings')

    for (const viewport of [768, 1280, 1920]) {
      await page.setViewportSize({ width: viewport, height: 900 })
      await page.locator('#frameTextPosition-bottom').check()
      const columnBefore = (await column.boundingBox())!
      const settingsBefore = (await settings.boundingBox())!

      for (const [position, width] of [
        ['right', '200'],
        ['left', '600']
      ]) {
        await page.locator(`#frameTextPosition-${position}`).check()
        await page.locator('#frame-caption-width').fill(width)
        // It reaches out from the sidebar's end towards the edge of the window.
        await expect
          .poll(async () => {
            const { x, width } = (await frame.boundingBox())!
            return x >= 8 && Math.abs(x + width - columnBefore.x - columnBefore.width) < 2
          })
          .toBe(true)
        const { x, width: w } = (await column.boundingBox())!
        expect([x, w]).toEqual([columnBefore.x, columnBefore.width])
        const now = (await settings.boundingBox())!
        expect([now.x, now.width]).toEqual([settingsBefore.x, settingsBefore.width])
      }
    }
  })

  test('turning the frame on and off again midway leaves the preview as it was', async ({
    page
  }) => {
    await openFrameSettings(page)
    await expect(page.locator('#show-frame')).toBeVisible()
    const preview = page.locator('#main-content [data-preview-qr]')
    const before = await preview.boundingBox()

    // Clicked in the page, so that each click lands while the last one still animates.
    await page.evaluate(async () => {
      for (let i = 0; i < 4; i++) {
        document.getElementById('show-frame')!.click()
        await new Promise((resolve) => setTimeout(resolve, 60))
      }
    })

    await expect(page.locator('#frame-text')).toHaveCount(0)
    await expect(preview).toHaveCount(1)
    await expect.poll(() => preview.boundingBox()).toEqual(before)
  })

  test('a frame preset brings its caption and position, and the next one replaces them', async ({
    page
  }) => {
    const text = page.locator('#frame-text')
    const position = (name: string) => page.locator(`#frameTextPosition-${name}`)
    const pick = async (name: string) => {
      await page.getByRole('combobox', { name: 'Select frame preset' }).click()
      await page.getByRole('option', { name, exact: true }).click()
    }
    await openFrameSettings(page)
    await page.locator('#show-frame').check()
    await pick('Payment Frame')
    await expect(page.locator('#element-to-export')).toContainText('Scan to pay')
    await expect(position('right')).toBeChecked()
    await pick('Menu Frame')
    await expect(text).toHaveValue('View our menu')
    await expect(position('top')).toBeChecked()
    await pick('Plain dark')
    await expect(text).toHaveValue('Scan for more info')
    await expect(position('bottom')).toBeChecked()
    // A preset without a caption or position keeps your own.
    await text.fill('Our own caption')
    await position('left').check()
    await pick('Plain')
    await expect(text).toHaveValue('Our own caption')
    await expect(position('left')).toBeChecked()
  })
})

test.describe('Frame caption on mobile', () => {
  test.use({ viewport: { width: 375, height: 800 } })

  test('wide captions neither overflow the viewport nor cover the Export hint', async ({
    page
  }) => {
    await page.goto('/')
    await enableSideCaption(page)
    await page.locator('#frame-caption-width').fill('600')
    // On mobile the main preview lives in the (closed) drawer; measure the
    // drawer trigger's caption instead.
    await expect
      .poll(() =>
        page
          .locator('#drawer-preview-container p')
          .first()
          .evaluate((el) => (el as HTMLElement).offsetWidth)
      )
      .toBe(600)

    const overflow = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth
    }))
    expect(overflow.scrollW).toBeLessThanOrEqual(overflow.innerW)

    const trigger = page.locator('#drawer-preview-container')
    const hintBox = (await trigger.getByText('Export').boundingBox())!
    const previewBox = (await trigger.locator('.w-fit').first().boundingBox())!
    expect(previewBox.y + previewBox.height).toBeLessThanOrEqual(hintBox.y + 1)
  })
})
