# Handoff: `mmdr-node` (1.1.0)

Status: **complete and usable from the packed tarballs** in `dist/`. Mote and
`../mermaid-rs-renderer` was not modified.

Release status: `1.1.0` updates the bundled renderer to
mermaid-rs-renderer `v0.4.0` (commit
`c12f3ca54db00a879e8522d1b786032c67384377`), including the new default
flowchart aesthetic, compound-layout fixes, edge labels painted over
connectors, and `flowchart.curve` connector styles. The wrapper and both
platform packages are `1.1.0`; `optionalDependencies` pin the platform
packages at `1.1.0`. Published to the private Verdaccio registry
`https://npm.apps.okmanideep.me/`; npmjs publication remains a manual step
(the npmjs passkey 2FA blocks automation). The wrapper keeps the unscoped name
`mmdr-node` and the public import stays `mmdr-node`. See
[`RELEASE.md`](RELEASE.md).

## Artifacts

| Artifact | Size | SHA-256 |
|:--|--:|:--|
| `dist/mmdr-node-1.1.0.tgz` | 153,602 B | `5b6f8d8b4fd50dc043895b3ff4e2c9474c21c91c5ff593226713bd775b47acdb` |
| `dist/okmanideep-mmdr-node-darwin-arm64-1.1.0.tgz` | 3,588,640 B | `bf18a9993ec9c6c393743015a9d2ab73edbc68285b64558374eafb4598a9478b` |
| `dist/okmanideep-mmdr-node-linux-x64-gnu-1.1.0.tgz` | 3,915,335 B | `1144dae4c36bf6a3ea8a58b7b7ae3a506750b1bd1b3d62a7ef7400ef4682e241` |
| `dist/MANIFEST.json` | — | records the above plus SRI integrity, source digest, binary/font hashes, renderer commit |

Install on macOS arm64:

```bash
npm install --ignore-scripts ./dist/mmdr-node-1.1.0.tgz ./dist/okmanideep-mmdr-node-darwin-arm64-1.1.0.tgz
```

On Linux x64 glibc, use `okmanideep-mmdr-node-linux-x64-gnu-1.1.0.tgz`.

## Pins and digests

- Renderer fork: `c12f3ca54db00a879e8522d1b786032c67384377`, version `0.4.0`
- Font: official static JetBrains Mono Regular **v2.304**
  - Source: `https://raw.githubusercontent.com/JetBrains/JetBrainsMono/v2.304/fonts/ttf/JetBrainsMono-Regular.ttf`
  - Family name: `JetBrains Mono` (verified with `fc-scan`)
  - TTF SHA-256: `a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f`
  - OFL SHA-256: `30f0c136e3c88e422d0791acd97238870f9054a9729bc34cf2ff0d4ed8cac4ad`
- Darwin arm64 binary SHA-256: `0ae5400f94392223ddad890ac73473e36fe03a4a005456d0455ef378f35ab9ef`
- Linux x64 glibc binary SHA-256: `af3436c15e134beb82d07fa7abe71694472525f7326dd6a509bf2eabd101127f`
  - Release asset from the official `v0.4.0` GitHub release (Ubuntu 24.04 / glibc build)

## Verified

- **Linux x64 (agni), Node 25.2.1:** `npm test` — 26/26 pass; `npm run pack:all` and
  `npm run publish:private:dry-run` pass; the Linux tarball's `bin/mmdr` renders
  the fixtures (flowchart, sequence, gantt, long and non-Latin labels) and is
  byte-identical to the official `v0.4.0` release asset.
- **macOS arm64:** the darwin binary is the official `v0.4.0` release asset and
  matches the pinned SHA-256; macOS runtime re-verification was not rerun in
  this change set.
- **Font resolution:** mmdr emits no approximate-metrics warning; the package
  turns that warning into `FONT_NOT_RESOLVED` if it ever appears.
- **Security/error paths:** external `click` links reject as `UNSAFE_SVG`;
  malformed Mermaid rejects as `RENDERER_FAILED`; timeout, pre-aborted signal,
  in-flight abort, missing/invalid fallback font, missing native package,
  invalid binary, unsafe SVG, and cache/limiter bounds are tested.
- **Type declarations:** `types/index.d.ts` unchanged from the previous release.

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
`JetBrains Mono, monospace` so it matches the packaged measurement face.
`themeVariables.fontSize` accepts a number (pixels) or a CSS string such as
`'18px'`, normalized to the numeric pixel size mmdr expects. Callers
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
cd ../mermaid-rs-renderer
CARGO_TARGET_DIR=/tmp/mmdr-build cargo build --release --locked --bin mmdr
node ../mmdr-node/scripts/copy-binary.mjs darwin-arm64 /tmp/mmdr-build/release/mmdr

# Tests
cd ../mmdr-node
npm install --ignore-scripts --omit=optional
mkdir -p node_modules/@okmanideep
ln -sfn ../../packages/mmdr-node-darwin-arm64 node_modules/@okmanideep/mmdr-node-darwin-arm64  # or packages/mmdr-node-linux-x64-gnu on Linux
npm test
npm run pack:all
npm run test:consumer
```
