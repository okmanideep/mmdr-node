# Handoff: `mmdr-node` (1.0.0)

Status: **complete and usable from the packed tarballs** in `dist/`. Mote and
`../mermaid-rs-renderer.feat-font-file` were not modified.

Release status: sources are committed and pushed to
<https://github.com/okmanideep/mmdr-node> (public, `main`). The platform
packages publish under the npm user scope `@okmanideep/*`
(`@okmanideep/darwin-arm64`, `@okmanideep/linux-x64-gnu`); the wrapper keeps the
unscoped name `mmdr-node`. No version has been published to npm yet. The
account's 2FA is auth-and-writes with a **1Password passkey**, so publishing is
approved in a browser, not with `--otp`: run `node scripts/publish.mjs` from
Terminal.app/iTerm (not a captured/agent shell), and approve the
`https://www.npmjs.com/auth/cli/<id>` URL npm prints for each package. npm masks
that URL without a TTY and fails with `EOTP`. `npm run publish:dry-run` rehearses
the whole pipeline without uploading. See [`RELEASE.md`](RELEASE.md).

## Artifacts

| Artifact | Size | SHA-256 |
|:--|--:|:--|
| `dist/mmdr-node-1.0.0.tgz` | 152,555 B | `ff434ea7bcc4a9dbb9250e4d325f81de152f764864b890407488af20fd4d077d` |
| `dist/okmanideep-darwin-arm64-1.0.0.tgz` | 3,528,475 B | `d7e2435811ee7c5e7dad3481ce9b86735cabccd378f18d8c8ad0d9e8ebf6a918` |
| `dist/okmanideep-linux-x64-gnu-1.0.0.tgz` | 4,013,879 B | `900329d333e23ac547b7565569e11e5036a1bd509a0ded7b91da4a37b6160396` |
| `dist/MANIFEST.json` | — | records the above plus binary/font hashes |

Install on macOS arm64:

```bash
npm install --ignore-scripts ./dist/mmdr-node-1.0.0.tgz ./dist/okmanideep-darwin-arm64-1.0.0.tgz
```

On Linux x64 glibc, use `okmanideep-linux-x64-gnu-1.0.0.tgz`.

## Pins and digests

- Renderer fork: `6befcf99b0d7e64145d376556277a33b651e838f`, version `0.3.1`
- Font: official static JetBrains Mono Regular **v2.304**
  - Source: `https://raw.githubusercontent.com/JetBrains/JetBrainsMono/v2.304/fonts/ttf/JetBrainsMono-Regular.ttf`
  - Family name: `JetBrains Mono` (verified with `fc-scan`)
  - TTF SHA-256: `a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f`
  - OFL SHA-256: `30f0c136e3c88e422d0791acd97238870f9054a9729bc34cf2ff0d4ed8cac4ad`
- Darwin arm64 binary SHA-256: `b6be3060c68f4fe07d3b72650db9eaac99d618a1407f69f47231ad1fa1213732`
- Linux x64 glibc binary SHA-256: `abbc1beafd8e08f792e0ea86ed49b88ea6dadcb348383aae477df9bc43716c20`
  - Built on Ubuntu 24.04; max required symbol `GLIBC_2.35` (Ubuntu 22.04+)

## Verified

- **macOS 27.0.1 / arm64, Node 25.2.1:** `npm test` — 24/24 pass.
- **Ubuntu 24.04 / x64, Node 26.13.0:** same 24/24 pass.
- **Consumer tarballs, both hosts:** 3/3 checks pass for (1) install with
  `--ignore-scripts`, (2) cached `--offline` install, (3) root-only
  `--omit=optional` producing `NATIVE_PACKAGE_MISSING`. Installed binaries kept
  executable mode (`755` on macOS, `775` on the Linux test host).
- **Cross-host determinism:** default-ID SVG SHA-256 is identical on macOS and
  Linux for Mote's flowchart and sequence fixtures plus gantt, Cyrillic, and
  Chinese labels, in both light and dark themes.
- **Repeatability:** uncached repeat renders are byte-identical; cached repeats
  return the same string. Fixture flowchart output is 2,383 bytes.
- **Font resolution:** mmdr emits no approximate-metrics warning; the package
  turns that warning into `FONT_NOT_RESOLVED` if it ever appears.
- **Security/error paths:** external `click` links reject as `UNSAFE_SVG`;
  malformed Mermaid rejects as `RENDERER_FAILED`; timeout, pre-aborted signal,
  in-flight abort, missing/invalid fallback font, missing native package,
  invalid binary, unsafe SVG, and cache/limiter bounds are tested.
- **Type declarations:** `tsc 5.9.3 --noEmit --strict` passes on
  `types/index.d.ts`.

## Mote call shape

ESM only. From CommonJS use `await import('mmdr-node')`.

```js
import { renderMermaid } from 'mmdr-node'

const svg = await renderMermaid(source, {
  theme: 'dark', // or 'light'
  themeVariables: {
    background: '#22262C',
    mainBkg: '#282C34',
    primaryBorderColor: '#9AA2B1',
    actorBorder: '#9AA2B1',
    edgeLabelBackground: '#424856'
  },
  timeoutMs: 10_000
})
```

`mainBkg` is mapped to mmdr's `primaryColor`; `fontFamily` is forced to
`JetBrains Mono, monospace` so it matches the packaged measurement face. Callers
can pass `signal` for cancellation and `cache: false` to bypass cache. Returned
SVG is sanitized and namespaced; Mermaid `click` links with external URLs are
deliberately rejected.

## Measurements

- First uncached flowchart: ~113 ms; uncached median: ~105 ms (macOS).
- Cached repeat: ~0.10 ms median.
- Full local suite: ~3.1 s macOS, ~0.8 s Linux.
- LRU: 100 entries / 16 MiB; max 4 child processes; identical concurrent calls
  coalesce; job timeout includes queue wait.

## Limitations / unverified

- **Published-registry cross-platform lockfile behavior is unverified.** With
  local tarballs, `npm ci` on Linux failed because the lockfile generated on
  Linux omitted the incompatible darwin optional package while root
  `optionalDependencies` still listed it. Normal `npm install` from the tarballs
  works. This should be rechecked after publishing, when npm can resolve both
  optional platform entries from the registry. Local-tarball lockfiles embed
  `file:` paths and are not portable between hosts.
- Not shipped/supported: macOS x64, Linux arm64, Linux musl, Windows. They fail
  with `PLATFORM_UNSUPPORTED`.
- JetBrains Mono has Latin/Greek/Cyrillic but **no CJK or Arabic glyphs**. Text is
  preserved and renders with viewer fallback, but measured widths are
  approximate and boxes may clip. Use `fontFiles` for a deterministic fallback
  if this matters. No host font discovery or Inter substitution is used.
- Visual pixel comparison against browser Mermaid was not performed; the
  verification is structural, deterministic-byte, font-resolution, and
  adversarial-security testing.

## Reproduce

```bash
# Renderer binary (source untouched; use a temp target dir)
cd ../mermaid-rs-renderer.feat-font-file
CARGO_TARGET_DIR=/tmp/mmdr-build cargo build --release --locked --bin mmdr
node ../mmdr-node/scripts/copy-binary.mjs darwin-arm64 /tmp/mmdr-build/release/mmdr

# Tests
cd ../mmdr-node
npm install --ignore-scripts --omit=optional
mkdir -p node_modules/@mmdr-node
ln -sfn ../../packages/darwin-arm64 node_modules/@mmdr-node/darwin-arm64
npm test
npm run pack:all
npm run test:consumer
```
