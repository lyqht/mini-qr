import { test, expect } from '@playwright/test'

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
})
