#!/usr/bin/env node
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LOCALE_TO_DEEPL } from './translate-deepl.mjs'

export const MARKER = '<!-- translation-review -->'

const SKIPPED_LOCALES = new Set(['en', 'en-GB', 'en-US', 'ach'])

const DEEPL_LOCALES = new Set([...Object.keys(LOCALE_TO_DEEPL), 'zh-HANS', 'pt-BR', 'pt-PT'])

const SCRIPTS = {
  my: ['Myanmar', /[က-႟]/],
  hi: ['Devanagari', /[ऀ-ॿ]/],
  bn: ['Bengali', /[ঀ-৿]/],
  sr: ['Cyrillic', /[Ѐ-ӿ]/],
  ru: ['Cyrillic', /[Ѐ-ӿ]/],
  uk: ['Cyrillic', /[Ѐ-ӿ]/],
  bg: ['Cyrillic', /[Ѐ-ӿ]/],
  el: ['Greek', /[Ͱ-Ͽ]/],
  he: ['Hebrew', /[֐-׿]/],
  ar: ['Arabic', /[؀-ۿ]/],
  fa: ['Arabic', /[؀-ۿ]/],
  th: ['Thai', /[฀-๿]/],
  ja: ['Japanese', /[぀-ヿ一-鿿]/],
  zh: ['Chinese', /[一-鿿]/],
  'zh-HANS': ['Chinese', /[一-鿿]/],
  ko: ['Korean', /[가-힯]/]
}

const PLACEHOLDER_RE = /\{[^{}]+\}/g
const LINK_RE = /https?:\/\/|www\./i
const HTML_RE = /<\/?[a-z][^>]*>/i
const JS_URL_RE = /javascript:/i

const placeholders = (text) => [...new Set(text.match(PLACEHOLDER_RE) ?? [])].sort()

export function checkString(locale, english, translated) {
  const errors = []
  const warnings = []

  const expected = placeholders(english)
  const actual = placeholders(translated)
  const missing = expected.filter((p) => !actual.includes(p))
  const extra = actual.filter((p) => !expected.includes(p))
  if (missing.length) errors.push(`missing placeholder ${missing.join(', ')}`)
  if (extra.length) errors.push(`unknown placeholder ${extra.join(', ')}`)

  if (LINK_RE.test(translated) && !LINK_RE.test(english)) errors.push('adds a link')
  if (HTML_RE.test(translated) && !HTML_RE.test(english)) errors.push('adds HTML')
  if (JS_URL_RE.test(translated) && !JS_URL_RE.test(english)) errors.push('adds javascript:')

  if (translated.trim() === english.trim()) warnings.push('same as English')
  if (translated.length > english.length * 3 + 20) warnings.push('much longer than English')

  const script = SCRIPTS[locale]
  const letters = english.replace(PLACEHOLDER_RE, '').match(/[A-Za-z]/g)?.length ?? 0
  if (script && letters >= 4 && !script[1].test(translated)) {
    warnings.push(`no ${script[0]} text`)
  }

  return { errors, warnings }
}

const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {})

export function findChanges(baseDir, headDir) {
  const english = readJson(join(headDir, 'locales', 'en.json'))
  const changes = []
  for (const file of readdirSync(join(headDir, 'locales')).sort()) {
    if (!file.endsWith('.json')) continue
    const locale = file.replace(/\.json$/, '')
    if (SKIPPED_LOCALES.has(locale)) continue
    const before = readJson(join(baseDir, 'locales', file))
    const after = readJson(join(headDir, 'locales', file))
    for (const [key, value] of Object.entries(after)) {
      if (typeof value !== 'string' || before[key] === value) continue
      const source = typeof english[key] === 'string' ? english[key] : key
      changes.push({ locale, key, english: source, before: before[key], after: value })
    }
  }
  return changes
}

function deeplHost(apiKey) {
  return apiKey.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com'
}

async function backTranslate(apiKey, texts) {
  const results = []
  for (let i = 0; i < texts.length; i += 50) {
    const response = await fetch(`${deeplHost(apiKey)}/v2/translate`, {
      method: 'POST',
      headers: {
        Authorization: `DeepL-Auth-Key ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: texts.slice(i, i + 50), target_lang: 'EN-US' })
    })
    if (!response.ok) throw new Error(`DeepL API error ${response.status}`)
    const data = await response.json()
    results.push(...data.translations.map((t) => t.text))
  }
  return results
}

const cell = (text) =>
  text === undefined
    ? '_(none)_'
    : String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\\/g, '\\\\')
        .replace(/\|/g, '\\|')
        .replace(/[[\]()*_~`]/g, (ch) => `\\${ch}`)
        .replace(/@/g, '@​')
        .replace(/:\/\//g, ':​//')
        .replace(/\r?\n/g, '<br>')

export function renderReport(changes, { backTranslation, maxRows = 400 } = {}) {
  const errorCount = changes.filter((c) => c.errors.length).length
  const warningCount = changes.filter((c) => !c.errors.length && c.warnings.length).length
  const locales = [...new Set(changes.map((c) => c.locale))]

  const lines = [MARKER, '## Translation review', '']
  lines.push(
    `${changes.length} changed string(s) in ${locales.length} language(s): ` +
      `**${errorCount}** with errors, **${warningCount}** with warnings.`
  )
  lines.push('')
  lines.push(
    'Errors fail this check: placeholders that differ from the English, or added links, HTML or `javascript:`. ' +
      'Warnings are for you to judge.'
  )
  if (backTranslation === 'skipped') {
    lines.push('', '_Back-translation skipped._')
  } else {
    lines.push(
      '',
      'Back-translation is DeepL’s English reading of the new text, for languages DeepL supports.'
    )
  }

  let rows = 0
  for (const locale of locales) {
    const items = changes.filter((c) => c.locale === locale)
    const flagged = items.filter((c) => c.errors.length || c.warnings.length).length
    const open = items.some((c) => c.errors.length) ? ' open' : ''
    lines.push(
      '',
      `<details${open}><summary><b>${locale}</b>: ${items.length} changed, ${flagged} flagged</summary>`,
      ''
    )
    lines.push('| English | Before | After | Back-translation | Checks |')
    lines.push('|---|---|---|---|---|')
    for (const c of items) {
      if (rows >= maxRows) break
      rows++
      const checks =
        [...c.errors.map((e) => `❌ ${e}`), ...c.warnings.map((w) => `⚠️ ${w}`)].join('<br>') ||
        '✅'
      lines.push(
        `| ${cell(c.english)} | ${cell(c.before)} | ${cell(c.after)} | ${c.back === undefined ? '–' : cell(c.back)} | ${checks} |`
      )
    }
    lines.push('', '</details>')
  }
  if (rows < changes.length) {
    lines.push('', `_Showing the first ${rows} of ${changes.length} changed strings._`)
  }
  return { markdown: lines.join('\n') + '\n', errorCount }
}

async function main() {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => {
      const [k, ...v] = a.replace(/^--/, '').split('=')
      return [k, v.join('=')]
    })
  )
  const baseDir = args.base
  const headDir = args.head
  const outFile = args.out ?? 'translation-review.md'
  if (!baseDir || !headDir) {
    console.error('Usage: review-translations.mjs --base=<dir> --head=<dir> [--out=<file>]')
    process.exit(2)
  }

  const changes = findChanges(baseDir, headDir).map((c) => ({
    ...c,
    ...checkString(c.locale, c.english, c.after)
  }))

  if (!changes.length) {
    writeFileSync(outFile, '')
    console.log('No translation changes.')
    return
  }

  const apiKey = process.env.DEEPL_API_KEY
  let backTranslation = 'skipped'
  if (apiKey && process.env.SKIP_BACK_TRANSLATION !== 'true') {
    for (const locale of new Set(changes.map((c) => c.locale))) {
      if (!DEEPL_LOCALES.has(locale)) continue
      const items = changes.filter(
        (c) => c.locale === locale && c.after.trim() !== c.english.trim()
      )
      if (!items.length) continue
      try {
        const english = await backTranslate(
          apiKey,
          items.map((c) => c.after)
        )
        items.forEach((c, i) => (c.back = english[i]))
        backTranslation = 'done'
      } catch (error) {
        console.error(`Back-translation failed for ${locale}: ${error.message}`)
      }
    }
  }

  const { markdown, errorCount } = renderReport(changes, { backTranslation })
  writeFileSync(outFile, markdown)
  console.log(`${changes.length} changed strings, ${errorCount} with errors.`)
  if (errorCount) process.exit(1)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(error)
    process.exit(2)
  })
}
