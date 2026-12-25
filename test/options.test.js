import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { SvgCache } from '../src/cache.js'
import { prepareFontFiles, readFontFile, DEFAULT_FONT_PATH, FONT_FAMILY } from '../src/fonts.js'
import { createLimiter } from '../src/limiter.js'
import { normalizeOptions } from '../src/options.js'
import { detectPlatform, getPlatformInfo, resolveNativeBinary } from '../src/platform.js'

test('normalizes Mote themes and pins the packaged font family', () => {
  const light = normalizeOptions({ theme: 'light' })
  assert.equal(light.themeVariables.fontFamily, FONT_FAMILY)

  const dark = normalizeOptions({ theme: 'dark' })
  assert.equal(dark.themeVariables.background, '#22262C')
  assert.equal(dark.themeVariables.primaryColor, '#282C34')
  assert.equal(dark.themeVariables.primaryBorderColor, '#9AA2B1')
  assert.equal(dark.themeVariables.fontFamily, FONT_FAMILY)

  const overridden = normalizeOptions({
    theme: 'dark',
    themeVariables: { fontFamily: 'Inter, sans-serif', mainBkg: '#111111', textColor: '#ffffff' }
  })
  assert.equal(overridden.themeVariables.fontFamily, FONT_FAMILY)
  assert.equal(overridden.themeVariables.primaryColor, '#111111')
  assert.equal(overridden.themeVariables.textColor, '#ffffff')
})

test('normalizes themeVariables.fontSize from numbers and CSS px strings', () => {
  assert.equal(normalizeOptions({ themeVariables: { fontSize: 18 } }).themeVariables.fontSize, 18)
  assert.equal(normalizeOptions({ themeVariables: { fontSize: '18px' } }).themeVariables.fontSize, 18)
  assert.equal(normalizeOptions({ themeVariables: { fontSize: ' 17.5px ' } }).themeVariables.fontSize, 17.5)
  assert.equal(normalizeOptions({ themeVariables: { fontSize: '20' } }).themeVariables.fontSize, 20)
})

test('rejects invalid options explicitly', () => {
  const cases = [
    [null, /plain object/],
    [{ nope: 1 }, /Unknown option/],
    [{ theme: 'sepia' }, /theme/],
    [{ timeoutMs: 0 }, /timeoutMs/],
    [{ timeoutMs: 1.5 }, /timeoutMs/],
    [{ maxOutputBytes: 1 }, /maxOutputBytes/],
    [{ idPrefix: '1bad' }, /idPrefix/],
    [{ themeVariables: { x: 1 } }, /must be a non-empty string/],
    [{ themeVariables: { fontSize: 0 } }, /positive pixel size/],
    [{ themeVariables: { fontSize: -2 } }, /positive pixel size/],
    [{ themeVariables: { fontSize: 'large' } }, /positive pixel size/],
    [{ themeVariables: { fontSize: '18em' } }, /positive pixel size/],
    [{ themeVariables: { fontSize: {} } }, /positive pixel size/],
    [{ signal: {} }, /AbortSignal/],
    [{ fontFiles: 'x' }, /fontFiles/]
  ]
  for (const [options, message] of cases) {
    assert.throws(() => normalizeOptions(options), (error) => {
      assert.equal(error.code, 'INVALID_ARGUMENT')
      assert.match(error.message, message)
      return true
    })
  }
})

test('packaged font digest and fallback validation', async () => {
  const fonts = prepareFontFiles()
  const digest = createHash('sha256').update(fs.readFileSync(DEFAULT_FONT_PATH)).digest('hex')
  assert.equal(fonts.family, FONT_FAMILY)
  assert.deepEqual(fonts.digests, [digest])
  assert.equal(fonts.files[0].size, fs.statSync(DEFAULT_FONT_PATH).size)

  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'mmdr-node-font-test-'))
  try {
    const invalid = path.join(directory, 'invalid.ttf')
    await fsp.writeFile(invalid, 'not a font')
    assert.throws(() => readFontFile(invalid), (error) => {
      assert.equal(error.code, 'FONT_INVALID')
      return true
    })
    assert.throws(() => readFontFile(path.join(directory, 'missing.ttf')), (error) => {
      assert.equal(error.code, 'FONT_MISSING')
      return true
    })
    assert.throws(() => prepareFontFiles([invalid]), (error) => {
      assert.equal(error.code, 'FONT_INVALID')
      return true
    })
  } finally {
    await fsp.rm(directory, { recursive: true, force: true })
  }
})

test('unsupported and missing native packages produce clear errors', async () => {
  const unsupported = detectPlatform({ platform: 'win32', arch: 'x64' })
  assert.equal(unsupported.supported, false)
  assert.throws(() => resolveNativeBinary(unsupported), (error) => {
    assert.equal(error.code, 'PLATFORM_UNSUPPORTED')
    assert.match(error.message, /darwin-arm64/)
    assert.match(error.message, /linux-x64-gnu/)
    return true
  })

  assert.throws(
    () => resolveNativeBinary(detectPlatform({ platform: 'darwin', arch: 'arm64' }), { resolve: () => { throw new Error('not found') } }),
    (error) => {
      assert.equal(error.code, 'NATIVE_PACKAGE_MISSING')
      assert.match(error.message, /@okmanideep\/mmdr-node-darwin-arm64/)
      return true
    }
  )

  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'mmdr-node-pkg-test-'))
  try {
    const packageJson = path.join(directory, 'package.json')
    await fsp.writeFile(packageJson, JSON.stringify({ name: '@okmanideep/mmdr-node-darwin-arm64', version: '1.0.3' }))
    assert.throws(
      () => resolveNativeBinary(detectPlatform({ platform: 'darwin', arch: 'arm64' }), { resolve: () => packageJson }),
      (error) => {
        assert.equal(error.code, 'NATIVE_BINARY_INVALID')
        assert.match(error.message, /binary is missing/)
        return true
      }
    )
  } finally {
    await fsp.rm(directory, { recursive: true, force: true })
  }

  const info = getPlatformInfo()
  assert.equal(info.supported, true)
  assert.equal(info.available, true)
})

test('LRU cache respects count and byte bounds', () => {
  const cache = new SvgCache({ maxEntries: 2, maxBytes: 20 })
  cache.set('a', '12345')
  cache.set('b', '12345')
  assert.equal(cache.get('a'), '12345')
  cache.set('c', '12345')
  assert.equal(cache.get('b'), undefined)
  assert.equal(cache.get('a'), '12345')
  assert.equal(cache.get('c'), '12345')
  assert.ok(cache.stats().entries <= 2)
  assert.ok(cache.stats().bytes <= 20)
  assert.equal(cache.set('huge', 'x'.repeat(21)), false)
  cache.clear()
  assert.equal(cache.stats().entries, 0)
})

test('limiter bounds concurrency and supports queue aborts', async () => {
  const limiter = createLimiter(2)
  let active = 0
  let maxActive = 0
  const gates = []
  const tasks = []
  for (let i = 0; i < 5; i++) {
    tasks.push(limiter.run(async () => {
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => gates.push(resolve))
      active--
      return i
    }))
  }
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(limiter.active, 2)
  assert.equal(limiter.pending, 3)
  while (gates.length) {
    gates.shift()()
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.deepEqual(await Promise.all(tasks), [0, 1, 2, 3, 4])
  assert.equal(maxActive, 2)

  const controller = new AbortController()
  const release = []
  const blockedA = limiter.run(() => new Promise((resolve) => release.push(resolve)))
  const blockedB = limiter.run(() => new Promise((resolve) => release.push(resolve)))
  await new Promise((resolve) => setImmediate(resolve))
  const queued = limiter.run(() => Promise.resolve('never'), { signal: controller.signal })
  controller.abort()
  await assert.rejects(queued, (error) => {
    assert.equal(error.code, 'ABORTED')
    return true
  })
  release.forEach((resolve) => resolve())
  await Promise.all([blockedA, blockedB])
})
