import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

/** SHA-256 hex digest of a file. */
export function sha256File (file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

/** npm SRI integrity string (`sha512-...`) for a tarball. */
export function integrityFile (file) {
  return `sha512-${createHash('sha512').update(fs.readFileSync(file)).digest('base64')}`
}

function collectFiles (directory, entry, output) {
  const target = path.join(directory, entry)
  if (!fs.existsSync(target)) return
  const stat = fs.statSync(target)
  if (stat.isFile()) {
    output.add(entry)
    return
  }
  if (!stat.isDirectory()) return
  for (const child of fs.readdirSync(target).sort()) {
    const relative = path.join(entry, child)
    const childStat = fs.statSync(path.join(directory, relative))
    if (childStat.isDirectory()) collectFiles(directory, relative, output)
    else if (childStat.isFile()) output.add(relative)
  }
}

/**
 * Deterministic digest of every source file that npm will pack for a package.
 * Used to prove dist/ tarballs were packed from the current working tree.
 */
export function packageSourceDigest (packageDir, packageJson) {
  const files = new Set(['package.json', 'README.md', 'LICENSE'])
  for (const entry of packageJson.files ?? []) {
    collectFiles(packageDir, entry, files)
  }
  const hash = createHash('sha256')
  for (const relative of [...files].sort()) {
    const file = path.join(packageDir, relative)
    if (!fs.existsSync(file)) continue
    const stat = fs.statSync(file)
    if (!stat.isFile()) continue
    hash.update(relative.split(path.sep).join('/'))
    hash.update('\0')
    hash.update((stat.mode & 0o777).toString(8))
    hash.update('\0')
    hash.update(fs.readFileSync(file))
    hash.update('\0')
  }
  return hash.digest('hex')
}
