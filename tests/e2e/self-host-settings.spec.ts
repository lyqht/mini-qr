import { test, expect, type Page } from '@playwright/test'

/** Serves the config.js that the Docker image writes from its environment variables. */
const useSettings = (page: Page, env: Record<string, string>) =>
  page.route('**/config.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.__MINI_QR_CONFIG__ = ${JSON.stringify({ env })}`
    })
  )

test.describe('Self-hosting settings', () => {
  for (const fields of ['dotsColor', 'preset', 'dotsColor,frameText']) {
    test(`the app starts with FIELDS_VISIBLE=${fields}`, async ({ page }) => {
      await useSettings(page, { VITE_FIELDS_VISIBLE: fields })
      await page.goto('/')
      await expect(page.locator('#data')).toBeVisible()
      await expect(page.locator('#dots-color')).toBeVisible({
        visible: fields.includes('dotsColor')
      })
      await expect(page.locator('#frame-text')).toBeVisible({
        visible: fields.includes('frameText')
      })
      await expect(page.locator('#margin')).toBeHidden()
    })
  }

  test('a custom preset can have a frame without a style', async ({ page }) => {
    await useSettings(page, {
      VITE_QR_CODE_PRESETS: JSON.stringify([{ name: 'Framed', frame: { text: 'Scan here' } }])
    })
    await page.goto('/')
    await expect(page.locator('#data')).toBeVisible()
    await expect(page.locator('#element-to-export')).toContainText('Scan here')
  })
})
