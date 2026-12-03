import { FRAME_CAPTION_CLASS } from '../frame'

export interface RasterParams {
  svgString: string
  width: number
  height: number
  mimeType: 'image/png' | 'image/jpeg'
  quality?: number
  background?: string
  fontFamily?: string
}

interface ImageOverlay {
  href: string
  x: number
  y: number
  width: number
  height: number
}

interface CaptionOverlay {
  fontFamily: string
  fontSize: number
  fill: string
  direction: 'ltr' | 'rtl'
  lines: { text: string; x: number; y: number }[]
}

/**
 * Rasterise an SVG string into a Blob. Browser-only — relies on the platform
 * Image loader to parse SVG and Canvas2D `toBlob` to encode.
 *
 * When the SVG carries an `<image>` element (the centre logo), we strip it
 * before rasterising and draw it directly onto the canvas afterwards.
 * Reason: an SVG loaded via `<img src>` (or via an object URL into an
 * `Image`) is treated as a sandboxed image by the browser and silently
 * refuses to fetch any external resources referenced inside it. The logo
 * would render as a blank slot in the exported PNG/JPG. Drawing the logo
 * directly on the canvas sidesteps that restriction; cross-origin URLs
 * still need permissive CORS, otherwise the logo is skipped and a warning
 * is logged.
 *
 * The frame caption (`<text>`) is drawn on the canvas the same way: the
 * sandboxed image can't use the page's web fonts either, so a caption in a
 * font loaded from Google Fonts would otherwise fall back to a system font.
 */
export async function rasterizeSvg(params: RasterParams): Promise<Blob> {
  const { svgString, mimeType, quality, background, fontFamily } = params
  // A canvas has whole pixels and drops the fraction of a size it's given, so
  // round here: everything below draws to the size the canvas really has.
  const width = Math.max(1, Math.round(params.width))
  const height = Math.max(1, Math.round(params.height))

  if (typeof document === 'undefined') {
    throw new Error('rasterizeSvg requires a browser environment')
  }

  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
  if (fontFamily && fonts) {
    await fonts.ready
  }

  const { svg: svgWithoutCaption, caption } = extractCaptionOverlay(svgString)
  const { svg: svgWithoutImage, overlay } = extractImageOverlay(svgWithoutCaption)
  const { viewBoxWidth, viewBoxHeight } = readViewBox(svgString, width, height)

  const blob = new Blob([svgWithoutImage], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const img = await loadSvgImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not acquire 2d rendering context')
    if (background) {
      ctx.fillStyle = background
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(img, 0, 0, width, height)

    if (overlay) {
      await drawOverlay(ctx, overlay, width / viewBoxWidth, height / viewBoxHeight)
    }
    if (caption) {
      drawCaption(ctx, caption, width / viewBoxWidth, height / viewBoxHeight)
    }

    return await canvasToBlob(canvas, mimeType, quality)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function drawOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: ImageOverlay,
  scaleX: number,
  scaleY: number
): Promise<void> {
  try {
    const logo = await loadOverlayImage(overlay.href)
    const boxWidth = overlay.width * scaleX
    const boxHeight = overlay.height * scaleY
    const fit = Math.min(
      boxWidth / (logo.naturalWidth || boxWidth),
      boxHeight / (logo.naturalHeight || boxHeight)
    )
    const drawWidth = (logo.naturalWidth || boxWidth) * fit
    const drawHeight = (logo.naturalHeight || boxHeight) * fit
    ctx.drawImage(
      logo,
      overlay.x * scaleX + (boxWidth - drawWidth) / 2,
      overlay.y * scaleY + (boxHeight - drawHeight) / 2,
      drawWidth,
      drawHeight
    )
  } catch (err) {
    console.warn('QR logo failed to load for raster export, skipping:', err)
  }
}

function drawCaption(
  ctx: CanvasRenderingContext2D,
  caption: CaptionOverlay,
  scaleX: number,
  scaleY: number
): void {
  ctx.save()
  ctx.scale(scaleX, scaleY)
  // As where the caption is measured (frame.ts): a font that can't be parsed
  // is ignored, so set one that can first.
  ctx.font = `${caption.fontSize}px sans-serif`
  ctx.font = `${caption.fontSize}px ${caption.fontFamily}`
  ctx.fillStyle = caption.fill
  ctx.direction = caption.direction
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  for (const line of caption.lines) ctx.fillText(line.text, line.x, line.y)
  ctx.restore()
}

function loadSvgImage(url: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to load SVG into image'))
    img.src = url
  })
}

function loadOverlayImage(href: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    // Only set crossOrigin for non-data URIs — data: URIs don't need it and
    // some older browsers reject the combination.
    if (!href.startsWith('data:')) {
      img.crossOrigin = 'anonymous'
    }
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to load overlay image: ${href}`))
    img.src = href
  })
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b)
          else reject(new Error(`Canvas could not be encoded to ${mimeType}`))
        },
        mimeType,
        quality
      )
    } catch (err) {
      reject(err as Error)
    }
  })
}

function extractImageOverlay(svg: string): { svg: string; overlay: ImageOverlay | null } {
  // Frame.ts lifts the <image> out of the QR group with absolute viewBox
  // coordinates, so we can rely on simple regex extraction here — no parent
  // transforms to compose. The SVG may carry several <image> elements (frame
  // background + centre logo) — scan them all for the external one.
  for (const match of svg.matchAll(/<image\b[^>]*\/>/g)) {
    const attrs = match[0]
    const href = readAttr(attrs, 'href') ?? readAttr(attrs, 'xlink:href')
    if (!href) continue

    // Data URIs render reliably via the SVG path (no sandbox issue — the bytes
    // are inline). Leave them in the SVG; only intercept external URLs which
    // the SVG-loaded-via-img-tag would silently fail to fetch.
    if (href.startsWith('data:')) continue

    const x = parseNumberAttr(attrs, 'x', 0)
    const y = parseNumberAttr(attrs, 'y', 0)
    const width = parseNumberAttr(attrs, 'width', 0)
    const height = parseNumberAttr(attrs, 'height', 0)
    if (width <= 0 || height <= 0) continue
    return {
      svg: svg.replace(attrs, ''),
      overlay: { href, x, y, width, height }
    }
  }
  return { svg, overlay: null }
}

function extractCaptionOverlay(svg: string): { svg: string; caption: CaptionOverlay | null } {
  // Frame.ts marks its caption with a class, and emits it as one <text> of
  // <tspan x y> lines in absolute viewBox coordinates, anchored in the middle.
  // Any other text is left to the SVG.
  for (const [element, attrs, body] of svg.matchAll(/<text\b([^>]*)>(.*?)<\/text>/gs)) {
    if (readAttr(attrs, 'class') !== FRAME_CAPTION_CLASS) continue
    const lines = [...body.matchAll(/<tspan\b([^>]*)>(.*?)<\/tspan>/gs)].map((tspan) => ({
      text: unescapeXml(tspan[2]),
      x: parseNumberAttr(tspan[1], 'x', 0),
      y: parseNumberAttr(tspan[1], 'y', 0)
    }))
    if (lines.length === 0) break
    return {
      svg: svg.replace(element, ''),
      caption: {
        // `||`: an empty attribute counts as a missing one.
        fontFamily: unescapeXml(readAttr(attrs, 'font-family') || 'sans-serif'),
        fontSize: parseNumberAttr(attrs, 'font-size', 16),
        fill: unescapeXml(readAttr(attrs, 'fill') || '#000000'),
        direction: readAttr(attrs, 'direction') === 'rtl' ? 'rtl' : 'ltr',
        lines
      }
    }
  }
  return { svg, caption: null }
}

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
}

function readAttr(source: string, name: string): string | null {
  const escaped = name.replace(/:/g, '\\:')
  const re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*"([^"]*)"`)
  const m = source.match(re)
  return m ? m[1] : null
}

function parseNumberAttr(source: string, name: string, fallback: number): number {
  const raw = readAttr(source, name)
  if (raw == null) return fallback
  const n = parseFloat(raw)
  return Number.isFinite(n) ? n : fallback
}

function readViewBox(
  svg: string,
  fallbackWidth: number,
  fallbackHeight: number
): { viewBoxWidth: number; viewBoxHeight: number } {
  const match = svg.match(/\bviewBox\s*=\s*"([^"]+)"/)
  if (!match) return { viewBoxWidth: fallbackWidth, viewBoxHeight: fallbackHeight }
  const parts = match[1].trim().split(/\s+/).map(Number)
  // viewBox is "min-x min-y width height" — min-x/min-y can legitimately be 0,
  // only width/height must be positive for our scale math to mean anything.
  if (
    parts.length !== 4 ||
    parts.some((n) => !Number.isFinite(n)) ||
    parts[2] <= 0 ||
    parts[3] <= 0
  ) {
    return { viewBoxWidth: fallbackWidth, viewBoxHeight: fallbackHeight }
  }
  return { viewBoxWidth: parts[2], viewBoxHeight: parts[3] }
}
