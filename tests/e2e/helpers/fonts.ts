import type { Page } from '@playwright/test'

// What a test gets in place of a web font, so that no test depends on Google
// Fonts being reachable: a monospace font installed on the machine, which
// looks nothing like the fallback a caption gets when the font is missing.
const WEB_FONT_SOURCES = [
  'Liberation Mono',
  'DejaVu Sans Mono',
  'Courier New',
  'CourierNewPSMT',
  'Menlo-Regular'
]
  .map((name) => `local('${name}')`)
  .join(', ')

/** Answers the app's requests to Google Fonts with an installed font. */
export async function serveWebFontsLocally(page: Page) {
  await page.route('https://fonts.googleapis.com/**', (route) => {
    // css2?family=Lato:wght@400;600 asks for the family "Lato".
    const family = new URL(route.request().url()).searchParams.get('family')?.split(':')[0]
    return route.fulfill({
      contentType: 'text/css',
      headers: { 'access-control-allow-origin': '*' },
      body: `@font-face { font-family: '${family}'; src: ${WEB_FONT_SOURCES}; }`
    })
  })
}
