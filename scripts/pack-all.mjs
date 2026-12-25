#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { RENDERER_COMMIT, RENDERER_VERSION } from '../src/platform.js'
import { sha256File, packageSourceDigest } from './release-utils.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
fs.rmSync(dist, { recursive: true, force: true })
fs.mkdirSync(dist, { recursive: true })

const rootPackage = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const platformKeys = fs.readdirSync(path.join(root, 'packages')).filter((name) => fs.existsSync(path.join(root, 'packages', name, 'package.json')))

function pack (cwd) {
  const raw = execFileSync('npm', ['pack', '--pack-destination', dist, '--json'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const result = JSON.parse(raw)
  // npm <= 11 returns an array; npm 12 returns an object keyed by package name.
  const entries = Array.isArray(result) ? result : Object.values(result ?? {})
  const filename = entries[0]?.filename
  if (!filename) throw new Error(`unexpected npm pack output from ${cwd}`)
  return path.join(dist, path.basename(filename))
}

function files (tarball) {
  return execFileSync('tar', ['-tzf', tarball], { encoding: 'utf8' }).trim().split('\n')
}

function assertMode (tarball, member, pattern) {
  const listing = execFileSync('tar', ['-tvf', tarball], { encoding: 'utf8' }).trim().split('\n')
  const line = listing.find((entry) => entry.endsWith(` ${member}`) || entry.endsWith(`/${member}`))
  if (!line || !pattern.test(line)) throw new Error(`${tarball} does not preserve executable mode for ${member}: ${line ?? 'missing'}`)
}

const tarballs = []
const rootTarball = pack(root)
const rootFiles = files(rootTarball)
for (const required of [
  'package/package.json',
  'package/src/index.js',
  'package/types/index.d.ts',
  'package/fonts/JetBrainsMono-Regular.ttf',
  'package/fonts/OFL.txt',
  'package/README.md',
  'package/LICENSE',
  'package/THIRD_PARTY_NOTICES.md'
]) {
  if (!rootFiles.includes(required)) throw new Error(`root tarball is missing ${required}`)
}
for (const forbidden of ['package/plan.md', 'package/test/render.test.js', 'package/scripts/pack-all.mjs', 'package/node_modules']) {
  if (rootFiles.some((entry) => entry === forbidden || entry.startsWith(`${forbidden}/`))) throw new Error(`root tarball unexpectedly contains ${forbidden}`)
}
tarballs.push({
  name: rootPackage.name,
  version: rootPackage.version,
  file: path.basename(rootTarball),
  path: rootTarball,
  sha256: sha256File(rootTarball),
  sourceDigest: packageSourceDigest(root, rootPackage),
  size: fs.statSync(rootTarball).size,
  files: rootFiles.length
})

for (const platformKey of platformKeys) {
  const packageDir = path.join(root, 'packages', platformKey)
  const pkg = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8'))
  const tarball = pack(packageDir)
  const entries = files(tarball)
  if (!entries.includes('package/bin/mmdr')) throw new Error(`${tarball} is missing bin/mmdr`)
  assertMode(tarball, 'bin/mmdr', /^-rwx/)
  tarballs.push({
    name: pkg.name,
    version: pkg.version,
    file: path.basename(tarball),
    path: tarball,
    sha256: sha256File(tarball),
    sourceDigest: packageSourceDigest(packageDir, pkg),
    size: fs.statSync(tarball).size,
    binarySha256: sha256File(path.join(packageDir, 'bin', 'mmdr')),
    binaryMode: (fs.statSync(path.join(packageDir, 'bin', 'mmdr')).mode & 0o777).toString(8),
    platform: platformKey,
    files: entries.length
  })
}

const fontFile = path.join(root, 'fonts', 'JetBrainsMono-Regular.ttf')
const manifest = {
  name: rootPackage.name,
  version: rootPackage.version,
  rendererCommit: RENDERER_COMMIT,
  rendererVersion: RENDERER_VERSION,
  font: {
    file: 'fonts/JetBrainsMono-Regular.ttf',
    version: '2.304',
    sha256: sha256File(fontFile)
  },
  tarballs: tarballs.map(({ path: _path, ...rest }) => rest)
}
fs.writeFileSync(path.join(dist, 'MANIFEST.json'), `${JSON.stringify(manifest, null, 2)}\n`)
for (const tarball of tarballs) {
  console.log(`${tarball.file}  ${tarball.size} bytes  sha256=${tarball.sha256}`)
  if (tarball.binarySha256) console.log(`  ${tarball.name} binary sha256=${tarball.binarySha256} mode=${tarball.binaryMode}`)
}
console.log(`\nwrote ${path.join(dist, 'MANIFEST.json')}`)
