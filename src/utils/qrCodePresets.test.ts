import { describe, it, expect, vi } from 'vitest'
import { contrastRatio } from './contrast'
import {
  applyDefaultLogo,
  allQrCodePresets,
  builtInPresetCategories,
  builtInPresets,
  defaultPreset,
  findPresetByName,
  getRandomPreset,
  isValidQRCodeConfig,
  parsePresetsFromEnv,
  readHideBackgroundDots,
  readQrShape,
  shapePresets
} from './qrCodePresets'

const validStyle = {
  textColor: '#000000',
  backgroundColor: '#ffffff',
  borderColor: '#000000',
  borderWidth: '1px',
  borderRadius: '8px',
  padding: '16px'
}

const validConfig = {
  props: { data: 'https://example.com', width: 200, height: 200 },
  style: { borderRadius: '8px', background: '#ffffff' },
  frame: null
}

describe('builtInPresets', () => {
  // A smaller code warns that some shapes may not scan at its export size.
  it.each(builtInPresets.map((preset) => [preset.name, preset] as const))(
    '%s starts at 300px or more, and square',
    (_name, preset) => {
      expect(preset.width).toBeGreaterThanOrEqual(300)
      expect(preset.height).toBe(preset.width)
    }
  )

  it('starts with Plain as the default, then payments and shapes, then lyqht and the rest by name', () => {
    expect(defaultPreset.name).toBe('Plain')
    // A small margin, so it also scans on a dark page.
    expect(defaultPreset.margin).toBe(2)
    expect(builtInPresetCategories.map(({ label }) => label)).toEqual([
      'Default',
      'Payments',
      'Shapes',
      'Community'
    ])
    const community = builtInPresetCategories[3].presets.map(({ name }) => name)
    expect(community.slice(0, 2)).toEqual(['lyqht', 'GeeksHacking'])
    const byName = [...community.slice(1)].sort((a, b) => a.localeCompare(b))
    expect(community.slice(1)).toEqual(byName)
  })

  it('has unique names, which the preset list tells them apart by', () => {
    expect(new Set(builtInPresets.map(({ name }) => name)).size).toBe(builtInPresets.length)
  })

  it('has one preset for each shape other than square, and custom ones that differ', () => {
    const shapes = shapePresets.map((p) => readQrShape(p.shape, p.shapeOptions?.image))
    expect(shapes.filter((shape) => shape !== 'custom')).toEqual(['circle', 'heart', 'triangle'])
    const outlines = shapePresets.flatMap((p) => p.shapeOptions?.image ?? [])
    expect(outlines.length).toBeGreaterThan(0)
    expect(new Set(outlines).size).toBe(outlines.length)
  })

  it('has no frames, which have presets of their own', () => {
    expect(builtInPresets.filter(({ frame }) => frame)).toEqual([])
  })

  it.each(shapePresets.map((preset) => [preset.name, preset] as const))(
    '%s is a valid config whose colours are clear against the background',
    (_name, preset) => {
      const { style, ...props } = preset
      expect(isValidQRCodeConfig({ props, style })).toBe(true)
      // A light or dark page would show through a transparent one.
      const paper = style.background
      expect(paper).not.toBe('transparent')
      for (const { color } of [
        preset.dotsOptions,
        preset.cornersSquareOptions,
        preset.cornersDotOptions
      ]) {
        expect(contrastRatio(color, paper)).toBeGreaterThanOrEqual(4)
      }
    }
  )
})

describe('findPresetByName', () => {
  it.each([
    ['Plain', 'Plain'],
    ['plain', 'Plain'],
    ['LYQHT', 'lyqht'],
    // Its name while it was the default, which a deployment may still have set.
    ['Default (lyqht)', 'lyqht']
  ])('finds %s', (name, found) => {
    expect(findPresetByName(builtInPresets, name)?.name).toBe(found)
  })

  it.each([undefined, '', 'nope'])('finds nothing for %s', (name) => {
    expect(findPresetByName(builtInPresets, name)).toBeUndefined()
  })
})

describe('isValidQRCodeConfig', () => {
  it('returns true for a valid config without a frame', () => {
    expect(isValidQRCodeConfig(validConfig)).toBe(true)
  })

  it('returns true for a valid config with a frame', () => {
    const withFrame = {
      ...validConfig,
      frame: { text: 'Scan me', position: 'bottom', style: validStyle }
    }
    expect(isValidQRCodeConfig(withFrame)).toBe(true)
  })

  it('returns true when frame is explicitly null', () => {
    expect(isValidQRCodeConfig({ ...validConfig, frame: null })).toBe(true)
  })

  it('returns false for null or non-object', () => {
    expect(isValidQRCodeConfig(null)).toBe(false)
    expect(isValidQRCodeConfig('string')).toBe(false)
    expect(isValidQRCodeConfig(42)).toBe(false)
  })

  it('returns false when props is missing', () => {
    const { props: _omitted, ...withoutProps } = validConfig
    expect(isValidQRCodeConfig(withoutProps)).toBe(false)
  })

  it('returns false when props is not an object', () => {
    expect(isValidQRCodeConfig({ ...validConfig, props: 'bad' })).toBe(false)
  })

  it('returns false when style is missing', () => {
    const { style: _omitted, ...withoutStyle } = validConfig
    expect(isValidQRCodeConfig(withoutStyle)).toBe(false)
  })

  it('returns false when style.borderRadius is not a string', () => {
    expect(isValidQRCodeConfig({ ...validConfig, style: { borderRadius: 8 } })).toBe(false)
  })

  it('returns false when frame has an invalid position', () => {
    const withBadFrame = {
      ...validConfig,
      frame: { text: 'hi', position: 'diagonal', style: validStyle }
    }
    expect(isValidQRCodeConfig(withBadFrame)).toBe(false)
  })

  it('returns false when frame style is incomplete', () => {
    const withBadFrame = {
      ...validConfig,
      frame: { text: 'hi', position: 'bottom', style: { textColor: '#000' } }
    }
    expect(isValidQRCodeConfig(withBadFrame)).toBe(false)
  })

  describe('props.image (logo) validation', () => {
    function withImage(image: unknown) {
      return { ...validConfig, props: { ...validConfig.props, image } }
    }

    it('returns true when image is absent', () => {
      expect(isValidQRCodeConfig(validConfig)).toBe(true)
    })

    it('returns true when image is an empty string', () => {
      expect(isValidQRCodeConfig(withImage(''))).toBe(true)
    })

    it('returns true when image is an http(s) URL', () => {
      expect(isValidQRCodeConfig(withImage('https://api.iconify.design/logos/vue.svg'))).toBe(true)
      expect(isValidQRCodeConfig(withImage('http://example.com/logo.png'))).toBe(true)
    })

    it('returns true when image is a data:image URI (uploaded logo)', () => {
      expect(isValidQRCodeConfig(withImage('data:image/png;base64,iVBORw0KGgo='))).toBe(true)
    })

    it('returns true when image is a same-origin asset path (preset placeholder)', () => {
      // Vite asset imports resolve to paths like this at runtime.
      expect(isValidQRCodeConfig(withImage('/assets/placeholder_image-DZ2mUx9p.png'))).toBe(true)
      expect(isValidQRCodeConfig(withImage('./assets/placeholder_image.png'))).toBe(true)
    })

    it('returns false when image has a non-http(s), non-image scheme', () => {
      expect(isValidQRCodeConfig(withImage('javascript:alert(1)'))).toBe(false)
      expect(isValidQRCodeConfig(withImage('data:text/html,<script>alert(1)</script>'))).toBe(false)
      expect(isValidQRCodeConfig(withImage('file:///etc/passwd'))).toBe(false)
      expect(isValidQRCodeConfig(withImage('vbscript:msgbox(1)'))).toBe(false)
    })

    it('returns false when image is not a string', () => {
      expect(isValidQRCodeConfig(withImage(42))).toBe(false)
      expect(isValidQRCodeConfig(withImage({ href: 'https://example.com/x.png' }))).toBe(false)
    })
  })

  describe('props.shapeOptions (custom shape) validation', () => {
    function withShapeOptions(shapeOptions: unknown) {
      return { ...validConfig, props: { ...validConfig.props, shape: 'custom', shapeOptions } }
    }

    it('returns true when the image is safe to load, or absent', () => {
      expect(isValidQRCodeConfig(withShapeOptions({ image: 'data:image/png;base64,AAAA' }))).toBe(
        true
      )
      expect(isValidQRCodeConfig(withShapeOptions({ image: 'https://example.com/s.svg' }))).toBe(
        true
      )
      expect(isValidQRCodeConfig(withShapeOptions({}))).toBe(true)
    })

    it('returns false when the image is not safe to load, or shapeOptions is not an object', () => {
      expect(isValidQRCodeConfig(withShapeOptions({ image: 'javascript:alert(1)' }))).toBe(false)
      expect(isValidQRCodeConfig(withShapeOptions({ image: 42 }))).toBe(false)
      expect(isValidQRCodeConfig(withShapeOptions('shape'))).toBe(false)
    })
  })
})

describe('readHideBackgroundDots', () => {
  it('keeps each mode the editor offers', () => {
    expect(readHideBackgroundDots(true)).toBe(true)
    expect(readHideBackgroundDots('shape')).toBe('shape')
  })

  it('reads anything else, or nothing, as the default: clear the bounding box', () => {
    // 'wrap' was a mode in development builds of this option.
    // false, no clearing, has no option in the editor.
    for (const value of [false, 'foo', 1, 0, null, undefined, '', 'false', 'wrap', {}]) {
      expect(readHideBackgroundDots(value), JSON.stringify(value)).toBe(true)
    }
  })
})

describe('readQrShape', () => {
  it('keeps each shape the editor offers', () => {
    for (const shape of ['square', 'circle', 'heart', 'triangle']) {
      expect(readQrShape(shape)).toBe(shape)
    }
    expect(readQrShape('custom', 'data:image/png;base64,AAAA')).toBe('custom')
  })

  it('reads anything else, or a custom shape without an image, as a square', () => {
    for (const value of [undefined, null, '', 'star', 1, {}, 'Circle']) {
      expect(readQrShape(value), JSON.stringify(value)).toBe('square')
    }
    for (const image of [undefined, '', 42]) {
      expect(readQrShape('custom', image), JSON.stringify(image)).toBe('square')
    }
  })
})

describe('applyDefaultLogo', () => {
  const preset = allQrCodePresets[0]

  it('returns the preset unchanged when no logo is configured', () => {
    expect(applyDefaultLogo(preset)).toBe(preset)
    expect(applyDefaultLogo(preset, '')).toBe(preset)
    expect(applyDefaultLogo(preset, '   ')).toBe(preset)
  })

  it('sets the image for http(s), data:image and same-origin paths', () => {
    for (const logo of [
      'https://example.com/logo.svg',
      'data:image/png;base64,AAAA',
      '/logo.svg'
    ]) {
      expect(applyDefaultLogo(preset, logo).image).toBe(logo)
    }
  })

  it('does not mutate the original preset', () => {
    const before = preset.image
    applyDefaultLogo(preset, 'https://example.com/logo.svg')
    expect(preset.image).toBe(before)
  })

  it('ignores unsafe values', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(applyDefaultLogo(preset, 'javascript:alert(1)')).toBe(preset)
    expect(applyDefaultLogo(preset, 'data:text/html,<script>')).toBe(preset)
    spy.mockRestore()
  })
})

describe('parsePresetsFromEnv', () => {
  it('fills in options a custom preset leaves out', () => {
    const [preset] = parsePresetsFromEnv(
      '[{"name":"Dots only","dotsOptions":{"color":"#ff0000","type":"rounded"}}]'
    )!
    expect(preset.name).toBe('Dots only')
    expect(preset.dotsOptions).toEqual({ color: '#ff0000', type: 'rounded' })
    expect(preset.imageOptions.margin).toBe(0)
    expect(preset.margin).toBe(0)
    expect(preset.cornersSquareOptions.color).toBeDefined()
    expect(preset.cornersDotOptions.type).toBeDefined()
    expect(preset.style.borderRadius).toBe('0px')
  })

  it('keeps defaults for nested keys a preset only partly sets', () => {
    const [preset] = parsePresetsFromEnv('[{"name":"A","cornersDotOptions":{"color":"#123456"}}]')!
    expect(preset.cornersDotOptions).toEqual({ color: '#123456', type: 'square' })
  })

  it('uses backgroundOptions.color as the background when style is not given', () => {
    const [preset] = parsePresetsFromEnv('[{"name":"A","backgroundOptions":{"color":"#00ff00"}}]')!
    expect(preset.style.background).toBe('#00ff00')
  })

  it('drops entries without a name and falls back to built-ins when none remain', () => {
    expect(parsePresetsFromEnv('[{"dotsOptions":{"color":"#ff0000"}}]')).toBeUndefined()
    expect(parsePresetsFromEnv('[]')).toBeUndefined()
    expect(parsePresetsFromEnv('{"name":"not an array"}')).toBeUndefined()
  })
})

describe('getRandomPreset', () => {
  it('can pick every preset but the current one', () => {
    const picked = builtInPresets.map(
      (_, i) => getRandomPreset(builtInPresets, 'Plain', () => i / builtInPresets.length)!.name
    )
    expect(new Set(picked)).toEqual(
      new Set(builtInPresets.map(({ name }) => name).filter((name) => name !== 'Plain'))
    )
  })

  it('picks from all presets when a loaded config is selected', () => {
    expect(getRandomPreset(builtInPresets, 'Last saved locally', () => 0)).toBe(builtInPresets[0])
  })

  it('picks nothing when the current preset is the only one', () => {
    expect(getRandomPreset([builtInPresets[0]], builtInPresets[0].name)).toBeUndefined()
  })
})
