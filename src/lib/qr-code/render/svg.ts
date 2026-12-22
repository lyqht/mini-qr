import type { ResolvedQRCodeConfig } from '../types'
import { buildMatrix } from '../matrix'
import { buildDotsPath } from './dots'
import { buildCornerDotsPath, buildCornerSquaresPath } from './corners'
import { computeImagePlacement, resolveEffectiveErrorCorrectionLevel } from './image'
import {
  buildShapeFill,
  canvasModules,
  layoutShape,
  shapeOutlinePath,
  SHAPE_EDGE_MODULES
} from './shapes'

export interface RenderedQR {
  svg: string
  width: number
  height: number
  matrixCount: number
}

const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'

/**
 * Build the QR portion of an SVG (matrix + corners + logo) at viewBox
 * `0 0 size size`. Returned as a fragment string so the caller can either
 * wrap it in a frame or emit as a standalone SVG. With a shape, the code is
 * drawn inside it and the rest of the shape is filled with decoy dots.
 */
export function renderQrFragment(config: ResolvedQRCodeConfig): {
  fragment: string
  size: number
  matrixCount: number
} {
  const effectiveEcLevel = resolveEffectiveErrorCorrectionLevel(
    Boolean(config.image),
    config.errorCorrectionLevel
  )
  const { matrix, count } = buildMatrix(config.data, effectiveEcLevel)
  const layout = layoutShape(config.shape, count)
  const moduleSize = config.size / canvasModules(config.shape, count, config.margin)
  // Where the grid starts: past the margin, and for a shape past its edge too.
  const offset = (config.margin + (layout ? SHAPE_EDGE_MODULES : 0)) * moduleSize
  // The code's top-left corner: in a shape, where the layout put it.
  const codeX = layout ? offset + layout.codeCol * moduleSize : offset
  const codeY = layout ? offset + layout.codeRow * moduleSize : offset

  const parts: string[] = []

  if (config.background.color && config.background.color !== 'transparent') {
    const fill = escapeAttr(config.background.color)
    if (layout) {
      // A shaped code's background is the shape, its edge and margin included,
      // so the code exports as the shape and the rest stays transparent. They
      // are a stroke as wide as both on each side of the outline: round joins
      // keep it the same distance from the shape all the way round, and it
      // ends at the image's edge.
      const outline = shapeOutlinePath(config.shape, offset, offset, layout.gridSize * moduleSize)
      const strokeWidth = 2 * offset
      parts.push(
        `<path class="qr-bg" fill="${fill}" stroke="${fill}" stroke-width="${strokeWidth}" ` +
          `stroke-linejoin="round" d="${outline}"/>`
      )
    } else {
      parts.push(
        `<rect class="qr-bg" x="0" y="0" width="${config.size}" height="${config.size}" fill="${fill}"/>`
      )
    }
  }

  const placement = config.image
    ? computeImagePlacement({
        image: config.image,
        count,
        moduleSize,
        offset: codeX,
        offsetY: codeY,
        totalSize: config.size,
        errorCorrectionLevel: effectiveEcLevel
      })
    : undefined

  if (layout) {
    const fillPath = buildDotsPath({
      matrix: buildShapeFill(layout, matrix, count),
      count: layout.gridSize,
      moduleSize,
      offset,
      shape: config.dots.shape,
      skipFinders: false
    })
    if (fillPath) {
      parts.push(
        `<path class="qr-shape-fill" fill-rule="evenodd" fill="${escapeAttr(config.dots.color)}" d="${fillPath}"/>`
      )
    }
  }

  const dotsPath = buildDotsPath({
    matrix,
    count,
    moduleSize,
    offset: codeX,
    offsetY: codeY,
    shape: config.dots.shape,
    hideCell: placement?.hidesCell
  })
  if (dotsPath) {
    parts.push(
      `<path class="qr-dots" fill-rule="evenodd" fill="${escapeAttr(config.dots.color)}" d="${dotsPath}"/>`
    )
  }

  const cornerSquaresPath = buildCornerSquaresPath({
    count,
    moduleSize,
    offset: codeX,
    offsetY: codeY,
    shape: config.cornerSquares.shape
  })
  if (cornerSquaresPath) {
    parts.push(
      `<path class="qr-corner-square" fill-rule="evenodd" fill="${escapeAttr(
        config.cornerSquares.color
      )}" d="${cornerSquaresPath}"/>`
    )
  }

  const cornerDotsPath = buildCornerDotsPath({
    count,
    moduleSize,
    offset: codeX,
    offsetY: codeY,
    shape: config.cornerDots.shape
  })
  if (cornerDotsPath) {
    parts.push(
      `<path class="qr-corner-dot" fill="${escapeAttr(config.cornerDots.color)}" d="${cornerDotsPath}"/>`
    )
  }

  if (placement && config.image) {
    const innerWidth = placement.width - 2 * placement.margin
    const innerHeight = placement.height - 2 * placement.margin
    const innerX = placement.x + placement.margin
    const innerY = placement.y + placement.margin
    if (innerWidth > 0 && innerHeight > 0) {
      const crossOrigin = config.image.crossOrigin
        ? ` crossorigin="${config.image.crossOrigin}"`
        : ''
      parts.push(
        `<image class="qr-logo" href="${escapeAttr(config.image.href)}" xlink:href="${escapeAttr(
          config.image.href
        )}" x="${innerX}" y="${innerY}" width="${innerWidth}" height="${innerHeight}" preserveAspectRatio="xMidYMid meet"${crossOrigin}/>`
      )
    }
  }

  return { fragment: parts.join(''), size: config.size, matrixCount: count }
}

/**
 * Compose the QR fragment into a complete `<svg>` document. No frame applied.
 */
export function wrapAsSvg(fragment: string, width: number, height: number): string {
  return (
    `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" viewBox="0 0 ${width} ${height}" ` +
    `width="${width}" height="${height}">${fragment}</svg>`
  )
}

export function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
