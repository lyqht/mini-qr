/**
 * What the "Conform to shape" option of "Logo display" needs to know about a logo.
 * `mask` marks its opaque pixels (see ImageConfig.mask). `keyedImage` is set
 * only for a logo with no transparency of its own: a copy with its near-white
 * pixels made transparent, to draw instead of the original so its white box
 * doesn't cover the dots the mask leaves in place. White inside the logo is made
 * transparent too, so it shows the QR background; Shape clears it like any other
 * closed hole, so no dots show there.
 */
export interface LogoShape {
  mask: string[]
  keyedImage?: string
}

// Longest edge a logo that isn't an SVG is scaled down to, to read its pixels.
// Also the resolution of its keyed copy, so it has to hold up in a large export.
const RASTER_MAX = 1024
// An SVG, going by its address: a data URL's type, or a path ending in .svg.
const SVG_SOURCE = /^data:image\/svg\+xml[;,]|^[^?#]*\.svg(?:[?#]|$)/i
// Longest edge of the mask.
const MASK_MAX = 48
// Alpha above this (0–255) counts as opaque.
const ALPHA_THRESHOLD = 8
// Red, green and blue all at or above this (0–255) count as white.
const WHITE_THRESHOLD = 240
// Longest edge a custom QR shape is read at, and stored at when uploaded: only
// its outline is used.
const SHAPE_MAX = 256
// Alpha above this (0–255) is inside a custom shape: a pixel at least half
// covered. The logo's lower threshold would count every anti-aliased edge
// pixel and fatten the outline.
const SHAPE_ALPHA_THRESHOLD = 127

/**
 * Makes the near-white pixels of a fully opaque image transparent, in place.
 * An image that already has transparency is left alone, so a logo's own white
 * parts are never dropped. Returns whether anything changed.
 */
export function keyOutWhite(pixels: Uint8ClampedArray): boolean {
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] <= ALPHA_THRESHOLD) return false
  }
  let keyed = false
  for (let i = 0; i < pixels.length; i += 4) {
    if (
      pixels[i] >= WHITE_THRESHOLD &&
      pixels[i + 1] >= WHITE_THRESHOLD &&
      pixels[i + 2] >= WHITE_THRESHOLD
    ) {
      pixels[i + 3] = 0
      keyed = true
    }
  }
  return keyed
}

/**
 * Downsamples RGBA pixels to rows of '0'/'1', at most MASK_MAX on the longest
 * edge: '1' where any pixel of the block is opaque.
 */
export function opaqueMask(pixels: Uint8ClampedArray, width: number, height: number): string[] {
  const scale = Math.min(1, MASK_MAX / Math.max(width, height))
  const cols = Math.max(1, Math.round(width * scale))
  const rows = Math.max(1, Math.round(height * scale))
  const blockIsOpaque = (col: number, row: number) => {
    for (let y = Math.floor((row * height) / rows); y < ((row + 1) * height) / rows; y++) {
      for (let x = Math.floor((col * width) / cols); x < ((col + 1) * width) / cols; x++) {
        if (pixels[(y * width + x) * 4 + 3] > ALPHA_THRESHOLD) return true
      }
    }
    return false
  }
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => (blockIsOpaque(col, row) ? '1' : '0')).join('')
  )
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    // Reading the pixels of a remote image needs its host's permission (CORS).
    if (!src.startsWith('data:')) img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** Whether a logo is an SVG, which can be drawn sharply at any size. */
export function isSvgLogo(src: string): boolean {
  return SVG_SOURCE.test(src)
}

/** Draws an image at `scale` of its natural size on a new canvas. */
function drawScaled(
  img: HTMLImageElement,
  scale: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return { canvas, ctx }
}

/**
 * Reads the logo's shape from its pixels, in the viewer's browser. Resolves
 * null when they can't be read: the image doesn't load, or it is on another
 * host that doesn't allow reading it.
 *
 * An SVG is drawn `svgSize` pixels on its longest edge, as its natural size is
 * often too small for its keyed copy: pass a size that copy stays sharp at.
 * Other logos are read at their own size, or a smaller one.
 */
export async function readLogoShape(src: string, svgSize: number): Promise<LogoShape | null> {
  const img = await loadImage(src)
  if (!img) return null
  const longest = Math.max(img.naturalWidth, img.naturalHeight)
  const scale = isSvgLogo(src) ? svgSize / longest : Math.min(1, RASTER_MAX / longest)
  const drawn = drawScaled(img, scale)
  if (!drawn) return null
  const { canvas, ctx } = drawn
  try {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const keyed = keyOutWhite(imageData.data)
    if (keyed) ctx.putImageData(imageData, 0, 0)
    return {
      mask: opaqueMask(imageData.data, canvas.width, canvas.height),
      keyedImage: keyed ? canvas.toDataURL('image/png') : undefined
    }
  } catch {
    return null
  }
}

/**
 * A custom QR shape read from an image: `mask` marks the pixels inside it (see
 * QRShape), `keyed` that the image had no transparency, so its white was taken
 * as the outside.
 */
export interface ImageShape {
  mask: string[]
  keyed: boolean
}

/**
 * Reads a custom QR shape from an image, in the viewer's browser: its opaque
 * pixels, or its non-white ones if it has no transparency. The image is drawn
 * SHAPE_MAX pixels on its longest edge, so the browser's scaling averages the
 * edge pixels, and a pixel at least half covered is inside. Resolves null when
 * the pixels can't be read, as readLogoShape does.
 */
export async function readImageShape(src: string): Promise<ImageShape | null> {
  const img = await loadImage(src)
  if (!img) return null
  const drawn = drawScaled(img, SHAPE_MAX / Math.max(img.naturalWidth, img.naturalHeight))
  if (!drawn) return null
  const { canvas, ctx } = drawn
  try {
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const keyed = keyOutWhite(data)
    const mask = Array.from({ length: canvas.height }, (_, y) => {
      let row = ''
      for (let x = 0; x < canvas.width; x++) {
        row += data[(y * canvas.width + x) * 4 + 3] > SHAPE_ALPHA_THRESHOLD ? '1' : '0'
      }
      return row
    })
    // An image with nothing inside has no shape to read.
    return mask.some((row) => row.includes('1')) ? { mask, keyed } : null
  } catch {
    return null
  }
}

/**
 * An uploaded custom-shape image, made small enough to keep in a saved config:
 * a raster image is redrawn as a PNG SHAPE_MAX pixels on its longest edge (only
 * its outline is used); an SVG, or an image that can't be redrawn, is kept as
 * it is.
 */
export async function shrinkShapeImage(src: string): Promise<string> {
  if (isSvgLogo(src)) return src
  const img = await loadImage(src)
  if (!img) return src
  const longest = Math.max(img.naturalWidth, img.naturalHeight)
  if (longest <= SHAPE_MAX) return src
  const drawn = drawScaled(img, SHAPE_MAX / longest)
  if (!drawn) return src
  try {
    return drawn.canvas.toDataURL('image/png')
  } catch {
    return src
  }
}

// Enough of a file's start to tell its image type: the longest signature below
// ends at byte 12, and an SVG's "<" may come after a byte-order mark and some
// blank lines.
const IMAGE_HEAD_BYTES = 64

/**
 * The data URL of an uploaded image, labelled with its image type. The browser
 * types a file by its extension, so one without reads as
 * data:application/octet-stream, which a saved config doesn't accept
 * (isSafeImageUrl): its first bytes tell its type instead. A data URL that
 * already names an image type, or whose bytes match none, is kept as it is.
 */
export function labelImageDataUrl(dataUrl: string): string {
  const header = /^data:([^,]*);base64,/i.exec(dataUrl)
  if (!header || /^image\//i.test(header[1])) return dataUrl
  const base64 = dataUrl.slice(header[0].length)
  const type = imageTypeOf(window.atob(base64.slice(0, Math.ceil(IMAGE_HEAD_BYTES / 3) * 4)))
  return type ? `data:${type};base64,${base64}` : dataUrl
}

/** The image type a file's first bytes (as a binary string) say it has, or null. */
function imageTypeOf(head: string): string | null {
  if (head.startsWith('\x89PNG')) return 'image/png'
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (head.startsWith('GIF8')) return 'image/gif'
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp'
  if (/^ftypavi[fs]$/.test(head.slice(4, 12))) return 'image/avif'
  // The one text format: an SVG starts with "<" (<svg, <?xml or a comment).
  if (/^(\xef\xbb\xbf)?\s*</.test(head)) return 'image/svg+xml'
  return null
}
