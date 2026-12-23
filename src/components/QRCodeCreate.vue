<script setup lang="ts">
import BatchExportFieldsGuide from '@/components/BatchExportFieldsGuide.vue'
import ColorContrastToast from '@/components/ColorContrastToast.vue'
import CopyImageModal from '@/components/CopyImageModal.vue'
import DataTemplatesModal from '@/components/DataTemplatesModal.vue'
import FrameFontPicker from '@/components/FrameFontPicker.vue'
import InfoPopover from '@/components/InfoPopover.vue'
import QRCodeFrame from '@/components/QRCodeFrame.vue'
import SettingsGroup from '@/components/SettingsGroup.vue'
import StyledQRCode from '@/components/StyledQRCode.vue'
import { resolvePath } from '@/utils/basePath'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger
} from '@/components/ui/accordion'
import { Combobox } from '@/components/ui/Combobox'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import QRSimpleFieldsCustomizer from '@/components/QRSimpleFieldsCustomizer.vue'
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger
} from '@/components/ui/drawer'
import VCardPreview from '@/components/VCardPreview.vue'
import { IS_COPY_IMAGE_TO_CLIPBOARD_SUPPORTED } from '@/utils/clipboard'
import {
  hasInsufficientContrast,
  isColorContrastWarningEnabled,
  isNearWhiteOnBlackInversion
} from '@/utils/contrast'
import {
  copyImageToClipboard,
  downloadJpgElement,
  downloadPngElement,
  downloadSvgElement,
  getInlinedSvgString,
  getJpgElement,
  getPngElement
} from '@/utils/convertToImage'
import { downloadBlob } from '@/utils/download'
import { parseCSV, validateCSVData, type CSVParsingResult } from '@/utils/csv'
import { generateBatchExportFilename, processCsvDataForBatch } from '@/utils/csvBatchProcessing'
import { getNumericCSSValue } from '@/utils/formatting'
import {
  isSvgLogo,
  labelImageDataUrl,
  readImageShape,
  readLogoShape,
  shrinkShapeImage,
  type ImageShape,
  type LogoShape
} from '@/utils/logoShape'
import FitScaleBox from '@/components/FitScaleBox.vue'
import FrameTransition from '@/components/FrameTransition.vue'
import {
  allFramePresets,
  captionFramePresets,
  defaultFramePreset,
  FONT_OPTIONS,
  loadGoogleFont,
  type FontCategory,
  type FontOption,
  type FramePreset,
  type FrameStyle
} from '@/utils/framePresets'
import {
  allQrCodePresets,
  defaultPreset,
  getPresetCategory,
  getRandomPreset,
  isSafeImageUrl,
  isValidQRCodeConfig,
  readHideBackgroundDots,
  readQrShape,
  type Preset
} from '@/utils/qrCodePresets'
import {
  CUSTOM_LOADED_PRESET_KEYS,
  hasStoredQRConfig,
  isLocalStorageEnabled,
  LAST_LOADED_LOCALLY_PRESET_KEY,
  LOADED_FROM_FILE_PRESET_KEY,
  loadQRConfig,
  loadSimpleFields,
  loadViewMode,
  saveQRConfig,
  saveSimpleFields,
  saveViewMode,
  serializeQRConfig,
  type QRCodeConfig,
  type QRCodeFrameConfig
} from '@/utils/useQRCodeStorage'
import {
  FRAME_FIELD_KEYS,
  isFieldVisibleInMode,
  parseVisibleFields,
  hasFrameField,
  type QRViewMode,
  type SimpleFieldKey
} from '@/utils/simpleModeFields'
import { useElementBounding, useMediaQuery, useMousePressed, useWindowSize } from '@vueuse/core'
import JSZip from 'jszip'
import TextExportModal from '@/components/TextExportModal.vue'
import QRCodeErrorPlaceholder from '@/components/QRCodeErrorPlaceholder.vue'
import QRDataTooLongNotice from '@/components/QRDataTooLongNotice.vue'
import {
  buildMatrix,
  fixIconifyUrl,
  MAX_DATA_BYTES,
  measureQRCapacity,
  prepareShape,
  previewFrameWidth,
  PREVIEW_FRAME_FONT_SIZE,
  PREVIEW_QR_SIZE as PREVIEW_QRCODE_DIM_UNIT,
  resolveEffectiveErrorCorrectionLevel,
  canvasModules,
  type CornerDotType,
  type CornerSquareType,
  type DotType,
  type ErrorCorrectionLevel,
  type Options as StyledQRCodeProps,
  type QRShape,
  type ShapeType
} from '@/lib/qr-code'
import { computed, nextTick, onMounted, onUnmounted, ref, watch, watchEffect } from 'vue'
import 'vue-i18n'
import { useI18n } from 'vue-i18n'
import { getBoolEnv, getEnv } from '@/utils/runtimeConfig'

const props = defineProps<{
  initialData?: string
}>()

const mainContentContainer = ref<HTMLElement | null>(null)
const mainContentBounds = useElementBounding(mainContentContainer)
const isLarge = useMediaQuery('(min-width: 768px)')
const isLikelyMobileDevice = computed(() => {
  return typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0
})

//#region /** Simple Mode */
// Full mode shows every setting (current behavior). Simple mode shows only the
// data field plus whichever fields the user pins via the customize panel. Both
// the mode and the pinned-field list persist to localStorage so a refresh
// returns the user to the same view (see onMounted + watchers below).

// Deployment config (env vars, set at build time or when the container starts):
// - VITE_QR_CREATE_SIMPLE_FULL_MODE_TOGGLE: when "true" or "1", show the Simple/Full
//   toggle and the Customize fields button. Hidden by default so self-hosted
//   deployments are not exposed to the controls unless opted in.
// - VITE_FIELDS_VISIBLE: comma/space separated field keys. When set, the app
//   starts in Simple mode showing only those fields (a fixed, simplified view).
const showModeControls = getBoolEnv('VITE_QR_CREATE_SIMPLE_FULL_MODE_TOGGLE')
const configuredVisibleFields = parseVisibleFields(getEnv('VITE_FIELDS_VISIBLE'))
const hasConfiguredVisibleFields = configuredVisibleFields.length > 0

const viewMode = ref<QRViewMode>(hasConfiguredVisibleFields ? 'simple' : 'full')
const simpleFields = ref<SimpleFieldKey[]>(
  hasConfiguredVisibleFields ? [...configuredVisibleFields] : []
)
const isCustomizeFieldsOpen = ref(false)
const isSimpleMode = computed(() => viewMode.value === 'simple')

// Controls which accordion sections are expanded. Both modes show the section
// headers. We keep hidden sections OUT of the open set: otherwise a section
// that is display:none but "open" would reveal and play its collapse animation
// at the same time when switching simple → full, causing a visible flash.
const openAccordionItems = ref<string[]>(['qr-code-settings'])

function isFieldVisible(key: SimpleFieldKey): boolean {
  return isFieldVisibleInMode(viewMode.value, simpleFields.value, key)
}

/** Whether an accordion group should render at all in the current mode. */
function isGroupVisible(keys: readonly SimpleFieldKey[]): boolean {
  return viewMode.value === 'full' || keys.some((k) => simpleFields.value.includes(k))
}

// The frame accordion section appears in simple mode when at least one frame
// field is pinned, or when the frame is enabled (so it stays manageable).
const isFrameSectionVisible = computed(() => isGroupVisible(FRAME_FIELD_KEYS) || showFrame.value)

// Auto-open the frame section in simple mode once it becomes visible, and drop
// it from the open set whenever it is hidden. (Not immediate — showFrame is
// declared later, and the initial full-mode default is already correct.)
watch(isFrameSectionVisible, (visible) => {
  if (!visible) {
    openAccordionItems.value = openAccordionItems.value.filter((i) => i !== 'frame-settings')
  } else if (isSimpleMode.value && !openAccordionItems.value.includes('frame-settings')) {
    openAccordionItems.value = ['frame-settings', ...openAccordionItems.value]
  }
})

watch(isSimpleMode, (simple) => {
  if (simple) {
    // Open only the sections that are actually visible.
    openAccordionItems.value = isFrameSectionVisible.value
      ? ['frame-settings', 'qr-code-settings']
      : ['qr-code-settings']
  } else if (!openAccordionItems.value.includes('qr-code-settings')) {
    // Entering full mode keeps whatever was open (no collapse flash); just
    // ensure the QR section stays available.
    openAccordionItems.value = [...openAccordionItems.value, 'qr-code-settings']
  }
})

function setViewMode(mode: QRViewMode): void {
  if (mode !== viewMode.value) triggerModeAnimation()
  viewMode.value = mode
}

// On mobile the export/preview lives in a fixed bottom sheet that overlaps the
// scrollable settings. Track its height so we can pad the bottom of the
// settings column and let its last items scroll clear of the sheet.
// Default reflects a typical sheet height so the padding is correct on the very
// first render (avoids needing a second scroll); the observer then refines it.
const DEFAULT_EXPORT_SHEET_HEIGHT = 220
const exportSheetHeight = ref(DEFAULT_EXPORT_SHEET_HEIGHT)
let exportSheetObserver: ResizeObserver | undefined
function observeExportSheet(attempt = 0): void {
  if (typeof ResizeObserver === 'undefined') return
  exportSheetObserver?.disconnect()
  const el = document.getElementById('drawer-preview-container')
  if (!el) {
    // The bottom sheet (vaul drawer trigger) can mount a tick after us; retry
    // briefly while we're on a mobile layout.
    if (!isLarge.value && attempt < 8) setTimeout(() => observeExportSheet(attempt + 1), 100)
    return
  }
  exportSheetObserver = new ResizeObserver(() => {
    const h = el.getBoundingClientRect().height
    if (h > 0) exportSheetHeight.value = h
  })
  exportSheetObserver.observe(el)
  const h = el.getBoundingClientRect().height
  if (h > 0) exportSheetHeight.value = h
}
// The bottom sheet only exists on mobile; re-attach when the layout switches.
watch(isLarge, () => nextTick(() => observeExportSheet()))
onMounted(() => nextTick(() => observeExportSheet()))
onUnmounted(() => exportSheetObserver?.disconnect())

// Extra bottom padding (mobile only) so settings can scroll above the sheet.
const settingsBottomPadding = computed(() =>
  isLarge.value ? undefined : `${Math.round(exportSheetHeight.value) + 24}px`
)

// Briefly flag the settings container so visible `.field-reveal` blocks play
// their slide-in animation when the user switches modes.
const isModeAnimating = ref(false)
let modeAnimationTimer: ReturnType<typeof setTimeout> | undefined
function triggerModeAnimation(): void {
  isModeAnimating.value = true
  clearTimeout(modeAnimationTimer)
  modeAnimationTimer = setTimeout(() => {
    isModeAnimating.value = false
  }, 300)
}
//#endregion

//#region /** locale */
const { t, locale } = useI18n()
//#endregion

//#region /* QR code style settings */
const data = ref(props.initialData || getEnv('VITE_DEFAULT_DATA_TO_ENCODE') || '')
const debouncedData = ref(data.value)
const previewData = computed(() =>
  debouncedData.value?.length > 0 ? debouncedData.value : defaultQRCodeText.value
)
let dataDebounceTimer: ReturnType<typeof setTimeout>

watch(
  data,
  (newVal) => {
    clearTimeout(dataDebounceTimer)
    dataDebounceTimer = setTimeout(() => {
      debouncedData.value = newVal
    }, 500)
  },
  { immediate: true }
)
const image = ref()
// The width of the exported image, with the frame when there is one. The code
// is square: the saved config's height is the same.
const width = ref()
const margin = ref()
const showMarginHint = ref(false)
const imageMargin = ref()
const imageSize = ref<number | undefined>()
// How the dots behind the logo are cleared (imageOptions.hideBackgroundDots):
// by its bounding box, or by its shape.
type LogoClearMode = true | 'shape'
const LOGO_CLEAR_MODES: { value: LogoClearMode; id: string; label: string }[] = [
  { value: true, id: 'rectangle', label: 'Clear a rectangle' },
  { value: 'shape', id: 'shape', label: 'Conform to shape' }
]
const logoClearMode = ref<LogoClearMode>(true)
const logoShapeInfoLabel = computed(() => t('About "Conform to shape"'))
// The outline of the whole code (Options.shape). A custom one is read from an
// image (shapeOptions.image).
const QR_SHAPES: { value: ShapeType; label: string }[] = [
  { value: 'square', label: 'Square' },
  { value: 'circle', label: 'Circle' },
  { value: 'heart', label: 'Heart' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'custom', label: 'Custom' }
]
const qrShape = ref<ShapeType>('square')
const shapeImage = ref('')
// Custom reads its image only once the address is complete and safe. Until
// then the code is drawn, and saved, as a square: a half-typed address
// ("data:") would fail isValidQRCodeConfig, and with it the whole saved config.
const usesCustomShape = computed(
  () => qrShape.value === 'custom' && shapeImage.value !== '' && isSafeImageUrl(shapeImage.value)
)
const savedShape = computed<ShapeType>(() =>
  qrShape.value === 'custom' && !usesCustomShape.value ? 'square' : qrShape.value
)

watch(
  () => props.initialData,
  (newValue) => {
    if (newValue) {
      data.value = newValue
    }
  }
)

const dotsOptionsColor = ref()
const dotsOptionsType = ref()
const cornersSquareOptionsColor = ref()
const cornersSquareOptionsType = ref()
const cornersDotOptionsColor = ref()
const cornersDotOptionsType = ref()
const styleBorderRadius = ref()
const styledBorderRadiusFormatted = computed(() => `${styleBorderRadius.value}px`)
const exportBorderRadius = computed(() =>
  showFrame.value ? frameStyle.value.borderRadius : styledBorderRadiusFormatted.value
)
const styleBackground = ref(defaultPreset.style.background)
const lastBackground = ref(defaultPreset.style.background)
const includeBackground = ref(true)
watch(
  includeBackground,
  (newIncludeBackground) => {
    // A preset or config sets the background itself, before this runs.
    if (!newIncludeBackground) {
      if (styleBackground.value !== 'transparent') lastBackground.value = styleBackground.value
      styleBackground.value = 'transparent'
    } else if (styleBackground.value === 'transparent') {
      styleBackground.value = lastBackground.value
    }
  },
  {
    immediate: true
  }
)

const dotsOptions = computed(() => ({
  color: dotsOptionsColor.value,
  type: dotsOptionsType.value
}))
const cornersSquareOptions = computed(() => ({
  color: cornersSquareOptionsColor.value,
  type: cornersSquareOptionsType.value
}))
const cornersDotOptions = computed(() => ({
  color: cornersDotOptionsColor.value,
  type: cornersDotOptionsType.value
}))
// A shaped code draws its background itself, in its shape (see
// renderedQRCodeProps), and has no corners to round.
const style = computed(() =>
  isDrawnAsSquare.value
    ? { borderRadius: styledBorderRadiusFormatted.value, background: styleBackground.value }
    : { borderRadius: '0px', background: 'transparent' }
)
// What has been read from each image, so using it again draws it right at once.
const knownAspectRatios = new Map<string, number>()
const knownCustomShapes = new Map<string, ImageShape>()

const imageAspectRatio = ref<number | undefined>()
function readAspectRatio(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        knownAspectRatios.set(src, img.naturalWidth / img.naturalHeight)
      }
      resolve()
    }
    img.onerror = () => resolve()
    img.src = src
  })
}
watch(
  image,
  async (src) => {
    imageAspectRatio.value = src ? knownAspectRatios.get(src) : undefined
    if (!src || imageAspectRatio.value) return
    await readAspectRatio(src)
    if (image.value === src) imageAspectRatio.value = knownAspectRatios.get(src)
  },
  { immediate: true }
)
const imageOptions = computed(() => ({
  margin: imageMargin.value,
  imageSize: imageSize.value,
  aspectRatio: imageAspectRatio.value,
  hideBackgroundDots: logoClearMode.value
}))
// Capped below 1: past ~0.5 the render pipeline's own scannability safety
// cap (see computeImagePlacement's SAFE_MAX_AXIS_FRACTION) already clamps the
// hidden centre area, so higher values stop changing the output — keeping
// the input's range honest avoids a slider tail that silently does nothing.
const MAX_SAFE_IMAGE_SIZE = 0.5
const isImageSizeOutOfRange = computed(() => {
  const v = imageSize.value
  return typeof v === 'number' && (v < 0 || v > MAX_SAFE_IMAGE_SIZE)
})
const qrOptions = computed(() => ({
  errorCorrectionLevel: errorCorrectionLevel.value
}))

const qrCodeProps = computed<StyledQRCodeProps>(() => ({
  data: previewData.value,
  image: image.value,
  width: Math.round(qrWidth.value),
  height: Math.round(qrWidth.value),
  margin: margin.value,
  dotsOptions: dotsOptions.value,
  cornersSquareOptions: cornersSquareOptions.value,
  cornersDotOptions: cornersDotOptions.value,
  imageOptions: imageOptions.value,
  qrOptions: qrOptions.value,
  // Only set for a shape, so a square code's saved config stays as it was. A
  // custom shape without an image is drawn as a square, and saved as one.
  ...(savedShape.value !== 'square' ? { shape: savedShape.value } : {}),
  ...(savedShape.value === 'custom' ? { shapeOptions: { image: shapeImage.value } } : {})
}))

// A custom shape follows its image's pixels. Those are read once Custom is in
// use: undefined = not read yet, null = unreadable. Until they are read the code
// is drawn as a square. A failed read isn't final: one runs each time Custom is
// chosen.
const customShape = ref<ImageShape | null>()
async function loadCustomShape() {
  const src = shapeImage.value
  const shape = await readCustomShape(src)
  if (shapeImage.value === src) customShape.value = shape
}
async function readCustomShape(src: string) {
  const shape = await readImageShape(fixIconifyUrl(src))
  if (shape) knownCustomShapes.set(src, shape)
  return shape
}
// A new web address is read once it has stayed the same for a moment, so typing
// one doesn't read it at every keystroke: the same wait as the data's
// (dataDebounceTimer). A data: URL comes whole, from an upload or a paste, and
// is read at once.
const SHAPE_URL_DEBOUNCE_MS = 500
let customShapeTimer: ReturnType<typeof setTimeout> | undefined
watch([shapeImage, usesCustomShape], ([src, usesShape], previous) => {
  const isNewImage = src !== previous?.[0]
  if (isNewImage) customShape.value = knownCustomShapes.get(src)
  clearTimeout(customShapeTimer)
  if (!usesShape || customShape.value) return
  if (isNewImage && !src.startsWith('data:')) {
    customShapeTimer = setTimeout(loadCustomShape, SHAPE_URL_DEBOUNCE_MS)
  } else {
    loadCustomShape()
  }
})
// Choosing Custom again when it is already chosen changes nothing to watch.
function retryCustomShape(shape: ShapeType) {
  if (shape === 'custom' && usesCustomShape.value && customShape.value === null) {
    loadCustomShape()
  }
}
// Runs once the choice is made, so the field it reveals is on the page by the next tick.
function onShapeChange(shape: ShapeType) {
  if (shape === 'custom') nextTick(revealCustomShapeField)
}
// An example of a custom shape: Tux, the Linux mascot. A full web address, so that
// it also shows what the field takes. The image comes with the app, so it works offline.
const EXAMPLE_SHAPE_URL = new URL(resolvePath('/shapes/tux.svg'), document.baseURI).href
const customShapeField = ref<HTMLElement | null>(null)
/**
 * Custom needs an image, and its field opens below the shapes, often below the
 * fold or under the footer. When it isn't all in view, scroll it to the middle
 * and flash it, so it's clear where the image goes.
 */
function revealCustomShapeField() {
  const field = customShapeField.value
  if (!field || isFullyInView(field)) return
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  field.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' })
  // Restart the flash if it is still playing from a click before.
  field.classList.remove('field-highlight')
  void field.offsetWidth
  field.classList.add('field-highlight')
}
/** Whether all of an element shows: in the window, above the footer, and not scrolled out of a container. */
function isFullyInView(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect()
  // On wide screens the footer is fixed over the bottom of the page.
  const footer = document.querySelector('footer')
  const footerTop =
    footer && window.getComputedStyle(footer).position === 'fixed'
      ? footer.getBoundingClientRect().top
      : window.innerHeight
  if (rect.top < 0 || rect.bottom > Math.min(window.innerHeight, footerTop)) return false
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    if (!/(auto|scroll|hidden)/.test(window.getComputedStyle(parent).overflowY)) continue
    const box = parent.getBoundingClientRect()
    if (rect.top < box.top || rect.bottom > box.bottom) return false
  }
  return true
}
// The shape as the library draws it.
const drawnShape = computed<QRShape>(() => {
  if (qrShape.value !== 'custom') return qrShape.value
  return customShape.value ? { mask: customShape.value.mask } : 'square'
})
// A custom shape without a usable image is drawn as a plain square too.
const isDrawnAsSquare = computed(() => prepareShape(drawnShape.value) === null)
// Border radius is hidden for a shape, so on its own it doesn't keep the group on screen.
const isShapeGroupVisible = computed(
  () =>
    isGroupVisible(['qrShape', 'logoBackground', 'backgroundColor', 'margin']) ||
    (isFieldVisible('borderRadius') && isDrawnAsSquare.value)
)
const customShapeHint = computed(() => {
  if (qrShape.value !== 'custom' || !shapeImage.value) return ''
  // An address it won't read (not an image, or half-typed) is as good as unreadable.
  if (!usesCustomShape.value || customShape.value === null) {
    return shapeImage.value.startsWith('data:')
      ? t("Can't read this image's shape.")
      : t("Can't read this image's shape. Try uploading it.")
  }
  if (customShape.value === undefined) return ''
  if (isDrawnAsSquare.value) {
    return t('This shape leaves too little room for the QR code.')
  }
  return customShape.value.keyed ? t('No transparency — treating white as transparent') : ''
})

// Shape follows the logo's pixels. Those are read once Shape is in use:
// undefined = not read yet, null = unreadable. Shape stays the chosen (and
// saved) mode for an unreadable logo, which is drawn as Rectangle until a read
// works: one runs for each new logo, and each time Shape is chosen.
const usesLogoShape = computed(() => logoClearMode.value === 'shape')
const logoShape = ref<LogoShape | null>()
// The size an SVG logo is drawn at to read it, 0 for any other logo: half the
// export's, which is more than the logo takes up in it (at most 30% of the
// code's width), and no less than the preview's.
const svgLogoSize = computed(() => {
  if (!image.value || !isSvgLogo(image.value)) return 0
  const exportSize = qrWidth.value
  return Math.max(exportSize / 2, PREVIEW_QRCODE_DIM_UNIT)
})
async function loadLogoShape() {
  const src = image.value
  const size = svgLogoSize.value
  if (!src) return
  // The same address the logo is drawn from.
  const shape = await readLogoShape(fixIconifyUrl(src), size)
  if (image.value === src && svgLogoSize.value === size) logoShape.value = shape
}
watch(
  [image, usesLogoShape, svgLogoSize],
  ([src, usesShape, size], previous) => {
    const isNewLogo = src !== previous?.[0]
    const isResized = !isNewLogo && size !== previous?.[2]
    // A logo to draw at another size is read again. While Shape is in use, it
    // keeps the shape it has until then.
    if (isNewLogo || (isResized && !usesShape)) logoShape.value = undefined
    if (usesShape && (!logoShape.value || isResized)) loadLogoShape()
  },
  { immediate: true }
)
// Choosing Shape again when it is already chosen changes nothing to watch.
function retryLogoShape(mode: LogoClearMode) {
  if (mode === 'shape' && usesLogoShape.value && logoShape.value === null) loadLogoShape()
}
const logoClearHint = computed(() => {
  if (!usesLogoShape.value) return ''
  if (logoShape.value === null) {
    // Uploading only helps when the image is on another site.
    return image.value?.startsWith('data:')
      ? t("Can't read this image's shape.")
      : t("Can't read this image's shape. Try uploading it.")
  }
  if (logoShape.value?.keyedImage) {
    return t('No transparency — treating white as transparent')
  }
  return ''
})
// What gets drawn: qrCodeProps plus what Shape derives from the logo.
// Derived data stays out of qrCodeProps so it never ends up in a saved config.
const renderedQRCodeProps = computed<StyledQRCodeProps>(() => {
  let props = qrCodeProps.value
  const shape = usesLogoShape.value ? logoShape.value : undefined
  if (shape) {
    props = {
      ...props,
      image: shape.keyedImage ?? props.image,
      imageOptions: { ...props.imageOptions, mask: shape.mask }
    }
  }
  if (usesCustomShape.value && customShape.value) {
    props = { ...props, shapeOptions: { ...props.shapeOptions, mask: customShape.value.mask } }
  }
  if (!isDrawnAsSquare.value) {
    props = { ...props, backgroundOptions: { color: styleBackground.value ?? 'transparent' } }
  }
  return props
})

/** Picks another of the available presets, like choosing it from the list. */
function pickRandomPreset() {
  const preset = getRandomPreset(allQrCodePresets, selectedPresetKey.value)
  if (preset) selectedPresetKey.value = preset.name
}

function uploadImage() {
  console.debug('Uploading image')
  pickImageFile((dataUrl) => {
    image.value = dataUrl
  })
}

function uploadShapeImage() {
  pickImageFile(async (dataUrl) => {
    shapeImage.value = await shrinkShapeImage(dataUrl)
  })
}

/**
 * Lets the user pick an image file, and hands it over as a data URL labelled
 * with its image type, also for a file without an extension.
 */
function pickImageFile(onLoad: (dataUrl: string) => void) {
  const imageInput = document.createElement('input')
  imageInput.type = 'file'
  imageInput.accept = 'image/*'
  imageInput.onchange = (event: Event) => {
    const target = event.target as HTMLInputElement
    const file = target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (event: ProgressEvent<FileReader>) => {
      const target = event.target as FileReader
      onLoad(labelImageDataUrl(target.result as string))
    }
    reader.readAsDataURL(file)
  }
  imageInput.click()
}
// #endregion

// #region /* Preset settings */
const isPresetSelectOpen = ref(false)
const allPresetOptions = computed(() => {
  const options = lastCustomLoadedPreset.value
    ? [lastCustomLoadedPreset.value, ...allQrCodePresets]
    : allQrCodePresets
  return options.map((preset) => {
    const category = getPresetCategory(preset.name)
    return { value: preset.name, label: t(preset.name), group: category && t(category) }
  })
})
const selectedPreset = ref<
  Preset & { key?: string; qrOptions?: { errorCorrectionLevel: ErrorCorrectionLevel } }
>(defaultPreset)

const selectedPresetKey = ref<string>(
  isLocalStorageEnabled() && hasStoredQRConfig()
    ? LAST_LOADED_LOCALLY_PRESET_KEY
    : defaultPreset.name
)
const lastCustomLoadedPreset = ref<Preset>()
/**
 * Reads the images that come with a preset before it is applied, so it doesn't
 * flash as a plain square, or with its logo misplaced, until they are read. An
 * image on the web could take long, so the preset doesn't wait for one.
 */
function readPresetImages(preset: Preset): Promise<unknown> | undefined {
  const isUnread = (src: string | undefined, known: Map<string, unknown>): src is string =>
    !!src?.startsWith('data:') && !known.has(src)
  const reads: Promise<unknown>[] = []
  const shapeSrc = preset.shape === 'custom' ? preset.shapeOptions?.image : undefined
  if (isUnread(shapeSrc, knownCustomShapes)) reads.push(readCustomShape(shapeSrc))
  if (isUnread(preset.image, knownAspectRatios)) reads.push(readAspectRatio(preset.image))
  return reads.length > 0 ? Promise.all(reads) : undefined
}
watch(
  selectedPresetKey,
  async (newKey, prevKey) => {
    if (newKey === prevKey || !newKey) return

    if (
      !getBoolEnv('VITE_DISABLE_LOCAL_STORAGE') &&
      CUSTOM_LOADED_PRESET_KEYS.includes(newKey) &&
      lastCustomLoadedPreset.value
    ) {
      selectedPreset.value = lastCustomLoadedPreset.value
      return
    }

    const updatedPreset = allQrCodePresets.find((preset) => preset.name === newKey)
    if (updatedPreset) {
      const reads = readPresetImages(updatedPreset)
      if (reads) await reads
      if (selectedPresetKey.value === newKey) selectedPreset.value = updatedPreset
    }
  },
  { immediate: true }
)
//#endregion

//#region /* Error correction level */
const errorCorrectionLevels: ErrorCorrectionLevel[] = ['L', 'M', 'Q', 'H']
const errorCorrectionLevel = ref<ErrorCorrectionLevel>('Q')
const ERROR_CORRECTION_LEVEL_LABELS: Record<ErrorCorrectionLevel, string> = {
  L: `Low (7%)`,
  M: `Medium (15%)`,
  Q: `High (25%)`,
  H: `Highest (30%)`
}
const recommendedErrorCorrectionLevel = computed<ErrorCorrectionLevel | null>(() => {
  const length = data.value?.length
  if (!length) return null
  const level = length <= 50 ? 'H' : length <= 150 ? 'Q' : length <= 500 ? 'M' : 'L'
  // Never one that a logo would raise anyway.
  return resolveEffectiveErrorCorrectionLevel(Boolean(image.value), level)
})
// A logo needs a real error-correction budget to survive the hidden centre
// area — 'L' and 'M' can leave a code unscannable once a logo is added
// (see mini-qr#309), so the render pipeline boosts them to 'Q' whenever an
// image is set. Surface that here so the UI doesn't silently disagree with
// what actually gets encoded.
const isErrorCorrectionBoostedForLogo = computed(
  () =>
    Boolean(image.value) &&
    (errorCorrectionLevel.value === 'L' || errorCorrectionLevel.value === 'M')
)

const MIN_PX_PER_MODULE = 4
const RECOMMENDED_PX_PER_MODULE = 5

const effectiveErrorCorrectionLevel = computed(() =>
  resolveEffectiveErrorCorrectionLevel(Boolean(image.value), errorCorrectionLevel.value)
)
const qrCapacity = computed(() =>
  measureQRCapacity(
    data.value?.length > 0 ? data.value : previewData.value,
    effectiveErrorCorrectionLevel.value
  )
)
const isDataTooLong = computed(
  () => exportMode.value === ExportMode.Single && qrCapacity.value.moduleCount === null
)
const dataTooLongHint = computed(() => {
  if (image.value) {
    return t('Remove the logo and lower the error correction level to fit up to {max} bytes.', {
      max: MAX_DATA_BYTES.L
    })
  }
  if (effectiveErrorCorrectionLevel.value === 'L') {
    return t('Shorten the text, or split it across several QR codes.')
  }
  return t('Shorten the text, or choose a lower error correction level.')
})

const dataTooLongDescription = computed(() =>
  isDataTooLong.value
    ? `${t('{length} of {max} bytes at error correction level {level}', {
        length: qrCapacity.value.byteLength,
        max: qrCapacity.value.maxBytes,
        level: effectiveErrorCorrectionLevel.value
      })}. ${dataTooLongHint.value}`
    : ''
)
const dataTooLongAnnouncement = computed(() =>
  isDataTooLong.value ? `${t('Too much data for one QR code')}. ${dataTooLongHint.value}` : ''
)

const exportQuietZoneModules = computed(() => Math.max(0, Number(margin.value) || 0))
// Modules across the export: the code's, or its shape's grid and edge, plus the margin.
function exportModules(count: number) {
  return canvasModules(drawnShape.value, count, exportQuietZoneModules.value)
}
const exportPxPerModule = computed(() => {
  const count = qrCapacity.value.moduleCount
  const size = qrWidth.value
  if (!count || !size) return null
  return size / exportModules(count)
})
const isExportSizeTooSmall = computed(
  () =>
    exportMode.value === ExportMode.Single &&
    exportPxPerModule.value !== null &&
    exportPxPerModule.value < MIN_PX_PER_MODULE
)
const recommendedExportSize = computed(() => {
  const count = qrCapacity.value.moduleCount
  if (!count) return null
  const size = RECOMMENDED_PX_PER_MODULE * exportModules(count) * widthPerQrWidth.value
  return Math.ceil(size / 100) * 100
})
//#endregion

//#region /* Frame settings */ Start empty, default is set intelligently */
const defaultFrameText = computed(() => t('Scan for more info'))
const frameText = ref<string>('')
const frameTextPosition = ref<'top' | 'bottom' | 'left' | 'right'>('bottom')
// Side captions only: the width of the caption's column, in preview px like the
// other frame settings. Invalid input (out of range / empty) shows an error and
// leaves the last valid width applied.
const CAPTION_WIDTH_MIN = 50
const CAPTION_WIDTH_MAX = 600
const captionWidthInput = ref(200)
const hasSideCaption = computed(
  () => frameTextPosition.value === 'left' || frameTextPosition.value === 'right'
)
const isCaptionWidthValid = computed(
  () =>
    typeof captionWidthInput.value === 'number' &&
    Number.isFinite(captionWidthInput.value) &&
    captionWidthInput.value >= CAPTION_WIDTH_MIN &&
    captionWidthInput.value <= CAPTION_WIDTH_MAX
)
const frameCaptionWidth = ref(200)
watch(captionWidthInput, () => {
  if (isCaptionWidthValid.value) {
    frameCaptionWidth.value = captionWidthInput.value
  }
})
const showFrame = ref(false)

const frameStyle = ref<FrameStyle>({
  textColor: '#000000',
  backgroundColor: '#ffffff',
  borderColor: '#000000',
  borderWidth: '1px',
  borderRadius: '8px',
  padding: '16px'
})

// Up to the edges of the main content's box, less its 1rem padding on large screens
// and what lies outside the window: on tablets the page is too wide in some languages.
const { width: windowWidth, height: windowHeight } = useWindowSize()
const framePreviewMaxWidth = computed(() => {
  const { left, right, width: contentWidth } = mainContentBounds
  if (!isLarge.value) return contentWidth.value
  const outside = Math.max(0, -left.value) + Math.max(0, right.value - windowWidth.value)
  return Math.max(0, contentWidth.value - outside - 32)
})

// The sidebar ends at the bottom of the window, also once the header has scrolled away.
const sidebarMaxHeight = computed(
  () => `${windowHeight.value - Math.max(0, mainContentBounds.top.value)}px`
)

// A frame counts towards the exported width, so the code in it is smaller.
const widthPerQrWidth = computed(() =>
  showFrame.value
    ? previewFrameWidth({
        position: frameTextPosition.value,
        style: frameStyle.value,
        captionWidth: frameCaptionWidth.value
      }) / PREVIEW_QRCODE_DIM_UNIT
    : 1
)
const qrWidth = computed(() => (Number(width.value) || 0) / widthPerQrWidth.value)

// Before frames had a width of their own, a config's width was that of the code.
function widthWithFrame(savedWidth: number, frame: QRCodeFrameConfig) {
  return typeof frame.width === 'number' && frame.width > 0
    ? frame.width
    : Math.round(savedWidth * widthPerQrWidth.value)
}

const selectedFramePresetKey = ref<string>(defaultFramePreset.name)

function toFrameStyle(style: Partial<FrameStyle>): FrameStyle {
  return {
    textColor: style.textColor ?? '#000000',
    backgroundColor: style.backgroundColor ?? '#ffffff',
    borderColor: style.borderColor ?? '#000000',
    borderWidth: style.borderWidth ?? '1px',
    borderRadius: style.borderRadius ?? '8px',
    padding: style.padding ?? '16px',
    ...(style.fontSize ? { fontSize: style.fontSize } : {}),
    ...(style.fontFamily ? { fontFamily: style.fontFamily } : {}),
    ...(style.backgroundImage ? { backgroundImage: style.backgroundImage } : {})
  }
}

function uploadFrameBackgroundImage() {
  pickImageFile((dataUrl) => {
    frameStyle.value = { ...frameStyle.value, backgroundImage: dataUrl }
  })
}

function removeFrameBackgroundImage() {
  const { backgroundImage: _omitted, ...rest } = frameStyle.value
  frameStyle.value = rest
}

// One "Background" setting switching between a color and an image. Picking
// Color clears any uploaded image; the image mode persists implicitly via
// frameStyle.backgroundImage, so restored configs and presets drive the
// radio through the second watcher.
const frameBackgroundType = ref<'color' | 'image'>('color')
watch(frameBackgroundType, (type) => {
  if (type === 'color') removeFrameBackgroundImage()
})
watch(
  () => frameStyle.value.backgroundImage,
  (backgroundImage) => {
    frameBackgroundType.value = backgroundImage ? 'image' : 'color'
  },
  { immediate: true }
)

function loadFrameFont(fontFamily?: string) {
  if (!fontFamily) return
  const font = FONT_OPTIONS.find((f) => f.value === fontFamily)
  if (font?.googleFontName) {
    loadGoogleFont(font.googleFontName)
  }
}

// Frames have their own presets, so a QR code preset leaves the frame as it is,
// unless it (a custom preset) has one, or the one before it did.
let isStarting = true
let isFrameFromPreset = false

function applyFrameFromPreset(frame?: QRCodeFrameConfig) {
  if (!frame) return
  showFrame.value = true
  frameText.value = frame.text || defaultFrameText.value
  frameTextPosition.value = frame.position || 'bottom'
  frameStyle.value = toFrameStyle(frame.style)
  loadFrameFont(frame.style?.fontFamily)
}

// --- Color contrast warning (QR background/frame vs dots) -----------------
// The "paper" a scanner actually sees is the QR's own background when "With
// background" is on; when that's transparent, it's whatever shows through —
// the frame's solid background color if one is shown, or nothing checkable
// if there's no frame or the frame uses a background image instead.
const effectivePaperColor = computed(() => {
  if (includeBackground.value) return styleBackground.value
  if (showFrame.value && !frameStyle.value.backgroundImage) {
    return frameStyle.value.backgroundColor
  }
  return undefined
})
const colorContrastWarningEnabled = isColorContrastWarningEnabled()
const isWhiteOnBlackColors = computed(() =>
  isNearWhiteOnBlackInversion(effectivePaperColor.value, dotsOptionsColor.value)
)
const hasInsufficientColorContrast = computed(
  () =>
    !isWhiteOnBlackColors.value &&
    hasInsufficientContrast(effectivePaperColor.value, dotsOptionsColor.value)
)
// Presets assign colors programmatically; suppress the warning while one is
// being applied so picking a preset never warns by itself. It comes back the
// moment the user actually edits a relevant color.
let isApplyingPresetColors = false
const hasManualColorEditSincePreset = ref(false)
watch([styleBackground, dotsOptionsColor, () => frameStyle.value.backgroundColor], () => {
  if (isApplyingPresetColors) return
  hasManualColorEditSincePreset.value = true
})
// Shown as a temporary toast (see ColorContrastToast.vue), not a blocking prompt.
const colorContrastWarningMessage = computed<string | null>(() => {
  if (!colorContrastWarningEnabled || !hasManualColorEditSincePreset.value) return null
  if (isWhiteOnBlackColors.value) {
    return t('⚠️ Not all QR code readers can read white-on-black QR codes.')
  }
  if (hasInsufficientColorContrast.value) {
    return includeBackground.value
      ? t(
          '⚠️ Insufficient contrast between background and dots color — some QR code readers may not be able to scan this code.'
        )
      : t(
          '⚠️ Insufficient contrast between frame background and dots color — some QR code readers may not be able to scan this code.'
        )
  }
  return null
})

function applySelectedPresetToState() {
  isApplyingPresetColors = true
  hasManualColorEditSincePreset.value = false
  const preset = selectedPreset.value
  // Note: We no longer auto-fill data from presets. Users can keep their own data
  // while changing the visual style. The QR preview will show default text if empty.

  image.value = preset.image
  // The code was always drawn at the smaller of a config's width and height.
  const sizes = [preset.width, preset.height].filter((n) => typeof n === 'number')
  width.value = sizes.length > 0 ? Math.min(...sizes) : preset.width
  margin.value = preset.margin
  imageMargin.value = preset.imageOptions.margin
  imageSize.value = preset.imageOptions.imageSize
  logoClearMode.value = readHideBackgroundDots(preset.imageOptions.hideBackgroundDots)
  qrShape.value = readQrShape(preset.shape, preset.shapeOptions?.image)
  shapeImage.value = qrShape.value === 'custom' ? (preset.shapeOptions?.image ?? '') : ''
  dotsOptionsColor.value = preset.dotsOptions.color
  dotsOptionsType.value = preset.dotsOptions.type
  cornersSquareOptionsColor.value = preset.cornersSquareOptions.color
  cornersSquareOptionsType.value = preset.cornersSquareOptions.type
  cornersDotOptionsColor.value = preset.cornersDotOptions.color
  cornersDotOptionsType.value = preset.cornersDotOptions.type
  styleBorderRadius.value = getNumericCSSValue(preset.style.borderRadius as string)
  styleBackground.value = preset.style.background
  includeBackground.value = preset.style.background !== 'transparent'
  errorCorrectionLevel.value = preset.qrOptions?.errorCorrectionLevel
    ? preset.qrOptions.errorCorrectionLevel
    : 'Q'
  const { frame } = preset
  if (frame) {
    applyFrameFromPreset(frame)
    width.value = widthWithFrame(width.value, frame)
    isFrameFromPreset = true
    const framePresetName = getEnv('VITE_FRAME_PRESET') || preset.name
    if (allFramePresets.some((p) => p.name === framePresetName)) {
      selectedFramePresetKey.value = framePresetName
    }
  } else if (isStarting || isFrameFromPreset) {
    showFrame.value = false
    isFrameFromPreset = false
  }
  nextTick(() => {
    isApplyingPresetColors = false
  })
}

watch(selectedPreset, applySelectedPresetToState, { immediate: true })

//#region /* Default QR code text */
const defaultQRCodeText = computed(() => t('Have nice day!'))
const lastCustomLoadedFramePreset = ref<FramePreset>()
const CUSTOM_LOADED_FRAME_PRESET_KEYS = [
  LAST_LOADED_LOCALLY_PRESET_KEY,
  LOADED_FROM_FILE_PRESET_KEY
]

const allFramePresetOptions = computed(() => {
  const options = lastCustomLoadedFramePreset.value
    ? [lastCustomLoadedFramePreset.value, ...allFramePresets]
    : allFramePresets
  return options.map((preset) => ({ value: preset.name, label: t(preset.name) }))
})

// The caption and position the last frame preset brought, so that the next one can replace them.
let framePresetCaption: string | undefined
let framePresetPosition: FramePreset['position']

function applyFramePreset(preset: FramePreset) {
  isApplyingPresetColors = true
  hasManualColorEditSincePreset.value = false
  if (preset.style) {
    frameStyle.value = toFrameStyle(preset.style)
    loadFrameFont(preset.style.fontFamily)
  }
  if (preset.text) {
    frameText.value = captionFramePresets.includes(preset) ? t(preset.text) : preset.text
    framePresetCaption = frameText.value
  } else if (frameText.value === framePresetCaption) {
    frameText.value = defaultFrameText.value
  }
  if (preset.position) {
    frameTextPosition.value = preset.position
    framePresetPosition = preset.position
  } else if (frameTextPosition.value === framePresetPosition) {
    frameTextPosition.value = 'bottom'
  }
  showFrame.value = true
  nextTick(() => {
    isApplyingPresetColors = false
  })
}

watch(selectedFramePresetKey, (newKey, prevKey) => {
  if (newKey === prevKey || !newKey) return

  if (
    !getBoolEnv('VITE_DISABLE_LOCAL_STORAGE') &&
    CUSTOM_LOADED_FRAME_PRESET_KEYS.includes(newKey) &&
    lastCustomLoadedFramePreset.value
  ) {
    applyFramePreset(lastCustomLoadedFramePreset.value)
    return
  }

  const preset = allFramePresets.find((p) => p.name === newKey)
  if (preset) {
    applyFramePreset(preset)
  }
})

const frameSettings = computed(() => ({
  text: frameText.value,
  position: frameTextPosition.value,
  style: frameStyle.value,
  captionWidth: frameCaptionWidth.value,
  width: Number(width.value) || 0
}))

const FONT_CATEGORY_LABELS: Record<FontCategory, string> = {
  sans: 'Sans-serif',
  serif: 'Serif',
  monospace: 'Monospace',
  display: 'Display & Cursive'
}

const groupedFontOptions = computed(() => {
  const ungrouped: FontOption[] = []
  const groups = new Map<FontCategory, FontOption[]>()
  for (const font of FONT_OPTIONS) {
    if (!font.category) {
      ungrouped.push(font)
      continue
    }
    const list = groups.get(font.category) ?? []
    list.push(font)
    groups.set(font.category, list)
  }
  const orderedCategories: FontCategory[] = ['sans', 'serif', 'monospace', 'display']
  return {
    ungrouped,
    groups: orderedCategories
      .filter((c) => groups.has(c))
      .map((c) => ({ category: c, label: FONT_CATEGORY_LABELS[c], fonts: groups.get(c)! }))
  }
})

function onFontFamilyChange(value: string): Promise<void> {
  // value may be a label name (e.g. "Poppins" from CSV) or a full CSS value (e.g. "'Poppins', sans-serif" from UI)
  const font = FONT_OPTIONS.find((f) => f.value === value || f.label === value)
  const resolvedValue = font ? font.value : value
  frameStyle.value = { ...frameStyle.value, fontFamily: resolvedValue || undefined }
  if (font?.googleFontName) {
    return loadGoogleFont(font.googleFontName)
  }
  return Promise.resolve()
}
//#endregion

//#region /* Frame text autofill */ Fill if empty */
watch(locale, () => {
  if (frameText.value.trim() === '') {
    frameText.value = defaultFrameText.value
  }
})

watch(defaultFrameText, (now, prev) => {
  const untouched = frameText.value.trim() === '' || frameText.value === prev
  if (untouched) {
    frameText.value = now
  }
})

watch(showFrame, (on) => {
  if (on && frameText.value.trim() === '') {
    frameText.value = defaultFrameText.value
  }
})

onMounted(() => {
  if (frameText.value.trim() === '') {
    frameText.value = defaultFrameText.value
  }
})
//#endregion

//#region /* QR code text autofill -  Fill if empty */
watch(locale, () => {
  if (!props.initialData && data.value.trim() === '') {
    data.value = defaultQRCodeText.value
  }
})

watch(defaultQRCodeText, (now, prev) => {
  const untouched = !props.initialData && (data.value.trim() === '' || data.value === prev)
  if (untouched) {
    data.value = now
  }
})

//#endregion

//#region /* General Export - download qr code and copy to clipboard */
const isExportButtonDisabled = computed(() => {
  if (exportMode.value === ExportMode.Single) {
    return !data.value || isDataTooLong.value
  }
  return dataStringsFromCsv.value.length === 0
})

const exportDisabledReason = computed(() =>
  isDataTooLong.value ? t('Too much data for one QR code') : t('Please enter data to encode first')
)

// #region Copy image modal (Safari fallback)
const showSafariCopyImageModal = ref(false)
const copyModalIsLoading = ref(false)
const copyModalImageSrc = ref<string | null>(null)

async function openCopyModal() {
  copyModalIsLoading.value = true
  try {
    copyModalImageSrc.value = await getPngElement(buildImageExportInput())
    showSafariCopyImageModal.value = true
  } catch (error) {
    console.error('Error preparing image for copy modal:', error)
  } finally {
    copyModalIsLoading.value = false
  }
}

function closeCopyModal() {
  showSafariCopyImageModal.value = false
  copyModalImageSrc.value = null
}
// #endregion

function copyQRToClipboard() {
  if (IS_COPY_IMAGE_TO_CLIPBOARD_SUPPORTED) {
    copyImageToClipboard(buildImageExportInput())
  } else if (!isLikelyMobileDevice.value) {
    // for now we only open the copy image modal on safari desktop because
    // this modal will be hidden behind the export image modal on mobile viewport.
    openCopyModal()
  }
}

/**
 * Downloads QR code in specified format, handling both single and batch exports
 * @param format The format to download: 'png', 'svg', or 'jpg'
 */
function downloadQRImage(format: 'png' | 'svg' | 'jpg') {
  if (exportMode.value === ExportMode.Single) {
    // Sanitize filename to remove invalid characters
    const sanitizedFilename = (exportFilename.value || 'qr-code').replace(/[^a-zA-Z0-9_-]/g, '_')

    if (format === 'svg') {
      downloadSvgElement(buildSvgExportInput(), `${sanitizedFilename}.svg`)
    } else if (format === 'png') {
      downloadPngElement(buildImageExportInput(), `${sanitizedFilename}.png`)
    } else {
      downloadJpgElement(buildImageExportInput(), `${sanitizedFilename}.jpg`)
    }
  } else {
    generateBatchQRCodes(format)
  }
}

function buildSvgExportInput() {
  return {
    options: renderedQRCodeProps.value,
    frame: showFrame.value
      ? {
          text: frameText.value,
          position: frameTextPosition.value,
          style: frameStyle.value,
          captionWidth: frameCaptionWidth.value
        }
      : null,
    outerBackground: styleBackground.value,
    borderRadius: exportBorderRadius.value,
    qrBorderRadius: styledBorderRadiusFormatted.value,
    size: { width: width.value, height: width.value },
    frameWidth: Number(width.value) || 0
  }
}

function buildImageExportInput() {
  // JPG has no transparency: white where the image would be transparent,
  // outside a shape too.
  const jpgBackground =
    styleBackground.value === 'transparent' || !isDrawnAsSquare.value
      ? '#ffffff'
      : styleBackground.value
  return {
    ...buildSvgExportInput(),
    jpgBackground
  }
}
//#endregion

//#region /* QR Config Utils - Saving, Loading and Downloading */
function buildCurrentQRConfig(): QRCodeConfig {
  return serializeQRConfig(
    qrCodeProps.value,
    style.value,
    showFrame.value ? (frameSettings.value as QRCodeFrameConfig) : null
  )
}

function downloadQRConfig() {
  console.debug('Downloading QR code config')
  const config = buildCurrentQRConfig()
  const blob = new Blob([JSON.stringify(config)], { type: 'application/json' })
  downloadBlob(blob, 'qr-code-config.json')
}

function applyQRConfig(config: QRCodeConfig, key?: string, options?: { restoreData?: boolean }) {
  const preset = {
    ...config.props,
    style: config.style
  } as Preset

  if (key) {
    preset.name = key
    lastCustomLoadedPreset.value = preset
    selectedPresetKey.value = key
  }

  selectedPreset.value = preset

  // Style presets deliberately never touch the user's data, but an explicitly
  // loaded config file is the user's own saved setup — restore its data too.
  if (options?.restoreData && typeof config.props.data === 'string' && config.props.data !== '') {
    data.value = config.props.data
  }

  isFrameFromPreset = false
  if (!config.frame) {
    showFrame.value = false
  } else {
    showFrame.value = true
    frameText.value = config.frame.text || defaultFrameText.value
    frameTextPosition.value = config.frame.position || 'bottom'
    frameCaptionWidth.value = Math.min(
      CAPTION_WIDTH_MAX,
      Math.max(CAPTION_WIDTH_MIN, Math.round(config.frame.captionWidth ?? 200))
    )
    captionWidthInput.value = frameCaptionWidth.value
    frameStyle.value = { ...frameStyle.value, ...config.frame.style }
    // The style is applied after this, with the width in it.
    preset.width = widthWithFrame(
      Math.min(preset.width, preset.height ?? preset.width),
      config.frame
    )
    preset.height = preset.width

    const restoredFontFamily = config.frame.style.fontFamily
    if (restoredFontFamily) {
      const font = FONT_OPTIONS.find((f) => f.value === restoredFontFamily)
      if (font?.googleFontName) {
        loadGoogleFont(font.googleFontName)
      }
    }

    const framePreset: FramePreset = {
      name: key || LAST_LOADED_LOCALLY_PRESET_KEY,
      style: config.frame.style,
      text: config.frame.text,
      position: config.frame.position
    }

    if (key) {
      lastCustomLoadedFramePreset.value = framePreset
      selectedFramePresetKey.value = key
    }
  }
}

function applyQRConfigFromJsonString(
  jsonString: string,
  key?: string,
  options?: { restoreData?: boolean }
) {
  try {
    const config: unknown = JSON.parse(jsonString)
    // Same gate as the localStorage restore path (loadQRConfig) — config
    // files are user-provided input and must not smuggle e.g. a javascript:
    // logo URL into the image sinks.
    if (!isValidQRCodeConfig(config)) {
      console.error('Invalid QR code config, ignoring it')
      return
    }
    applyQRConfig(config as QRCodeConfig, key, options)
  } catch {
    console.error('Failed to parse QR code config JSON')
  }
}

function loadQrConfigFromFile() {
  console.debug('Loading QR code config from file')
  const fileInput = document.createElement('input')
  fileInput.type = 'file'
  fileInput.accept = 'application/json'
  fileInput.onchange = (event: Event) => {
    const target = event.target as HTMLInputElement
    if (target.files) {
      const reader = new FileReader()
      reader.onload = (e: ProgressEvent<FileReader>) => {
        applyQRConfigFromJsonString(
          (e.target as FileReader).result as string,
          LOADED_FROM_FILE_PRESET_KEY,
          {
            restoreData: true
          }
        )
      }
      reader.readAsText(target.files[0])
    }
  }
  fileInput.click()
}

watch(
  [qrCodeProps, style, showFrame, frameSettings],
  () => {
    if (isLocalStorageEnabled()) {
      saveQRConfig(buildCurrentQRConfig())
    }
  },
  { deep: true }
)

// Persist Simple Mode preferences independently of the QR config so toggling
// the view never rewrites the stored design.
watch(viewMode, (mode) => {
  if (isLocalStorageEnabled()) saveViewMode(mode)
})
watch(
  simpleFields,
  (fields) => {
    if (isLocalStorageEnabled()) saveSimpleFields(fields)
  },
  { deep: true }
)

onMounted(() => {
  if (isLocalStorageEnabled()) {
    const storedConfig = loadQRConfig()
    if (storedConfig) {
      applyQRConfig(storedConfig, LAST_LOADED_LOCALLY_PRESET_KEY)
    } else {
      selectedPreset.value = { ...defaultPreset }
      selectedPresetKey.value = defaultPreset.name
    }
    // When the deployment fixes the visible fields via env, that config is
    // authoritative — don't let a previously persisted view/fields override it.
    if (!hasConfiguredVisibleFields) {
      viewMode.value = loadViewMode() ?? 'full'
      simpleFields.value = loadSimpleFields()
    }
  }

  // Env-configured fields force a simple, fixed view.
  if (hasConfiguredVisibleFields) {
    viewMode.value = 'simple'
    simpleFields.value = [...configuredVisibleFields]
    // Run after the preset watchers settle (applySelectedPresetToState resets
    // showFrame for frameless presets), so our overrides stick. Enable the
    // frame when a frame field is configured, and open the visible sections
    // explicitly — we start in simple mode so the open-state watchers never
    // fire on their own.
    nextTick(() => {
      if (hasFrameField(configuredVisibleFields)) {
        showFrame.value = true
      }
      openAccordionItems.value = isFrameSectionVisible.value
        ? ['frame-settings', 'qr-code-settings']
        : ['qr-code-settings']
    })
  }

  // Apply frame preset when QR preset does not define a frame
  // Only apply default frame preset if QR env preset did not already enable a frame
  if (!showFrame.value) {
    const framePreset = allFramePresets.find((p) => p.name === selectedFramePresetKey.value)
    if (framePreset) {
      applyFramePreset(framePreset)
    }
  } else {
    // Re-apply frame styles after mount so UI matches env/QR preset (avoids stale defaults)
    const preset = selectedPreset.value as Preset & { frame?: QRCodeFrameConfig }
    if (preset.frame) {
      applyFrameFromPreset(preset.frame)
    } else {
      const framePreset = allFramePresets.find((p) => p.name === selectedFramePresetKey.value)
      if (framePreset) {
        applyFramePreset(framePreset)
      }
    }
  }

  // Set initial data if provided through props
  if (props.initialData) {
    data.value = props.initialData
  } else if (data.value.trim() === '') {
    data.value = defaultQRCodeText.value
  }

  // Once the preset watchers have run.
  nextTick(() => {
    isStarting = false
  })
})
//#endregion

//#region /* Batch QR Code Generation */
enum ExportMode {
  Single = 'single',
  Batch = 'batch'
}

const exportFilename = ref('qr-code')
const isTextExportModalOpen = ref(false)
const isMobileExportDrawerOpen = ref(false)
const asciiMatrix = computed<boolean[][]>(() => {
  if (!data.value || measureQRCapacity(data.value, errorCorrectionLevel.value).moduleCount === null)
    return []
  try {
    return buildMatrix(data.value, errorCorrectionLevel.value).matrix
  } catch (err) {
    console.error('Failed to build matrix for ASCII export:', err)
    return []
  }
})

const asciiBatchRows = computed(() =>
  dataStringsFromCsv.value.map((data, i) => ({
    data,
    fileName: fileNamesFromCsv.value[i] ?? `qr-${i}`
  }))
)

function openTextExportModal() {
  isMobileExportDrawerOpen.value = false
  isTextExportModalOpen.value = true
}
const exportMode = ref(ExportMode.Single)

// The warning takes up space, so it only changes once the width is entered, not
// on each key. Leaving the field by pressing a button changes it on release, so
// that the button doesn't move away from the pointer.
const isEditingWidth = ref(false)
const { pressed: isPointerPressed } = useMousePressed()
const exportSizeWarning = ref('')
watchEffect(() => {
  if (isEditingWidth.value || isPointerPressed.value) return
  exportSizeWarning.value = isExportSizeTooSmall.value
    ? t(
        'At {size}px, each square of this QR code is under {px}px wide, so it may not scan. Export at {recommended}px or larger.',
        {
          size: Number(width.value) || 0,
          px: MIN_PX_PER_MODULE,
          recommended: recommendedExportSize.value
        }
      )
    : ''
})

const dataStringsFromCsv = ref<string[]>([])
const frameTextsFromCsv = ref<string[]>([])
const fileNamesFromCsv = ref<string[]>([])
const fontFamiliesFromCsv = ref<string[]>([])

const inputFileForBatchEncoding = ref<File | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const isValidCsv = ref(true)

const isExportingBatchQRs = ref(false)
const isBatchExportSuccess = ref(false)
const currentExportedQrCodeIndex = ref<number | null>(null)

const parsedCsvResult = ref<{ data: CSVParsingResult } | null>(null)
const previewRowIndex = ref(0)
const previewRow = computed(() => {
  const idx = previewRowIndex.value
  if (dataStringsFromCsv.value.length === 0) return null
  if (idx < 0 || idx >= dataStringsFromCsv.value.length) return null
  if (
    parsedCsvResult.value?.data &&
    Array.isArray(parsedCsvResult.value.data) &&
    parsedCsvResult.value.data.length > idx
  ) {
    return parsedCsvResult.value.data[idx]
  }
  return null
})

/**
 * What screen readers hear during a batch export. Each QR code takes about a
 * second, so the progress is read at every quarter and not for each QR code.
 */
const batchAnnouncement = computed(() => {
  if (exportMode.value !== ExportMode.Batch) return ''
  if (!isValidCsv.value) return t('Invalid CSV')
  if (isBatchExportSuccess.value) return t('QR codes have been successfully exported.')
  if (currentExportedQrCodeIndex.value === null) return ''
  const count = dataStringsFromCsv.value.length
  const quarter = Math.ceil(count / 4)
  const index = Math.floor((currentExportedQrCodeIndex.value + 1) / quarter) * quarter
  return index === 0 || count <= 4
    ? t('Creating QR codes... This may take a while.')
    : t('{index} / {count} QR codes have been created.', { index, count })
})

const resetBatchExportProgress = () => {
  isExportingBatchQRs.value = false
  currentExportedQrCodeIndex.value = null
  usedFilenames.clear()
}

const resetData = () => {
  data.value = ''
  inputFileForBatchEncoding.value = null
  dataStringsFromCsv.value = []
  frameTextsFromCsv.value = []
  fileNamesFromCsv.value = []
  fontFamiliesFromCsv.value = []
  isValidCsv.value = true
  resetBatchExportProgress()
  isBatchExportSuccess.value = false
}

watch(exportMode, () => {
  resetData()
})

watch(previewRowIndex, (newIndex) => {
  if (
    exportMode.value === ExportMode.Batch &&
    dataStringsFromCsv.value.length > 0 &&
    newIndex >= 0 &&
    newIndex < dataStringsFromCsv.value.length
  ) {
    data.value = dataStringsFromCsv.value[newIndex]
    frameText.value = frameTextsFromCsv.value[newIndex] || defaultFrameText.value
    const fontFamily = fontFamiliesFromCsv.value[newIndex]
    if (fontFamily !== undefined) {
      onFontFamilyChange(fontFamily)
    }
  }
})

const getFileFromInputEvent = (event: InputEvent) => {
  const inputElement = event.target as HTMLInputElement
  if (inputElement.files && inputElement.files.length > 0) {
    return inputElement.files[0]
  }
  return null
}

const onBatchInputFileUpload = (event: Event) => {
  isBatchExportSuccess.value = false
  let file: File | null = getFileFromInputEvent(event as InputEvent)

  // If it is not input event, then it might be a drag and drop event
  if (file == null) {
    const dt = (event as DragEvent).dataTransfer
    if (!dt || !dt.files || dt.files.length === 0) {
      return
    }
    file = dt.files[0]
  }

  inputFileForBatchEncoding.value = file
  const reader = new FileReader()
  reader.onload = (e) => {
    const content = e.target?.result
    if (typeof content !== 'string') {
      isValidCsv.value = false
      return
    }

    const result = parseCSV(content)
    parsedCsvResult.value = result
    if (!result.isValid) {
      isValidCsv.value = false
      return
    }

    if (!validateCSVData(result.data)) {
      isValidCsv.value = false
      return
    }

    // Process CSV data using the utility function
    const batchResult = processCsvDataForBatch(result.data)

    dataStringsFromCsv.value = batchResult.urls
    frameTextsFromCsv.value = batchResult.frameTexts
    fileNamesFromCsv.value = batchResult.fileNames
    fontFamiliesFromCsv.value = batchResult.fontFamilies
    showFrame.value = batchResult.hasCustomFrameText
    isValidCsv.value = true
    previewRowIndex.value = 0 // Reset preview to first row on new upload

    // Update the QR code preview with the first row's data
    if (batchResult.urls.length > 0) {
      data.value = batchResult.urls[0]
      frameText.value = batchResult.frameTexts[0] || defaultFrameText.value
      const firstFontFamily = batchResult.fontFamilies[0]
      if (firstFontFamily) {
        onFontFamilyChange(firstFontFamily)
      }
    }
  }

  reader.readAsText(file)
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const usedFilenames = new Set<string>()
const createZipFile = (
  zip: typeof JSZip,
  dataUrl: string,
  index: number,
  format: 'png' | 'svg' | 'jpg'
) => {
  const dataString = dataStringsFromCsv.value[index]
  const frameText = frameTextsFromCsv.value[index]
  const customFileName = fileNamesFromCsv.value[index]

  const fileName = generateBatchExportFilename(
    dataString,
    frameText,
    customFileName,
    index,
    usedFilenames
  )

  // Sanitize filename to remove invalid characters
  const sanitizedFileName = fileName.replace(/[^a-zA-Z0-9_-]/g, '_')

  if (format === 'png' || format === 'jpg') {
    zip.file(`${sanitizedFileName}.${format}`, dataUrl.split(',')[1], { base64: true })
  } else {
    // For SVG, we don't need to split and use base64
    zip.file(`${sanitizedFileName}.${format}`, dataUrl)
  }
}
async function generateBatchQRCodes(format: 'png' | 'svg' | 'jpg') {
  isExportingBatchQRs.value = true
  const zip = new JSZip()
  let numQrCodesCreated = 0

  try {
    for (let index = 0; index < dataStringsFromCsv.value.length; index++) {
      currentExportedQrCodeIndex.value = index
      const url = dataStringsFromCsv.value[index]
      const currentFrameText = frameTextsFromCsv.value[index]
      const currentFontFamily = fontFamiliesFromCsv.value[index]
      data.value = url
      frameText.value = currentFrameText
      if (currentFontFamily !== undefined) {
        await onFontFamilyChange(currentFontFamily)
      }
      await sleep(1000)
      let dataUrl: string = ''
      if (format === 'png') {
        dataUrl = await getPngElement(buildImageExportInput())
      } else if (format === 'jpg') {
        dataUrl = await getJpgElement(buildImageExportInput())
      } else {
        dataUrl = await getInlinedSvgString(buildSvgExportInput())
      }
      createZipFile(zip, dataUrl, index, format)
      numQrCodesCreated++
    }

    while (numQrCodesCreated !== dataStringsFromCsv.value.length) {
      await sleep(100)
    }

    zip.generateAsync({ type: 'blob' }).then((content) => {
      downloadBlob(content, 'qr-codes.zip')
      isBatchExportSuccess.value = true
    })
  } catch (error) {
    console.error('Error generating batch QR codes', error)
    isBatchExportSuccess.value = false
  } finally {
    resetBatchExportProgress()
  }
}
// #endregion

//#region /* Data modal */
const isDataModalVisible = ref(false)
const openDataModal = () => {
  isDataModalVisible.value = true
}

const closeDataModal = () => {
  isDataModalVisible.value = false
}

const updateDataFromModal = (newData: string) => {
  data.value = newData
  // Optionally trigger QR code regeneration here if needed
}
// #endregion
</script>

<template>
  <div class="flex items-start justify-center gap-4 md:flex-row md:gap-6 lg:gap-12 lg:pb-0">
    <div class="sr-only" aria-live="polite" aria-atomic="true">{{ dataTooLongAnnouncement }}</div>
    <div class="sr-only" aria-live="polite" aria-atomic="true">{{ batchAnnouncement }}</div>
    <div id="data-too-long-error" class="sr-only">{{ dataTooLongDescription }}</div>
    <!-- Sticky sidebar on large screens. Its box reaches out to the edge of the window
         (its margin and padding cancel out), so that a wide frame can too. On tablets the
         credits can reach under it in some languages, so there it ends above them. -->
    <div
      v-if="isLarge"
      ref="mainContentContainer"
      id="main-content-container"
      class="sticky top-0 flex max-h-[calc(var(--max-height)-5rem)] w-full shrink-0 flex-col items-center justify-start overflow-y-auto p-4 pb-2 [--gutter:calc(50vw-50%)] [margin-inline-start:calc(var(--gutter)*-1)] [padding-inline-start:calc(var(--gutter)+1rem)] md:w-fit lg:max-h-[var(--max-height)]"
      :style="{ '--max-height': sidebarMaxHeight }"
    ></div>
    <!-- Bottom sheet on small screens -->
    <Drawer v-else v-model:open="isMobileExportDrawerOpen">
      <DrawerTrigger
        id="drawer-preview-container"
        class="fixed inset-x-0 bottom-0 z-10 rounded-t-lg border-t border-solid border-slate-300 bg-white shadow-2xl outline-none focus-visible:ring-1 focus-visible:ring-zinc-700 dark:bg-black dark:focus-visible:ring-zinc-200"
      >
        <div class="flex flex-col items-center">
          <!-- Handle indicator for bottom sheet -->
          <div class="mt-2 h-1 w-16 rounded-full bg-gray-300 dark:bg-gray-700"></div>
          <!--
            Framed previews are sized exactly by FitScaleBox (capped width AND
            height), so they skip the negative-margin/static-scale hack that
            reclaims the dead layout space a transform-scaled plain QR leaves —
            with an exact box those negative margins would pull the Export hint
            up underneath the preview.
          -->
          <FrameTransition class="w-full" :framed="showFrame">
            <div :class="['w-full', showFrame ? 'pb-1 pt-2' : '-mb-7 -mt-5']">
              <div
                :class="[
                  'flex items-center justify-center',
                  !showFrame && 'origin-center scale-[0.7] md:scale-100'
                ]"
              >
                <FitScaleBox v-if="showFrame" :viewport-margin="32" :max-height="150">
                  <QRCodeFrame
                    :frame-text="frameText"
                    :text-position="frameTextPosition"
                    :frame-style="frameStyle"
                    :caption-width="frameCaptionWidth"
                  >
                    <template #qr-code>
                      <div id="qr-code-container" class="grid place-items-center">
                        <div
                          data-preview-qr
                          :class="[
                            'grid place-items-center overflow-hidden',
                            isDataTooLong &&
                              'outline outline-2 outline-offset-2 outline-red-600 dark:outline-red-500'
                          ]"
                          :style="[
                            style,
                            {
                              width: `${PREVIEW_QRCODE_DIM_UNIT}px`,
                              height: `${PREVIEW_QRCODE_DIM_UNIT}px`
                            }
                          ]"
                        >
                          <QRCodeErrorPlaceholder v-if="isDataTooLong" />
                          <StyledQRCode
                            v-else
                            v-bind="{
                              ...renderedQRCodeProps,
                              width: PREVIEW_QRCODE_DIM_UNIT,
                              height: PREVIEW_QRCODE_DIM_UNIT
                            }"
                            role="img"
                            aria-label="QR code"
                          />
                        </div>
                      </div>
                    </template>
                  </QRCodeFrame>
                </FitScaleBox>
                <template v-else>
                  <div class="grid place-items-center">
                    <div
                      data-preview-qr
                      :class="[
                        'grid place-items-center overflow-hidden',
                        isDataTooLong &&
                          'outline outline-2 outline-offset-2 outline-red-600 dark:outline-red-500'
                      ]"
                      :style="[
                        style,
                        {
                          width: `${PREVIEW_QRCODE_DIM_UNIT}px`,
                          height: `${PREVIEW_QRCODE_DIM_UNIT}px`
                        }
                      ]"
                    >
                      <QRCodeErrorPlaceholder v-if="isDataTooLong" />
                      <StyledQRCode
                        v-else
                        v-bind="{
                          ...renderedQRCodeProps,
                          width: PREVIEW_QRCODE_DIM_UNIT,
                          height: PREVIEW_QRCODE_DIM_UNIT
                        }"
                        role="img"
                        aria-label="QR code preview"
                      />
                    </div>
                  </div>
                </template>
              </div>
            </div>
          </FrameTransition>
          <div
            class="flex items-center gap-1 py-2 text-center text-sm text-gray-600 dark:text-gray-400"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              class="inline"
            >
              <path fill="currentColor" d="M12 8l-6 6l1.41 1.41L12 10.83l4.59 4.58L18 14z" />
            </svg>
            {{ t('Export') }}
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              class="inline"
            >
              <path fill="currentColor" d="M12 8l-6 6l1.41 1.41L12 10.83l4.59 4.58L18 14z" />
            </svg>
          </div>
        </div>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{{ t('Export QR code') }}</DrawerTitle>
        </DrawerHeader>
        <div class="overflow-y-auto overflow-x-hidden px-4 pb-4">
          <div ref="mainContentContainer" id="main-content-container" class="w-full"></div>
        </div>
      </DrawerContent>
    </Drawer>

    <!-- Main content -->
    <Teleport to="#main-content-container" v-if="mainContentContainer != null">
      <div id="main-content">
        <div id="qr-code-container" class="relative grid origin-center place-items-center">
          <!--
            The preview never widens the sidebar, so the settings stay put. A frame
            wider than the sidebar reaches out over its start, into the empty space
            next to the page, and is scaled down to what fits there.
          -->
          <div class="flex w-0 min-w-full justify-end">
            <FrameTransition class="mx-auto shrink-0" :framed="showFrame">
              <FitScaleBox v-if="showFrame" :max-width="framePreviewMaxWidth">
                <div id="element-to-export" class="w-fit">
                  <QRCodeFrame
                    :frame-text="frameText"
                    :text-position="frameTextPosition"
                    :frame-style="frameStyle"
                    :caption-width="frameCaptionWidth"
                  >
                    <template #qr-code>
                      <div id="qr-code-container" class="grid place-items-center">
                        <div
                          data-preview-qr
                          :class="[
                            'grid place-items-center overflow-hidden',
                            isDataTooLong &&
                              'outline outline-2 outline-offset-2 outline-red-600 dark:outline-red-500'
                          ]"
                          :style="[
                            style,
                            {
                              width: `${PREVIEW_QRCODE_DIM_UNIT}px`,
                              height: `${PREVIEW_QRCODE_DIM_UNIT}px`
                            }
                          ]"
                        >
                          <QRCodeErrorPlaceholder v-if="isDataTooLong" />
                          <StyledQRCode
                            v-else
                            v-bind="{
                              ...renderedQRCodeProps,
                              width: PREVIEW_QRCODE_DIM_UNIT,
                              height: PREVIEW_QRCODE_DIM_UNIT
                            }"
                            role="img"
                            aria-label="QR code"
                          />
                        </div>
                      </div>
                    </template>
                  </QRCodeFrame>
                </div>
              </FitScaleBox>
              <div
                v-else
                id="element-to-export"
                data-preview-qr
                :class="[
                  'grid place-items-center overflow-hidden',
                  isDataTooLong &&
                    'outline outline-2 outline-offset-2 outline-red-600 dark:outline-red-500'
                ]"
                :style="[
                  style,
                  {
                    width: `${PREVIEW_QRCODE_DIM_UNIT}px`,
                    height: `${PREVIEW_QRCODE_DIM_UNIT}px`
                  }
                ]"
              >
                <QRCodeErrorPlaceholder v-if="isDataTooLong" />
                <StyledQRCode
                  v-else
                  v-bind="{
                    ...renderedQRCodeProps,
                    data: data?.length > 0 ? data : t('Have nice day!'),
                    width: PREVIEW_QRCODE_DIM_UNIT,
                    height: PREVIEW_QRCODE_DIM_UNIT
                  }"
                  role="img"
                  aria-label="QR code"
                />
              </div>
            </FrameTransition>
          </div>
          <QRDataTooLongNotice
            v-if="isDataTooLong"
            :byte-length="qrCapacity.byteLength"
            :max-bytes="qrCapacity.maxBytes"
            :level="effectiveErrorCorrectionLevel"
            :hint="dataTooLongHint"
          />
        </div>
        <div class="mt-3 flex flex-col items-center gap-3">
          <!-- contain:inline-size: the warning wraps to the column instead of
               widening it, which would shift the whole settings column. -->
          <div
            v-if="exportSizeWarning"
            id="export-size-warning"
            role="status"
            class="w-full max-w-xs text-center text-sm text-amber-700 [contain:inline-size] dark:text-amber-400"
          >
            {{ exportSizeWarning }}
          </div>
          <!-- Next to the exports it sizes. The code is square, so one size is enough. -->
          <div
            v-show="isFieldVisible('width')"
            class="grid w-0 min-w-full grid-cols-[minmax(0,auto)_auto] items-center justify-center gap-2"
          >
            <label :for="showFrame ? 'frame-width' : 'width'" class="!self-center text-base">{{
              showFrame ? t('Frame width (px)') : t('Width (px)')
            }}</label>
            <input
              class="!w-28 !px-2 !py-1 text-input"
              :id="showFrame ? 'frame-width' : 'width'"
              type="number"
              min="1"
              placeholder="300"
              v-model="width"
              @focus="isEditingWidth = true"
              @blur="isEditingWidth = false"
            />
            <template v-if="showFrame">
              <label for="width" class="!self-center text-base">{{
                t('QR code width (px)')
              }}</label>
              <input
                class="!w-28 cursor-not-allowed !px-2 !py-1 text-input opacity-60"
                id="width"
                type="number"
                disabled
                :value="Math.round(qrWidth)"
              />
            </template>
          </div>
          <div class="flex flex-col items-center justify-center gap-2">
            <button
              v-if="exportMode !== ExportMode.Batch"
              id="copy-qr-image-button"
              class="button flex w-fit max-w-full flex-row items-center gap-1"
              @click="copyQRToClipboard"
              :disabled="isExportButtonDisabled"
              :title="
                isExportButtonDisabled ? exportDisabledReason : t('Copy QR Code to clipboard')
              "
              :aria-label="t('Copy QR Code to clipboard')"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                <g
                  fill="none"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                >
                  <path d="M8 10a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z" />
                  <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
                </g>
              </svg>
              <p>{{ t('Copy QR Code to clipboard') }}</p>
            </button>
            <button
              id="save-qr-code-config-button"
              class="button flex w-fit max-w-full flex-row items-center gap-1"
              @click="downloadQRConfig"
              :title="t('Save QR Code configuration')"
              :aria-label="t('Save QR Code configuration')"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                <g
                  fill="none"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                >
                  <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                  <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" />
                  <path d="M12 11v6" />
                  <path d="M9.5 14.5L12 17l2.5-2.5" />
                </g>
              </svg>
              <p>{{ t('Save QR Code configuration') }}</p>
            </button>
            <button
              id="load-qr-code-config-button"
              class="button flex w-fit max-w-full flex-row items-center gap-1"
              @click="loadQrConfigFromFile"
              :aria-label="t('Load QR Code configuration')"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                <g
                  fill="none"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                >
                  <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                  <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" />
                  <path d="M12 17v-6" />
                  <path d="M9.5 13.5L12 11l2.5 2.5" />
                </g>
              </svg>
              <p>{{ t('Load QR Code configuration') }}</p>
            </button>
          </div>
          <section
            id="export-options"
            class="mt-4 flex flex-col gap-3 rounded-lg border border-zinc-300 p-4 dark:border-zinc-700 md:mt-3 md:pb-3"
          >
            <h2
              class="mx-auto -mt-[30px] bg-white px-4 text-zinc-900 dark:bg-background dark:text-zinc-100 md:dark:bg-zinc-900"
            >
              {{ t('Export QR code') }}
            </h2>
            <div class="grid place-items-center gap-3">
              <div
                v-if="exportMode === ExportMode.Single"
                class="flex w-full flex-row flex-wrap items-center justify-center gap-2"
              >
                <label for="export-filename" class="!self-center text-base">{{
                  t('File name')
                }}</label>
                <input
                  id="export-filename"
                  type="text"
                  class="!w-32 grow !px-2 !py-1 text-input"
                  v-model="exportFilename"
                />
              </div>
              <div class="flex flex-row items-center justify-center gap-2">
                <button
                  id="download-qr-image-button-png"
                  class="button"
                  @click="() => downloadQRImage('png')"
                  :disabled="isExportButtonDisabled"
                  :title="
                    isExportButtonDisabled ? exportDisabledReason : t('Download QR Code as PNG')
                  "
                  :aria-label="t('Download QR Code as PNG')"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                  >
                    <g fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                      <path d="M5 12V5a2 2 0 0 1 2-2h7l5 5v4" />
                      <text
                        x="1"
                        y="22"
                        fill="currentColor"
                        stroke="none"
                        font-size="11px"
                        font-family="monospace"
                        font-weight="600"
                      >
                        PNG
                      </text>
                    </g>
                  </svg>
                </button>
                <button
                  id="download-qr-image-button-jpg"
                  class="button"
                  @click="() => downloadQRImage('jpg')"
                  :disabled="isExportButtonDisabled"
                  :title="
                    isExportButtonDisabled ? exportDisabledReason : t('Download QR Code as JPG')
                  "
                  :aria-label="t('Download QR Code as JPG')"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                  >
                    <g fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                      <path d="M5 12V5a2 2 0 0 1 2-2h7l5 5v4" />
                      <text
                        x="1"
                        y="22"
                        fill="currentColor"
                        stroke="none"
                        font-size="11px"
                        font-family="monospace"
                        font-weight="600"
                      >
                        JPG
                      </text>
                    </g>
                  </svg>
                </button>
                <button
                  id="download-qr-image-button-svg"
                  class="button"
                  @click="() => downloadQRImage('svg')"
                  :disabled="isExportButtonDisabled"
                  :title="
                    isExportButtonDisabled ? exportDisabledReason : t('Download QR Code as SVG')
                  "
                  :aria-label="t('Download QR Code as SVG')"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                  >
                    <g fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                      <path d="M5 12V5a2 2 0 0 1 2-2h7l5 5v4" />
                      <text
                        x="1"
                        y="22"
                        fill="currentColor"
                        stroke="none"
                        font-size="11px"
                        font-family="monospace"
                        font-weight="600"
                      >
                        SVG
                      </text>
                    </g>
                  </svg>
                </button>
                <button
                  id="download-qr-text-button"
                  class="button"
                  @click="openTextExportModal"
                  :disabled="isExportButtonDisabled"
                  :title="
                    isExportButtonDisabled
                      ? exportDisabledReason
                      : t('Export QR Code as ASCII or Unicode text')
                  "
                  :aria-label="`TXT: ${t('Export QR Code as ASCII or Unicode text')}`"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                  >
                    <g fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                      <path d="M5 12V5a2 2 0 0 1 2-2h7l5 5v4" />
                      <text
                        x="1"
                        y="22"
                        fill="currentColor"
                        stroke="none"
                        font-size="11px"
                        font-family="monospace"
                        font-weight="600"
                      >
                        TXT
                      </text>
                    </g>
                  </svg>
                </button>
              </div>
            </div>
          </section>

          <div class="hidden flex-wrap items-center justify-center gap-2 md:flex">
            <a
              href="https://github.com/lyqht/mini-qr/discussions"
              target="_blank"
              rel="noopener noreferrer"
              class="pressable inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-700 outline-none hover:bg-zinc-50 focus-visible:ring-1 focus-visible:ring-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
              </svg>
              {{ t('Feedback') }}
            </a>
            <a
              href="https://github.com/lyqht/mini-qr/issues/new?template=qr-lib-bug.yml"
              target="_blank"
              rel="noopener noreferrer"
              class="pressable inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-700 outline-none hover:bg-zinc-50 focus-visible:ring-1 focus-visible:ring-zinc-700 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
              </svg>
              {{ t('Report an issue') }}
            </a>
          </div>
        </div>
      </div>
    </Teleport>

    <section
      id="settings"
      class="flex w-full grow flex-col items-start gap-8 text-start"
      :class="{ 'mode-animating': isModeAnimating }"
      :style="{ paddingBottom: settingsBottomPadding }"
    >
      <h2 class="sr-only">{{ t('Settings to customize your QR code') }}</h2>

      <!-- View mode toggle: Simple shows only the data field plus pinned
           fields; Full shows every setting. Sits at the top of the settings
           column so it is reachable on both desktop and (stacked) mobile.
           Hidden unless VITE_QR_CREATE_SIMPLE_FULL_MODE_TOGGLE is enabled. -->
      <div v-if="showModeControls" class="flex w-full flex-col gap-3">
        <div
          class="flex flex-row flex-wrap items-center gap-2"
          role="group"
          :aria-label="t('Configuration view mode')"
        >
          <div
            class="inline-flex rounded-lg border border-zinc-300 p-1 dark:border-zinc-700"
            role="radiogroup"
            :aria-label="t('Configuration view mode')"
          >
            <button
              id="view-mode-simple"
              type="button"
              role="radio"
              :aria-checked="isSimpleMode"
              class="rounded-md px-3 py-1 text-sm font-medium transition-colors"
              :class="
                isSimpleMode
                  ? 'bg-zinc-200 text-gray-900 dark:bg-zinc-700 dark:text-gray-100'
                  : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
              "
              @click="setViewMode('simple')"
            >
              {{ t('Simple') }}
            </button>
            <button
              id="view-mode-full"
              type="button"
              role="radio"
              :aria-checked="!isSimpleMode"
              class="rounded-md px-3 py-1 text-sm font-medium transition-colors"
              :class="
                !isSimpleMode
                  ? 'bg-zinc-200 text-gray-900 dark:bg-zinc-700 dark:text-gray-100'
                  : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
              "
              @click="setViewMode('full')"
            >
              {{ t('Full') }}
            </button>
          </div>
          <button
            v-if="isSimpleMode"
            id="customize-fields-button"
            type="button"
            class="button flex flex-row items-center gap-1 text-sm"
            @click="isCustomizeFieldsOpen = true"
          >
            <!-- Icon from Tabler Icons by Paweł Kuna -->
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">
              <g
                fill="none"
                stroke="currentColor"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
              >
                <path d="M4 6h8M16 6h4M4 12h4M12 12h8M4 18h12M18 18h2" />
                <circle cx="14" cy="6" r="2" />
                <circle cx="10" cy="12" r="2" />
                <circle cx="16" cy="18" r="2" />
              </g>
            </svg>
            <span>{{ t('Customize fields') }}</span>
          </button>
        </div>
        <p v-if="isSimpleMode" class="text-sm text-gray-500 dark:text-gray-400">
          {{ t('Showing only the fields you use. Customize to show more.') }}
        </p>
      </div>

      <Accordion
        v-model="openAccordionItems"
        type="multiple"
        collapsible
        class="flex w-full flex-col gap-4"
      >
        <AccordionItem v-show="isFrameSectionVisible" value="frame-settings">
          <AccordionTrigger
            class="button !px-4 text-2xl text-gray-700 outline-none dark:text-gray-100 md:!px-6 lg:!px-8"
            ><span id="frame-settings-title">{{ t('Frame settings') }}</span></AccordionTrigger
          >
          <AccordionContent class="px-2 pb-8 pt-4">
            <section class="w-full space-y-4">
              <div class="flex flex-row items-center gap-2">
                <label for="show-frame">{{ t('Add frame') }}</label>
                <input id="show-frame" type="checkbox" v-model="showFrame" />
              </div>

              <Transition name="expand">
                <div v-if="showFrame" class="expand !mt-0">
                  <div class="min-h-0">
                    <div class="flex flex-col gap-8 pt-4">
                      <div
                        class="field-reveal flex flex-col sm:flex-row sm:items-center sm:gap-8"
                        v-show="isFieldVisible('framePreset')"
                      >
                        <div class="flex flex-col sm:w-1/2">
                          <label>{{ t('Frame preset') }}</label>
                          <Combobox
                            :items="allFramePresetOptions"
                            v-model:value="selectedFramePresetKey"
                            :button-label="t('Select frame preset')"
                          />
                        </div>
                      </div>
                      <SettingsGroup
                        :title="t('Caption')"
                        class="field-reveal"
                        v-show="
                          (isFieldVisible('frameWidth') && hasSideCaption) ||
                          isGroupVisible([
                            'frameText',
                            'framePosition',
                            'frameTextColor',
                            'frameFontSize',
                            'frameFontFamily'
                          ])
                        "
                      >
                        <div v-show="isFieldVisible('frameText')">
                          <label for="frame-text" class="mb-2 block text-sm">{{ t('Text') }}</label>
                          <textarea
                            name="frame-text"
                            class="text-input"
                            id="frame-text"
                            rows="2"
                            :placeholder="defaultFrameText"
                            v-model="frameText"
                          />
                        </div>
                        <fieldset v-show="isFieldVisible('framePosition')">
                          <legend>{{ t('Position') }}</legend>
                          <div class="radio-row mt-1">
                            <div
                              class="radio"
                              v-for="position in ['top', 'bottom', 'right', 'left']"
                              :key="position"
                            >
                              <input
                                :id="'frameTextPosition-' + position"
                                type="radio"
                                name="frame-text-position"
                                v-model="frameTextPosition"
                                :value="position"
                              />
                              <label :for="'frameTextPosition-' + position">{{
                                t(position)
                              }}</label>
                            </div>
                          </div>
                        </fieldset>
                        <div
                          class="grid grid-cols-1 gap-4 sm:grid-cols-2"
                          v-show="
                            isGroupVisible([
                              'frameTextColor',
                              'frameFontSize',
                              'frameFontFamily'
                            ]) ||
                            (isFieldVisible('frameWidth') && hasSideCaption)
                          "
                        >
                          <div v-if="isFieldVisible('frameWidth') && hasSideCaption">
                            <label for="frame-caption-width" class="mb-1 block text-sm">{{
                              t('Caption width')
                            }}</label>
                            <input
                              id="frame-caption-width"
                              type="number"
                              class="text-input"
                              :min="CAPTION_WIDTH_MIN"
                              :max="CAPTION_WIDTH_MAX"
                              step="10"
                              v-model.number="captionWidthInput"
                              :aria-invalid="!isCaptionWidthValid"
                              aria-describedby="frame-caption-width-error"
                            />
                            <p
                              v-if="!isCaptionWidthValid"
                              id="frame-caption-width-error"
                              class="mt-1 text-sm font-normal text-red-600 dark:text-red-400"
                            >
                              {{
                                t('Must be between {min} and {max} px', {
                                  min: CAPTION_WIDTH_MIN,
                                  max: CAPTION_WIDTH_MAX
                                })
                              }}
                            </p>
                          </div>
                          <div v-show="isFieldVisible('frameTextColor')">
                            <label for="frame-text-color" class="mb-1 block text-sm">{{
                              t('Text color')
                            }}</label>
                            <input
                              id="frame-text-color"
                              type="color"
                              class="color-input"
                              v-model="frameStyle.textColor"
                            />
                          </div>
                          <div v-show="isFieldVisible('frameFontSize')">
                            <label for="frame-font-size" class="mb-1 block text-sm">{{
                              t('Font size')
                            }}</label>
                            <input
                              id="frame-font-size"
                              type="text"
                              class="text-input"
                              v-model="frameStyle.fontSize"
                              :placeholder="`${PREVIEW_FRAME_FONT_SIZE}px`"
                            />
                          </div>
                          <div class="sm:col-span-2" v-show="isFieldVisible('frameFontFamily')">
                            <label for="frame-font-family" class="mb-1 block text-sm">{{
                              t('Font family')
                            }}</label>
                            <FrameFontPicker
                              id="frame-font-family"
                              :model-value="frameStyle.fontFamily"
                              :ungrouped="groupedFontOptions.ungrouped"
                              :groups="groupedFontOptions.groups"
                              @update:model-value="onFontFamilyChange"
                            />
                          </div>
                        </div>
                      </SettingsGroup>
                      <SettingsGroup
                        :title="t('Frame style')"
                        class="field-reveal"
                        v-show="
                          isGroupVisible([
                            'frameBackground',
                            'frameBorderColor',
                            'frameBorderWidth',
                            'frameBorderRadius',
                            'framePadding'
                          ])
                        "
                      >
                        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <fieldset v-show="isFieldVisible('frameBackground')">
                            <legend class="mb-1 block text-sm">{{ t('Background') }}</legend>
                            <div class="flex flex-row items-center gap-4">
                              <div class="radio">
                                <input
                                  id="frame-background-type-color"
                                  type="radio"
                                  value="color"
                                  name="frame-background-type"
                                  v-model="frameBackgroundType"
                                />
                                <label for="frame-background-type-color">{{ t('Color') }}</label>
                              </div>
                              <div class="radio">
                                <input
                                  id="frame-background-type-image"
                                  type="radio"
                                  value="image"
                                  name="frame-background-type"
                                  v-model="frameBackgroundType"
                                />
                                <label for="frame-background-type-image">{{ t('Image') }}</label>
                              </div>
                            </div>
                            <input
                              v-if="frameBackgroundType === 'color'"
                              id="frame-bg-color"
                              type="color"
                              class="color-input mt-2"
                              :aria-label="t('Background color')"
                              v-model="frameStyle.backgroundColor"
                            />
                            <div v-else class="mt-2 flex flex-row items-center gap-2">
                              <button
                                id="frame-background-image-upload"
                                class="icon-button flex flex-row items-center"
                                @click="uploadFrameBackgroundImage"
                              >
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  width="24"
                                  height="24"
                                  viewBox="0 0 24 24"
                                >
                                  <g
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    stroke-width="2"
                                  >
                                    <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                                    <path
                                      d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2zm-5-10v6"
                                    />
                                    <path d="M9.5 13.5L12 11l2.5 2.5" />
                                  </g>
                                </svg>
                                <span>{{ t('Upload image') }}</span>
                              </button>
                              <img
                                v-if="frameStyle.backgroundImage"
                                :src="frameStyle.backgroundImage"
                                :alt="t('Background image')"
                                class="size-8 rounded border border-gray-300 object-cover dark:border-gray-600"
                              />
                            </div>
                          </fieldset>
                          <div v-show="isFieldVisible('frameBorderColor')">
                            <label for="frame-border-color" class="mb-1 block text-sm">{{
                              t('Border color')
                            }}</label>
                            <input
                              id="frame-border-color"
                              type="color"
                              class="color-input"
                              v-model="frameStyle.borderColor"
                            />
                          </div>
                          <div v-show="isFieldVisible('frameBorderWidth')">
                            <label for="frame-border-width" class="mb-1 block text-sm">{{
                              t('Border width')
                            }}</label>
                            <input
                              id="frame-border-width"
                              type="text"
                              class="text-input"
                              v-model="frameStyle.borderWidth"
                              placeholder="1px"
                            />
                          </div>
                          <div v-show="isFieldVisible('frameBorderRadius')">
                            <label for="frame-border-radius" class="mb-1 block text-sm">{{
                              t('Border radius')
                            }}</label>
                            <input
                              id="frame-border-radius"
                              type="text"
                              class="text-input"
                              v-model="frameStyle.borderRadius"
                              placeholder="8px"
                            />
                          </div>
                          <div v-show="isFieldVisible('framePadding')">
                            <label for="frame-padding" class="mb-1 block text-sm">{{
                              t('Padding')
                            }}</label>
                            <input
                              id="frame-padding"
                              type="text"
                              class="text-input"
                              v-model="frameStyle.padding"
                              placeholder="16px"
                            />
                          </div>
                        </div>
                      </SettingsGroup>
                    </div>
                  </div>
                </div>
              </Transition>
            </section>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="qr-code-settings">
          <AccordionTrigger
            class="button !px-4 text-2xl text-gray-700 outline-none dark:text-gray-100 md:!px-6 lg:!px-8"
            ><span id="qr-code-settings-title">{{ t('QR code settings') }}</span></AccordionTrigger
          >
          <AccordionContent class="px-2 pb-8 pt-4">
            <section class="flex w-full flex-col gap-8">
              <div class="field-reveal" v-show="isFieldVisible('preset')">
                <label>{{ t('Preset') }}</label>
                <div class="flex flex-row items-center justify-start gap-2">
                  <!-- One width for every name, so the dice stays under the pointer. -->
                  <div class="w-0 max-w-64 grow [&>button]:w-full">
                    <Combobox
                      :items="allPresetOptions"
                      v-model:value="selectedPresetKey"
                      v-model:open="isPresetSelectOpen"
                      :button-label="t('Select QR code preset')"
                    />
                  </div>
                  <button
                    v-if="allQrCodePresets.length > 1"
                    id="random-preset"
                    class="button grid size-10 shrink-0 place-items-center"
                    @click="pickRandomPreset"
                    :aria-label="t('Randomize style')"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="24"
                      height="24"
                      viewBox="0 0 640 512"
                    >
                      <path
                        fill="#888888"
                        d="M274.9 34.3c-28.1-28.1-73.7-28.1-101.8 0L34.3 173.1c-28.1 28.1-28.1 73.7 0 101.8l138.8 138.8c28.1 28.1 73.7 28.1 101.8 0l138.8-138.8c28.1-28.1 28.1-73.7 0-101.8L274.9 34.3zM200 224a24 24 0 1 1 48 0a24 24 0 1 1-48 0zM96 200a24 24 0 1 1 0 48a24 24 0 1 1 0-48zm128 176a24 24 0 1 1 0-48a24 24 0 1 1 0 48zm128-176a24 24 0 1 1 0 48a24 24 0 1 1 0-48zm-128-80a24 24 0 1 1 0-48a24 24 0 1 1 0 48zm96 328c0 35.3 28.7 64 64 64h192c35.3 0 64-28.7 64-64V256c0-35.3-28.7-64-64-64H461.7c11.6 36 3.1 77-25.4 105.5L320 413.8V448zm160-120a24 24 0 1 1 0 48a24 24 0 1 1 0-48z"
                      />
                    </svg>
                  </button>
                </div>
              </div>
              <SettingsGroup :title="t('Content')">
                <div class="w-full">
                  <div class="flex w-full flex-col flex-wrap gap-4 sm:flex-row sm:gap-x-8">
                    <!-- Data to encode area -->
                    <div class="w-full sm:grow">
                      <!-- Header row: Label + Mode Toggles + Batch Options -->
                      <div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <label for="data">{{ t('Data to encode') }}</label>
                        <!-- Mode Toggle Buttons -->
                        <div class="flex grow items-center gap-2">
                          <button
                            :class="[
                              'secondary-button',
                              // Dimmed when active, in a grey that keeps enough contrast
                              exportMode === ExportMode.Single &&
                                '!text-zinc-500 dark:!text-zinc-400'
                            ]"
                            :aria-pressed="exportMode === ExportMode.Single"
                            @click="exportMode = ExportMode.Single"
                          >
                            {{ $t('Single export') }}
                          </button>
                          <button
                            :class="[
                              'secondary-button',
                              // Dimmed when active, in a grey that keeps enough contrast
                              exportMode === ExportMode.Batch &&
                                '!text-zinc-500 dark:!text-zinc-400'
                            ]"
                            :aria-pressed="exportMode === ExportMode.Batch"
                            @click="exportMode = ExportMode.Batch"
                          >
                            {{ $t('Batch export') }}
                          </button>
                        </div>
                      </div>
                      <!-- Single Mode Input -->
                      <div
                        v-if="exportMode === ExportMode.Single"
                        class="flex flex-col items-start"
                      >
                        <textarea
                          id="data"
                          v-model="data"
                          :aria-invalid="isDataTooLong || undefined"
                          :aria-describedby="isDataTooLong ? 'data-too-long-error' : undefined"
                          class="me-2 grow text-input"
                          :placeholder="t('data to encode e.g. a URL or a string')"
                        ></textarea>
                        <button
                          @click="openDataModal"
                          aria-haspopup="dialog"
                          :aria-expanded="isDataModalVisible"
                          class="secondary-button mt-2 flex items-center gap-1 self-end"
                        >
                          <span>{{ t('Data templates') }}</span>
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="16"
                            height="16"
                            class="rtl:-scale-x-100"
                            viewBox="0 0 24 24"
                          >
                            <!-- Icon from Tabler Icons by Paweł Kuna - https://github.com/tabler/tabler-icons/blob/master/LICENSE -->
                            <path
                              fill="none"
                              stroke="#888888"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              stroke-width="2"
                              d="m7 7l5 5l-5 5m6-10l5 5l-5 5"
                            />
                          </svg>
                        </button>
                      </div>
                      <template v-if="exportMode === ExportMode.Batch">
                        <template v-if="!inputFileForBatchEncoding">
                          <BatchExportFieldsGuide />
                          <button
                            class="!ms-0 mt-4 flex items-center justify-center rounded-lg border-2 border-dashed border-gray-300 p-1 py-4 text-center text-input"
                            :aria-label="`${t('Upload a CSV file')}. ${t('Choose a CSV file containing data to encode')}`"
                            @click="fileInput?.click()"
                            @dragover.prevent
                            @drop.prevent="onBatchInputFileUpload"
                          >
                            <div class="flex flex-col items-center">
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                width="48"
                                height="48"
                                viewBox="0 0 24 24"
                                class="mb-2 text-gray-400"
                              >
                                <path
                                  fill="currentColor"
                                  d="M11 16V7.85l-2.6 2.6L7 9l5-5l5 5l-1.4 1.45l-2.6-2.6V16h-2Zm-5 4q-.825 0-1.413-.588T4 18v-3h2v3h12v-3h2v3q0 .825-.588 1.413T18 20H6Z"
                                />
                              </svg>
                              <p aria-hidden="true" class="text-sm">
                                {{ $t('Upload a CSV file') }}
                              </p>
                            </div>
                            <input
                              ref="fileInput"
                              type="file"
                              accept=".csv,.txt"
                              class="hidden"
                              @change="onBatchInputFileUpload"
                            />
                          </button>
                        </template>
                        <div v-else-if="isValidCsv" class="p-4 text-center">
                          <div v-if="isBatchExportSuccess">
                            <p>{{ $t('QR codes have been successfully exported.') }}</p>
                            <button class="button mt-4" @click="inputFileForBatchEncoding = null">
                              {{ $t('Start new batch export') }}
                            </button>
                          </div>
                          <div
                            v-else-if="currentExportedQrCodeIndex == null && !isExportingBatchQRs"
                          >
                            <div v-if="dataStringsFromCsv.length > 0" class="mt-4">
                              <div
                                class="flex flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800"
                              >
                                <div v-if="previewRow && 'firstName' in previewRow">
                                  <VCardPreview :vCard="previewRow" />
                                </div>
                                <div v-else>
                                  <div class="space-y-2">
                                    <div class="flex flex-col gap-1">
                                      <span
                                        class="text-xs font-medium text-gray-500 dark:text-gray-400"
                                        >{{ $t('Data') }}</span
                                      >
                                      <code
                                        class="rounded bg-white px-2 py-1 font-mono text-sm dark:bg-gray-900"
                                      >
                                        {{ dataStringsFromCsv[previewRowIndex] }}
                                      </code>
                                    </div>
                                    <div v-if="frameTextsFromCsv[previewRowIndex]">
                                      <span
                                        class="text-xs font-medium text-gray-500 dark:text-gray-400"
                                        >{{ $t('Frame text') }}</span
                                      >
                                      <code
                                        class="rounded bg-white px-2 py-1 font-mono text-sm dark:bg-gray-900"
                                      >
                                        {{ frameTextsFromCsv[previewRowIndex] }}
                                      </code>
                                    </div>
                                    <div v-if="fileNamesFromCsv[previewRowIndex]">
                                      <span
                                        class="text-xs font-medium text-gray-500 dark:text-gray-400"
                                        >{{ $t('File name') }}</span
                                      >
                                      <code
                                        class="rounded bg-white px-2 py-1 font-mono text-sm dark:bg-gray-900"
                                      >
                                        {{ fileNamesFromCsv[previewRowIndex] }}
                                      </code>
                                    </div>
                                    <div v-if="fontFamiliesFromCsv[previewRowIndex]">
                                      <span
                                        class="text-xs font-medium text-gray-500 dark:text-gray-400"
                                        >{{ $t('Font family') }}</span
                                      >
                                      <code
                                        class="rounded bg-white px-2 py-1 font-mono text-sm dark:bg-gray-900"
                                      >
                                        {{ fontFamiliesFromCsv[previewRowIndex] }}
                                      </code>
                                    </div>
                                  </div>
                                </div>
                                <div class="mt-2 flex items-center justify-between">
                                  <button
                                    class="rounded bg-gray-200 px-2 py-1 text-gray-700 disabled:opacity-50 dark:bg-gray-700 dark:text-gray-200 dark:disabled:opacity-60"
                                    :aria-label="t('Previous row')"
                                    :disabled="previewRowIndex === 0"
                                    @click="previewRowIndex--"
                                  >
                                    &lt;
                                  </button>
                                  <span
                                    class="text-xs text-gray-500 dark:text-gray-400"
                                    aria-live="polite"
                                    aria-atomic="true"
                                    >{{ previewRowIndex + 1 }} /
                                    {{ dataStringsFromCsv.length }}</span
                                  >
                                  <button
                                    class="rounded bg-gray-200 px-2 py-1 text-gray-700 disabled:opacity-50 dark:bg-gray-700 dark:text-gray-200 dark:disabled:opacity-60"
                                    :aria-label="t('Next row')"
                                    :disabled="previewRowIndex === dataStringsFromCsv.length - 1"
                                    @click="previewRowIndex++"
                                  >
                                    &gt;
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div v-else-if="currentExportedQrCodeIndex != null">
                            <p>{{ $t('Creating QR codes... This may take a while.') }}</p>
                            <p>
                              {{
                                $t('{index} / {count} QR codes have been created.', {
                                  index: currentExportedQrCodeIndex + 1,
                                  count: dataStringsFromCsv.length
                                })
                              }}
                            </p>
                          </div>
                        </div>
                        <div v-else class="p-4 text-center text-red-500">
                          <p>{{ $t('Invalid CSV') }}</p>
                        </div>
                      </template>
                    </div>
                  </div>
                </div>
                <!-- Named by id: a legend names its fieldset only as a direct child. -->
                <fieldset
                  class="field-reveal"
                  aria-labelledby="error-correction-legend"
                  v-show="isFieldVisible('errorCorrectionLevel')"
                >
                  <div class="flex flex-row items-center gap-2">
                    <legend id="error-correction-legend">{{ t('Error correction level') }}</legend>
                    <a
                      href="https://docs.uniqode.com/en/articles/7219782-what-is-the-recommended-error-correction-level-for-printing-a-qr-code"
                      target="_blank"
                      class="icon-button flex flex-row items-center"
                      :aria-label="t('What is error correction level?')"
                    >
                      <svg
                        class="me-1"
                        xmlns="http://www.w3.org/2000/svg"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                      >
                        <path
                          fill="#888888"
                          d="M11.95 18q.525 0 .888-.363t.362-.887t-.362-.888t-.888-.362t-.887.363t-.363.887t.363.888t.887.362m.05 4q-2.075 0-3.9-.788t-3.175-2.137T2.788 15.9T2 12t.788-3.9t2.137-3.175T8.1 2.788T12 2t3.9.788t3.175 2.137T21.213 8.1T22 12t-.788 3.9t-2.137 3.175t-3.175 2.138T12 22m0-2q3.35 0 5.675-2.325T20 12t-2.325-5.675T12 4T6.325 6.325T4 12t2.325 5.675T12 20m.1-12.3q.625 0 1.088.4t.462 1q0 .55-.337.975t-.763.8q-.575.5-1.012 1.1t-.438 1.35q0 .35.263.588t.612.237q.375 0 .638-.25t.337-.625q.1-.525.45-.937t.75-.788q.575-.55.988-1.2t.412-1.45q0-1.275-1.037-2.087T12.1 6q-.95 0-1.812.4T8.975 7.625q-.175.3-.112.638t.337.512q.35.2.725.125t.625-.425q.275-.375.688-.575t.862-.2"
                        />
                      </svg>
                    </a>
                  </div>
                  <div
                    class="grid grid-cols-1 min-[400px]:grid-cols-2 xl:flex xl:flex-wrap xl:gap-x-4"
                  >
                    <div v-for="level in errorCorrectionLevels" class="radio" :key="level">
                      <input
                        :id="'errorCorrectionLevel-' + level"
                        type="radio"
                        name="error-correction-level"
                        v-model="errorCorrectionLevel"
                        :value="level"
                        :aria-describedby="
                          level === recommendedErrorCorrectionLevel ? 'recommended-text' : undefined
                        "
                      />
                      <div class="flex items-center gap-2">
                        <label :for="'errorCorrectionLevel-' + level">{{
                          t(ERROR_CORRECTION_LEVEL_LABELS[level])
                        }}</label>
                        <span
                          v-if="level === recommendedErrorCorrectionLevel"
                          class="inline-flex items-center rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-800 dark:bg-zinc-700 dark:text-zinc-200"
                        >
                          {{ t('Suggested') }}
                        </span>
                      </div>
                    </div>
                  </div>
                  <p
                    v-if="isErrorCorrectionBoostedForLogo"
                    class="ms-1 mt-2 text-xs font-normal text-zinc-500 dark:text-zinc-400"
                  >
                    {{
                      t(
                        'A logo needs more error correction to stay scannable — using High (25%) instead.'
                      )
                    }}
                  </p>
                </fieldset>
              </SettingsGroup>
              <SettingsGroup :title="t('Shape and background')" v-show="isShapeGroupVisible">
                <fieldset
                  id="qr-shape-settings"
                  class="field-reveal"
                  v-show="isFieldVisible('qrShape')"
                >
                  <legend>{{ t('QR code shape') }}</legend>
                  <div class="radio-row mt-1">
                    <div
                      class="flex flex-row items-center"
                      v-for="option in QR_SHAPES"
                      :key="option.value"
                    >
                      <div
                        class="radio"
                        :class="{ '!grid-cols-[1em_auto_auto]': option.value === 'custom' }"
                      >
                        <input
                          :id="'qr-shape-' + option.value"
                          type="radio"
                          :value="option.value"
                          name="qr-shape"
                          v-model="qrShape"
                          @click="retryCustomShape(option.value)"
                          @change="onShapeChange(option.value)"
                        />
                        <label :for="'qr-shape-' + option.value">{{ t(option.label) }}</label>
                        <InfoPopover
                          v-if="option.value === 'custom'"
                          id="custom-shape-info"
                          :label="t('About custom shapes')"
                        >
                          {{
                            t(
                              'Use an image of the shape, ideally a silhouette with a transparent background. For images without one, white areas are treated as transparent. The QR code goes in the largest square that fits.'
                            )
                          }}
                        </InfoPopover>
                      </div>
                    </div>
                  </div>
                  <div
                    v-if="qrShape === 'custom'"
                    id="custom-shape-field"
                    ref="customShapeField"
                    class="mt-3 w-full rounded-lg"
                    @animationend="customShapeField?.classList.remove('field-highlight')"
                  >
                    <div class="mb-2 flex flex-row flex-wrap items-center gap-2">
                      <label for="shape-image-url">
                        {{ t('Custom Shape Image URL') }}
                      </label>
                      <button
                        id="upload-shape-image"
                        type="button"
                        class="icon-button flex flex-row items-center"
                        @click="uploadShapeImage"
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          width="24"
                          height="24"
                          viewBox="0 0 24 24"
                        >
                          <g
                            fill="none"
                            stroke="currentColor"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="2"
                          >
                            <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                            <path
                              d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2zm-5-10v6"
                            />
                            <path d="M9.5 13.5L12 11l2.5 2.5" />
                          </g>
                        </svg>
                        <span>{{ t('Upload image') }}</span>
                      </button>
                      <button
                        id="try-shape-example"
                        type="button"
                        class="secondary-button"
                        @click="shapeImage = EXAMPLE_SHAPE_URL"
                      >
                        {{ t('Use example') }}
                      </button>
                    </div>
                    <textarea
                      name="shape-image-url"
                      class="text-input"
                      id="shape-image-url"
                      rows="1"
                      :placeholder="t('Custom Shape Image URL')"
                      v-model.trim="shapeImage"
                      aria-describedby="custom-shape-hint"
                    />
                  </div>
                  <!-- Shown, empty, whatever the shape: screen readers announce a
                     hint only when it changes in a region already on screen. -->
                  <p
                    id="custom-shape-hint"
                    aria-live="polite"
                    class="text-xs text-gray-500 dark:text-gray-400"
                    :class="{ 'mt-1': customShapeHint }"
                  >
                    {{ customShapeHint }}
                  </p>
                </fieldset>
                <div
                  class="field-reveal flex w-full flex-row flex-wrap items-center gap-x-6 gap-y-3"
                  v-show="isGroupVisible(['logoBackground', 'backgroundColor'])"
                >
                  <div
                    class="flex flex-row items-center gap-2"
                    v-show="isFieldVisible('logoBackground')"
                  >
                    <label for="with-background">
                      {{ t('With background') }}
                    </label>
                    <input id="with-background" type="checkbox" v-model="includeBackground" />
                  </div>
                  <div
                    v-show="isFieldVisible('backgroundColor')"
                    :inert="!includeBackground"
                    :class="[
                      !includeBackground && 'opacity-30',
                      'flex flex-row items-center gap-2'
                    ]"
                  >
                    <label for="background-color">{{ t('Background color') }}</label>
                    <input
                      id="background-color"
                      type="color"
                      class="color-input"
                      v-model="styleBackground"
                    />
                  </div>
                </div>
                <div
                  class="field-reveal grid w-full grid-cols-2 items-end gap-4 sm:grid-cols-3"
                  v-show="
                    (isFieldVisible('borderRadius') && isDrawnAsSquare) || isFieldVisible('margin')
                  "
                >
                  <div class="min-w-0" v-show="isFieldVisible('borderRadius') && isDrawnAsSquare">
                    <label for="border-radius">
                      {{ t('Border radius (px)') }}
                    </label>
                    <input
                      class="text-input"
                      id="border-radius"
                      type="number"
                      placeholder="24"
                      v-model="styleBorderRadius"
                    />
                  </div>
                  <div class="min-w-0" v-show="isFieldVisible('margin')">
                    <label for="margin">
                      {{ t('Margin (modules)') }}
                    </label>
                    <!-- The quiet-zone tip is about the space around the code itself;
                       with a shape, the margin goes around the whole shape. -->
                    <Popover :open="showMarginHint && isDrawnAsSquare">
                      <PopoverAnchor as-child>
                        <input
                          class="text-input"
                          id="margin"
                          type="number"
                          placeholder="0"
                          v-model="margin"
                          @focus="showMarginHint = true"
                          @blur="showMarginHint = false"
                        />
                      </PopoverAnchor>
                      <PopoverContent
                        class="w-64 p-3 text-sm"
                        side="bottom"
                        align="start"
                        @open-auto-focus="(e: Event) => e.preventDefault()"
                      >
                        {{
                          t(
                            'Suggested: 4 modules — the ISO/IEC 18004 quiet zone minimum for reliable scanning.'
                          )
                        }}
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
              </SettingsGroup>
              <SettingsGroup
                :title="t('Dots and corners')"
                v-show="
                  isGroupVisible([
                    'dotsColor',
                    'cornersSquareColor',
                    'cornersDotColor',
                    'dotsType',
                    'cornersSquareType',
                    'cornersDotType'
                  ])
                "
              >
                <div
                  id="color-settings"
                  class="field-reveal flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap sm:gap-x-6"
                  v-show="isGroupVisible(['dotsColor', 'cornersSquareColor', 'cornersDotColor'])"
                >
                  <div
                    class="flex flex-row items-center justify-between gap-2 sm:justify-start"
                    v-show="isFieldVisible('dotsColor')"
                  >
                    <label for="dots-color">{{ t('Dots color') }}</label>
                    <input
                      id="dots-color"
                      type="color"
                      class="color-input"
                      v-model="dotsOptionsColor"
                    />
                  </div>
                  <div
                    class="flex flex-row items-center justify-between gap-2 sm:justify-start"
                    v-show="isFieldVisible('cornersSquareColor')"
                  >
                    <label for="corners-square-color">{{ t('Corners Square color') }}</label>
                    <input
                      id="corners-square-color"
                      type="color"
                      class="color-input"
                      v-model="cornersSquareOptionsColor"
                    />
                  </div>
                  <div
                    class="flex flex-row items-center justify-between gap-2 sm:justify-start"
                    v-show="isFieldVisible('cornersDotColor')"
                  >
                    <label for="corners-dot-color">{{ t('Corners Dot color') }}</label>
                    <input
                      id="corners-dot-color"
                      type="color"
                      class="color-input"
                      v-model="cornersDotOptionsColor"
                    />
                  </div>
                </div>
                <div
                  id="dots-squares-settings"
                  class="field-reveal grid w-full grid-cols-2 gap-4 sm:grid-cols-3"
                  v-show="isGroupVisible(['dotsType', 'cornersSquareType', 'cornersDotType'])"
                >
                  <fieldset
                    class="col-span-2 grid grid-cols-2 sm:col-span-1 sm:block"
                    v-show="isFieldVisible('dotsType')"
                  >
                    <legend>{{ t('Dots type') }}</legend>
                    <div
                      class="radio"
                      v-for="type in [
                        'dots',
                        'rounded',
                        'classy',
                        'classy-rounded',
                        'square',
                        'extra-rounded'
                      ]"
                      :key="type"
                    >
                      <input
                        :id="'dotsOptionsType-' + type"
                        type="radio"
                        name="dots-type"
                        v-model="dotsOptionsType"
                        :value="type"
                      />
                      <label :for="'dotsOptionsType-' + type">{{ t(type) }}</label>
                    </div>
                  </fieldset>
                  <fieldset class="flex-1" v-show="isFieldVisible('cornersSquareType')">
                    <legend>{{ t('Corners Square type') }}</legend>
                    <div
                      class="radio"
                      v-for="type in ['dot', 'square', 'rounded', 'extra-rounded']"
                      :key="type"
                    >
                      <input
                        :id="'cornersSquareOptionsType-' + type"
                        type="radio"
                        name="corners-square-type"
                        v-model="cornersSquareOptionsType"
                        :value="type"
                      />
                      <label :for="'cornersSquareOptionsType-' + type">{{ t(type) }}</label>
                    </div>
                  </fieldset>
                  <fieldset class="flex-1" v-show="isFieldVisible('cornersDotType')">
                    <legend>{{ t('Corners Dot type') }}</legend>
                    <div class="radio" v-for="type in ['dot', 'square', 'rounded']" :key="type">
                      <input
                        :id="'cornersDotOptionsType-' + type"
                        type="radio"
                        name="corners-dot-type"
                        v-model="cornersDotOptionsType"
                        :value="type"
                      />
                      <label :for="'cornersDotOptionsType-' + type">{{ t(type) }}</label>
                    </div>
                  </fieldset>
                </div>
              </SettingsGroup>
              <SettingsGroup
                :title="t('Logo')"
                v-show="isGroupVisible(['logoImage', 'imageSize', 'imageMargin'])"
              >
                <div class="field-reveal w-full" v-show="isFieldVisible('logoImage')">
                  <div class="mb-2 flex flex-row items-center gap-2">
                    <label for="image-url">
                      {{ t('Logo image URL') }}
                    </label>
                    <button class="icon-button flex flex-row items-center" @click="uploadImage">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                      >
                        <g
                          fill="none"
                          stroke="currentColor"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                        >
                          <path d="M14 3v4a1 1 0 0 0 1 1h4" />
                          <path
                            d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2zm-5-10v6"
                          />
                          <path d="M9.5 13.5L12 11l2.5 2.5" />
                        </g>
                      </svg>
                      <span>{{ t('Upload image') }}</span>
                    </button>
                  </div>
                  <textarea
                    name="image-url"
                    class="text-input"
                    id="image-url"
                    rows="1"
                    :placeholder="t('Logo image URL')"
                    v-model="image"
                  />
                </div>
                <fieldset class="field-reveal" v-show="isFieldVisible('logoImage') && !!image">
                  <legend>{{ t('Logo display') }}</legend>
                  <div class="mt-1 flex flex-row flex-wrap items-center gap-x-4">
                    <div
                      class="flex flex-row items-center"
                      v-for="mode in LOGO_CLEAR_MODES"
                      :key="mode.id"
                    >
                      <div
                        class="radio"
                        :class="{ '!grid-cols-[1em_auto_auto]': mode.value === 'shape' }"
                      >
                        <input
                          :id="'logo-clear-mode-' + mode.id"
                          type="radio"
                          :value="mode.value"
                          name="logo-clear-mode"
                          v-model="logoClearMode"
                          @click="retryLogoShape(mode.value)"
                        />
                        <label :for="'logo-clear-mode-' + mode.id">{{ t(mode.label) }}</label>
                        <InfoPopover
                          v-if="mode.value === 'shape'"
                          id="logo-shape-info"
                          :label="logoShapeInfoLabel"
                        >
                          {{
                            t(
                              'Works best with a logo that has a transparent background (PNG or SVG). For images without one, white areas are treated as transparent.'
                            )
                          }}
                        </InfoPopover>
                      </div>
                    </div>
                  </div>
                  <p v-if="logoClearHint" class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                    {{ logoClearHint }}
                  </p>
                </fieldset>
                <div
                  class="field-reveal grid w-full grid-cols-2 items-start gap-4 sm:grid-cols-3"
                  v-show="isGroupVisible(['imageSize', 'imageMargin'])"
                >
                  <div class="min-w-0" v-show="isFieldVisible('imageSize')">
                    <label for="image-size">
                      {{ t('Image size (ratio)') }}
                    </label>
                    <input
                      class="text-input"
                      id="image-size"
                      type="number"
                      min="0"
                      :max="MAX_SAFE_IMAGE_SIZE"
                      step="0.05"
                      placeholder="0.4"
                      v-model.number="imageSize"
                      :aria-invalid="isImageSizeOutOfRange"
                      aria-describedby="image-size-error"
                    />
                    <p
                      v-if="isImageSizeOutOfRange"
                      id="image-size-error"
                      class="ms-1 mt-1 text-xs font-normal text-red-600 dark:text-red-400"
                    >
                      {{ t('Must be between 0 and {max}', { max: MAX_SAFE_IMAGE_SIZE }) }}
                    </p>
                  </div>
                  <div class="min-w-0" v-show="isFieldVisible('imageMargin')">
                    <label for="image-margin">
                      {{ t('Image margin (px)') }}
                    </label>
                    <input
                      class="text-input"
                      id="image-margin"
                      type="number"
                      placeholder="0"
                      v-model="imageMargin"
                    />
                  </div>
                </div>
              </SettingsGroup>
            </section>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </section>
  </div>

  <ColorContrastToast :message="colorContrastWarningMessage" />

  <DataTemplatesModal
    :show="isDataModalVisible"
    :initial-data="data"
    @close="closeDataModal"
    @update:data="updateDataFromModal"
  />

  <!-- Fallback modal for manual copy in Safari -->
  <CopyImageModal
    :open="showSafariCopyImageModal"
    :is-loading="copyModalIsLoading"
    :image-src="copyModalImageSrc"
    @close="closeCopyModal"
  />
  <TextExportModal
    :open="isTextExportModalOpen"
    :matrix="asciiMatrix"
    :has-frame="showFrame"
    :filename="exportFilename"
    :is-batch="exportMode === ExportMode.Batch"
    :batch-rows="asciiBatchRows"
    :ec-level="errorCorrectionLevel"
    @close="isTextExportModalOpen = false"
  />

  <QRSimpleFieldsCustomizer
    v-model="simpleFields"
    :open="isCustomizeFieldsOpen"
    :frame-enabled="showFrame"
    :is-large="isLarge"
    @update:open="isCustomizeFieldsOpen = $event"
    @update:frame-enabled="showFrame = $event"
  />
</template>

<style scoped>
/* When switching between Simple and Full mode we briefly add `.mode-animating`
   to the settings container; every setting block tagged `.field-reveal` that is
   currently visible then slides + fades into place, so newly-revealed settings
   animate in instead of popping. */
@keyframes field-slide-in {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.mode-animating .field-reveal {
  animation: field-slide-in 0.28s ease both;
}

/* The frame settings open and close in step with the preview (FrameTransition). */
.expand {
  display: grid;
  grid-template-rows: 1fr;
}

.expand-enter-active,
.expand-leave-active {
  transition:
    grid-template-rows 0.3s ease,
    opacity 0.3s ease;
}

.expand-enter-active > *,
.expand-leave-active > * {
  overflow: hidden;
}

.expand-enter-from,
.expand-leave-to {
  grid-template-rows: 0fr;
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .mode-animating .field-reveal {
    animation: none;
  }

  .expand-enter-active,
  .expand-leave-active {
    transition: none;
  }
}
</style>
