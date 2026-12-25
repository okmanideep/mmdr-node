#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const [platformKey, source] = process.argv.slice(2)
if (!platformKey || !source) {
  console.error('usage: node scripts/copy-binary.mjs <platform-key> <path-to-mmdr>')
  process.exit(2)
}
const PACKAGE_DIRS = {
  'darwin-arm64': 'mmdr-node-darwin-arm64',
  'linux-x64-gnu': 'mmdr-node-linux-x64-gnu'
}
const packageDir = path.join(root, 'packages', PACKAGE_DIRS[platformKey] ?? platformKey)
if (!fs.existsSync(path.join(packageDir, 'package.json'))) {
  console.error(`unknown platform package directory: ${packageDir}`)
  process.exit(2)
}
const destination = path.join(packageDir, 'bin', process.platform === 'win32' ? 'mmdr.exe' : 'mmdr')
fs.mkdirSync(path.dirname(destination), { recursive: true })
fs.copyFileSync(source, destination)
fs.chmodSync(destination, 0o755)
const digest = createHash('sha256').update(fs.readFileSync(destination)).digest('hex')
const size = fs.statSync(destination).size
console.log(`copied ${source}\n  -> ${destination}\n  sha256=${digest}\n  size=${size}`)
