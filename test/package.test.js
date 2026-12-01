import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { RENDERER_COMMIT, RENDERER_VERSION, SUPPORTED_PLATFORMS } from '../src/platform.js'
import { DEFAULT_FONT_PATH, FONT_FAMILY } from '../src/fonts.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rootPackage = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

test('wrapper and platform package versions stay synchronized', () => {
  for (const descriptor of Object.values(SUPPORTED_PLATFORMS)) {
    const packageDir = path.join(root, 'packages', descriptor.os === 'darwin' ? `${descriptor.os}-${descriptor.cpu}` : `${descriptor.os}-${descriptor.cpu}-${descriptor.libc === 'glibc' ? 'gnu' : descriptor.libc}`)
    const pkg = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'))
    assert.equal(pkg.name, descriptor.package)
    assert.equal(pkg.version, rootPackage.version)
    assert.equal(rootPackage.optionalDependencies[descriptor.package], rootPackage.version)
    assert.deepEqual(pkg.os, [descriptor.os])
    assert.deepEqual(pkg.cpu, [descriptor.cpu])
    if (descriptor.libc) assert.deepEqual(pkg.libc, [descriptor.libc])
    assert.equal(pkg.mmdrRendererCommit, RENDERER_COMMIT)
    assert.equal(pkg.mmdrRendererVersion, RENDERER_VERSION)
    assert.ok(fs.statSync(path.join(packageDir, 'bin', 'mmdr')).mode & 0o111)
  }
})

test('packaged font and license digests are recorded and match', () => {
  const font = fs.readFileSync(DEFAULT_FONT_PATH)
  const fontDigest = createHash('sha256').update(font).digest('hex')
  assert.equal(fontDigest, 'a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f')
  const sums = fs.readFileSync(path.join(root, 'fonts', 'SHA256SUMS'), 'utf8')
  assert.match(sums, new RegExp(`${fontDigest}\\s+JetBrainsMono-Regular\\.ttf`))
  assert.ok(fs.statSync(path.join(root, 'fonts', 'OFL.txt')).size > 1000)
  assert.equal(FONT_FAMILY, 'JetBrains Mono, monospace')
})

test('package files include runtime, types, font, and licenses', () => {
  for (const file of ['src/index.js', 'types/index.d.ts', 'fonts/JetBrainsMono-Regular.ttf', 'fonts/OFL.txt', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(rootPackage.files.some((entry) => entry === file || file.startsWith(entry)), file)
  }
  assert.equal(rootPackage.type, 'module')
  assert.equal(rootPackage.engines.node, '>=20.11')
  assert.equal(rootPackage.scripts.postinstall, undefined)
  assert.equal(rootPackage.scripts.install, undefined)
})
