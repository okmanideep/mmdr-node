#!/usr/bin/env node
/**
 * Verifies package versions are in sync and that the registry serves exactly
 * the tarballs recorded in dist/MANIFEST.json.
 *
 *   npm run verify:registry
 *   npm run verify:registry:private
 *   node scripts/verify-registry.mjs --registry https://npm.apps.okmanideep.me/
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { integrityFile, sha256File } from './release-utils.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const argv = process.argv.slice(2)
const registryValue = argv.find((value) => value.startsWith('--registry='))?.slice('--registry='.length) ??
  (argv.includes('--registry') ? argv[argv.indexOf('--registry') + 1] : undefined)
const registry = registryValue?.replace(/\/+$/, '')
const viewArgs = (spec) => ['view', spec, 'dist.integrity', ...(registry ? ['--registry', registry] : [])]

function fail (message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

function readJson (file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

const rootPackage = readJson(path.join(root, 'package.json'))
const platformDirs = fs.readdirSync(path.join(root, 'packages'))
  .filter((name) => fs.existsSync(path.join(root, 'packages', name, 'package.json')))
  .sort()
const versions = [rootPackage.version, ...platformDirs.map((dir) => readJson(path.join(root, 'packages', dir, 'package.json')).version)]
if (new Set(versions).size !== 1) fail(`package versions are not all equal: ${versions.join(', ')}`)

const manifestPath = path.join(dist, 'MANIFEST.json')
if (!fs.existsSync(manifestPath)) fail('dist/MANIFEST.json is missing; run npm run pack:all')
const manifest = readJson(manifestPath)
if (manifest.version !== rootPackage.version) fail(`MANIFEST version ${manifest.version} != ${rootPackage.version}`)
if (!Array.isArray(manifest.tarballs) || manifest.tarballs.length !== versions.length) fail('MANIFEST does not list all packages')

let failed = false
for (const entry of manifest.tarballs) {
  const tarball = path.join(dist, entry.file)
  if (!fs.existsSync(tarball)) fail(`${entry.file} is missing; run npm run pack:all`)
  const localSha = sha256File(tarball)
  if (localSha !== entry.sha256) fail(`${entry.file} sha256 does not match MANIFEST`)
  const localIntegrity = integrityFile(tarball)
  const viewed = spawnSync(npm, viewArgs(`${entry.name}@${entry.version}`), { encoding: 'utf8' })
  if (viewed.status !== 0) {
    console.error(`  ✗ ${entry.name}@${entry.version} is not readable from the registry: ${(viewed.stderr ?? '').trim()}`)
    failed = true
    continue
  }
  const remote = viewed.stdout.trim().replace(/^['"]|['"]$/g, '')
  if (remote !== localIntegrity) {
    console.error(`  ✗ ${entry.name}@${entry.version} registry integrity ${remote} != local ${localIntegrity}`)
    failed = true
    continue
  }
  console.log(`  ✓ ${entry.name}@${entry.version} ${remote}`)
}
if (failed) process.exit(1)
console.log(`\nRegistry integrity matches dist/ for ${rootPackage.name}@${rootPackage.version} and all platform packages.`)
