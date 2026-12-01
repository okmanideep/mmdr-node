/** Stable, documented error codes returned by mmdr-node. */
export const ErrorCodes = Object.freeze({
  INVALID_ARGUMENT: 'INVALID_ARGUMENT',
  SOURCE_TOO_LARGE: 'SOURCE_TOO_LARGE',
  PLATFORM_UNSUPPORTED: 'PLATFORM_UNSUPPORTED',
  NATIVE_PACKAGE_MISSING: 'NATIVE_PACKAGE_MISSING',
  NATIVE_BINARY_INVALID: 'NATIVE_BINARY_INVALID',
  FONT_MISSING: 'FONT_MISSING',
  FONT_INVALID: 'FONT_INVALID',
  FONT_NOT_RESOLVED: 'FONT_NOT_RESOLVED',
  SPAWN_FAILED: 'SPAWN_FAILED',
  RENDERER_FAILED: 'RENDERER_FAILED',
  TIMEOUT: 'TIMEOUT',
  ABORTED: 'ABORTED',
  OUTPUT_TOO_LARGE: 'OUTPUT_TOO_LARGE',
  INVALID_OUTPUT: 'INVALID_OUTPUT',
  UNSAFE_SVG: 'UNSAFE_SVG'
})

export class MmdrError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{cause?: unknown, exitCode?: number|null, signal?: string|null, stderr?: string}} [details]
   */
  constructor (code, message, details = {}) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause })
    this.name = 'MmdrError'
    this.code = code
    if (details.exitCode !== undefined) this.exitCode = details.exitCode
    if (details.signal !== undefined) this.signal = details.signal
    if (details.stderr !== undefined) this.stderr = details.stderr
  }
}

/** @param {string} message */
export function invalidArgument (message) {
  return new MmdrError(ErrorCodes.INVALID_ARGUMENT, message)
}

/** @param {string} message */
export function abortError (message = 'Mermaid rendering was aborted') {
  const error = new MmdrError(ErrorCodes.ABORTED, message)
  error.name = 'AbortError'
  return error
}

/** @param {unknown} reason */
export function reasonOrAbort (reason) {
  return reason instanceof Error ? reason : abortError()
}
