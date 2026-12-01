# Releasing `mmdr-node`

Three packages ship from this repository at the same version (`1.0.0` today):

| Order | Package | Directory | Registry name |
|:--|:--|:--|:--|
| 1 | `@mmdr-node/darwin-arm64` | `packages/darwin-arm64` | scoped |
| 2 | `@mmdr-node/linux-x64-gnu` | `packages/linux-x64-gnu` | scoped |
| 3 | `mmdr-node` (wrapper) | repository root | unscoped |

Platform packages **must** be published first: the wrapper pins them with exact
`optionalDependencies`, so an early wrapper publish produces an installable
package with an unresolvable native dependency.

## Current state (ready, blocked only on npm auth)

Everything in this repository is prepared:

- `package.json` metadata for all three packages (repository, homepage, bugs,
  author, keywords, `publishConfig.access = "public"`).
- `scripts/publish.mjs` — tests, packs, verifies tarballs/MANIFEST/binary modes,
  then publishes platform packages first and the wrapper last.
- `.github/workflows/release.yml` — tag-driven release with trusted publishing.
- `npm test`, `npm run pack:all`, and `node scripts/publish.mjs --dry-run` all
  pass locally.

Two human steps remain. Neither can be done by a tool or CI:

1. **npm authentication.** The CLI on the dev machine is unauthenticated
   (`npm whoami` → `ENEEDAUTH`). Run `npm login` (or export a token, below).
2. **`@mmdr-node` scope ownership.** The scope does not exist yet — the registry
   returns `404` for `@mmdr-node/*`. A scope is created by creating the npm
   organization `mmdr-node` (or by publishing under a user scope). See
   [Scope ownership](#scope-ownership-mmdr-node-vs-okmanideep).

## 1. First publish (manual, recommended for the first time)

```bash
cd mmdr-node

# 0. Sanity: no auth needed for any of these.
npm test
npm run pack:all                    # dist/*.tgz + dist/MANIFEST.json
node scripts/publish.mjs --dry-run  # tests + verify + `npm publish --dry-run` x3

# 1. Authenticate (interactive; needs 2FA/OTP).
npm login
npm whoami                          # prints your npm username
npm org ls mmdr-node                # 404/E404 is expected until the org exists

# 2. Log into npmjs.com and create the organization (one-time):
#    https://www.npmjs.com/org/create   → name: mmdr-node, plan: free
#    If you would rather not create an org, see the rename path below.

# 3. Publish in dependency order (the script enforces it).
node scripts/publish.mjs --tag latest
```

`scripts/publish.mjs` refuses to publish when the git tree is dirty, when
versions disagree, when a binary is not mode `755`, when a `MANIFEST.json`
digest does not match the tarball it describes, or when npm is unauthenticated —
so a failed step cannot leave a half-published release without a clear error.

Verify afterwards:

```bash
npm view @mmdr-node/darwin-arm64@1.0.0 dist.integrity
npm view @mmdr-node/linux-x64-gnu@1.0.0 dist.integrity
npm view mmdr-node@1.0.0 dist.integrity optionalDependencies
```

Those `dist.integrity` values must correspond to the `sha256` entries in
`dist/MANIFEST.json` (integrity is sha512/base64, the manifest records sha256, so
compare by reinstalling rather than by string equality — see below).

End-to-end registry install check (from a scratch directory):

```bash
mkdir /tmp/mmdr-consumer && cd /tmp/mmdr-consumer
npm init -y
npm install --ignore-scripts mmdr-node@1.0.0
node --input-type=module -e "import { renderMermaid } from 'mmdr-node'; console.log((await renderMermaid('flowchart TD\n A-->B')).length)"
```

### Releasing again after the first publish

1. Bump `version` in `package.json`, `packages/*/package.json`, the exact
   `optionalDependencies` pins in the wrapper, and the version strings in
   `dist/MANIFEST.json`, `README.md`, `HANDOFF.md`, `packages/*/README.md`,
   `src/platform.js` (the `NATIVE_PACKAGE_MISSING` message) if the version is
   hard-coded there.
2. `npm run pack:all && node scripts/publish.mjs --dry-run`
3. Commit, tag `v<version>`, push the tag (CI path) or run
   `node scripts/publish.mjs` locally.
4. npm does not allow re-publishing an existing version; published versions can
   only be deprecated (`npm deprecate <pkg>@<version> "msg"`). Unpublishing is
   restricted to a 72-hour window and is not a release strategy.

## 2. Authentication options

### A. Interactive `npm login` (dev machine, first publish)

```bash
npm login          # browser + OTP, stores a token in ~/.npmrc (keychain-aware)
npm whoami
```

Recommended account hardening: enable 2FA on npmjs.com. Publishing scoped public
packages with 2FA prompts in the terminal (`--otp=123456`) or via a
2FA-bypassing automation token.

### B. Granular / automation token (`NPM_TOKEN`, CI fallback)

1. npmjs.com → **Access Tokens** → **Generate New Token** → *Granular Access
   Token* → **Read and write**.
2. Scope it to *All packages* (the packages do not exist yet, so per-package
   selection is impossible on the first publish) and enable **Bypass 2FA**
   (needed for unattended CI). Classic *Automation* tokens also work.
3. Use it locally without `npm login`:

   ```bash
   export NODE_AUTH_TOKEN=npm_xxxxxxxxxxxxxxxx
   npm whoami                       # should print your npm username
   node scripts/publish.mjs --tag latest
   ```

4. Use it in GitHub Actions:

   ```bash
   gh secret set NPM_TOKEN --repo okmanideep/mmdr-node   # paste the token
   ```

   The workflow auto-detects `secrets.NPM_TOKEN` and configures
   `//registry.npmjs.org/:_authToken`. Rotate/delete the secret once trusted
   publishing works; a token is a long-lived credential.

### C. Trusted publishing (preferred once the packages exist)

GitHub OIDC, no secret, provenance attestations, short-lived credentials:

1. npmjs.com → package → **Settings** → **Trusted Publisher** → GitHub Actions:
   - Organization/user: `okmanideep`
   - Repository: `mmdr-node`
   - Workflow filename: `release.yml`
   - Environment: *(leave empty; the workflow defines none)*
   Repeat for all three packages (it can only be configured after each package
   exists, i.e. after the first manual publish).
2. The workflow already declares `permissions: id-token: write`, uses
   `actions/setup-node`, and upgrades npm to `>= 11.5.1` (the minimum for
   trusted publishing).
3. Release by tag:

   ```bash
   git tag v1.0.0
   git push origin v1.0.0
   ```

   The workflow re-checks `v1.0.0 == package.json#version`, runs the full test
   suite, packs and verifies both tarballs and `MANIFEST.json`, then publishes
   platform packages first and the wrapper last with
   `--access public --provenance`. A manual `workflow_dispatch` run defaults to
   `dry_run: true`.

   Do **not** add `registry-url` to `setup-node` while using trusted publishing
   without a token: it writes an `.npmrc` that references `${NODE_AUTH_TOKEN}`,
   and npm fails when that variable is empty. The workflow configures auth
   explicitly instead.

## 3. Scope ownership: `@mmdr-node` vs `@okmanideep/*`

The `@mmdr-node` scope is not derived from the GitHub account — an npm user or
organization must own it.

- **Create the organization (matches all current metadata):**
  1. Sign in to npmjs.com, then open <https://www.npmjs.com/org/create>.
  2. Choose a **free public** org named exactly `mmdr-node`.
  3. Confirm: `npm org ls mmdr-node` (you should be listed as `owner`), and the
     org page shows no packages yet.
  4. Publish (`node scripts/publish.mjs`). Access must stay public; the packages
     set `publishConfig.access = "public"` and the script passes
     `--access public`, so free-org private-package limits do not apply.

- **Alternative: publish under the user scope `@okmanideep/*`** (no org needed,
  works immediately after `npm login` as `okmanideep`). This is a coordinated
  rename, because the scope appears in the wrapper's optional dependencies, the
  resolver, and docs:

  ```bash
  # 1. Rename packages and update every reference.
  #    packages/darwin-arm64/package.json   name -> @okmanideep/darwin-arm64
  #    packages/linux-x64-gnu/package.json  name -> @okmanideep/linux-x64-gnu
  #    package.json                         optionalDependencies keys
  #    src/platform.js                      SUPPORTED_PLATFORMS[].package
  #    package-lock.json                    optionalDependencies keys
  #    README.md, HANDOFF.md, packages/*/README.md, test/options.test.js,
  #    scripts/publish.mjs (error text), types/index.d.ts if mentioned
  # 2. Re-install the local link and re-verify:
  #      rm -rf node_modules/@mmdr-node && mkdir -p node_modules/@okmanideep
  #      ln -sfn ../../packages/darwin-arm64 node_modules/@okmanideep/darwin-arm64
  #      npm install --package-lock-only --ignore-scripts --omit=optional
  #      npm test && npm run pack:all && node scripts/publish.mjs --dry-run
  ```

  Keep the wrapper name `mmdr-node` (the public package name is available), or
  rename it too — but then `import { renderMermaid } from 'mmdr-node'` changes.

## 4. What the dry run proves

`node scripts/publish.mjs --dry-run` executes, in order:

1. Preflight: matching versions (`1.0.0`) across the wrapper and both platform
   packages, exact `optionalDependencies` pins, `publishConfig.access` on all
   three, `repository`/`homepage`/`bugs`, `os`/`cpu` metadata, and binary mode
   `755` on disk.
2. `npm test` (24 tests: render, options, security, package contents).
3. `npm run pack:all` — rebuilds `dist/*.tgz` and `dist/MANIFEST.json`.
4. Tarball verification: sha256 and size of each tarball match `MANIFEST.json`;
   the packed `package/package.json` matches the source; `bin/mmdr` inside each
   platform tarball is `-rwxr-xr-x` (755) and byte-identical to the committed
   binary (sha256 matches `MANIFEST.json#binarySha256`); the wrapper tarball
   contains sources, types, fonts, licenses, README, `THIRD_PARTY_NOTICES.md`,
   and excludes tests, scripts, `packages/`, `plan.md`, `HANDOFF.md`, and
   `dist/`; the font sha256 matches `MANIFEST.json`.
5. `npm publish --dry-run --access public` for each package in dependency order
   (registries are contacted read-only for name/version checks; nothing is
   uploaded and no auth is needed).

It does **not** prove: registry-side auth, scope ownership, `--provenance`
attestation validity (needs CI/OIDC), or published-registry cross-platform
lockfile behaviour (still unverified — see `HANDOFF.md`).

## 5. Troubleshooting

| Symptom | Cause / fix |
|:--|:--|
| `npm whoami` → `ENEEDAUTH` | Not logged in: `npm login`, or export `NODE_AUTH_TOKEN`. |
| `E404 ... @mmdr-node/darwin-arm64` on publish | The `@mmdr-node` scope does not exist / is not owned by the authenticated account. Create the org, or use the rename path above. |
| `E402 Payment Required` | Scope package published as private; keep `--access public` and `publishConfig.access = "public"`. |
| `EPUBLISHCONFLICT` / `E403 cannot publish over existing version` | Version already exists. Bump the version; do not reuse it. |
| `EOTP` / 2FA prompt | Re-run with `--otp=<code>`, or use a 2FA-bypassing automation token. |
| `provenance` / `EUSAGE no attestations` | `--provenance` needs a public repo with a committed tree and an OIDC-capable runner. Local fallback: `node scripts/publish.mjs --no-provenance`. |
| Trusted publishing rejected | Package's trusted publisher must match repo `okmanideep/mmdr-node`, workflow `release.yml`, and the `id-token: write` permission; npm must be `>= 11.5.1`. |
| Wrapper installed but `NATIVE_PACKAGE_MISSING` | Platform package for that os/cpu/libc was never published, or the install used `--omit=optional`. |
