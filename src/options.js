import { invalidArgument } from './errors.js'
import { FONT_FAMILY } from './fonts.js'

/** Exact light/dark variables Mote's Mermaid runtime supplies. */
export const MOTE_THEME_VARIABLES = Object.freeze({
  light: Object.freeze({
    fontFamily: FONT_FAMILY
  }),
  dark: Object.freeze({
    fontFamily: FONT_FAMILY,
    background: '#22262C',
    mainBkg: '#282C34',
    primaryBorderColor: '#9AA2B1',
    actorBorder: '#9AA2B1',
    edgeLabelBackground: '#424856'
  })
})

const THEMES = new Set(['light', 'dark', 'default'])
const OPTION_KEYS = new Set([
  'theme',
  'themeVariables',
  'timeoutMs',
  'signal',
  'maxOutputBytes',
  'idPrefix',
  'cache',
  'fontFiles'
])

function isPlainObject (value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

// The renderer reads `fontSize` as a number of pixels, while Mermaid themes write
// it as a CSS size string. Accept both and normalize to the number mmdr expects.
const NUMERIC_THEME_VARIABLES = new Set(['fontSize'])

function fontSizePx (value, key) {
  const pixels = typeof value === 'number'
    ? value
    : typeof value === 'string'
      ? Number((/^(\d+(?:\.\d+)?)(?:px)?$/.exec(value.trim()) ?? [])[1])
      : Number.NaN
  if (!Number.isFinite(pixels) || pixels <= 0) {
    throw invalidArgument(`options.themeVariables.${key} must be a positive pixel size such as "18px"`)
  }
  return pixels
}

function validateSignal (signal) {
  if (signal === undefined) return undefined
  if (
    signal === null ||
    typeof signal !== 'object' ||
    typeof signal.aborted !== 'boolean' ||
    typeof signal.addEventListener !== 'function' ||
    typeof signal.removeEventListener !== 'function'
  ) {
    throw invalidArgument('options.signal must be an AbortSignal')
  }
  return signal
}

function validateThemeVariables (themeVariables) {
  if (themeVariables === undefined) return {}
  if (!isPlainObject(themeVariables)) throw invalidArgument('options.themeVariables must be a plain object of theme variables')
  const result = {}
  for (const [key, value] of Object.entries(themeVariables)) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
      throw invalidArgument(`options.themeVariables contains an invalid key: ${JSON.stringify(key)}`)
    }
    if (NUMERIC_THEME_VARIABLES.has(key)) {
      result[key] = fontSizePx(value, key)
      continue
    }
    if (typeof value !== 'string' || value.trim() === '') {
      throw invalidArgument(`options.themeVariables.${key} must be a non-empty string`)
    }
    result[key] = value
  }
  return result
}

/**
 * Normalize options and produce the mmdr config themeVariables.
 * Mote's `mainBkg` is mapped to mmdr's `primaryColor`; `fontFamily` is always
 * pinned to the packaged face so text measurement cannot drift by host.
 * @param {import('../types/index.d.ts').RenderMermaidOptions} [options]
 */
export function normalizeOptions (options = {}) {
  if (!isPlainObject(options)) throw invalidArgument('options must be a plain object')
  for (const key of Object.keys(options)) {
    if (!OPTION_KEYS.has(key)) throw invalidArgument(`Unknown option: ${key}`)
  }

  const theme = options.theme ?? 'light'
  if (typeof theme !== 'string' || !THEMES.has(theme)) {
    throw invalidArgument("options.theme must be 'light', 'dark', or 'default'")
  }

  const timeoutMs = options.timeoutMs ?? 10_000
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    throw invalidArgument('options.timeoutMs must be an integer between 1 and 120000')
  }

  const maxOutputBytes = options.maxOutputBytes ?? 5 * 1024 * 1024
  if (!Number.isInteger(maxOutputBytes) || maxOutputBytes < 1024 || maxOutputBytes > 32 * 1024 * 1024) {
    throw invalidArgument('options.maxOutputBytes must be an integer between 1024 and 33554432')
  }

  let idPrefix
  if (options.idPrefix !== undefined) {
    if (typeof options.idPrefix !== 'string' || !/^[A-Za-z_][A-Za-z0-9_.:-]{0,63}$/.test(options.idPrefix)) {
      throw invalidArgument('options.idPrefix must be 1-64 XML-name characters starting with a letter or underscore')
    }
    idPrefix = options.idPrefix.endsWith('-') ? options.idPrefix : `${options.idPrefix}-`
  }

  const cache = options.cache ?? true
  if (typeof cache !== 'boolean') throw invalidArgument('options.cache must be a boolean')

  const fontFiles = options.fontFiles ?? []
  if (!Array.isArray(fontFiles)) throw invalidArgument('options.fontFiles must be an array of file paths')

  const userVariables = validateThemeVariables(options.themeVariables)
  const baseVariables = theme === 'dark' ? { ...MOTE_THEME_VARIABLES.dark } : theme === 'light' ? { ...MOTE_THEME_VARIABLES.light } : {}
  const merged = { ...baseVariables, ...userVariables }

  if (merged.mainBkg !== undefined && userVariables.primaryColor === undefined) {
    merged.primaryColor = merged.mainBkg
  }
  delete merged.mainBkg
  merged.fontFamily = FONT_FAMILY

  return {
    theme,
    themeVariables: merged,
    timeoutMs,
    signal: validateSignal(options.signal),
    maxOutputBytes,
    idPrefix,
    cache,
    fontFiles
  }
}

/** Deterministic, key-sorted JSON used in cache keys. */
export function canonicalJson (value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}
