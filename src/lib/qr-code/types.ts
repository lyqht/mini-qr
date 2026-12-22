export type DotShape = 'square' | 'rounded' | 'extra-rounded' | 'classy' | 'classy-rounded' | 'dots'
export type CornerSquareShape = 'square' | 'rounded' | 'extra-rounded' | 'dot'
export type CornerDotShape = 'square' | 'rounded' | 'dot'
export type ECLevel = 'L' | 'M' | 'Q' | 'H'
export type TextPosition = 'top' | 'bottom' | 'left' | 'right'
export type QRShapeName = 'square' | 'circle' | 'heart' | 'triangle'
/**
 * The outline of the whole code, not of each dot (that is `dots.shape`). Any
 * shape but 'square' keeps the QR code whole and puts it in the largest square
 * that fits inside the shape, then fills the rest of the shape with decoy dots.
 *
 * A custom shape is a mask: rows of '0'/'1', '1' = inside, one cell per square
 * pixel of the shape (the format of ImageConfig.mask). A missing cell counts as
 * '0'. Empty borders are ignored and enclosed holes are filled, so an outline
 * drawing works like its silhouette.
 */
export type QRShape = QRShapeName | { mask: string[] }

export interface DotsConfig {
  shape?: DotShape
  color?: string
}

export interface CornerSquaresConfig {
  shape?: CornerSquareShape
  color?: string
}

export interface CornerDotsConfig {
  shape?: CornerDotShape
  color?: string
}

export interface BackgroundConfig {
  color?: string
}

export interface ImageConfig {
  href: string
  sizeRatio?: number
  margin?: number
  /**
   * Which dots behind the logo are hidden: none (`false`, the logo is drawn
   * over them), those in its bounding box (`true`, the default) or those its
   * shape covers or encloses ('shape'): the inside of an 'O' is cleared, the
   * inside of a 'U' keeps its dots. 'shape' needs `mask` and hides the bounding
   * box without it.
   */
  hideBackgroundDots?: boolean | 'shape'
  /**
   * The logo's opaque pixels as rows of '0'/'1' ('1' = opaque), stretched over
   * the image. Only read by 'shape'.
   */
  mask?: string[]
  crossOrigin?: 'anonymous' | 'use-credentials'
  aspectRatio?: number
}

export interface FrameConfig {
  text: string
  textPosition: TextPosition
  textColor?: string
  backgroundColor?: string
  borderColor?: string
  borderWidth?: number
  borderRadius?: number
  padding?: number
  fontFamily?: string
  fontSize?: number
  /**
   * Side captions (left/right) only: caption column width in px, same units
   * as padding/fontSize. 0 or absent = auto (the QR size), mirroring the
   * preview's default caption column.
   */
  captionWidth?: number
  /**
   * Frame background image href (data:image URI or http(s) URL). Drawn over
   * backgroundColor, covering the frame inside its border, clipped to the
   * border radius.
   */
  backgroundImage?: string
  /**
   * Width / height of the background image. With it the image is placed to
   * cover the frame explicitly; without it (0) that is left to the renderer,
   * which Chromium and WebKit only get right for raster images, not SVG ones.
   */
  backgroundImageAspectRatio?: number
  /**
   * Space between the QR and the caption in px, same units as padding. Absent
   * = the preview's gap (16). Like padding it doesn't grow with `size`: set it
   * when a larger QR should stand further from its caption.
   */
  gap?: number
}

export interface QRCodeConfig {
  data: string
  size?: number
  /** Space around the code in modules; with a shape, around the shape. */
  margin?: number
  errorCorrectionLevel?: ECLevel
  shape?: QRShape
  dots?: DotsConfig
  cornerSquares?: CornerSquaresConfig
  cornerDots?: CornerDotsConfig
  background?: BackgroundConfig
  image?: ImageConfig
  frame?: FrameConfig
}

export interface RasterOptions {
  width?: number
  height?: number
  quality?: number
  background?: string
}

export interface QRCodeInstance {
  readonly svgElement: SVGSVGElement
  update(partial: Partial<QRCodeConfig>): void
  toSVGString(): string
  toPNGBlob(opts?: RasterOptions): Promise<Blob>
  toJPGBlob(opts?: RasterOptions): Promise<Blob>
  attachTo(el: HTMLElement): void
  dispose(): void
}

export interface ResolvedQRCodeConfig {
  data: string
  size: number
  margin: number
  errorCorrectionLevel: ECLevel
  /** Absent = 'square'. */
  shape?: QRShape
  dots: Required<DotsConfig>
  cornerSquares: Required<CornerSquaresConfig>
  cornerDots: Required<CornerDotsConfig>
  background: Required<BackgroundConfig>
  image?: ImageConfig
  frame?: FrameConfig
}

export const DEFAULT_CONFIG: Omit<ResolvedQRCodeConfig, 'data'> = {
  size: 200,
  // ISO/IEC 18004's minimum quiet zone (#308), matching the ASCII exporter's
  // own DEFAULT_QUIET_ZONE. Only applies when a config omits margin entirely
  // — an explicit margin (including 0, as every built-in preset sets) is
  // always honoured as-is. This is a default, not an enforced floor: forcing
  // it onto every config regardless of output resolution shrinks module
  // pixel density enough to make small, high-density exports (e.g. a
  // logo'd/stylised 200px preset with long data) fail to scan.
  margin: 4,
  errorCorrectionLevel: 'Q',
  dots: { shape: 'square', color: '#000000' },
  cornerSquares: { shape: 'square', color: '#000000' },
  cornerDots: { shape: 'square', color: '#000000' },
  background: { color: 'transparent' }
}
