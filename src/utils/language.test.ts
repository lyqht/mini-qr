import { describe, expect, it } from 'vitest'
import { getLanguageTag, getTextDirection, sortedLocales } from './language'

describe('getLanguageTag', () => {
  it('separates the region or script from the language', () => {
    expect(getLanguageTag('fr')).toBe('fr')
    expect(getLanguageTag('ptBR')).toBe('pt-BR')
    expect(getLanguageTag('zhHANS')).toBe('zh-HANS')
  })

  it('gives a valid language code for every language in the app', () => {
    for (const locale of sortedLocales) {
      expect(() => new Intl.Locale(getLanguageTag(locale))).not.toThrow()
    }
  })
})

describe('getTextDirection', () => {
  it('is right to left for Hebrew and left to right for others', () => {
    expect(getTextDirection('he')).toBe('rtl')
    expect(getTextDirection('en')).toBe('ltr')
  })
})
