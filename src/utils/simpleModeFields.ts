/**
 * Registry of individually selectable QR-code configuration fields used by
 * Simple Mode. The data input is intentionally NOT part of this registry — it
 * is always visible. Everything here is hidden in Simple Mode until the user
 * pins it via the "Customize fields" panel.
 */

export type QRViewMode = 'simple' | 'full'

interface SimpleField {
  key: string
  labelKey: string
}

export interface SimpleFieldGroup {
  /** Group heading translation key. */
  labelKey: string
  /**
   * When set, the group is gated behind an enable toggle (the frame's
   * "Add frame"). Its field checkboxes only appear in the customize panel once
   * the toggle is on, mirroring the real frame settings UI.
   */
  enableToggleLabelKey?: string
  /** Fields that are not in one of the bordered sections. */
  fields: SimpleField[]
  sections: { labelKey: string; fields: SimpleField[] }[]
}

/**
 * Grouped registry driving the "Customize fields" checklist. The two groups
 * mirror the two configuration accordion sections — "QR code settings" and
 * "Frame settings" — and their sections the bordered groups in each, so the
 * panel matches the layout users already know. The order here is the order
 * shown in the panel.
 */
export const SIMPLE_MODE_FIELD_GROUPS: SimpleFieldGroup[] = [
  {
    labelKey: 'QR code settings',
    fields: [
      { key: 'preset', labelKey: 'Preset' },
      { key: 'width', labelKey: 'Width (px)' }
    ],
    sections: [
      {
        labelKey: 'Content',
        fields: [{ key: 'errorCorrectionLevel', labelKey: 'Error correction level' }]
      },
      {
        labelKey: 'Shape and background',
        fields: [
          { key: 'qrShape', labelKey: 'QR code shape' },
          { key: 'logoBackground', labelKey: 'With background' },
          { key: 'backgroundColor', labelKey: 'Background color' },
          { key: 'borderRadius', labelKey: 'Border radius (px)' },
          { key: 'margin', labelKey: 'Margin (modules)' }
        ]
      },
      {
        labelKey: 'Dots and corners',
        // Each color is next to its type when there are two columns.
        fields: [
          { key: 'dotsColor', labelKey: 'Dots color' },
          { key: 'dotsType', labelKey: 'Dots type' },
          { key: 'cornersSquareColor', labelKey: 'Corners Square color' },
          { key: 'cornersSquareType', labelKey: 'Corners Square type' },
          { key: 'cornersDotColor', labelKey: 'Corners Dot color' },
          { key: 'cornersDotType', labelKey: 'Corners Dot type' }
        ]
      },
      {
        labelKey: 'Logo',
        fields: [
          { key: 'logoImage', labelKey: 'Logo image URL' },
          { key: 'imageSize', labelKey: 'Image size (ratio)' },
          { key: 'imageMargin', labelKey: 'Image margin (px)' }
        ]
      }
    ]
  },
  {
    labelKey: 'Frame settings',
    enableToggleLabelKey: 'Add frame',
    fields: [{ key: 'framePreset', labelKey: 'Frame preset' }],
    sections: [
      {
        labelKey: 'Caption',
        fields: [
          { key: 'frameText', labelKey: 'Text' },
          { key: 'framePosition', labelKey: 'Position' },
          { key: 'frameWidth', labelKey: 'Caption width' },
          { key: 'frameTextColor', labelKey: 'Text color' },
          { key: 'frameFontSize', labelKey: 'Font size' },
          { key: 'frameFontFamily', labelKey: 'Font family' }
        ]
      },
      {
        labelKey: 'Frame style',
        fields: [
          { key: 'frameBackground', labelKey: 'Background' },
          { key: 'frameBorderColor', labelKey: 'Border color' },
          { key: 'frameBorderWidth', labelKey: 'Border width' },
          { key: 'frameBorderRadius', labelKey: 'Border radius' },
          { key: 'framePadding', labelKey: 'Padding' }
        ]
      }
    ]
  }
]

/** Every field of a group, in and outside its sections. */
export function fieldsInGroup(group: SimpleFieldGroup): SimpleField[] {
  return [...group.fields, ...group.sections.flatMap((section) => section.fields)]
}

/** Field keys belonging to the frame settings group. */
export const FRAME_FIELD_KEYS = [
  'framePreset',
  'frameText',
  'framePosition',
  'frameWidth',
  'frameTextColor',
  'frameBackground',
  'frameBorderColor',
  'frameBorderWidth',
  'frameBorderRadius',
  'framePadding',
  'frameFontSize',
  'frameFontFamily'
] as const

/** Flat list of every valid field key. */
export const SIMPLE_MODE_FIELD_KEYS = SIMPLE_MODE_FIELD_GROUPS.flatMap((g) =>
  fieldsInGroup(g).map((f) => f.key)
)

export type SimpleFieldKey = (typeof SIMPLE_MODE_FIELD_KEYS)[number]

const FIELD_KEY_SET = new Set<string>(SIMPLE_MODE_FIELD_KEYS)

export function isValidSimpleFieldKey(key: string): key is SimpleFieldKey {
  return FIELD_KEY_SET.has(key)
}

/**
 * Normalizes a stored/untrusted list of field keys: drops unknown keys and
 * duplicates, returns [] for anything that is not an array. Order is preserved.
 */
export function sanitizeSimpleFields(keys: unknown): SimpleFieldKey[] {
  if (!Array.isArray(keys)) return []
  const seen = new Set<string>()
  const result: SimpleFieldKey[] = []
  for (const key of keys) {
    if (typeof key === 'string' && isValidSimpleFieldKey(key) && !seen.has(key)) {
      seen.add(key)
      result.push(key)
    }
  }
  return result
}

/**
 * A field is visible in full mode always; in simple mode only when the user
 * has pinned it.
 */
export function isFieldVisibleInMode(
  mode: QRViewMode,
  pinnedFields: readonly string[],
  key: string
): boolean {
  return mode === 'full' || pinnedFields.includes(key)
}

/**
 * Parse a `VITE_FIELDS_VISIBLE` env string (comma/whitespace separated field
 * keys) into a validated, de-duplicated list of known field keys.
 */
export function parseVisibleFields(raw: string | undefined | null): SimpleFieldKey[] {
  if (!raw) return []
  return sanitizeSimpleFields(
    raw
      .split(/[\s,]+/)
      .map((part) => part.trim())
      .filter(Boolean)
  )
}

/** Whether any of the given keys belongs to the frame settings group. */
export function hasFrameField(keys: readonly string[]): boolean {
  return keys.some((key) => (FRAME_FIELD_KEYS as readonly string[]).includes(key))
}
