# Releasing `mmdr-node`

Three packages ship from this repository at the same version (`1.0.2` today):

| Order | Package | Directory | Scope |
|:--|:--|:--|:--|
| 1 | `@okmanideep/darwin-arm64` | `packages/darwin-arm64` | user scope |
| 2 | `@okmanideep/linux-x64-gnu` | `packages/linux-x64-gnu` | user scope |
| 3 | `mmdr-node` (wrapper) | repository root | unscoped |

Platform packages **must** be published first: the wrapper pins them with exact
`optionalDependencies`, so an early wrapper publish produces an installable
package with an unresolvable native dependency.

## Release notes

### 1.0.1 drift and why 1.0.2 exists

Published `mmdr-node@1.0.1` does **not** match the earlier local `1.0.1`
tarballs. The registry wrapper includes `themeVariables.fontSize` support and
updated `types/index.d.ts`/README, while both platform packages were rebuilt
separately: the registry `@okmanideep/linux-x64-gnu` binary is
`6a3aab34…` (earlier local dist `e5f2aa11…`), and
`@okmanideep/darwin-arm64` differed in size/Mach-O flags (`7,762,368` vs
`7,567,136` bytes canonical at `6fa90cdf…`). Version `1.0.1` was reused for
different content and npm will not allow republishing it.

**Consumers should use `1.0.2`.** `1.0.1` should be treated as drifted
historical content. The canonical `1.0.2` sources combine the registry wrapper
with `fontSize` support and the current native binaries from commit `f7c9848`
(renderer `802e2925b69a2b8d74ea7e4220413658228580c4`, version `0.3.1`):
darwin-arm64 `6fa90cdf893ba558ad7151c001baaa4eeeba70528d5648956e4fc16febfe6106`,
linux-x64-gnu `6a3aab34bd9ef20d22b8163632264bab4c115899d30e3bd7e340c97b4ba39eeb`.

The release driver now packs once and reuses those exact `dist/` tarballs
(verifying each tarball against the current source tree via `sourceDigest`).
`dist/MANIFEST.json` records every tarball sha256 + SRI integrity, binary
sha256, font sha256, and renderer commit/version. Before skipping an already
published version it compares `npm view <pkg>@<version> dist.integrity` with the
packed tarball and fails on mismatch; after publishing it verifies the same
digest from the registry. All three package versions must be equal.

## Current state

- Scope resolved: the platform packages publish as `@okmanideep/*`, the npm user
  scope of the authenticated account (`npm whoami` → `okmanideep`). No npm
  organization is required, and nothing needs to be registered on npmjs.com
  before the first publish. The registry confirmed all three names are free
  (`404`) before this rename.
- `package.json` / `packages/*/package.json` metadata is complete: repository
  (`okmanideep/mmdr-node`, with `directory` for subpackages), homepage, bugs,
  author, keywords, and `publishConfig.access = "public"`.
- `scripts/publish.mjs` runs tests, packs once (or reuses matching `dist/`
  artifacts without rebuilding), verifies tarballs against `dist/MANIFEST.json`
  (sha256, sizes, source digest, packed package.json, `bin/mmdr` mode `755`,
  binary bytes), asserts all three versions are equal, then publishes platform
  packages first and the wrapper last. Versions already on the registry are
  skipped only after their `dist.integrity` matches the local tarball; a
  mismatch fails loudly (no silent reuse of drifted content). After each real
  publish the registry integrity is verified again.
- `.github/workflows/release.yml` publishes on `v*` tags with trusted
  publishing (`id-token: write`).
- `npm test`, `npm run pack:all`, and `node scripts/publish.mjs --dry-run` pass.

Version `1.0.0` and `1.0.1` of all three packages are published to npm.
`1.0.1` had wrapper/platform drift as described above, so `1.0.2` is the next
release and the version consumers should install. Before 2FA was enabled, an attempted publish returned `403` from the
registry —

```text
npm error 403 403 Forbidden - PUT https://registry.npmjs.org/@okmanideep%2fdarwin-arm64 -
Two-factor authentication or granular access token with bypass 2fa enabled is required to publish packages.
```

So the registry now requires 2FA on the publishing account (or a granular token
with bypass 2FA, which npm restricts). Enabling 2FA is the remaining human step:
see [2FA](#2fa). No package was created by that attempt.

## 1. First publish

```bash
cd mmdr-node

# 0. No auth needed for any of these.
npm test
npm run pack:all                    # dist/*.tgz + dist/MANIFEST.json
node scripts/publish.mjs --dry-run  # tests + verify + `npm publish --dry-run` x3

# 1. Confirm the account and scope.
npm login
npm whoami                          # okmanideep
npm profile get two-factor auth     # must not be "disabled"; see "2FA" below

# 2. Publish in dependency order (the script enforces it).
#    Run this in Terminal.app / iTerm: npm prints a passkey approval URL for each
#    package. Approve each one in the browser with 1Password.
node scripts/publish.mjs
```

`scripts/publish.mjs` refuses to run when the git tree is dirty, when versions
disagree, when a binary is not mode `755`, when a `MANIFEST.json` digest does not
match its tarball, or when npm is unauthenticated. If a single package publish
fails, the script stops before the wrapper is published, so a missing platform
package can never make the wrapper installable-but-broken.

Verify afterwards:

```bash
npm view @okmanideep/darwin-arm64@1.0.2 dist.integrity
npm view @okmanideep/linux-x64-gnu@1.0.2 dist.integrity
npm view mmdr-node@1.0.2 dist.integrity optionalDependencies
npm access list packages okmanideep    # @okmanideep/* should be listed as read-write
npm run verify:registry                # compares all three registry digests to dist/
```

End-to-end registry install check from a scratch directory:

```bash
mkdir -p /tmp/mmdr-consumer && cd /tmp/mmdr-consumer
npm init -y
npm install --ignore-scripts mmdr-node@1.0.2
node --input-type=module -e "import { renderMermaid } from 'mmdr-node'; console.log((await renderMermaid('flowchart TD\n A-->B')).length)"
```

### 2FA: passkey accounts publish through the browser flow

`okmanideep` has 2FA enabled in **auth-and-writes** mode with a **passkey in
1Password** (WebAuthn), not a TOTP authenticator. That changes how a publish is
approved:

- `npm publish --otp=<code>` cannot work, because npm only accepts 6-digit TOTP
  codes there and a passkey produces no code.
- In a **real terminal**, npm prints an approval URL and waits:

  ```text
  Authenticate your account at:
  https://www.npmjs.com/auth/cli/<uuid>
  Press ENTER to open in the browser...
  ```

  Open it (or press ENTER), approve with the 1Password passkey, and npm resumes
  and publishes. Each `npm publish` gets its own URL, so expect one approval per
  package (three for a full release).
- npm masks that URL when stdout is not a TTY, and then fails with `EOTP` and no
  usable link. So run the release from **Terminal.app / iTerm**, never from a
  captured, piped, or agent shell.

`scripts/publish.mjs` detects a TTY and inherits it for publish steps (so the
URL is printed and the flow stays alive); `--interactive` / `--no-interactive`
force the behaviour. The script is idempotent, so an interrupted or expired
approval can be retried without re-publishing approved packages.

> Want `--otp` to work headlessly? Add an authenticator-app (TOTP) factor to the
> npm account; 1Password can generate TOTP codes. Then
> `node scripts/publish.mjs --otp=<code>` works from any shell. Bypass-2FA
> granular tokens are no longer honoured for publishing, and trusted publishing
> cannot bootstrap the very first publish (a trusted publisher can only be bound
> to an existing package).

### Releasing again after the first publish

1. Bump `version` in `package.json`, `packages/*/package.json`, the exact
   `optionalDependencies` pins in the wrapper, `package-lock.json`, and version
   strings in `README.md`, `RELEASE.md`, `HANDOFF.md`, and `packages/*/README.md`.
   (`src/platform.js` reads the wrapper version from `package.json`.)
2. `npm run pack:all` once. It rewrites `dist/*.tgz` and `dist/MANIFEST.json`
   (tarball sha256 + integrity, native binary sha256, source digest, renderer
   commit/version, font sha256). Commit both the source changes and
   `dist/MANIFEST.json`; do not edit files after packing.
3. `node scripts/publish.mjs --dry-run` reuses the packed `dist/` artifacts (it
   only repacks if missing/stale), verifies them, and runs
   `npm publish --dry-run` in dependency order.
4. Commit, then either `git tag v<version> && git push origin v<version>` (CI)
   or `node scripts/publish.mjs` locally. The driver publishes those exact
   tarballs and checks registry integrity against them; `npm run verify:registry`
   can re-check afterwards.
5. npm does not allow re-publishing an existing version; published versions can
   only be deprecated (`npm deprecate <pkg>@<version> "msg"`). Unpublishing is
   limited to a 72-hour window and is not a release strategy. If a published
   version's integrity does not match the local tarball, bump the version
   instead of trying to overwrite it.

## 2. Authentication options

npm has tightened long-lived credentials: **tokens that bypass 2FA are
restricted**, so a token is no longer a supported way to publish from CI for
most accounts. Use interactive login locally and trusted publishing in CI.

### A. Interactive `npm login` + OTP (local publishes) — primary

```bash
npm login                        # browser flow
npm whoami                       # okmanideep
node scripts/publish.mjs       # approve the printed auth URL per package
```

The session token lives in `~/.npmrc` (keychain-aware) and expires. Do not copy
it into CI secrets. 2FA (auth-and-writes) must be enabled on the account, or npm
rejects the publish with `403 ... 2FA ... required`.

### B. Trusted publishing (GitHub Actions) — primary for CI

No stored secret: GitHub issues a short-lived OIDC token, npm verifies the
workflow identity, and provenance attestations are produced automatically.

1. After the first manual publish, open each package on npmjs.com →
   **Settings** → **Trusted Publisher** → GitHub Actions:
   - Organization/user: `okmanideep`
   - Repository: `mmdr-node`
   - Workflow filename: `release.yml`
   - Environment: leave empty (the workflow defines none)
   Configure it for `@okmanideep/darwin-arm64`, `@okmanideep/linux-x64-gnu`, and
   `mmdr-node`.
2. The workflow already has `permissions: id-token: write`, installs npm
   `>= 11.5.1` (minimum for trusted publishing), and verifies
   `v<package.json version> == tag` before publishing.
3. Release:

   ```bash
   git tag v1.0.2
   git push origin v1.0.2
   ```

   A manual `workflow_dispatch` run defaults to `dry_run: true`, so it can be
   exercised before the tag exists.

### C. `NPM_TOKEN` (legacy fallback, may not work)

The registry's error message allows "a granular access token with bypass 2fa
enabled", but npm restricts creating and using those tokens, so treat this as
unsupported: if you have a permitted token, `export NODE_AUTH_TOKEN=npm_...`
before running the publish script. Otherwise use A (local) or B (CI). The workflow still detects
`secrets.NPM_TOKEN` (see `.github/workflows/release.yml`) so an existing,
permitted token keeps working:

```bash
gh secret set NPM_TOKEN --repo okmanideep/mmdr-node   # only if you have a permitted token
```

Do not treat this as the plan of record; if npm rejects the token, remove the
secret and use trusted publishing. Never publish with a token from a laptop.

## 3. Scope: why `@okmanideep/*`

The original scaffold used `@mmdr-node/*`, which requires an npm organization
to exist and be owned by the publisher. That organization was never created, so
the registry returned `404` for `@mmdr-node/*` and the first publish would have
failed with `E404`/`E403`.

Since the authenticated account is `okmanideep`, the packages now use the user
scope `@okmanideep/*`. A user scope is automatically owned by that user and can
publish public packages immediately — no org creation, no npmjs.com setup.

- Verify ownership: `npm org ls okmanideep` → `okmanideep - owner`, or check
  that `npm access list packages` works for the account.
- The scope appears in: `packages/*/package.json` (`name`),
  `package.json#optionalDependencies`, `package-lock.json`,
  `src/platform.js` (`SUPPORTED_PLATFORMS`), `README.md`, `RELEASE.md`,
  `packages/*/README.md`, `test/options.test.js`, and `scripts/publish.mjs`
  output text. `scripts/publish.mjs` enforces that the wrapper's
  `optionalDependencies` exactly match the platform package names and versions
  that are actually packed, so a partial rename fails the dry run.

### If you ever move to an org scope (e.g. `@mmdr-node/*`)

1. Create the free public org on npmjs.com (<https://www.npmjs.com/org/create>)
   and confirm `npm org ls mmdr-node` lists you as `owner`.
2. Rename the scoped packages and every reference listed above (the rename is
   mechanical: `@okmanideep/` → `@mmdr-node/` in those files).
3. Re-link the local platform package and re-verify:

   ```bash
   rm -rf node_modules/@okmanideep && mkdir -p node_modules/@mmdr-node
   ln -sfn ../../packages/darwin-arm64 node_modules/@mmdr-node/darwin-arm64
   npm test && npm run pack:all && node scripts/publish.mjs --dry-run
   ```

4. Publish new versions; a renamed scope is a different package, so already
   published `@okmanideep/*` versions must be deprecated, not moved.

The wrapper package name `mmdr-node` is unscoped and unaffected by either path.

## 4. What the dry run proves

`node scripts/publish.mjs --dry-run` executes, in order:

1. Preflight: matching versions (`1.0.2`) across the wrapper and both platform
   packages, exact `optionalDependencies` pins, `publishConfig.access` on all
   three, `repository`/`homepage`/`bugs`, `os`/`cpu` metadata, and binary mode
   `755` on disk.
2. `npm test` (26 tests: render, options, security, package contents).
3. Pack once (or reuse existing matching `dist/*.tgz` + `dist/MANIFEST.json`
   without rebuilding) — `dist/MANIFEST.json` records tarball sha256/integrity,
   `sourceDigest`, binary sha256, font sha256, and renderer commit/version.
4. Tarball verification: sha256 and size of each tarball match `MANIFEST.json`;
   each tarball's `sourceDigest` matches the current source tree; the packed
   `package/package.json` matches the source; `bin/mmdr` inside each platform
   tarball is `-rwxr-xr-x` (755) and byte-identical to the committed binary
   (sha256 matches `MANIFEST.json#binarySha256`); the wrapper tarball contains
   sources, types, fonts, licenses, README, `THIRD_PARTY_NOTICES.md`, and
   excludes tests, scripts, `packages/`, `plan.md`, `HANDOFF.md`, and `dist/`;
   the font sha256 matches `MANIFEST.json`.
5. Registry check: every exact version is looked up (`npm view <pkg>@<version>`);
   already-published versions are skipped only if their `dist.integrity` equals
   the local packed tarball, otherwise the run fails; unpublished versions are
   published and then re-checked against the registry integrity.
6. `npm publish --dry-run --access public` for each package in dependency order
   (nothing is uploaded and no auth is needed).

It does **not** prove: registry-side authorization for the scope, 2FA/OTP
handling, `--provenance` attestation validity (needs CI/OIDC), or
published-registry cross-platform lockfile behaviour (still unverified — see
`HANDOFF.md`).

## 5. Troubleshooting

| Symptom | Cause / fix |
|:--|:--|
| `npm whoami` → `ENEEDAUTH` | Not logged in (or the session expired): `npm login`. |
| `E404` / `E403` on `@okmanideep/<pkg>` | The logged-in account is not `okmanideep`, the package name is taken, or you lack publish rights: re-run `npm login`, `npm whoami`, `npm access list packages okmanideep`. |
| `E402 Payment Required` | Package published as private. Keep `publishConfig.access = "public"` and `--access public`. |
| `403 ... Two-factor authentication or granular access token with bypass 2fa enabled is required to publish packages` | 2FA is disabled on the account. Enable *Authorization and Publishing* at npmjs.com (see [2FA](#2fa-required-before-the-first-publish)), then publish with `--otp=<code>`. |
| `EOTP` with no URL | npm had no terminal, so it could not print the passkey/browser approval URL. Re-run `scripts/publish.mjs` from Terminal.app/iTerm, or pass `--otp=<code>` if the account has a TOTP factor. |
| `EOTP` with an auth URL | Open the link, approve with the passkey; npm continues automatically. If the code expired, just re-run — published versions are skipped. |
| `EPUBLISHCONFLICT` / `E403 cannot publish over existing version` | Version already published. Bump the version; versions cannot be reused. |
| Provenance errors locally | Local `--provenance` has no attestation service; `scripts/publish.mjs` only enables it on GitHub Actions unless you pass `--provenance` explicitly. |
| Trusted publishing rejected in CI | Package's trusted publisher must match repo `okmanideep/mmdr-node`, workflow `release.yml`, npm `>= 11.5.1`, and `id-token: write`. |
| Token-based CI publish fails | Expected after npm's 2FA-bypass restriction: drop `NPM_TOKEN` and use trusted publishing. |
| Wrapper installed but `NATIVE_PACKAGE_MISSING` | The platform package for that os/cpu/libc was not published, or the install used `--omit=optional`. |
