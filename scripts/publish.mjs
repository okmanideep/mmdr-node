#!/usr/bin/env node
/**
 * Release driver for mmdr-node and its platform packages.
 *
 *   node scripts/publish.mjs --dry-run   # tests + pack + verify + `npm publish --dry-run`
 *   node scripts/publish.mjs             # the same, then real publishes (platform first, wrapper last)
 *
 * Publish order is always: @okmanideep/mmdr-node-<platform> tarballs first, bare `mmdr-node`
 * last, so the wrapper's exact-version optionalDependencies always resolve.
 *
 * Flags: --dry-run, --skip-tests, --provenance, --no-provenance, --allow-dirty,
 *        --tag <dist-tag>, --otp <code> (or --otp=<code>, or NPM_CONFIG_OTP),
 *        --interactive / --no-interactive.
 *
 * Provenance is automatic on GitHub Actions (OIDC) and off for local runs,
 * because local `--provenance` has no attestation service to talk to.
 *
 * Interactive 2FA: when stdin+stdout are a TTY, publish steps inherit the
 * terminal instead of being captured, so npm can print its
 * `https://www.npmjs.com/auth/cli/<id>` URL. That URL is how accounts with
 * passkey/WebAuthn 2FA (no TOTP codes) approve a publish; run this script from
 * a real terminal (Terminal.app / iTerm), not from a captured/piped shell.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { RENDERER_COMMIT, RENDERER_VERSION } from '../src/platform.js'
import { sha256File as sha256, integrityFile, packageSourceDigest } from './release-utils.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const argv = process.argv.slice(2)
const dryRun = argv.includes('--dry-run')
const skipTests = argv.includes('--skip-tests')
const noProvenance = argv.includes('--no-provenance')
const allowDirty = argv.includes('--allow-dirty')
const tagIndex = argv.indexOf('--tag')
const distTag = tagIndex >= 0 ? argv[tagIndex + 1] : 'latest'
const registryValue = argv.find((value) => value.startsWith('--registry='))?.slice('--registry='.length) ??
  (argv.includes('--registry') ? argv[argv.indexOf('--registry') + 1] : undefined)
const registryUrl = registryValue?.replace(/\/+$/, '')
const otpArg = argv.find((value) => value.startsWith('--otp='))?.slice('--otp='.length) ??
  (argv.includes('--otp') ? argv[argv.indexOf('--otp') + 1] : undefined) ??
  process.env.NPM_CONFIG_OTP ??
  process.env.NPM_OTP
const tty = Boolean(process.stdin.isTTY && process.stdout.isTTY)
const interactive = argv.includes('--interactive')
  ? true
  : argv.includes('--no-interactive')
    ? false
    : tty
const explicitProvenance = argv.includes('--provenance')
// Local runs cannot notarize; CI (OIDC) can. Alternate registries (the
// private registry) do not support npm provenance at all.
const provenanceEnabled = !noProvenance && !registryUrl && (explicitProvenance || Boolean(process.env.GITHUB_ACTIONS))
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const EXPECTED_BINARY_MODE = 0o755

if (tagIndex >= 0 && !distTag) fatal('--tag requires a value')
if (otpArg === '') fatal('--otp requires a value')
if (registryValue === '') fatal('--registry requires a value')
if (registryUrl) {
  let parsed
  try {
    parsed = new URL(registryUrl)
  } catch {
    fatal(`--registry is not a valid URL: ${registryValue}`)
  }
  const token = process.env.MMDR_REGISTRY_TOKEN ??
    (() => {
      const tokenFile = process.env.VERDACCIO_TOKEN_FILE ??
        path.join(os.homedir(), '.config', 'verdaccio', 'publish-token')
      return fs.existsSync(tokenFile) ? fs.readFileSync(tokenFile, 'utf8').trim() : undefined
    })()
  if (!dryRun && !token) {
    fatal(
      `no publish token for ${registryUrl}. Set MMDR_REGISTRY_TOKEN or VERDACCIO_TOKEN_FILE ` +
        '(default: ~/.config/verdaccio/publish-token).'
    )
  }
  const npmrc = [`registry=${registryUrl}/`]
  if (token) npmrc.push(`//${parsed.host}/:_authToken=${token}`)
  // Keep the token out of the repo and off the command line: npm reads a
  // temporary 0600 userconfig that is removed when the process exits.
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmdr-npmrc-'))
  const configFile = path.join(configDir, '.npmrc')
  fs.writeFileSync(configFile, `${npmrc.join('\n')}\n`, { mode: 0o600 })
  process.env.npm_config_userconfig = configFile
  process.env.npm_config_registry = `${registryUrl}/`
  process.on('exit', () => {
    try {
      fs.rmSync(configDir, { recursive: true, force: true })
    } catch {}
  })
  console.log(`  ✓ publishing to alternate registry ${registryUrl}/ (token ${token ? 'loaded' : 'not needed'})`)
}

function fatal (message) {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

function step (message) {
  console.log(`\n▸ ${message}`)
}

function run (command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: 'utf8',
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, ...options.env }
  })
  if (result.error) fatal(`${command} ${args.join(' ')} failed: ${result.error.message}`)
  if (result.status !== 0) {
    if (options.allowFailure) return result
    fatal(`${command} ${args.join(' ')} exited with ${result.status}${result.stderr ? `\n${result.stderr}` : ''}`)
  }
  return result
}

function readJson (file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function assert (condition, message) {
  if (!condition) fatal(message)
}

function tarListing (tarball) {
  return execFileSync('tar', ['-tvf', tarball], { cwd: root, encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      // e.g. "-rwxr-xr-x  0 0 0 7480720 ... package/bin/mmdr"
      const parts = line.split(/\s+/)
      return { raw: line, mode: parts[0], member: parts[parts.length - 1] }
    })
}

function tarNames (tarball) {
  return execFileSync('tar', ['-tzf', tarball], { cwd: root, encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean)
}

/** Convert an `ls -l` style permission string to an octal mode number. */
function modeFromPermissions (permissions) {
  if (!/^[-d][rwxstST-]{9}$/.test(permissions)) return NaN
  const bits = permissions.slice(1)
  let mode = 0
  for (let i = 0; i < 9; i++) {
    if (bits[i] !== '-') mode |= 1 << (8 - i)
  }
  return mode
}

/** Read package.json from inside a packed tarball, without extracting to disk. */
function packedManifest (tarball) {
  const raw = execFileSync('tar', ['-xzOf', tarball, 'package/package.json'], { cwd: root, encoding: 'utf8' })
  return JSON.parse(raw)
}

// ---------------------------------------------------------------------------
// 1. Preflight: version sync, manifest metadata, working tree state
// ---------------------------------------------------------------------------
step('Preflight checks')
const rootPackage = readJson(path.join(root, 'package.json'))
const platformDirs = fs
  .readdirSync(path.join(root, 'packages'))
  .filter((name) => fs.existsSync(path.join(root, 'packages', name, 'package.json')))
  .sort()
assert(platformDirs.length > 0, 'no platform packages found under packages/')

const platformPackages = platformDirs.map((dir) => ({
  dir,
  directory: path.join('packages', dir),
  pkg: readJson(path.join(root, 'packages', dir, 'package.json'))
}))

const allVersions = [rootPackage.version, ...platformPackages.map(({ pkg }) => pkg.version)]
assert(new Set(allVersions).size === 1, `wrapper and platform package versions must be equal; found ${allVersions.join(', ')}`)
console.log(`  ✓ all ${allVersions.length} packages report version ${rootPackage.version}`)

for (const { directory, pkg } of platformPackages) {
  assert(pkg.version === rootPackage.version, `${pkg.name}@${pkg.version} does not match wrapper version ${rootPackage.version}`)
  const pinned = rootPackage.optionalDependencies?.[pkg.name]
  assert(pinned === pkg.version, `wrapper optionalDependencies["${pkg.name}"] is ${pinned ?? 'missing'}, expected exact "${pkg.version}"`)
  assert(pkg.publishConfig?.access === 'public', `${pkg.name} must set publishConfig.access = "public" (scoped public package)`)
  assert(pkg.repository?.url?.includes('github.com/okmanideep/mmdr-node'), `${pkg.name} is missing the repository URL`)
  assert(pkg.repository?.directory === directory, `${pkg.name} repository.directory must be "${directory}"`)
  assert(pkg.homepage && pkg.bugs?.url, `${pkg.name} is missing homepage/bugs metadata`)
  for (const field of ['os', 'cpu']) assert(Array.isArray(pkg[field]) && pkg[field].length, `${pkg.name} is missing ${field}`)
  assert(fs.existsSync(path.join(root, directory, 'README.md')), `${pkg.name} is missing README.md`)
  assert(fs.existsSync(path.join(root, directory, 'LICENSE')), `${pkg.name} is missing LICENSE`)
  const binary = path.join(root, directory, 'bin', 'mmdr')
  assert(fs.existsSync(binary), `${pkg.name} is missing bin/mmdr`)
  const diskMode = fs.statSync(binary).mode & 0o777
  assert(diskMode === EXPECTED_BINARY_MODE, `${directory}/bin/mmdr has mode ${diskMode.toString(8)}, expected 755`)
  console.log(`  ✓ ${pkg.name}@${pkg.version} (${directory}) binary mode 755`)
}

assert(rootPackage.publishConfig?.access === 'public', 'wrapper package must set publishConfig.access = "public"')
assert(rootPackage.repository?.url?.includes('github.com/okmanideep/mmdr-node'), 'wrapper is missing the repository URL')
assert(rootPackage.homepage && rootPackage.bugs?.url, 'wrapper is missing homepage/bugs metadata')
console.log(`  ✓ wrapper ${rootPackage.name}@${rootPackage.version} metadata complete`)

if (!dryRun) {
  const status = run('git', ['status', '--porcelain'], { capture: true }).stdout.trim()
  if (status && !allowDirty) fatal(`working tree is dirty; commit first (or pass --allow-dirty):\n${status}`)
  const head = run('git', ['rev-parse', '--short', 'HEAD'], { capture: true, allowFailure: true })
  assert(head.status === 0, 'no git commit to publish from (provenance requires a committed tree)')
  console.log(`  ✓ git HEAD ${head.stdout.trim()}`)
}

/**
 * Ask the registry whether this exact version is already published, so re-tags
 * and retried releases are idempotent instead of failing with E403.
 */
function isPublished (name, version) {
  const result = run(npm, ['view', `${name}@${version}`, 'version', '--prefer-online'], { capture: true, allowFailure: true })
  if (result.status === 0) return true
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  if (/E404|not found|404 Not Found|is not in this registry/i.test(output)) return false
  return false
}

function registryIntegrity (name, version) {
  const result = run(npm, ['view', `${name}@${version}`, 'dist.integrity', '--prefer-online'], { capture: true, allowFailure: true })
  if (result.status !== 0) return null
  const value = `${result.stdout ?? ''}`.trim().replace(/^['"]|['"]$/g, '')
  return value || null
}

function verifyPublishedIntegrity (entry) {
  const remote = registryIntegrity(entry.name, entry.version)
  assert(remote, `could not read registry integrity for ${entry.name}@${entry.version}`)
  assert(
    remote === entry.integrity,
    `${entry.name}@${entry.version} registry integrity ${remote} does not match local packed tarball ${entry.integrity}. ` +
      'npm versions are immutable; bump the version and repack instead of reusing published content.'
  )
  return remote
}

function sleep (milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

async function waitForPublishedIntegrity (entry, timeoutMs = 300000, intervalMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const remote = registryIntegrity(entry.name, entry.version)
    if (remote === entry.integrity) return remote
    if (remote) {
      assert(
        remote === entry.integrity,
        `${entry.name}@${entry.version} registry integrity ${remote} does not match local packed tarball ${entry.integrity}. ` +
          'npm versions are immutable; bump the version and repack instead of reusing published content.'
      )
    }
    await sleep(intervalMs)
  }
  fatal(`timed out waiting for ${entry.name}@${entry.version} registry integrity`)
}

function verifyOptionalDependenciesOnRegistry (entry, platformTarballs) {
  const dependencies = Object.entries(entry.packed.optionalDependencies ?? {})
  assert(dependencies.length > 0, `${entry.name}@${entry.version} has no optionalDependencies`)
  for (const [name, version] of dependencies) {
    assert(version === entry.version, `${entry.name}@${entry.version} pins ${name}@${version}; expected ${entry.version}`)
    const platform = platformTarballs.find((candidate) => candidate.name === name)
    assert(platform, `${entry.name}@${entry.version} references ${name}, which is not part of this release`)
    const remote = registryIntegrity(name, version)
    assert(remote, `optionalDependency ${name}@${version} does not resolve on the registry`)
    assert(
      remote === platform.integrity,
      `optionalDependency ${name}@${version} registry integrity ${remote} does not match packed tarball ${platform.integrity}`
    )
    console.log(`  ✓ optionalDependency ${name}@${version} resolves with matching integrity`)
  }
}

// ---------------------------------------------------------------------------
// 2. Tests
// ---------------------------------------------------------------------------
if (!skipTests) {
  step('Running npm test')
  run(npm, ['test'])
} else {
  console.log('\n▸ Skipping tests (--skip-tests)')
}

// ---------------------------------------------------------------------------
// 3. Pack once; publish.mjs reuses matching dist/ artifacts without rebuilding.
// ---------------------------------------------------------------------------
const manifestPath = path.join(dist, 'MANIFEST.json')

function distArtifactsCurrent () {
  if (!fs.existsSync(manifestPath)) return false
  try {
    const existing = readJson(manifestPath)
    if (existing.version !== rootPackage.version || !Array.isArray(existing.tarballs)) return false
    if (existing.tarballs.length !== platformPackages.length + 1) return false
    for (const entry of existing.tarballs) {
      const file = path.join(dist, entry.file)
      if (!fs.existsSync(file)) return false
      const packageDir = entry.name === rootPackage.name ? root : path.join(root, 'packages', entry.platform ?? '')
      const pkg = readJson(path.join(packageDir, 'package.json'))
      if (entry.sourceDigest !== packageSourceDigest(packageDir, pkg)) return false
    }
    return true
  } catch {
    return false
  }
}

const reuseArtifacts = distArtifactsCurrent()
if (reuseArtifacts) {
  step('Using already-packed artifacts from dist/ (no rebuild before publish)')
} else {
  step('Packing wrapper + platform packages once (npm run pack:all)')
  run(npm, ['run', 'pack:all'])
}

assert(fs.existsSync(manifestPath), 'pack:all did not write dist/MANIFEST.json')
const manifest = readJson(manifestPath)
assert(manifest.name === rootPackage.name, `MANIFEST name ${manifest.name} does not match ${rootPackage.name}`)
assert(manifest.version === rootPackage.version, `MANIFEST version ${manifest.version} does not match ${rootPackage.version}`)
assert(manifest.rendererCommit === RENDERER_COMMIT, `MANIFEST rendererCommit ${manifest.rendererCommit} does not match source ${RENDERER_COMMIT}`)
assert(manifest.rendererVersion === RENDERER_VERSION, `MANIFEST rendererVersion ${manifest.rendererVersion} does not match source ${RENDERER_VERSION}`)
assert(Array.isArray(manifest.tarballs), 'MANIFEST.tarballs is missing')

if (!dryRun && !allowDirty) {
  const status = run('git', ['status', '--porcelain'], { capture: true }).stdout.trim()
  if (status) fatal(`working tree is dirty after packing; commit the source and dist/MANIFEST.json before publishing (or pass --allow-dirty):\n${status}`)
}

// ---------------------------------------------------------------------------
// 4. Verify hashes, contents, and binary modes for every tarball
// ---------------------------------------------------------------------------
step('Verifying tarballs against MANIFEST.json')
const tarballs = manifest.tarballs.map((entry) => {
  const file = path.join(dist, entry.file)
  assert(fs.existsSync(file), `MANIFEST references a missing tarball: ${entry.file}`)
  const digest = sha256(file)
  const size = fs.statSync(file).size
  assert(entry.sha256 === digest, `${entry.file} sha256 ${digest} does not match MANIFEST ${entry.sha256}`)
  assert(entry.size === size, `${entry.file} size ${size} does not match MANIFEST ${entry.size}`)
  const names = tarNames(file)
  const packed = packedManifest(file)
  assert(packed.name === entry.name, `${entry.file} contains ${packed.name}, MANIFEST says ${entry.name}`)
  assert(packed.version === entry.version, `${entry.file} contains ${packed.version}, MANIFEST says ${entry.version}`)
  assert(entry.version === rootPackage.version, `${entry.file} version ${entry.version} != ${rootPackage.version}`)
  const packageDir = entry.name === rootPackage.name ? root : path.join(root, 'packages', entry.platform ?? '')
  const pkg = readJson(path.join(packageDir, 'package.json'))
  const sourceDigest = packageSourceDigest(packageDir, pkg)
  assert(entry.sourceDigest === sourceDigest, `${entry.file} was not packed from the current source tree (MANIFEST sourceDigest ${entry.sourceDigest} != ${sourceDigest}); run npm run pack:all`)
  return { ...entry, path: file, names, packed, integrity: integrityFile(file) }
})

const rootTarball = tarballs.find((entry) => entry.name === rootPackage.name)
assert(rootTarball, `MANIFEST has no entry for the wrapper ${rootPackage.name}`)
for (const required of [
  'package/package.json',
  'package/src/index.js',
  'package/types/index.d.ts',
  'package/fonts/JetBrainsMono-Regular.ttf',
  'package/fonts/OFL.txt',
  'package/fonts/SHA256SUMS',
  'package/README.md',
  'package/LICENSE',
  'package/THIRD_PARTY_NOTICES.md'
]) {
  assert(rootTarball.names.includes(required), `wrapper tarball is missing ${required}`)
}
for (const forbidden of ['package/test/', 'package/scripts/', 'package/packages/', 'package/plan.md', 'package/node_modules/', 'package/HANDOFF.md', 'package/dist/']) {
  assert(!rootTarball.names.some((name) => name === forbidden.slice(0, -1) || name.startsWith(forbidden)), `wrapper tarball unexpectedly contains ${forbidden}`)
}
for (const [name, pinned] of Object.entries(rootTarball.packed.optionalDependencies ?? {})) {
  const platform = platformPackages.find((entry) => entry.pkg.name === name)
  assert(platform, `wrapper tarball references unknown optional dependency ${name}`)
  assert(pinned === platform.pkg.version, `wrapper tarball pins ${name}@${pinned}, platform package is ${platform.pkg.version}`)
}
assert(
  Object.keys(rootTarball.packed.optionalDependencies ?? {}).length === platformPackages.length,
  'wrapper tarball optionalDependencies do not cover every platform package'
)
console.log(`  ✓ ${rootTarball.file} sha256 ok (${rootTarball.files ?? rootTarball.names.length} files, no tests/scripts/dist)`)

for (const { directory, pkg } of platformPackages) {
  const entry = tarballs.find((candidate) => candidate.name === pkg.name)
  assert(entry, `MANIFEST has no entry for ${pkg.name}`)
  assert(entry.packed.name === pkg.name, `${entry.file} contains ${entry.packed.name}, expected ${pkg.name}`)
  assert(entry.names.includes('package/bin/mmdr'), `${entry.file} is missing bin/mmdr`)
  assert(entry.names.includes('package/package.json'), `${entry.file} is missing package.json`)
  assert(entry.names.includes('package/README.md'), `${entry.file} is missing README.md`)
  assert(entry.names.includes('package/LICENSE'), `${entry.file} is missing LICENSE`)

  const binEntry = tarListing(entry.path).find((member) => member.member === 'package/bin/mmdr')
  assert(binEntry, `${entry.file} has no bin/mmdr tar entry`)
  const packedMode = modeFromPermissions(binEntry.mode)
  assert(packedMode === EXPECTED_BINARY_MODE, `${entry.file} packs bin/mmdr as ${binEntry.mode} (${packedMode.toString(8)}), expected -rwxr-xr-x (755)`)

  const diskBinary = path.join(root, directory, 'bin', 'mmdr')
  const diskMode = fs.statSync(diskBinary).mode & 0o777
  assert(diskMode === EXPECTED_BINARY_MODE, `${directory}/bin/mmdr on disk has mode ${diskMode.toString(8)}, expected 755`)
  const binarySha = sha256(diskBinary)
  assert(entry.binarySha256 === binarySha, `${entry.file} binarySha256 ${binarySha} does not match MANIFEST ${entry.binarySha256}`)
  assert(entry.binaryMode === '755', `${entry.file} MANIFEST binaryMode is ${entry.binaryMode}, expected "755"`)
  assert(entry.packed.os?.[0] === pkg.os[0] && entry.packed.cpu?.[0] === pkg.cpu[0], `${entry.file} os/cpu metadata drifted from ${directory}/package.json`)
  assert(entry.packed.publishConfig?.access === 'public', `${entry.file} is missing publishConfig.access = "public"`)
  // The packed binary must be byte-identical to the committed one.
  const extractedSha = sha256FromTar(entry.path, 'package/bin/mmdr')
  assert(extractedSha === binarySha, `${entry.file} packs a different binary than ${directory}/bin/mmdr`)
  console.log(`  ✓ ${entry.file} sha256 ok, bin/mmdr 755, binary sha256 ${binarySha.slice(0, 12)}…`)
}

function sha256FromTar (tarball, member) {
  const raw = execFileSync('tar', ['-xzOf', tarball, member], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
  return createHash('sha256').update(raw).digest('hex')
}

// Font digests, if the MANIFEST records them, must match the committed font.
if (manifest.font?.sha256) {
  const fontPath = path.join(root, manifest.font.file)
  assert(fs.existsSync(fontPath), `MANIFEST font ${manifest.font.file} is missing`)
  assert(sha256(fontPath) === manifest.font.sha256, `${manifest.font.file} sha256 does not match MANIFEST`)
  console.log(`  ✓ font ${manifest.font.file} sha256 matches MANIFEST`)
}

// ---------------------------------------------------------------------------
// 5. Publish: platform packages first, wrapper last
// ---------------------------------------------------------------------------
const publishTargets = [
  ...tarballs.filter((entry) => entry.name !== rootPackage.name),
  tarballs.find((entry) => entry.name === rootPackage.name)
]

const access = ['--access', 'public']
const provenance = provenanceEnabled ? ['--provenance'] : []
const otp = otpArg ? [`--otp=${otpArg}`] : []
if (!dryRun && !provenanceEnabled) {
  console.log('\n  note: publishing without --provenance (local run). CI (GitHub Actions) publishes with provenance.')
}

step('Checking registry state and published tarball integrity')
const pending = []
for (const entry of publishTargets) {
  if (!isPublished(entry.name, entry.version)) {
    console.log(`  → ${entry.name}@${entry.version} not published yet (local integrity ${entry.integrity.slice(0, 24)}…)`)
    pending.push(entry)
    continue
  }
  const remote = verifyPublishedIntegrity(entry)
  console.log(`  ✓ ${entry.name}@${entry.version} already published with matching integrity ${remote.slice(0, 24)}… — skipping`)
}
if (pending.length === 0) {
  console.log(`\nNothing to publish; ${rootPackage.name}@${rootPackage.version} is already fully released and integrity-verified.`)
}
if (!dryRun && pending.length > 0) {
  const auth = run(npm, ['whoami'], { capture: true, allowFailure: true })
  if (auth.status !== 0) {
    fatal(
      'npm is not authenticated. Authenticate before a real publish:\n' +
      '  npm login                    # interactive browser login (2FA/OTP if enabled)\n' +
      '  npm whoami                   # must print the npm account that owns @okmanideep\n' +
      'In CI use npm trusted publishing (id-token: write) — see RELEASE.md. Long-lived\n' +
      '2FA-bypassing tokens are restricted by npm, so there is no recommended token path.\n' +
      'Scoped packages publish as @okmanideep/* (user scope, already owned by okmanideep).\n' +
      'Run `node scripts/publish.mjs --dry-run` to validate everything without auth.'
    )
  }
  console.log(`  ✓ npm authenticated as ${auth.stdout.trim()}`)
}

if (!dryRun && pending.length > 0) {
  if (interactive) {
    console.log('  interactive terminal detected: npm can print its browser/passkey auth URL')
  } else if (!otpArg) {
    console.log(
      '\n  note: no TTY and no --otp. Accounts with passkey/WebAuthn 2FA must approve publishing\n' +
      '  in a browser; npm only prints that URL when it has a terminal. Run this script from\n' +
      '  Terminal.app/iTerm (or pass --otp=<code> if the account also has a TOTP factor).'
    )
  }
}

step(dryRun ? 'Publishing (dry run, in dependency order)' : 'Publishing (in dependency order)')
for (const entry of pending) {
  if (!dryRun && entry.name === rootPackage.name) {
    step('Checking wrapper optionalDependencies resolve on the registry')
    verifyOptionalDependenciesOnRegistry(entry, tarballs.filter((candidate) => candidate.name !== rootPackage.name))
  }
  const flags = dryRun ? ['--dry-run'] : [...provenance, ...otp, '--tag', distTag]
  // Absolute path: a relative tarball path is mis-parsed as a git spec by npm.
  const args = ['publish', entry.path, ...flags, ...access]
  console.log(`  → npm publish ${path.join('dist', entry.file)} ${flags.join(' ')} ${access.join(' ')}`.replace(/\s+/g, ' '))
  // Interactive runs must inherit the terminal so npm prints (and waits on) the
  // web/passkey auth URL instead of masking it behind a pipe.
  const capture = dryRun || !interactive
  const result = run(npm, args, { capture, allowFailure: true })
  if (result.status !== 0) {
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
    const hints = []
    if (/Two-factor authentication or granular access token with bypass 2fa/i.test(output)) {
      hints.push(
        'The registry requires 2FA on the publishing account. Enable it once:',
        '  npmjs.com -> Account -> Two-Factor Authentication -> Enable 2FA',
        '  -> "Authorization and Publishing" (auth-and-writes), then re-run with:',
        '  node scripts/publish.mjs --otp=<fresh 6-digit code>',
        '(a granular token with bypass 2FA also satisfies npm, but npm restricts those)'
      )
    }
    if (/EOTP|one-time pass/i.test(output)) {
      hints.push(
        '2FA is required. If the account uses a passkey (no TOTP codes), re-run from a real',
        'terminal so npm prints https://www.npmjs.com/auth/cli/<id> and approve it there, or',
        'pass --otp=<TOTP code> if the account also has an authenticator app factor.'
      )
    }
    if (/E404|E403|cannot publish over existing version|EPUBLISHCONFLICT/i.test(output)) {
      hints.push('Check `npm whoami` (must own @okmanideep), `npm access list packages okmanideep`, and whether this version is already published.')
    }
    fatal(
      `${entry.name}@${entry.version} publish step failed.` +
      (hints.length ? `\n  ${hints.join('\n  ')}` : '') +
      `\n${output.trim()}`
    )
  }
  if (!capture) {
    console.log(`  ✓ ${entry.name}@${entry.version} published`)
  } else {
    const printed = `${result.stdout ?? ''}${result.stderr ?? ''}`
      .split('\n')
      .filter((line) => /notice|publish|provenance|Tarball|integrity/i.test(line))
      .slice(0, 12)
      .join('\n')
    if (printed) console.log(printed.replace(/^/gm, '    '))
    console.log(`  ✓ ${entry.name}@${entry.version} ${dryRun ? 'verified (dry run)' : 'published'}`)
  }
  if (!dryRun) {
    const remote = await waitForPublishedIntegrity(entry)
    console.log(`  ✓ registry integrity matches packed tarball: ${remote}`)
  }
}

console.log(`\n${dryRun ? 'Dry run complete' : 'Release complete'} — ${rootPackage.name}@${rootPackage.version}`)
console.log('Artifacts (dist/):')
for (const entry of tarballs) {
  console.log(`  ${entry.file}  ${entry.size} bytes  sha256=${entry.sha256}`)
}
if (dryRun) {
  console.log('\nNo packages were uploaded. A real release (in this order) is:')
  for (const entry of pending.length ? pending : publishTargets) {
    console.log(`  npm publish dist/${entry.file}${provenanceEnabled ? ' --provenance' : ''}${otpArg ? ' --otp=<code>' : ''} --access public --tag ${distTag}`)
  }
  console.log('\nAuth is required for the real run; see RELEASE.md (npm login with 2FA/OTP, trusted publishing in CI).')
}
