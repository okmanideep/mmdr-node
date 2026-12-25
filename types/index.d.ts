/** Minimal structural AbortSignal shape, compatible with the DOM/Node AbortSignal. */
export interface AbortSignalLike {
  readonly aborted: boolean
  readonly reason?: unknown
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void
  removeEventListener(type: 'abort', listener: () => void): void
}

export type MmdrTheme = 'light' | 'dark' | 'default'

export interface RenderMermaidOptions {
  /** Mote's light/dark theme, or mmdr's default theme. Default: 'light'. */
  theme?: MmdrTheme
  /**
   * Mermaid themeVariables overrides. `fontFamily` is always pinned to the
   * packaged `JetBrains Mono, monospace` face. Mote's `mainBkg` is mapped to
   * mmdr's `primaryColor`. `fontSize` accepts a number of pixels or a Mermaid
   * CSS size string such as `'18px'`.
   */
  themeVariables?: Record<string, string | number>
  /** End-to-end runtime bound including queue wait. Default 10000. */
  timeoutMs?: number
  /** Cancels this caller's wait and kills the child when no callers remain. */
  signal?: AbortSignalLike
  /** Maximum SVG bytes accepted from the renderer. Default 5 MiB. */
  maxOutputBytes?: number
  /** Deterministic ID prefix. Defaults to a hash of source/theme/font/renderer. */
  idPrefix?: string
  /** Cache successful SVG strings. Default true. */
  cache?: boolean
  /** Additional repeatable fallback font files; the packaged face is always first. */
  fontFiles?: string[]
}

export type MmdrErrorCode =
  | 'INVALID_ARGUMENT'
  | 'SOURCE_TOO_LARGE'
  | 'PLATFORM_UNSUPPORTED'
  | 'NATIVE_PACKAGE_MISSING'
  | 'NATIVE_BINARY_INVALID'
  | 'FONT_MISSING'
  | 'FONT_INVALID'
  | 'FONT_NOT_RESOLVED'
  | 'SPAWN_FAILED'
  | 'RENDERER_FAILED'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'OUTPUT_TOO_LARGE'
  | 'INVALID_OUTPUT'
  | 'UNSAFE_SVG'

export class MmdrError extends Error {
  readonly code: MmdrErrorCode
  readonly exitCode?: number | null
  readonly signal?: string | null
  readonly stderr?: string
  constructor(code: MmdrErrorCode, message: string, details?: {
    cause?: unknown
    exitCode?: number | null
    signal?: string | null
    stderr?: string
  })
}

export interface CacheStats {
  entries: number
  bytes: number
  maxEntries: number
  maxBytes: number
  hits: number
  misses: number
  evictions: number
}

export interface RuntimeStats {
  requests: number
  coalesced: number
  failures: number
  subprocesses: number
  inFlight: number
  limiter: { active: number; pending: number; concurrency: number }
  cache: CacheStats
  platform: PlatformInfo
}

export interface PlatformInfo {
  platform: string
  arch: string
  libc?: string
  key: string
  supported: boolean
  available: boolean
  reason?: string
  error?: string
  packageName?: string
  packageVersion?: string
  binaryPath?: string
}

export const ErrorCodes: Readonly<Record<MmdrErrorCode, MmdrErrorCode>>
export const FONT_FAMILY: 'JetBrains Mono, monospace'
export const RENDERER_COMMIT: string
export const RENDERER_VERSION: string
export const SUPPORTED_PLATFORMS: Readonly<Record<string, { package: string; os: string; cpu: string; libc?: string }>>

/**
 * Render a Mermaid diagram to a sanitized, deterministic SVG string.
 * Rejects unsafe SVG, renderer failures, timeouts, aborts, and missing native packages.
 */
export function renderMermaid(source: string, options?: RenderMermaidOptions): Promise<string>

/** Clear all cached successful SVG strings. */
export function clearCache(): void

/** Runtime and cache diagnostics. */
export function getStats(): RuntimeStats

/** Detected platform and native-package availability. */
export function getPlatformInfo(): PlatformInfo
