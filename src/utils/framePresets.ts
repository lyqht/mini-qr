import { getEnv } from './runtimeConfig'

export interface FrameStyle {
  textColor: string
  backgroundColor: string
  borderColor: string
  borderWidth: string
  borderRadius: string
  padding: string
  fontSize?: string
  fontFamily?: string
  /** Frame background image (data:image URI from upload, or http(s) URL). Drawn over backgroundColor. */
  backgroundImage?: string
}

export type FontCategory = 'sans' | 'serif' | 'monospace' | 'display'

export interface FontOption {
  label: string
  value: string
  googleFontName?: string
  // Omitted on the "Default" entry; everything else is categorised so the UI
  // can render an <optgroup> per category.
  category?: FontCategory
}

/**
 * Curated font list: web-safe fonts (no loading) + top Google Fonts.
 *
 * Sources:
 *  - Google Fonts popularity rankings (sans/serif/display picks).
 *  - Programming-font catalogues + Wikipedia "Slashed zero" article
 *    (monospace picks — all have a slashed 0 to disambiguate from O,
 *    requested in lyqht/mini-qr#203 for WiFi-password QR codes).
 */
export const FONT_OPTIONS: FontOption[] = [
  { label: 'Default', value: '' },
  // Sans-serif
  { label: 'Arial', value: 'Arial, sans-serif', category: 'sans' },
  { label: 'Verdana', value: 'Verdana, sans-serif', category: 'sans' },
  { label: 'Roboto', value: "'Roboto', sans-serif", googleFontName: 'Roboto', category: 'sans' },
  { label: 'Inter', value: "'Inter', sans-serif", googleFontName: 'Inter', category: 'sans' },
  {
    label: 'Open Sans',
    value: "'Open Sans', sans-serif",
    googleFontName: 'Open+Sans',
    category: 'sans'
  },
  { label: 'Lato', value: "'Lato', sans-serif", googleFontName: 'Lato', category: 'sans' },
  {
    label: 'Montserrat',
    value: "'Montserrat', sans-serif",
    googleFontName: 'Montserrat',
    category: 'sans'
  },
  {
    label: 'Poppins',
    value: "'Poppins', sans-serif",
    googleFontName: 'Poppins',
    category: 'sans'
  },
  { label: 'Oswald', value: "'Oswald', sans-serif", googleFontName: 'Oswald', category: 'sans' },
  {
    label: 'Raleway',
    value: "'Raleway', sans-serif",
    googleFontName: 'Raleway',
    category: 'sans'
  },
  { label: 'Nunito', value: "'Nunito', sans-serif", googleFontName: 'Nunito', category: 'sans' },
  // Serif
  { label: 'Georgia', value: 'Georgia, serif', category: 'serif' },
  { label: 'Times New Roman', value: "'Times New Roman', serif", category: 'serif' },
  {
    label: 'Playfair Display',
    value: "'Playfair Display', serif",
    googleFontName: 'Playfair+Display',
    category: 'serif'
  },
  {
    label: 'Merriweather',
    value: "'Merriweather', serif",
    googleFontName: 'Merriweather',
    category: 'serif'
  },
  // Monospace — all Google entries below have a slashed 0
  { label: 'Courier New', value: "'Courier New', monospace", category: 'monospace' },
  {
    label: 'JetBrains Mono',
    value: "'JetBrains Mono', monospace",
    googleFontName: 'JetBrains+Mono',
    category: 'monospace'
  },
  {
    label: 'Fira Code',
    value: "'Fira Code', monospace",
    googleFontName: 'Fira+Code',
    category: 'monospace'
  },
  {
    label: 'Source Code Pro',
    value: "'Source Code Pro', monospace",
    googleFontName: 'Source+Code+Pro',
    category: 'monospace'
  },
  {
    label: 'IBM Plex Mono',
    value: "'IBM Plex Mono', monospace",
    googleFontName: 'IBM+Plex+Mono',
    category: 'monospace'
  },
  {
    label: 'Inconsolata',
    value: "'Inconsolata', monospace",
    googleFontName: 'Inconsolata',
    category: 'monospace'
  },
  // Display & cursive
  {
    label: 'Pacifico',
    value: "'Pacifico', cursive",
    googleFontName: 'Pacifico',
    category: 'display'
  },
  {
    label: 'Bebas Neue',
    value: "'Bebas Neue', sans-serif",
    googleFontName: 'Bebas+Neue',
    category: 'display'
  }
]

export function loadGoogleFont(fontName: string): Promise<void> {
  const id = `gfont-${fontName}`
  if (!document.getElementById(id)) {
    const link = document.createElement('link')
    link.id = id
    link.rel = 'stylesheet'
    link.crossOrigin = 'anonymous'
    link.href = `https://fonts.googleapis.com/css2?family=${fontName}:wght@400;600&display=swap`
    document.head.appendChild(link)
  }
  // Wait for the font to be available for rendering
  const displayName = fontName.replace(/\+/g, ' ')
  return document.fonts.load(`400 1em "${displayName}"`).then(() => {})
}

export interface FramePreset {
  name: string
  style: FrameStyle
  text?: string
  position?: 'top' | 'bottom' | 'left' | 'right'
}

export const plainFramePreset: FramePreset = {
  name: 'Plain',
  style: {
    textColor: '#000000',
    backgroundColor: '#ffffff',
    borderColor: '#000000',
    borderWidth: '1px',
    borderRadius: '8px',
    padding: '16px'
  }
}

export const darkFramePreset: FramePreset = {
  name: 'Plain dark',
  style: {
    textColor: '#ffffff',
    backgroundColor: '#000000',
    borderColor: '#ffffff',
    borderWidth: '1px',
    borderRadius: '8px',
    padding: '16px'
  }
}

// Each has its own caption (a translation key), font and caption position. They
// follow signs and labels in common use, without any brand's logo.
export const captionFramePresets: FramePreset[] = [
  {
    name: 'Menu Frame',
    text: 'View our menu',
    position: 'top',
    style: {
      textColor: '#fef3c7',
      backgroundColor: '#1c1917',
      borderColor: '#b08d57',
      borderWidth: '3px',
      borderRadius: '4px',
      padding: '20px',
      fontSize: '24px',
      fontFamily: "'Playfair Display', serif"
    }
  },
  {
    name: 'Payment Frame',
    text: 'Scan to pay',
    position: 'right',
    style: {
      textColor: '#ffffff',
      backgroundColor: '#166534',
      borderColor: '#166534',
      borderWidth: '0px',
      borderRadius: '16px',
      padding: '16px',
      fontSize: '32px',
      fontFamily: "'Montserrat', sans-serif"
    }
  },
  {
    // Goes with the 'PayNow' QR code preset.
    name: 'PayNow Frame',
    text: 'Scan to pay with PayNow',
    position: 'top',
    style: {
      textColor: '#ffffff',
      backgroundColor: '#7c1a78',
      borderColor: '#7c1a78',
      borderWidth: '0px',
      borderRadius: '16px',
      padding: '20px',
      fontSize: '28px',
      fontFamily: "'Oswald', sans-serif"
    }
  },
  {
    name: 'Ticket Frame',
    text: 'Save the date',
    position: 'right',
    style: {
      textColor: '#1c1917',
      backgroundColor: '#fde047',
      borderColor: '#1c1917',
      borderWidth: '4px',
      borderRadius: '12px',
      padding: '16px',
      fontSize: '48px',
      fontFamily: "'Bebas Neue', sans-serif"
    }
  },
  {
    name: 'WiFi Frame',
    text: 'Scan for free WiFi',
    position: 'left',
    style: {
      textColor: '#1e3a8a',
      backgroundColor: '#ffffff',
      borderColor: '#1e3a8a',
      borderWidth: '2px',
      borderRadius: '8px',
      padding: '16px',
      fontSize: '28px',
      fontFamily: "'JetBrains Mono', monospace"
    }
  },
  {
    name: 'Review Frame',
    text: 'Leave us a review',
    position: 'bottom',
    style: {
      textColor: '#ffffff',
      backgroundColor: '#1d4ed8',
      borderColor: '#1d4ed8',
      borderWidth: '0px',
      borderRadius: '24px',
      padding: '20px',
      fontSize: '20px',
      fontFamily: "'Poppins', sans-serif"
    }
  },
  {
    name: 'Wedding Frame',
    text: 'Capture the love',
    position: 'top',
    style: {
      textColor: '#3f3f46',
      backgroundColor: '#fffaf5',
      borderColor: '#d6b48a',
      borderWidth: '1px',
      borderRadius: '0px',
      padding: '24px',
      fontSize: '24px',
      fontFamily: "'Pacifico', cursive"
    }
  }
]

export const builtInFramePresets: FramePreset[] = [
  plainFramePreset,
  darkFramePreset,
  ...captionFramePresets
]

function parseFramePresetsFromEnv(envVal?: string): FramePreset[] | undefined {
  if (!envVal) return undefined
  try {
    return JSON.parse(envVal) as FramePreset[]
  } catch (err) {
    console.error('Failed to parse VITE_FRAME_PRESETS', err)
    return undefined
  }
}

const envFramePresets = parseFramePresetsFromEnv(getEnv('VITE_FRAME_PRESETS'))
export const allFramePresets: FramePreset[] = envFramePresets ?? builtInFramePresets

// So that VITE_FRAME_PRESET keeps working with the names used up to v0.35.0.
const RENAMED_FRAME_PRESETS: Record<string, string> = {
  'Default Frame': 'Plain',
  'Dark Frame': 'Plain dark'
}

export function findDefaultFramePreset(name = ''): FramePreset {
  const find = (key: string) => allFramePresets.find((p) => p.name === key)
  return find(name) ?? find(RENAMED_FRAME_PRESETS[name]) ?? allFramePresets[0]
}

export const defaultFramePreset = findDefaultFramePreset(getEnv('VITE_FRAME_PRESET'))

export const VALID_FRAME_POSITIONS = ['top', 'bottom', 'left', 'right'] as const

import { isValidCSSColor, isValidCSSLength } from './css'

/**
 * Frame background images come from a file upload (data:image URI) or a
 * preset/config URL. Restricting to these schemes keeps e.g. `javascript:`
 * out of stored configs and exported SVG `<image href>` attributes.
 */
export function isValidFrameBackgroundImage(value: string): boolean {
  return /^data:image\//.test(value) || /^https?:\/\//i.test(value)
}

export function isValidFrameStyle(value: unknown): value is FrameStyle {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  return (
    typeof s.textColor === 'string' &&
    isValidCSSColor(s.textColor) &&
    typeof s.backgroundColor === 'string' &&
    isValidCSSColor(s.backgroundColor) &&
    typeof s.borderColor === 'string' &&
    isValidCSSColor(s.borderColor) &&
    typeof s.borderWidth === 'string' &&
    isValidCSSLength(s.borderWidth) &&
    typeof s.borderRadius === 'string' &&
    isValidCSSLength(s.borderRadius) &&
    typeof s.padding === 'string' &&
    isValidCSSLength(s.padding) &&
    (s.fontSize === undefined ||
      (typeof s.fontSize === 'string' && isValidCSSLength(s.fontSize))) &&
    (s.fontFamily === undefined || typeof s.fontFamily === 'string') &&
    (s.backgroundImage === undefined ||
      (typeof s.backgroundImage === 'string' && isValidFrameBackgroundImage(s.backgroundImage)))
  )
}

export function isValidFrameConfig(value: unknown): value is FramePreset {
  if (!value || typeof value !== 'object') return false
  const f = value as Record<string, unknown>
  return (
    typeof f.text === 'string' &&
    VALID_FRAME_POSITIONS.includes(f.position as (typeof VALID_FRAME_POSITIONS)[number]) &&
    isValidFrameStyle(f.style)
  )
}
