import { escapeAttr, escapeText, renderQrFragment, wrapAsSvg } from './render/svg'
import { prepareShape } from './render/shapes'
import { PREVIEW_FRAME_GAP, PREVIEW_FRAME_LINE_HEIGHT } from './preview'
import type { FrameConfig, ResolvedQRCodeConfig } from './types'

export const DEFAULT_FRAME: Required<Omit<FrameConfig, 'text' | 'textPosition'>> = {
  textColor: '#000000',
  backgroundColor: '#ffffff',
  borderColor: '#000000',
  borderWidth: 2,
  borderRadius: 8,
  padding: 12,
  fontFamily: 'sans-serif',
  fontSize: 18,
  captionWidth: 0, // 0 = auto: side caption column defaults to the QR size
  backgroundImage: '', // '' = none
  backgroundImageAspectRatio: 0, // 0 = unknown: leave covering the frame to the renderer
  gap: PREVIEW_FRAME_GAP
}

/** Marks the caption's <text>, for the raster export to tell it from other text. */
export const FRAME_CAPTION_CLASS = 'qr-frame-caption'

export interface FramedSvg {
  svg: string
  width: number
  height: number
  matrixCount: number
}

/** The width of the whole frame around a QR code `size` wide. */
export function frameOuterWidth(
  f: Pick<FrameConfig, 'textPosition' | 'captionWidth' | 'gap' | 'padding' | 'borderWidth'>,
  size: number
): number {
  const { textPosition, captionWidth, gap, padding, borderWidth } = { ...DEFAULT_FRAME, ...f }
  const isSide = textPosition === 'left' || textPosition === 'right'
  const caption = isSide ? (captionWidth > 0 ? captionWidth : size) + gap : 0
  return size + caption + 2 * padding + 2 * borderWidth
}

/**
 * Compose a frame (border + caption) around the QR fragment. Output is a
 * single SVG element so SVG-to-canvas rasterisation stays flat and
 * cross-browser safe.
 */
export function renderFramed(config: ResolvedQRCodeConfig, qrBorderRadius = 0): FramedSvg {
  const { fragment, size, matrixCount } = renderQrFragment(config)
  if (!config.frame) {
    return { svg: wrapAsSvg(fragment, size, size), width: size, height: size, matrixCount }
  }

  const f: Required<FrameConfig> = { ...DEFAULT_FRAME, ...config.frame }
  const isSide = f.textPosition === 'left' || f.textPosition === 'right'
  const captionWidth = f.captionWidth > 0 ? f.captionWidth : size
  const direction = detectTextDirection(f.text)
  const measure = (text: string) => measureText(text, f.fontFamily, f.fontSize, direction)
  // Wrap the caption the same way the preview (QRCodeFrame.vue) does: side
  // captions render in a fixed-width column (captionWidth px, defaulting to
  // the QR size), top/bottom captions wrap within the QR width. Without
  // wrapping, a long caption line inflates the frame far beyond the
  // preview's proportions.
  const wrapWidth = isSide ? captionWidth : size
  const lines = wrapLines(f.text, wrapWidth, (text) => measure(text).width)
  const lineHeight = f.fontSize * PREVIEW_FRAME_LINE_HEIGHT
  const textBlockHeight = lineHeight * lines.length
  // Like CSS, centre the font's own height (ascent + descent) in each line;
  // browsers put any odd pixel of the leftover space below the text. The
  // epsilon keeps a whole number of pixels from flooring one too low.
  // Measured on sample text: a browser that doesn't report the font's own
  // height reports that of the text, and no text has no height.
  const font = measure('Hg')
  const firstBaseline =
    Math.floor((lineHeight - (font.ascent + font.descent)) / 2 + 1e-6) + font.ascent

  const padding = f.padding
  // The QR and the caption are a fixed gap apart, whatever the padding.
  const gap = f.gap
  /**
   * Border sits OUTSIDE the QR + padding box — matches the CSS preview
   * (QRCodeFrame.vue) where the border element wraps a content box that
   * already includes the QR and padding. Without including borderWidth in
   * the outer dimensions and offsetting the QR by borderWidth, a thick
   * border with padding=0 would be painted in the same pixels the QR
   * occupies, leaving only the side opposite the caption visible.
   */
  const bw = f.borderWidth
  const outerW = frameOuterWidth(f, size)
  let outerH: number
  let qrX: number
  let qrY: number
  let textX: number
  let textY: number
  let textAnchor: 'start' | 'middle' | 'end'

  // Side captions taller than the QR grow the frame (the preview's flexbox
  // does the same); the QR stays vertically centred. When the caption is
  // shorter than the QR this reduces to padding + bw, matching top/bottom.
  const sideOuterH = Math.max(size, textBlockHeight) + 2 * padding + 2 * bw
  const sideQrY = (sideOuterH - size) / 2

  switch (f.textPosition) {
    case 'top':
      outerH = size + textBlockHeight + gap + 2 * padding + 2 * bw
      qrX = padding + bw
      qrY = textBlockHeight + gap + padding + bw
      textX = outerW / 2
      textY = padding + bw + firstBaseline
      textAnchor = 'middle'
      break
    case 'bottom':
      outerH = size + textBlockHeight + gap + 2 * padding + 2 * bw
      qrX = padding + bw
      qrY = padding + bw
      textX = outerW / 2
      textY = size + gap + padding + bw + firstBaseline
      textAnchor = 'middle'
      break
    case 'left':
      outerH = sideOuterH
      qrX = wrapWidth + gap + padding + bw
      qrY = sideQrY
      textX = padding + bw + wrapWidth / 2
      textY = (outerH - textBlockHeight) / 2 + firstBaseline
      textAnchor = 'middle'
      break
    case 'right':
      outerH = sideOuterH
      qrX = padding + bw
      qrY = sideQrY
      textX = size + gap + padding + bw + wrapWidth / 2
      textY = (outerH - textBlockHeight) / 2 + firstBaseline
      textAnchor = 'middle'
      break
  }

  // The border is a stroke centred on this rect, so its radius sits half a
  // border width inside the frame's outer corner radius.
  const halfBorder = f.borderWidth / 2
  const strokeRadius = Math.max(0, f.borderRadius - halfBorder)
  const borderRect =
    `<rect x="${halfBorder}" y="${halfBorder}" width="${outerW - f.borderWidth}" ` +
    `height="${outerH - f.borderWidth}" rx="${strokeRadius}" ry="${strokeRadius}" ` +
    `fill="${escapeAttr(f.backgroundColor)}" stroke="${escapeAttr(f.borderColor)}" ` +
    `stroke-width="${f.borderWidth}"/>`

  // Background image: cover the area inside the border (CSS background-size:
  // cover, which sizes the image to the padding box), clipped to the border
  // radius like the preview's overflow. The border stroke is re-painted on top
  // so the image can't cover its inner half.
  let backgroundImageNodes = ''
  if (f.backgroundImage) {
    const clipId = 'frame-bg-clip'
    const area = { x: bw, y: bw, width: outerW - 2 * bw, height: outerH - 2 * bw }
    const ratio = f.backgroundImageAspectRatio
    if (ratio > 0) {
      // Grow the image box to the image's own shape, centred on the area.
      const width = Math.max(area.width, area.height * ratio)
      const height = width / ratio
      area.x += (area.width - width) / 2
      area.y += (area.height - height) / 2
      area.width = width
      area.height = height
    }
    backgroundImageNodes =
      `<defs><clipPath id="${clipId}">` +
      `<rect x="0" y="0" width="${outerW}" height="${outerH}" rx="${f.borderRadius}" ry="${f.borderRadius}"/>` +
      `</clipPath></defs>` +
      `<image href="${escapeAttr(f.backgroundImage)}" x="${area.x}" y="${area.y}" width="${area.width}" ` +
      `height="${area.height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})"/>` +
      `<rect x="${halfBorder}" y="${halfBorder}" width="${outerW - f.borderWidth}" ` +
      `height="${outerH - f.borderWidth}" rx="${strokeRadius}" ry="${strokeRadius}" ` +
      `fill="none" stroke="${escapeAttr(f.borderColor)}" stroke-width="${f.borderWidth}"/>`
  }

  const dirAttr = direction === 'rtl' ? ' direction="rtl"' : ''
  const textNode =
    `<text class="${FRAME_CAPTION_CLASS}" x="${textX}" y="${textY}" ` +
    `font-family="${escapeAttr(f.fontFamily)}" font-size="${f.fontSize}" ` +
    `fill="${escapeAttr(f.textColor)}" text-anchor="${textAnchor}"${dirAttr}>` +
    lines
      .map((line, i) => {
        // A word too wide for the column isn't centred: like CSS, it starts
        // at the column's start edge and overflows on the far side.
        const overflow = Math.max(0, measure(line).width - wrapWidth)
        const x = direction === 'rtl' ? textX - overflow / 2 : textX + overflow / 2
        // An absolute y per line: a dy on an empty line would be ignored.
        return `<tspan x="${x}" y="${textY + i * lineHeight}">${escapeText(line)}</tspan>`
      })
      .join('') +
    `</text>`

  // Lift the <image> (centre logo) out of the QR group with its x/y rewritten
  // to absolute viewBox coordinates. Reason: the raster export path needs to
  // strip the <image> and draw it separately on canvas to bypass SVG-img
  // sandboxing of external resources; that's much simpler when the image's
  // coordinates are already absolute and don't require composing a parent
  // transform. Visually identical to the original — same final position,
  // same z-order (still drawn after the QR fragment).
  const { fragment: qrInnerFragment, image: liftedImage } = liftImage(fragment, qrX, qrY)
  const qrClipId = 'qr-corner-clip'
  // A shaped code has no corners to round.
  const clipsQr = qrBorderRadius > 0 && prepareShape(config.shape) === null
  const qrClipDef = clipsQr
    ? `<defs><clipPath id="${qrClipId}"><rect x="0" y="0" width="${size}" height="${size}" ` +
      `rx="${qrBorderRadius}" ry="${qrBorderRadius}"/></clipPath></defs>`
    : ''
  const qrGroup =
    qrClipDef +
    `<g transform="translate(${qrX}, ${qrY})"${clipsQr ? ` clip-path="url(#${qrClipId})"` : ''}>` +
    `${qrInnerFragment}</g>`

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `viewBox="0 0 ${outerW} ${outerH}" width="${outerW}" height="${outerH}">` +
    borderRect +
    backgroundImageNodes +
    qrGroup +
    liftedImage +
    textNode +
    `</svg>`

  return { svg, width: outerW, height: outerH, matrixCount }
}

function liftImage(fragment: string, dx: number, dy: number): { fragment: string; image: string } {
  const match = fragment.match(/<image\b[^>]*\/>/)
  if (!match) return { fragment, image: '' }
  const adjusted = match[0]
    .replace(/\bx="([\d.]+)"/, (_, v) => `x="${parseFloat(v) + dx}"`)
    .replace(/\by="([\d.]+)"/, (_, v) => `y="${parseFloat(v) + dy}"`)
  return {
    fragment: fragment.replace(match[0], ''),
    image: adjusted
  }
}

/**
 * Greedy word-wrap, following the preview's CSS (`white-space: pre-line`):
 * line breaks (\n, \r\n or \r) are kept, including blank lines, and runs of
 * spaces and tabs become one space. A line can break at a space, and between
 * the characters of Chinese, Japanese and Korean text, which has no spaces. A
 * single word wider than the column gets its own line rather than being broken
 * mid-word, as the preview's CSS column does. A caption without any text has no
 * lines at all, like an empty paragraph in the preview.
 */
function wrapLines(text: string, maxWidth: number, widthOf: (text: string) => number): string[] {
  if (text.trim() === '') return []
  const out: string[] = []
  for (const paragraph of text.split(/\r\n?|\n/)) {
    const pieces = breakablePieces(paragraph)
    if (pieces.length === 0) {
      out.push('')
      continue
    }
    let line = ''
    for (const { text: piece, spaceBefore } of pieces) {
      const candidate = line ? `${line}${spaceBefore ? ' ' : ''}${piece}` : piece
      if (line && widthOf(candidate) > maxWidth) {
        out.push(line)
        line = piece
      } else {
        line = candidate
      }
    }
    out.push(line)
  }
  return out
}

// Characters a line can break before or after without a space: Chinese,
// Japanese and Korean text, and their punctuation.
const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/u
// CJK punctuation a line mustn't start with, or end with.
const NO_LINE_START =
  /^[、。，．：；！？）」』】〕〉》〙〗〟’”ー々ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]$/u
const NO_LINE_END = /^[（「『【〔〈《〘〖〝‘“]$/u

/**
 * The pieces of a paragraph a line can break between, in order. `spaceBefore`
 * is whether a space separates a piece from the one before it.
 */
function breakablePieces(paragraph: string): { text: string; spaceBefore: boolean }[] {
  const pieces: { text: string; spaceBefore: boolean }[] = []
  for (const word of paragraph.split(/[ \t]+/)) {
    if (word === '') continue
    let spaceBefore = pieces.length > 0
    let run = ''
    const flush = () => {
      if (!run) return
      pieces.push({ text: run, spaceBefore })
      run = ''
      spaceBefore = false
    }
    for (const char of word) {
      if (NO_LINE_START.test(char)) {
        // Keep closing punctuation and small kana with what precedes it.
        if (!run && pieces.length > 0 && !spaceBefore) {
          pieces[pieces.length - 1].text += char
        } else {
          run += char
          // Flush after CJK closing punctuation so following Latin (e.g.
          // "PNG、JPG、SVG") can wrap after it; keep non-CJK quotes like "’"
          // in the run so contractions like "don’t" stay whole.
          if (CJK.test(char)) flush()
        }
        continue
      }
      if (run && NO_LINE_END.test(run.at(-1)!)) {
        // Opening punctuation stays in `run` so whatever follows (CJK or
        // Latin) stays on the same line with it.
        run += char
        if (CJK.test(char) && !NO_LINE_END.test(char)) flush()
        continue
      }
      if (!CJK.test(char)) {
        run += char
        continue
      }
      flush()
      run = char
      if (!NO_LINE_END.test(char)) flush()
    }
    flush()
  }
  // A space doesn't let a line start with closing punctuation or end with
  // opening punctuation either, so join those pieces across it.
  return pieces.reduce<{ text: string; spaceBefore: boolean }[]>((joined, piece) => {
    const previous = joined.at(-1)
    if (
      previous &&
      piece.spaceBefore &&
      (NO_LINE_START.test([...piece.text][0]) || NO_LINE_END.test([...previous.text].at(-1)!))
    ) {
      previous.text += ` ${piece.text}`
    } else {
      joined.push(piece)
    }
    return joined
  }, [])
}

const RTL_SCRIPT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u
const LETTER = /\p{L}/u

/**
 * Resolve a caption's base direction the way HTML `dir="auto"` does (UAX #9
 * rules P2/P3): scan for the first strong directional character.
 */
function detectTextDirection(text: string): 'ltr' | 'rtl' {
  for (const char of text) {
    if (char === '\u200f' || char === '\u061c') return 'rtl'
    if (char === '\u200e') return 'ltr'
    if (LETTER.test(char)) return RTL_SCRIPT.test(char) ? 'rtl' : 'ltr'
  }
  return 'ltr'
}

let measuringContext: CanvasRenderingContext2D | null | undefined

/**
 * Measure caption text: its width, and how far its font reaches above and
 * below the baseline. In a browser this asks the browser itself, so the
 * caption wraps and sits where the preview's does. Elsewhere, and for
 * anything the browser doesn't report, it estimates 0.6 em per character in
 * a font 1.2 em tall — fine for layout sizing.
 */
function measureText(
  text: string,
  fontFamily: string,
  fontSize: number,
  direction: 'ltr' | 'rtl' = 'ltr'
) {
  // Combining marks (e.g. Arabic harakat, Hebrew niqqud) have zero advance width.
  const estimate = {
    width: text.replace(/\p{M}/gu, '').length * fontSize * 0.6,
    ascent: fontSize,
    descent: fontSize * 0.2
  }
  if (measuringContext === undefined) {
    measuringContext =
      typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  }
  if (!measuringContext) return estimate
  // A font the canvas can't parse is ignored and would leave the font of the
  // previous caption in place: start from one that always parses.
  measuringContext.font = `${fontSize}px sans-serif`
  measuringContext.font = `${fontSize}px ${fontFamily}`
  measuringContext.direction = direction
  const metrics = measuringContext.measureText(text)
  // Layout uses a font's height in whole pixels. Browsers that don't report
  // the font's own height yet fall back to the height of this text.
  const ascent = metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent
  const descent = metrics.fontBoundingBoxDescent ?? metrics.actualBoundingBoxDescent
  return {
    // Chromium and WebKit lay text out in 1/64 px steps and let a line run one
    // step over its box. Take that step off, so such a line fits here as well.
    width: Number.isFinite(metrics.width)
      ? Math.max(0, Math.ceil(metrics.width * 64) / 64 - 1 / 64)
      : estimate.width,
    ascent: Number.isFinite(ascent) ? Math.round(ascent) : estimate.ascent,
    descent: Number.isFinite(descent) ? Math.round(descent) : estimate.descent
  }
}
