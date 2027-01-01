import { fromLegacyOptions } from './legacy-adapter'
import { DEFAULT_FRAME, frameOuterWidth, renderFramed } from './frame'
import { renderQrFragment, escapeAttr } from './render/svg'
import { prepareShape } from './render/shapes'
import type { Options as LegacyOptions } from './legacy-types'
import type { FrameConfig, QRCodeConfig, ResolvedQRCodeConfig, TextPosition } from './types'
import { DEFAULT_CONFIG } from './types'
import { PREVIEW_FRAME_FONT_FAMILY, PREVIEW_FRAME_FONT_SIZE, PREVIEW_QR_SIZE } from './preview'

function resolve(config: QRCodeConfig): ResolvedQRCodeConfig {
  return {
    data: config.data,
    size: config.size ?? DEFAULT_CONFIG.size,
    margin: config.margin ?? DEFAULT_CONFIG.margin,
    errorCorrectionLevel: config.errorCorrectionLevel ?? DEFAULT_CONFIG.errorCorrectionLevel,
    shape: config.shape,
    dots: { ...DEFAULT_CONFIG.dots, ...config.dots },
    cornerSquares: { ...DEFAULT_CONFIG.cornerSquares, ...config.cornerSquares },
    cornerDots: { ...DEFAULT_CONFIG.cornerDots, ...config.cornerDots },
    background: { ...DEFAULT_CONFIG.background, ...config.background },
    image: config.image,
    frame: config.frame
  }
}

export interface LegacyFrameStyle {
  textColor?: string
  backgroundColor?: string
  borderColor?: string
  borderWidth?: string
  borderRadius?: string
  padding?: string
  fontSize?: string
  fontFamily?: string
  backgroundImage?: string
}

export interface LegacyFrameInput {
  text: string
  position: TextPosition
  style: LegacyFrameStyle
  /** Side captions only: caption column width in px (0/absent = QR size). */
  captionWidth?: number
  /** Width / height of style.backgroundImage, see FrameConfig. */
  backgroundImageAspectRatio?: number
}

export interface SvgExportInput {
  options: LegacyOptions
  frame?: LegacyFrameInput | null
  /** Container background (preset.style.background) — only applies when no frame. */
  outerBackground?: string
  /** Outer container rounded corners as a CSS pixel string (e.g., "24px"). */
  borderRadius?: string
  /** QR box rounded corners in preview pixels, used independently from the frame radius. */
  qrBorderRadius?: string
  /** Target export size — picks the smaller of width/height (square-only in v1). */
  size?: { width: number; height: number }
  /** With a frame: the width of the whole image, in place of `size`. */
  frameWidth?: number
}

/** How wide a frame is in the preview, where the QR code is PREVIEW_QR_SIZE wide. */
export function previewFrameWidth(frame: Omit<LegacyFrameInput, 'text'>): number {
  return frameOuterWidth(toFrameConfig({ text: '', ...frame }), PREVIEW_QR_SIZE)
}

/**
 * Build a standalone SVG string ready for download. Pure DOM-free transform
 * over the QR options + Vue-side frame/background state. Replaces the older
 * dom-to-svg snapshot pipeline.
 */
export function buildSvgExportString(input: SvgExportInput): string {
  const baseConfig = fromLegacyOptions(input.options)
  const exportSize = input.size
    ? Math.min(input.size.width, input.size.height)
    : (baseConfig.size ?? DEFAULT_CONFIG.size)
  // Everything is laid out at the preview's size, in the pixels the preview's
  // settings are given in, and the finished SVG is then scaled to the export
  // size. That way an export can't drift from the preview at any size.
  const config: QRCodeConfig = { ...baseConfig, size: PREVIEW_QR_SIZE, frame: undefined }
  if (input.frame) {
    config.frame = toFrameConfig(input.frame)
  }

  // Apply the preset's container background to the QR itself. The preview
  // (QRCodeCreate.vue) renders the QR inside a div that carries this
  // background even when a frame wraps it — without doing the same here, a
  // dark frame on a transparent-default QR makes black dots/corners
  // disappear against the frame backdrop.
  if (input.outerBackground) {
    config.background = { ...config.background, color: input.outerBackground }
  }

  const resolved = resolve(config)
  const svg = resolved.frame
    ? renderFramed(resolved, parsePxLength(input.qrBorderRadius)).svg
    : // No-frame path — render the QR portion and wrap in our own outer <svg> so
      // we can apply rounded corners via a clipPath without the lib's frame chrome.
      renderStandalone(
        resolved,
        resolved.size,
        parsePxLength(input.borderRadius),
        input.outerBackground ?? resolved.background.color
      )
  return input.frame && input.frameWidth !== undefined
    ? resizeSvg(svg, input.frameWidth, previewFrameWidth(input.frame))
    : resizeSvg(svg, exportSize)
}

/**
 * Set the size the SVG is displayed at so that what is `from` wide in it, by
 * default the QR laid out at the preview's size, comes out `to` wide. Its own
 * coordinates stay as they are.
 */
function resizeSvg(svg: string, to: number, from = PREVIEW_QR_SIZE): string {
  // Multiply before dividing: 230 / 200 * 200 is not quite 230.
  const scaled = (length: string) => (Number(length) * to) / from
  return svg.replace(
    /^(<svg\b[^>]*?) width="([0-9.]+)" height="([0-9.]+)"/,
    (_match, start: string, width: string, height: string) =>
      `${start} width="${scaled(width)}" height="${scaled(height)}"`
  )
}

function renderStandalone(
  config: ResolvedQRCodeConfig,
  size: number,
  radius: number,
  bgColor: string | undefined
): string {
  // A shaped code draws its own background, in its shape, and has no corners
  // to round.
  const isShaped = prepareShape(config.shape) !== null
  // Otherwise strip the background from the fragment so the outer rounded rect
  // owns it; this prevents a square corner from peeking past the clipPath in
  // some viewers.
  const fragmentConfig: ResolvedQRCodeConfig = {
    ...config,
    size,
    background: { color: isShaped ? (bgColor ?? 'transparent') : 'transparent' }
  }
  const { fragment } = renderQrFragment(fragmentConfig)

  const clipId = 'qr-export-clip'
  const usesClip = radius > 0 && !isShaped
  const bgRect =
    !isShaped && bgColor && bgColor !== 'transparent'
      ? `<rect x="0" y="0" width="${size}" height="${size}" fill="${escapeAttr(bgColor)}"/>`
      : ''
  const defs = usesClip
    ? `<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${size}" height="${size}" rx="${radius}" ry="${radius}"/></clipPath></defs>`
    : ''
  const openGroup = usesClip ? `<g clip-path="url(#${clipId})">` : ''
  const closeGroup = usesClip ? '</g>' : ''

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">` +
    defs +
    openGroup +
    bgRect +
    fragment +
    closeGroup +
    `</svg>`
  )
}

function toFrameConfig(input: LegacyFrameInput): FrameConfig {
  const s = input.style
  // Build piecewise so undefined keys are absent (not present-with-undefined).
  // The frame renderer spreads defaults under config; setting fontFamily etc.
  // to undefined would otherwise replace the defaults with `undefined` and
  // break downstream escapeAttr calls.
  const out: FrameConfig = {
    text: input.text,
    textPosition: input.position,
    fontSize: parsePxLength(s.fontSize, PREVIEW_FRAME_FONT_SIZE),
    fontFamily: s.fontFamily || PREVIEW_FRAME_FONT_FAMILY
  }
  if (s.textColor) out.textColor = s.textColor
  if (s.backgroundColor) out.backgroundColor = s.backgroundColor
  if (s.borderColor) out.borderColor = s.borderColor
  out.borderWidth = parsePxLength(s.borderWidth, DEFAULT_FRAME.borderWidth)
  out.borderRadius = parsePxLength(s.borderRadius, DEFAULT_FRAME.borderRadius)
  out.padding = parsePxLength(s.padding, DEFAULT_FRAME.padding)
  if (s.backgroundImage) out.backgroundImage = s.backgroundImage
  if (input.backgroundImageAspectRatio) {
    out.backgroundImageAspectRatio = input.backgroundImageAspectRatio
  }
  if (input.captionWidth && input.captionWidth > 0) {
    out.captionWidth = input.captionWidth
  }
  return out
}

function parsePxLength(value: string | undefined, fallback = 0): number {
  if (!value) return fallback
  const match = /([-\d.]+)/.exec(value)
  return match ? Number(match[1]) || 0 : 0
}
