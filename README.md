# mmdr-node

Deterministic, offline Mermaid-to-SVG rendering for Node.js. `mmdr-node` wraps a
pinned [`mmdr`](https://github.com/okmanideep/mermaid-rs-renderer/tree/master)
native binary and a packaged static JetBrains Mono face. It spawns the binary
asynchronously with `shell: false`, sends source over stdin, validates the SVG,
and returns a cacheable string.

- **ESM API:** `renderMermaid(source, options) → Promise<string>`
- **No browser, Chromium, CDN, or system `mmdr`**
- **No lifecycle scripts or runtime downloads:** `--ignore-scripts` and cached
  offline installs work
- **Deterministic output:** byte-identical across repeated runs and verified
  byte-identical across macOS arm64 and Linux x64 (same font and source)
- **Untrusted-SVG checks:** scripts, event handlers, external resources, and
  malformed tags are rejected before a string is returned

## Release notes

### 1.1.0 — renderer 0.4.0

Updates the bundled `mmdr` renderer to mermaid-rs-renderer `v0.4.0`
(commit `c12f3ca54db00a879e8522d1b786032c67384377`). Flowcharts now use the
renderer's new default aesthetic: JetBrains Mono at weight 500, crisp white
nodes with 1.5px slate borders, layered drop shadows on nodes and edge-label
pills, thicker rounded connectors, rounded straight-backed arrowheads,
floating edge-label pills, and softly tinted dashed subgraphs. The release
also includes compound-layout fixes, edge labels painted over connectors
instead of detouring around them, and `flowchart.curve` connector styles.

The wrapper and both platform packages are `1.1.0`, with the wrapper's
`optionalDependencies` pinned to `@okmanideep/mmdr-node-darwin-arm64@1.1.0`
and `@okmanideep/mmdr-node-linux-x64-gnu@1.1.0`. Published to the private
registry (`npm.apps.okmanideep.me`); npmjs publication remains a manual step.

### 1.0.4 — private registry publish command

`scripts/publish.mjs` gained `--registry <url>` (npm scripts
`publish:private` / `publish:private:dry-run` / `verify:registry:private`)
so the same three packages can be published to the private registry
`https://npm.apps.okmanideep.me/`. Runtime code and binaries were unchanged
from `1.0.3`.

### 1.0.3 — product-named native packages

The native platform packages are now named for the product:

- `@okmanideep/mmdr-node-darwin-arm64`
- `@okmanideep/mmdr-node-linux-x64-gnu` (glibc)

The previous `@okmanideep/darwin-arm64` and `@okmanideep/linux-x64-gnu`
packages remain on npm for existing lockfiles but are deprecated. Consumers
should install `mmdr-node@1.0.3`; the public import remains `mmdr-node`.

## Supported platforms

| Platform | Package | Status |
|:--|:--|:--|
| macOS arm64 | `@okmanideep/mmdr-node-darwin-arm64` | Verified on macOS 27.0.1 |
| Linux x64, glibc ≥ 2.35 | `@okmanideep/mmdr-node-linux-x64-gnu` | Verified on Ubuntu 24.04 |
| macOS x64, Linux arm64, Linux musl, Windows | — | Not shipped; clear `PLATFORM_UNSUPPORTED` error |

The wrapper selects the platform package through exact-version
`optionalDependencies` with `os`, `cpu`, and `libc` metadata. Platform package
versions are synchronized with `mmdr-node`'s version.

## Install

From the packed tarballs in `dist/`:

```bash
npm install --ignore-scripts ./mmdr-node-1.1.0.tgz ./okmanideep-mmdr-node-darwin-arm64-1.1.0.tgz
```

On Linux x64, substitute `okmanideep-mmdr-node-linux-x64-gnu-1.1.0.tgz`. When the packages
are published, a normal `npm install mmdr-node` installs the matching optional
package automatically.

Do **not** install with `--omit=optional`; the renderer binary lives in the
platform package. Missing optional packages produce:

```text
MmdrError [NATIVE_PACKAGE_MISSING]: The optional native package
@okmanideep/mmdr-node-darwin-arm64@1.1.0 is not installed. Reinstall mmdr-node with optional
dependencies enabled ...
```

No compiler, Rust toolchain, `mmdr` on `PATH`, browser, or network access is
needed at install or render time.

## Usage

```js
import { renderMermaid } from 'mmdr-node'

const svg = await renderMermaid(
  `flowchart TD
  A[Start] --> B[Middle]
  B --> C[End]`,
  { theme: 'dark', timeoutMs: 10_000 }
)
```

The API is ESM-only. From CommonJS, use `await import('mmdr-node')`.

### Mote integration

Mote's Mermaid theme requests `"Jetbrains Mono", monospace` and supplies these
dark variables:

```js
const svg = await renderMermaid(source, {
  theme: 'dark',
  themeVariables: {
    background: '#22262C',
    mainBkg: '#282C34',
    primaryBorderColor: '#9AA2B1',
    actorBorder: '#9AA2B1',
    edgeLabelBackground: '#424856'
  }
})
```

`mainBkg` is mapped to mmdr's `primaryColor`. `fontFamily` is always forced to
`JetBrains Mono, monospace`; a different family would no longer match the
packaged measurement face. Use `theme: 'light'` for Mote's light theme.

### Options

| Option | Default | Meaning |
|:--|:--|:--|
| `theme` | `'light'` | `'light'`, `'dark'`, or `'default'` (mmdr default palette) |
| `themeVariables` | `{}` | Mermaid-style overrides; Mote's `mainBkg` is supported, and `fontSize` takes a px number or `'18px'` string |
| `timeoutMs` | `10000` | End-to-end bound, including queue wait; 1–120000 |
| `signal` | — | `AbortSignal`; cancels this caller and kills the child if no callers remain |
| `maxOutputBytes` | 5 MiB | Renderer stdout cap; 1 KiB–32 MiB |
| `idPrefix` | deterministic hash | XML ID prefix; a `-` is appended unless already present |
| `cache` | `true` | Cache successful sanitized SVG |
| `fontFiles` | `[]` | Extra repeatable fallback faces; packaged regular face is always first |

Source is capped at 1 MiB.

`themeVariables.fontSize` accepts a number of pixels (for example `18`) or a
CSS pixel string (for example `'18px'`). Both are normalized to the numeric
pixel size the renderer expects:

```js
await renderMermaid(source, { themeVariables: { fontSize: 18 } })
await renderMermaid(source, { themeVariables: { fontSize: '18px' } })
```

### Errors

All renderer/runtime failures reject with `MmdrError` and a stable `code`:

| Code | When |
|:--|:--|
| `INVALID_ARGUMENT` | Bad source/option/signal |
| `SOURCE_TOO_LARGE` | Source exceeds 1 MiB |
| `PLATFORM_UNSUPPORTED` | No platform package exists for this OS/CPU/libc |
| `NATIVE_PACKAGE_MISSING` | Optional platform package omitted or unavailable |
| `NATIVE_BINARY_INVALID` | Binary missing, not a file, or not executable |
| `FONT_MISSING` / `FONT_INVALID` | Packaged/fallback font absent or not a font |
| `FONT_NOT_RESOLVED` | mmdr fell back to approximate metrics |
| `SPAWN_FAILED` | Binary could not be started or stdin could not be written |
| `RENDERER_FAILED` | Non-zero mmdr exit; includes stderr, exit code, signal |
| `TIMEOUT` | Runtime bound exceeded |
| `ABORTED` | Caller aborted (`error.name === 'AbortError'`) |
| `OUTPUT_TOO_LARGE` | Stdout cap exceeded |
| `INVALID_OUTPUT` | Malformed/non-SVG output |
| `UNSAFE_SVG` | Script, event handler, external resource, or forbidden element |

Example:

```js
import { renderMermaid, MmdrError } from 'mmdr-node'

try {
  await renderMermaid('not a diagram')
} catch (error) {
  if (error instanceof MmdrError) {
    console.error(error.code, error.stderr ?? error.message)
  }
}
```

Diagnostics: `getStats()` (cache hits, coalesced calls, subprocess count,
limiter state), `getPlatformInfo()` (selected package/binary), and
`clearCache()`.

## Font behavior

The package ships the official **static JetBrains Mono Regular v2.304** TTF and
OFL license in `fonts/`. Its SHA-256 is
`a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f`.

- Every render passes `--font-file` at least once and uses the family
  `JetBrains Mono, monospace`, so measurements do not depend on host fonts.
- The font is **not embedded in the SVG**. The viewing page must provide
  JetBrains Mono (for example via CSS `@font-face`) or accept its fallback.
- `FONT_NOT_RESOLVED` is raised if mmdr reports approximate metrics.
- JetBrains Mono covers Latin, Greek, and Cyrillic. It does **not** cover CJK or
  Arabic: those labels are preserved as SVG text and render with the viewer's
  fallback, but mmdr's measured widths are approximate and boxes may clip.
  Supply a fallback face with `fontFiles` if deterministic CJK/Arabic metrics
  matter. This gap is intentional and explicit; the package does not silently
  substitute Inter or use host font discovery.

## Security and determinism

Returned SVG is treated as untrusted. The validator rejects:

- `<script>`, `<foreignObject>`, forms, media, images, animation elements
- `on*` event-handler attributes
- external `href`/`xlink:href`/`src`, including Mermaid `click` links
- `javascript:`, `vbscript:`, `data:text/html`, CSS `@import`/`external url()`
- DOCTYPE, processing instructions, duplicate IDs, mismatched/unclosed tags

Internal fragment references (`url(#id)`, `href="#id"`) are allowed. All IDs are
rewritten with a deterministic prefix derived from source/theme/font; an
explicit `idPrefix` overrides it. Same input + same options gives byte-identical
SVG. A failed render is never cached or allowed to poison later renders.

Concurrency is capped at 4 child processes. Identical concurrent requests
coalesce. The LRU cache is bounded to 100 entries / 16 MiB and keyed by source,
renderer/package version, binary digest, theme variables, and every font digest.

## Measurements

On Linux x64 (agni), Node 25.2.1, with the packaged `v0.4.0` binary and face:

| Case | Time |
|:--|--:|
| Full local test suite (26 tests) | ~1.2 s |
| First flowchart render (cold process) | ~100 ms |
| Cached flowchart render | sub-millisecond |

Cross-host byte determinism for the `v0.4.0` release binaries was verified in
the renderer project's release assets; this repository's `1.1.0` test run was
performed on Linux x64. Repeatability (uncached repeat renders byte-identical,
sequential and concurrent) is covered by the test suite.

## Troubleshooting

- **`NATIVE_PACKAGE_MISSING`:** reinstall without `--omit=optional`; confirm the
  platform package version matches `mmdr-node`; on Linux confirm glibc ≥ 2.35.
- **`NATIVE_BINARY_INVALID` … not executable:** the installer stripped file
  modes. Reinstall the platform tarball; `bin/mmdr` must be mode `0755`.
- **`UNSAFE_SVG` with a Mermaid `click` link:** external links are deliberately
  rejected. Remove the link or render it without the click directive.
- **`FONT_NOT_RESOLVED`:** the packaged font is missing/corrupt or the config
  family was changed; reinstall `mmdr-node`.
- **Offline or read-only install:** use `npm install --ignore-scripts` with the
  tarballs (or a warm npm cache). There are no lifecycle scripts.
- **Cross-platform lockfiles:** local-tarball lockfiles embed `file:` paths and
  are only meaningful on the host/checkout that generated them. Published
  registry installs rely on npm `os`/`cpu`/`libc` optional-dependency selection;
  published-registry cross-platform lockfile behavior is not verified here.

## Development

```bash
npm install --ignore-scripts --omit=optional
mkdir -p node_modules/@okmanideep
ln -sfn ../../packages/mmdr-node-darwin-arm64 node_modules/@okmanideep/mmdr-node-darwin-arm64  # or packages/mmdr-node-linux-x64-gnu on Linux
npm test
npm run pack:all
npm run test:consumer
```

`scripts/copy-binary.mjs` copies a locally built renderer binary into a platform
package. Runtime code never reads the renderer fork's `target/` directory.

`scripts/publish.mjs --dry-run` runs the release pipeline without uploading
(tests, pack, tarball/MANIFEST/binary-mode verification, then
`npm publish --dry-run` for the platform packages and finally the wrapper).
See [`RELEASE.md`](RELEASE.md) for authentication, the `@okmanideep` scope, and
the tag-driven GitHub Actions release.

## License

Wrapper: MIT. Renderer: MIT. JetBrains Mono: SIL OFL 1.1. See
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and [`fonts/OFL.txt`](fonts/OFL.txt).
