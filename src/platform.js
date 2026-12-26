import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { ErrorCodes, MmdrError } from './errors.js'

const require = createRequire(import.meta.url)
const WRAPPER_VERSION = require('../package.json').version

/** Pinned mmdr renderer commit used by every platform package. */
export const RENDERER_COMMIT = 'c12f3ca54db00a879e8522d1b786032c67384377'
export const RENDERER_VERSION = '0.4.0'

/** @type {Readonly<Record<string, {package: string, os: string, cpu: string, libc?: string}>>} */
export const SUPPORTED_PLATFORMS = Object.freeze({
  'darwin-arm64': { package: '@okmanideep/mmdr-node-darwin-arm64', os: 'darwin', cpu: 'arm64' },
  'linux-x64-gnu': { package: '@okmanideep/mmdr-node-linux-x64-gnu', os: 'linux', cpu: 'x64', libc: 'glibc' }
})

/** @param {NodeJS.ProcessReport | undefined} report */
function reportLibc (report) {
  const header = report && report.header
  if (!header) return undefined
  if (header.glibcVersionRuntime) return 'glibc'
  if (header.muslVersionRuntime || header.muslVersion) return 'musl'
  return undefined
}

/**
 * Detect the current native platform key without invoking a shell or a system mmdr.
 * @param {{platform?: string, arch?: string, libc?: string, report?: NodeJS.ProcessReport}} [overrides]
 */
export function detectPlatform (overrides = {}) {
  const platform = overrides.platform ?? process.platform
  const arch = overrides.arch ?? process.arch
  let libc = overrides.libc
  if (platform === 'linux' && !libc) {
    let report = overrides.report
    if (report === undefined && process.report && typeof process.report.getReport === 'function') {
      try {
        report = process.report.getReport()
      } catch {
        report = undefined
      }
    }
    libc = reportLibc(report) ?? 'glibc'
  }
  const key = platform === 'linux'
    ? `${platform}-${arch}-${libc === 'musl' ? 'musl' : 'gnu'}`
    : `${platform}-${arch}`
  return { platform, arch, libc, key, supported: Object.hasOwn(SUPPORTED_PLATFORMS, key) }
}

/** @param {ReturnType<typeof detectPlatform>} platform */
function platformError (platform) {
  const matrix = Object.entries(SUPPORTED_PLATFORMS)
    .map(([key, value]) => `${key} (${value.package})`)
    .join(', ')
  return new MmdrError(
    ErrorCodes.PLATFORM_UNSUPPORTED,
    `mmdr-node does not ship a native binary for ${platform.platform}/${platform.arch}` +
      `${platform.libc ? ` (${platform.libc})` : ''}. Supported platforms: ${matrix}.`
  )
}

/**
 * Resolve the platform package and its packaged binary. The renderer fork's
 * target/ directory and any system-installed mmdr are never considered.
 *
 * @param {ReturnType<typeof detectPlatform>} [platform]
 * @param {{resolve?: (id: string) => string}} [options]
 */
export function resolveNativeBinary (platform = detectPlatform(), options = {}) {
  if (!platform.supported) throw platformError(platform)
  const descriptor = SUPPORTED_PLATFORMS[platform.key]
  const resolve = options.resolve ?? ((id) => require.resolve(id))
  let packageJsonPath
  try {
    packageJsonPath = resolve(`${descriptor.package}/package.json`)
  } catch (cause) {
    throw new MmdrError(
      ErrorCodes.NATIVE_PACKAGE_MISSING,
      `The optional native package ${descriptor.package}@${WRAPPER_VERSION} is not installed. ` +
        'Reinstall mmdr-node with optional dependencies enabled (do not use --omit=optional), ' +
        `or install ${descriptor.package}@${WRAPPER_VERSION} explicitly.`,
      { cause }
    )
  }

  let packageJson
  try {
    packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'))
  } catch (cause) {
    throw new MmdrError(
      ErrorCodes.NATIVE_PACKAGE_MISSING,
      `Could not read ${descriptor.package}/package.json at ${packageJsonPath}.`,
      { cause }
    )
  }

  const binaryPath = path.join(path.dirname(packageJsonPath), 'bin', platform.platform === 'win32' ? 'mmdr.exe' : 'mmdr')
  let stat
  try {
    stat = fs.statSync(binaryPath)
  } catch (cause) {
    throw new MmdrError(
      ErrorCodes.NATIVE_BINARY_INVALID,
      `The native package ${descriptor.package} is installed, but its binary is missing at ${binaryPath}.`,
      { cause }
    )
  }
  if (!stat.isFile()) {
    throw new MmdrError(ErrorCodes.NATIVE_BINARY_INVALID, `The native binary path is not a regular file: ${binaryPath}`)
  }
  if (platform.platform !== 'win32') {
    try {
      fs.accessSync(binaryPath, fs.constants.X_OK)
    } catch (cause) {
      throw new MmdrError(
        ErrorCodes.NATIVE_BINARY_INVALID,
        `The native binary is not executable: ${binaryPath}. Reinstall ${descriptor.package} without stripping file modes.`,
        { cause }
      )
    }
  }

  return {
    ...platform,
    packageName: descriptor.package,
    packageVersion: packageJson.version,
    binaryVersion: packageJson.mmdrRendererVersion,
    rendererCommit: packageJson.mmdrRendererCommit,
    binaryPath,
    binarySize: stat.size
  }
}

/** Public, side-effect-free platform report usable for diagnostics. */
export function getPlatformInfo () {
  const platform = detectPlatform()
  if (!platform.supported) {
    return { ...platform, available: false, reason: 'unsupported' }
  }
  try {
    const resolved = resolveNativeBinary(platform)
    return {
      ...platform,
      available: true,
      packageName: resolved.packageName,
      packageVersion: resolved.packageVersion,
      binaryPath: resolved.binaryPath
    }
  } catch (error) {
    return {
      ...platform,
      available: false,
      reason: error instanceof MmdrError ? error.code : 'unknown',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
