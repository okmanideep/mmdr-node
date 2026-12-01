import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { ErrorCodes, MmdrError, invalidArgument } from './errors.js'

/** Family name in the packaged static face; this exact family is also sent to mmdr. */
export const FONT_FAMILY = 'JetBrains Mono, monospace'
export const DEFAULT_FONT_PATH = fileURLToPath(new URL('../fonts/JetBrainsMono-Regular.ttf', import.meta.url))
export const DEFAULT_FONT_LICENSE_PATH = fileURLToPath(new URL('../fonts/OFL.txt', import.meta.url))

let defaultFontInfo

/** @param {string} file */
export function sha256File (file) {
  const hash = createHash('sha256')
  hash.update(fs.readFileSync(file))
  return hash.digest('hex')
}

/** @param {Buffer} bytes */
function validFontMagic (bytes) {
  if (bytes.length < 12) return false
  const tag = bytes.subarray(0, 4).toString('latin1')
  return tag === '\u0000\u0001\u0000\u0000' || tag === 'true' || tag === 'OTTO' || tag === 'ttcf' || tag === 'wOFF' || tag === 'wOF2'
}

/**
 * Read and validate one static font file. This is a preflight check so a
 * missing or invalid packaged font produces a clear, stable error.
 * @param {string} file
 * @param {string} [kind]
 */
export function readFontFile (file, kind = 'font') {
  let stat
  try {
    stat = fs.statSync(file)
  } catch (cause) {
    throw new MmdrError(ErrorCodes.FONT_MISSING, `The ${kind} file is missing: ${file}`, { cause })
  }
  if (!stat.isFile()) {
    throw new MmdrError(ErrorCodes.FONT_INVALID, `The ${kind} path is not a regular file: ${file}`)
  }
  let bytes
  try {
    bytes = fs.readFileSync(file)
  } catch (cause) {
    throw new MmdrError(ErrorCodes.FONT_MISSING, `The ${kind} file could not be read: ${file}`, { cause })
  }
  if (!validFontMagic(bytes)) {
    throw new MmdrError(ErrorCodes.FONT_INVALID, `The ${kind} file is not a recognizable TrueType/OpenType/WOFF font: ${file}`)
  }
  return { path: file, bytes, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
}

/** Return the packaged regular face and its SHA-256 digest. */
export function getDefaultFontInfo () {
  if (!defaultFontInfo) defaultFontInfo = readFontFile(DEFAULT_FONT_PATH, 'packaged JetBrains Mono')
  return defaultFontInfo
}

/**
 * Resolve the ordered --font-file list. The packaged static regular face is
 * always first; additional fallback faces are optional.
 * @param {string[]} [additionalFiles]
 */
export function prepareFontFiles (additionalFiles = []) {
  if (!Array.isArray(additionalFiles)) throw invalidArgument('options.fontFiles must be an array of file paths')
  const files = [getDefaultFontInfo()]
  const seen = new Set([files[0].path])
  for (const [index, raw] of additionalFiles.entries()) {
    if (typeof raw !== 'string' || raw.trim() === '') {
      throw invalidArgument(`options.fontFiles[${index}] must be a non-empty path string`)
    }
    const file = path.resolve(raw)
    if (seen.has(file)) continue
    const info = readFontFile(file, `fallback font (options.fontFiles[${index}])`)
    seen.add(file)
    files.push(info)
  }
  return {
    family: FONT_FAMILY,
    files,
    paths: files.map((font) => font.path),
    digests: files.map((font) => font.sha256)
  }
}
