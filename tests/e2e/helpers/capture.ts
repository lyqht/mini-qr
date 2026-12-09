import { expect, type Page } from '@playwright/test'
import { Buffer } from 'buffer'
import fs from 'fs'
import sharp from 'sharp'

/** Clicks a download button and returns the file it downloads. */
export async function download(page: Page, button: string): Promise<Buffer> {
  const downloadPromise = page.waitForEvent('download')
  await page.locator(button).click()
  return fs.readFileSync(await (await downloadPromise).path())
}

/** Clicks Copy and returns the PNG it put on the clipboard. */
export async function copyImage(page: Page): Promise<Buffer> {
  // Empty the clipboard first, so an earlier copy can't be read back.
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await page.locator('#copy-qr-image-button').click()
  let png: number[] | null = null
  await expect
    .poll(async () => {
      png = await page.evaluate(async () => {
        for (const item of await navigator.clipboard.read()) {
          if (!item.types.includes('image/png')) continue
          return Array.from(new Uint8Array(await (await item.getType('image/png')).arrayBuffer()))
        }
        return null
      })
      return png !== null
    })
    .toBe(true)
  return Buffer.from(png ?? [])
}

/**
 * The preview, without its outermost pixels: it can sit at a fractional
 * position, and the screenshot then takes in a column of the page around it.
 */
export async function screenshotPreview(page: Page): Promise<Buffer> {
  const screenshot = await page.locator('#element-to-export').screenshot()
  const { width = 0, height = 0 } = await sharp(screenshot).metadata()
  return sharp(screenshot)
    .extract({ left: 1, top: 1, width: width - 2, height: height - 2 })
    .png()
    .toBuffer()
}
