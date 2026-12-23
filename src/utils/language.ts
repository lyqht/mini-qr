const languageMap: Record<string, string> = {
  af: 'Afrikaans',
  bg: 'Bulgarian',
  bn: 'Bengali',
  ca: 'Catalan',
  cs: 'Czech',
  da: 'Danish',
  de: 'German',
  el: 'Greek',
  en: 'English',
  es: 'Spanish',
  et: 'Estonian',
  fi: 'Finnish',
  fr: 'French',
  he: 'Hebrew',
  hi: 'Hindi',
  hr: 'Croatian',
  hu: 'Hungarian',
  id: 'Indonesian',
  it: 'Italian',
  ja: 'Japanese',
  ko: 'Korean',
  lt: 'Lithuanian',
  lv: 'Latvian',
  ms: 'Malay',
  my: 'Burmese',
  nb: 'Norwegian Bokmål',
  nl: 'Dutch',
  no: 'Norwegian',
  pl: 'Polish',
  pt: 'Portuguese',
  ptBR: 'Portuguese (Brazil)',
  ptPT: 'Portuguese (Portugal)',
  ro: 'Romanian',
  ru: 'Russian',
  sk: 'Slovak',
  sl: 'Slovenian',
  sq: 'Albanian',
  sr: 'Serbian',
  sv: 'Swedish',
  th: 'Thai',
  tr: 'Turkish',
  uk: 'Ukrainian',
  vi: 'Vietnamese',
  zh: 'Chinese',
  zhHANS: 'Chinese (Simplified)'
}
export const sortedLocales = Object.keys(languageMap).sort((a, b) => {
  return languageMap[a].localeCompare(languageMap[b])
})

/** The language code for `<html lang>`, e.g. "ptBR" gives "pt-BR". */
export function getLanguageTag(locale: string): string {
  return locale.replace(/^([a-z]+)([A-Z]+)$/, '$1-$2')
}

const RIGHT_TO_LEFT_LANGUAGES = ['ar', 'fa', 'he']

export function getTextDirection(locale: string): 'ltr' | 'rtl' {
  return RIGHT_TO_LEFT_LANGUAGES.includes(locale) ? 'rtl' : 'ltr'
}
