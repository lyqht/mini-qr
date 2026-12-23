import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  builtInFramePresets,
  captionFramePresets,
  FONT_OPTIONS,
  isValidFrameStyle,
  isValidFrameConfig
} from './framePresets'
import { contrastRatio } from './contrast'

const validStyle = {
  textColor: '#000000',
  backgroundColor: '#ffffff',
  borderColor: '#000000',
  borderWidth: '1px',
  borderRadius: '8px',
  padding: '16px'
}

describe('default frame preset', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it.each([
    ['', 'Plain'],
    ['Menu Frame', 'Menu Frame'],
    // Names used up to v0.35.0
    ['Default Frame', 'Plain'],
    ['Dark Frame', 'Plain dark'],
    ['Borderless Frame', 'Plain']
  ])('VITE_FRAME_PRESET=%j selects %s', async (value, name) => {
    vi.stubEnv('VITE_FRAME_PRESET', value)
    vi.resetModules()
    const { defaultFramePreset } = await import('./framePresets')
    expect(defaultFramePreset.name).toBe(name)
  })
})

describe('built-in frame presets', () => {
  it('have unique names, which the preset list tells them apart by', () => {
    expect(new Set(builtInFramePresets.map(({ name }) => name)).size).toBe(
      builtInFramePresets.length
    )
  })

  it.each(captionFramePresets.map((preset) => [preset.name, preset] as const))(
    '%s is a valid frame with a clear caption',
    (_name, preset) => {
      expect(isValidFrameConfig(preset)).toBe(true)
      const { textColor, backgroundColor } = preset.style
      expect(contrastRatio(textColor, backgroundColor)).toBeGreaterThanOrEqual(4.5)
    }
  )

  it('use fonts that the font picker offers, each a different one', () => {
    const fonts = captionFramePresets.map(({ style }) => style.fontFamily)
    expect(FONT_OPTIONS.map(({ value }) => value)).toEqual(expect.arrayContaining(fonts))
    expect(new Set(fonts).size).toBe(fonts.length)
  })
})

describe('isValidFrameStyle', () => {
  it('returns true for a valid FrameStyle object', () => {
    expect(isValidFrameStyle(validStyle)).toBe(true)
  })

  it('returns false for null or non-object', () => {
    expect(isValidFrameStyle(null)).toBe(false)
    expect(isValidFrameStyle('string')).toBe(false)
    expect(isValidFrameStyle(42)).toBe(false)
  })

  it('returns false when a field is missing', () => {
    const { padding: _omitted, ...withoutPadding } = validStyle
    expect(isValidFrameStyle(withoutPadding)).toBe(false)
  })

  it('returns false when a color field is not a valid CSS color', () => {
    expect(isValidFrameStyle({ ...validStyle, textColor: 'not-a-color-##' })).toBe(false)
  })

  it('returns false when a length field is not a valid CSS length', () => {
    expect(isValidFrameStyle({ ...validStyle, borderWidth: '1' })).toBe(false)
    expect(isValidFrameStyle({ ...validStyle, padding: 'abc' })).toBe(false)
  })

  it('returns true when fontFamily is a string', () => {
    expect(isValidFrameStyle({ ...validStyle, fontFamily: "'Roboto', sans-serif" })).toBe(true)
    expect(isValidFrameStyle({ ...validStyle, fontFamily: '' })).toBe(true)
  })

  it('returns true when fontFamily is absent', () => {
    expect(isValidFrameStyle(validStyle)).toBe(true)
  })

  it('returns false when fontFamily is not a string', () => {
    expect(isValidFrameStyle({ ...validStyle, fontFamily: 42 })).toBe(false)
  })

  it('returns true when backgroundImage is absent', () => {
    expect(isValidFrameStyle(validStyle)).toBe(true)
  })

  it('returns true when backgroundImage is a data:image URI', () => {
    expect(
      isValidFrameStyle({
        ...validStyle,
        backgroundImage: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='
      })
    ).toBe(true)
  })

  it('returns true when backgroundImage is an http(s) URL', () => {
    expect(
      isValidFrameStyle({ ...validStyle, backgroundImage: 'https://example.com/bg.png' })
    ).toBe(true)
  })

  it('returns false when backgroundImage is not a string', () => {
    expect(isValidFrameStyle({ ...validStyle, backgroundImage: 42 })).toBe(false)
  })

  it('returns false when backgroundImage is not an image data URI or http(s) URL', () => {
    expect(isValidFrameStyle({ ...validStyle, backgroundImage: 'javascript:alert(1)' })).toBe(false)
    expect(isValidFrameStyle({ ...validStyle, backgroundImage: 'data:text/html,<b>x</b>' })).toBe(
      false
    )
  })
})

describe('isValidFrameConfig', () => {
  const validConfig = { text: 'Scan me', position: 'bottom', style: validStyle }

  it('returns true for a valid frame config', () => {
    expect(isValidFrameConfig(validConfig)).toBe(true)
  })

  it('returns true for all valid positions', () => {
    for (const pos of ['top', 'bottom', 'left', 'right']) {
      expect(isValidFrameConfig({ ...validConfig, position: pos })).toBe(true)
    }
  })

  it('returns false for an invalid position', () => {
    expect(isValidFrameConfig({ ...validConfig, position: 'diagonal' })).toBe(false)
    expect(isValidFrameConfig({ ...validConfig, position: '' })).toBe(false)
  })

  it('returns false when text is not a string', () => {
    expect(isValidFrameConfig({ ...validConfig, text: 42 })).toBe(false)
  })

  it('returns false when style is invalid', () => {
    expect(isValidFrameConfig({ ...validConfig, style: { textColor: '#000' } })).toBe(false)
  })

  it('returns false for null or non-object', () => {
    expect(isValidFrameConfig(null)).toBe(false)
    expect(isValidFrameConfig(undefined)).toBe(false)
  })
})
