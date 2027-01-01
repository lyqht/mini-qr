import { Buffer } from 'buffer'
import sharp from 'sharp'
import jsQR from 'jsqr'
// A CommonJS package: Node's ES module loader only sees its default export.
import zxing from '@zxing/library'

const { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } = zxing

/**
 * Reads a PNG with jsQR and with ZXing; null for a decoder that finds nothing.
 * An export may have no margin, so a quiet zone is added first, as any
 * printed or displayed code has one.
 */
export async function decode(png: Buffer): Promise<{ jsQR: string | null; zxing: string | null }> {
  const { width = 0 } = await sharp(png).metadata()
  const quiet = Math.round(width / 8)
  const image = sharp(png)
    .flatten({ background: '#ffffff' })
    .extend({ top: quiet, bottom: quiet, left: quiet, right: quiet, background: '#ffffff' })
  const rgba = await image.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const grey = await image.clone().toColourspace('b-w').raw().toBuffer({ resolveWithObject: true })

  const fromJsQR = jsQR(new Uint8ClampedArray(rgba.data), rgba.info.width, rgba.info.height)
  let fromZxing: string | null = null
  try {
    const luminance = new RGBLuminanceSource(
      new Uint8ClampedArray(grey.data),
      grey.info.width,
      grey.info.height
    )
    fromZxing = new QRCodeReader()
      .decode(new BinaryBitmap(new HybridBinarizer(luminance)))
      .getText()
  } catch {
    // ZXing throws when it finds no code.
  }
  return { jsQR: fromJsQR?.data ?? null, zxing: fromZxing }
}
