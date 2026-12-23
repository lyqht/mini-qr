import { test, expect } from '@playwright/test'

test('every button shows when it is pressed', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#download-qr-image-button-png')).toBeEnabled()
  const buttons = await page.locator('button:visible:enabled, a.pressable:visible').all()
  expect(buttons.length).toBeGreaterThan(15)

  for (const button of buttons) {
    const name = await button.evaluate((el) => el.ariaLabel || el.title || el.textContent!.trim())
    await button.hover()
    await expect(button, name).toHaveCSS('translate', 'none')
    await page.mouse.down()
    await expect(button, name).toHaveCSS('translate', '0px 1px')
    // Let go elsewhere, so that nothing is clicked.
    await page.mouse.move(0, 0)
    await page.mouse.up()
  }
})
