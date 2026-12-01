#!/usr/bin/env node
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { detectPlatform, SUPPORTED_PLATFORMS } from '../src/platform.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'MANIFEST.json'), 'utf8'))
const rootTarball = manifest.tarballs.find((entry) => entry.name === manifest.name)
const platform = detectPlatform()
const platformDescriptor = SUPPORTED_PLATFORMS[platform.key]
const platformTarball = manifest.tarballs.find((entry) => entry.name === platformDescriptor?.package)
if (!rootTarball || !platformTarball) {
  throw new Error(`no packed tarballs for ${platform.key}; run npm run pack:all on a supported host`)
}

const rootTarballPath = path.join(dist, rootTarball.file)
const platformTarballPath = path.join(dist, platformTarball.file)
const temporary = []

const flowchart = `flowchart TD
  A[Start] --> B[Middle]
  B --> C[End]`
const sequence = `sequenceDiagram
  Alice->>Bob: Hello
  Bob-->>Alice: Hi`

async function consumer (name) {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), `mmdr-node-consumer-${name}-`))
  temporary.push(directory)
  await fsp.writeFile(path.join(directory, 'package.json'), JSON.stringify({
    name: `mmdr-node-consumer-${name}`,
    private: true,
    type: 'module'
  }, null, 2))
  return directory
}

function npm (cwd, args) {
  return execFileSync('npm', ['--no-audit', '--no-fund', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

async function check (directory, script) {
  const file = path.join(directory, 'check.mjs')
  await fsp.writeFile(file, script)
  const text = execFileSync(process.execPath, [file], { cwd: directory, encoding: 'utf8' })
  return JSON.parse(text.trim().split('\n').at(-1))
}

function assertMode (mode) {
  if ((mode & 0o111) === 0) throw new Error(`installed mmdr lost executable bits: mode ${mode.toString(8)}`)
}

const renderCheck = `
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { renderMermaid, getPlatformInfo } from 'mmdr-node'
const info = getPlatformInfo()
assert.equal(info.available, true, JSON.stringify(info))
const flowchart = await renderMermaid(${JSON.stringify(flowchart)}, { theme: 'light' })
const dark = await renderMermaid(${JSON.stringify(flowchart)}, { theme: 'dark' })
const sequence = await renderMermaid(${JSON.stringify(sequence)})
assert.match(flowchart, /^<svg /)
assert.match(flowchart, />Start</)
assert.match(flowchart, /font-family="JetBrains Mono,monospace"/)
assert.match(dark, /#22262C/)
assert.match(dark, /#282C34/)
assert.match(sequence, />Alice</)
const again = await renderMermaid(${JSON.stringify(flowchart)}, { theme: 'light' })
assert.equal(again, flowchart)
console.log(JSON.stringify({
  platform: info.key,
  package: info.packageName,
  flowchartSha: createHash('sha256').update(flowchart).digest('hex'),
  bytes: flowchart.length
}))
`

const missingCheck = `
import assert from 'node:assert/strict'
import { renderMermaid, getPlatformInfo, MmdrError } from 'mmdr-node'
const info = getPlatformInfo()
assert.equal(info.available, false)
try {
  await renderMermaid(${JSON.stringify('flowchart LR\n A-->B')})
  throw new Error('render unexpectedly succeeded without a native package')
} catch (error) {
  assert.ok(error instanceof MmdrError)
  assert.equal(error.code, 'NATIVE_PACKAGE_MISSING')
  console.log(JSON.stringify({ code: error.code }))
}
`

const results = []
try {
  {
    const directory = await consumer('online')
    npm(directory, ['install', '--ignore-scripts', rootTarballPath, platformTarballPath])
    const binary = path.join(directory, 'node_modules', platformDescriptor.package, 'bin', 'mmdr')
    const mode = fs.statSync(binary).mode & 0o777
    assertMode(mode)
    const output = await check(directory, renderCheck)
    const lock = JSON.parse(fs.readFileSync(path.join(directory, 'package-lock.json'), 'utf8'))
    results.push({ test: 'install tarballs with --ignore-scripts', ...output, binaryMode: mode.toString(8), lockfileVersion: lock.lockfileVersion })
  }

  {
    const directory = await consumer('offline')
    npm(directory, ['install', '--offline', '--ignore-scripts', '--no-package-lock', rootTarballPath, platformTarballPath])
    const output = await check(directory, renderCheck)
    results.push({ test: 'cached offline install', ...output })
  }

  {
    const directory = await consumer('omit-optional')
    npm(directory, ['install', '--ignore-scripts', '--omit=optional', '--no-package-lock', rootTarballPath])
    const output = await check(directory, missingCheck)
    results.push({ test: 'root-only install --omit=optional', ...output })
  }

  for (const result of results) console.log(JSON.stringify(result))
  console.log(`\nconsumer checks passed: ${results.length}`)
} finally {
  if (!process.env.KEEP) {
    for (const directory of temporary) await fsp.rm(directory, { recursive: true, force: true })
  } else {
    console.log(`kept: ${temporary.join(', ')}`)
  }
}
