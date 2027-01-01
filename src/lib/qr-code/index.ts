export { createQRCode } from './core'
export { renderQrFragment, wrapAsSvg } from './render/svg'
export { renderFramed } from './frame'
export { buildMatrix, measureQRCapacity, MAX_DATA_BYTES } from './matrix'
export { resolveEffectiveErrorCorrectionLevel } from './render/image'
export { canvasModules, prepareShape, shapeGridSize } from './render/shapes'
export { rasterizeSvg } from './render/canvas'
export { fixIconifyUrl, fromLegacyOptions } from './legacy-adapter'
export { buildSvgExportString, previewFrameWidth } from './svg-export'
export {
  PREVIEW_QR_SIZE,
  PREVIEW_FRAME_FONT_FAMILY,
  PREVIEW_FRAME_FONT_SIZE,
  PREVIEW_FRAME_GAP,
  PREVIEW_FRAME_LINE_HEIGHT
} from './preview'
export { qrMatrixToText } from './ascii-export'
export type { SvgExportInput, LegacyFrameInput, LegacyFrameStyle } from './svg-export'
export type { AsciiFormat, AsciiExportOptions } from './ascii-export'

export type {
  BackgroundConfig,
  CornerDotShape,
  CornerDotsConfig,
  CornerSquareShape,
  CornerSquaresConfig,
  DotShape,
  DotsConfig,
  ECLevel,
  FrameConfig,
  ImageConfig,
  QRCodeConfig,
  QRShape,
  QRShapeName,
  QRCodeInstance,
  RasterOptions,
  ResolvedQRCodeConfig,
  TextPosition
} from './types'

// Legacy compatibility re-exports — drop-in for `qr-code-styling` types so
// existing import sites in the app change source path only.
export type {
  CornerDotType,
  CornerSquareType,
  DotType,
  DrawType,
  ErrorCorrectionLevel,
  FileExtension,
  Gradient,
  GradientType,
  Mode,
  Options,
  ShapeType,
  TypeNumber
} from './legacy-types'
