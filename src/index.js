import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { SvgCache } from './cache.js'
import { abortError, ErrorCodes, MmdrError } from './errors.js'
import { FONT_FAMILY, prepareFontFiles } from './fonts.js'
import { createLimiter } from './limiter.js'
import { normalizeOptions, canonicalJson } from './options.js'
import { detectPlatform, getPlatformInfo, RENDERER_COMMIT, RENDERER_VERSION, resolveNativeBinary } from './platform.js'
import { runMermaidProcess } from './process.js'
import { sanitizeSvg } from './svg.js'

export { ErrorCodes, MmdrError } from './errors.js'
export { FONT_FAMILY } from './fonts.js'
export { getPlatformInfo, RENDERER_COMMIT, RENDERER_VERSION, SUPPORTED_PLATFORMS } from './platform.js'

const MAX_SOURCE_BYTES = 1024 * 1024
const CONCURRENCY = 4
const cache = new SvgCache({ maxEntries: 100, maxBytes: 16 * 1024 * 1024 })
const limiter = createLimiter(CONCURRENCY)
/** @type {Map<string, {promise: Promise<string>, subscribers: number, controller: AbortController}>} */
const inFlight = new Map()
const binaryDigests = new Map()
const stats = {
  requests: 0,
  coalesced: 0,
  failures: 0,
  subprocesses: 0
}

function sha256 (value) {
  return createHash('sha256').update(value).digest('hex')
}

function binaryDigest (resolved) {
  const cached = binaryDigests.get(resolved.binaryPath)
  if (cached) return cached
  let digest
  try {
    digest = createHash('sha256').update(fs.readFileSync(resolved.binaryPath)).digest('hex')
  } catch (cause) {
    throw new MmdrError(ErrorCodes.NATIVE_BINARY_INVALID, `Could not read the native binary at ${resolved.binaryPath}`, { cause })
  }
  binaryDigests.set(resolved.binaryPath, digest)
  return digest
}

function cacheDescriptor (source, normalized, fonts, resolved, binarySha) {
  return {
    format: 1,
    source,
    theme: normalized.theme,
    themeVariables: canonicalJson(normalized.themeVariables),
    fonts: fonts.digests,
    renderer: {
      version: RENDERER_VERSION,
      commit: RENDERER_COMMIT,
      packageVersion: resolved.packageVersion,
      binarySha
    }
  }
}

function createJob ({ jobKey, cacheKey, idPrefix, source, normalized, fontPaths, resolved }) {
  const controller = new AbortController()
  const job = { controller, subscribers: 0, promise: null, cancel: null }
  job.cancel = () => {
    if (!controller.signal.aborted) controller.abort(abortError('No callers are waiting for this render'))
  }

  job.promise = (async () => {
    const timer = setTimeout(() => {
      if (!controller.signal.aborted) {
        controller.abort(new MmdrError(ErrorCodes.TIMEOUT, `Mermaid rendering exceeded ${normalized.timeoutMs}ms`))
      }
    }, normalized.timeoutMs)
    try {
      return await limiter.run(async () => {
        if (controller.signal.aborted) throw controller.signal.reason
        const config = {
          themeVariables: { ...normalized.themeVariables }
        }
        if (normalized.theme === 'dark') config.theme = 'dark'
        stats.subprocesses++
        const result = await runMermaidProcess({
          binaryPath: resolved.binaryPath,
          source,
          config,
          fontPaths,
          signal: controller.signal,
          maxOutputBytes: normalized.maxOutputBytes
        })
        const svg = sanitizeSvg(result.svg, { idPrefix, key: cacheKey })
        if (normalized.cache) cache.set(cacheKey, svg)
        return svg
      }, { signal: controller.signal })
    } catch (error) {
      stats.failures++
      throw error
    } finally {
      clearTimeout(timer)
      inFlight.delete(jobKey)
    }
  })()
  job.promise.catch(() => {})
  inFlight.set(jobKey, job)
  return job
}

function subscribe (job, signal) {
  job.subscribers++
  return new Promise((resolve, reject) => {
    let done = false
    const finish = (fn, value) => {
      if (done) return
      done = true
      signal?.removeEventListener('abort', onAbort)
      job.subscribers--
      fn(value)
    }
    const onAbort = () => {
      if (done) return
      done = true
      signal?.removeEventListener('abort', onAbort)
      job.subscribers--
      reject(abortError())
      if (job.subscribers === 0) job.cancel()
    }
    if (signal?.aborted) {
      onAbort()
      return
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    job.promise.then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error)
    )
  })
}

/**
 * Render Mermaid source to a sanitized, deterministic SVG string.
 *
 * @param {string} source Mermaid diagram source.
 * @param {import('../types/index.d.ts').RenderMermaidOptions} [options]
 * @returns {Promise<string>}
 */
export async function renderMermaid (source, options = {}) {
  stats.requests++
  if (typeof source !== 'string') throw new MmdrError(ErrorCodes.INVALID_ARGUMENT, 'source must be a Mermaid diagram string')
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) {
    throw new MmdrError(ErrorCodes.SOURCE_TOO_LARGE, `source exceeds the ${MAX_SOURCE_BYTES}-byte limit`)
  }

  const normalized = normalizeOptions(options)
  if (normalized.signal?.aborted) throw abortError()

  const fonts = prepareFontFiles(normalized.fontFiles)
  const resolved = resolveNativeBinary()
  const binarySha = binaryDigest(resolved)
  const baseKey = sha256(JSON.stringify(cacheDescriptor(source, normalized, fonts, resolved, binarySha)))
  const visualKey = sha256(JSON.stringify({
    format: 1,
    source,
    theme: normalized.theme,
    themeVariables: canonicalJson(normalized.themeVariables),
    fonts: fonts.digests
  }))
  const idPrefix = normalized.idPrefix ?? `mmdr-${visualKey.slice(0, 12)}-`
  const cacheKey = sha256(`${baseKey}\u0000${idPrefix}`)
  const jobKey = `${cacheKey}\u0000timeout=${normalized.timeoutMs}\u0000cache=${normalized.cache}`

  if (normalized.cache) {
    const cached = cache.get(cacheKey)
    if (cached !== undefined) return cached
  }

  const existing = inFlight.get(jobKey)
  if (existing) {
    stats.coalesced++
    return subscribe(existing, normalized.signal)
  }

  const job = createJob({
    jobKey,
    cacheKey,
    idPrefix,
    source,
    normalized,
    fontPaths: fonts.paths,
    resolved
  })
  return subscribe(job, normalized.signal)
}

/** Clear all cached successful SVG strings. */
export function clearCache () {
  cache.clear()
}

/** Runtime and cache diagnostics; safe to call at any time. */
export function getStats () {
  return {
    ...stats,
    inFlight: inFlight.size,
    limiter: { active: limiter.active, pending: limiter.pending, concurrency: CONCURRENCY },
    cache: cache.stats(),
    platform: detectPlatform()
  }
}
