#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null)

const isUntranslated = (value, english) =>
  typeof value !== 'string' || value.trim() === '' || value === english

export function cleanLocale(exported, english, current) {
  const cleaned = { ...current }
  let untranslated = 0
  for (const [key, value] of Object.entries(exported)) {
    if (isUntranslated(value, english[key])) untranslated++
    else cleaned[key] = value
  }
  return { cleaned, untranslated }
}

export function cleanExport(baseDir, headDir) {
  const localesDir = join(headDir, 'locales')
  const english = {
    ...readJson(join(localesDir, 'en.json')),
    ...readJson(join(baseDir, 'locales', 'en.json'))
  }
  const summary = []
  for (const file of readdirSync(localesDir).sort()) {
    if (!file.endsWith('.json') || file === 'en.json') continue
    const headFile = join(localesDir, file)
    const current = readJson(join(baseDir, 'locales', file))
    const { cleaned, untranslated } = cleanLocale(readJson(headFile), english, current)
    if (!current && Object.keys(cleaned).length === 0) {
      rmSync(headFile)
      summary.push(`${file}: removed, nothing translated`)
      continue
    }
    const output = `${JSON.stringify(cleaned, null, 2)}\n`
    if (output === readFileSync(headFile, 'utf8')) continue
    writeFileSync(headFile, output)
    summary.push(`${file}: ${untranslated} untranslated strings left out`)
  }
  return summary
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = Object.fromEntries(
    process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('='))
  )
  const summary = cleanExport(args.base ?? 'base', args.head ?? 'head')
  console.log(summary.length ? summary.join('\n') : 'Nothing to clean.')
}
