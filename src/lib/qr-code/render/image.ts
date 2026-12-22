import type { ECLevel, ImageConfig } from '../types'

export interface ImagePlacement {
  x: number
  y: number
  size: number
  width: number
  height: number
  margin: number
  hidesCell: (r: number, c: number) => boolean
}

export interface PlacementInput {
  image: ImageConfig
  count: number
  moduleSize: number
  /** Left edge of the code; also its top unless `offsetY` is given. */
  offset: number
  offsetY?: number
  totalSize: number
  errorCorrectionLevel: ECLevel
}

// Per qr-code-styling: imageSize is a fraction of the QR's error-correction
// capacity, NOT a fraction of the QR width. Multiplying by the EC factor caps
// the image at the share of modules the QR can survive losing. Same numbers
// as the upstream library so visual parity holds.
const EC_FACTOR: Record<ECLevel, number> = { L: 0.07, M: 0.15, Q: 0.25, H: 0.3 }

// The EC_FACTOR formula treats hidden modules as if they were independently
// correctable bits, but a contiguous centre block corrupts whichever
// codewords its bits happen to belong to — and QR's zigzag interleaving
// scatters a small block across many codewords at once. For short data
// (low module count, e.g. a short URL at version 1-2) this blows straight
// through the code's actual error-correction budget: verified by rendering
// real QR codes through this exact pipeline and decoding the exported PNG —
// at the raw EC_FACTOR formula, ratios as low as 0.55 (well under the max of
// 1.0 the UI allows) already produce codes no decoder can read (#309).
// Capping the hidden square at a flat 30% of the matrix width keeps every
// tested level/version combination comfortably inside its correction budget.
const SAFE_MAX_AXIS_FRACTION = 0.3

/**
 * Level 'L' has so little redundancy that even a single small centre logo
 * exceeds it regardless of sizeRatio (verified empirically: a 3-module-wide
 * hidden square — 14% of a version-1 matrix — already breaks decoding at L).
 * Whenever a logo is present, encode at 'Q' or better so the hidden area has
 * a real error-correction budget to draw on.
 */
export function resolveEffectiveErrorCorrectionLevel(hasImage: boolean, level: ECLevel): ECLevel {
  if (!hasImage) return level
  return level === 'L' || level === 'M' ? 'Q' : level
}

/**
 * Compute where the centre logo lands inside the QR area plus the matrix-cell
 * mask used to skip body dots underneath. The image is sized to fit within
 * the QR's error-correction budget, mirroring qr-code-styling's formula:
 *
 *   maxHiddenDots = floor(imageSize * EC_FACTOR[level] * count^2)
 *   maxHiddenAxisDots = floor(sqrt(maxHiddenDots))
 *
 * ...then clamped to SAFE_MAX_AXIS_FRACTION of the matrix width (see above).
 */
export function computeImagePlacement(input: PlacementInput): ImagePlacement {
  const { image, count, moduleSize, offset, totalSize, errorCorrectionLevel } = input
  const offsetY = input.offsetY ?? offset
  const sizeRatio = clamp01(image.sizeRatio ?? 0.4)
  const marginPx = Math.max(0, image.margin ?? 0)

  const maxHiddenDots = Math.floor(sizeRatio * EC_FACTOR[errorCorrectionLevel] * count * count)
  let maxAxisDots = Math.floor(Math.sqrt(Math.max(0, maxHiddenDots)))
  // Keep the mask odd so it stays symmetric around the matrix centre — matches
  // qr-code-styling's centring and avoids off-by-one drift at small sizes.
  if (maxAxisDots % 2 === 0 && maxAxisDots > 1) maxAxisDots -= 1
  if (maxAxisDots < 1) maxAxisDots = 1

  const safeMaxAxisDots = Math.max(1, Math.floor(count * SAFE_MAX_AXIS_FRACTION))
  if (maxAxisDots > safeMaxAxisDots) {
    maxAxisDots =
      safeMaxAxisDots % 2 === 0 && safeMaxAxisDots > 1 ? safeMaxAxisDots - 1 : safeMaxAxisDots
  }

  const aspectRatio = normalizeAspectRatio(image.aspectRatio)
  const widthDots = aspectRatio >= 1 ? maxAxisDots : toOddAtLeastOne(maxAxisDots * aspectRatio)
  const heightDots = aspectRatio >= 1 ? toOddAtLeastOne(maxAxisDots / aspectRatio) : maxAxisDots

  const width = widthDots * moduleSize
  const height = heightDots * moduleSize
  const imageSizeInPx = Math.max(width, height)
  const x = offset + (count * moduleSize - width) / 2
  const y = offsetY + (count * moduleSize - height) / 2

  void totalSize

  const hideBackground = image.hideBackgroundDots ?? true
  if (!hideBackground) {
    return { x, y, size: imageSizeInPx, width, height, margin: marginPx, hidesCell: () => false }
  }

  const centreModule = (count - 1) / 2
  const halfHeight = (heightDots - 1) / 2
  const halfWidth = (widthDots - 1) / 2
  const minR = Math.floor(centreModule - halfHeight)
  const maxR = Math.ceil(centreModule + halfHeight)
  const minC = Math.floor(centreModule - halfWidth)
  const maxC = Math.ceil(centreModule + halfWidth)
  const placement = { x, y, size: imageSizeInPx, width, height, margin: marginPx }
  const inBox = (r: number, c: number) => r >= minR && r <= maxR && c >= minC && c <= maxC
  if (hideBackground !== 'shape' || !image.mask?.length) return { ...placement, hidesCell: inBox }

  // 'shape' hides only box modules, so it never hides a module the plain box
  // would keep and stays inside the same scannability budget. The mask is laid
  // over the logo exactly where svg.ts draws it: the box inset by the margin,
  // then fitted to the image's aspect ratio (preserveAspectRatio "meet"). As the
  // margin shrinks the logo, it keeps the dots that same distance away from its
  // shape.
  const marginDots = marginPx / moduleSize
  const fit = Math.min((widthDots - 2 * marginDots) / aspectRatio, heightDots - 2 * marginDots)
  if (!(fit > 0)) return { ...placement, hidesCell: inBox }
  const logo = {
    x: (count - fit * aspectRatio) / 2,
    y: (count - fit) / 2,
    width: fit * aspectRatio,
    height: fit
  }
  const rows = maxR - minR + 1
  const cols = maxC - minC + 1
  const reached = new Uint8Array(rows * cols)
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (maskReaches(image.mask, logo, r, c, marginDots)) {
        reached[(r - minR) * cols + (c - minC)] = 1
      }
    }
  }
  const kept = keepConnected(reached, rows, cols)
  return {
    ...placement,
    hidesCell: (r: number, c: number) => inBox(r, c) && !kept[(r - minR) * cols + (c - minC)]
  }
}

/**
 * Which modules of a `rows` × `cols` box keep their dots: those the logo
 * doesn't reach that connect to the edge of the box, and through it to the
 * rest of the code, without crossing a reached one. That keeps the dots in the
 * logo's open holes (inside a 'U') and clears its closed ones (inside an 'O'),
 * which would otherwise leave islands of dots in the logo. Only modules that
 * share an edge connect, so a diagonal line of reached modules is a closed wall.
 * Both arrays are row-major, 1 = yes.
 */
export function keepConnected(reached: Uint8Array, rows: number, cols: number): Uint8Array {
  const kept = new Uint8Array(rows * cols)
  const pending: number[] = []
  const keep = (i: number) => {
    if (reached[i] || kept[i]) return
    kept[i] = 1
    pending.push(i)
  }
  for (let r = 0; r < rows; r++) {
    keep(r * cols)
    keep(r * cols + cols - 1)
  }
  for (let c = 0; c < cols; c++) {
    keep(c)
    keep((rows - 1) * cols + c)
  }
  for (let i = pending.pop(); i !== undefined; i = pending.pop()) {
    const c = i % cols
    if (i >= cols) keep(i - cols)
    if (i < (rows - 1) * cols) keep(i + cols)
    if (c > 0) keep(i - 1)
    if (c < cols - 1) keep(i + 1)
  }
  return kept
}

/**
 * True when an opaque mask pixel overlaps the module at row `r`, column `c`, or
 * comes closer to it than `margin` (in modules).
 */
function maskReaches(
  mask: string[],
  logo: { x: number; y: number; width: number; height: number },
  r: number,
  c: number,
  margin: number
): boolean {
  // Size of a mask pixel in modules.
  const pw = logo.width / mask[0].length
  const ph = logo.height / mask.length
  // Only the pixels within `margin` of the module on both axes can qualify.
  const y0 = Math.max(0, Math.floor((r - margin - logo.y) / ph))
  const y1 = Math.min(mask.length, Math.ceil((r + 1 + margin - logo.y) / ph))
  const x0 = Math.max(0, Math.floor((c - margin - logo.x) / pw))
  const x1 = Math.ceil((c + 1 + margin - logo.x) / pw)
  for (let y = y0; y < y1; y++) {
    for (let x = mask[y].indexOf('1', x0); x !== -1 && x < x1; x = mask[y].indexOf('1', x + 1)) {
      // Gap between the pixel and the module on each axis; negative = overlap.
      const dx = Math.max(logo.x + x * pw - (c + 1), c - (logo.x + (x + 1) * pw))
      const dy = Math.max(logo.y + y * ph - (r + 1), r - (logo.y + (y + 1) * ph))
      if (dx < -OVERLAP_EPSILON && dy < -OVERLAP_EPSILON) return true
      if (Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) < margin) return true
    }
  }
  return false
}

// Pixels and modules that merely share an edge must not count as overlapping
// because of floating-point noise.
const OVERLAP_EPSILON = 1e-9

function normalizeAspectRatio(ratio: number | undefined): number {
  return ratio !== undefined && Number.isFinite(ratio) && ratio > 0 ? ratio : 1
}

function toOddAtLeastOne(value: number): number {
  const rounded = Math.max(1, Math.round(value))
  return rounded % 2 === 0 ? rounded - 1 : rounded
}

function clamp01(v: number): number {
  if (Number.isNaN(v)) return 0.4
  if (v < 0) return 0
  if (v > 1) return 1
  return v
}
