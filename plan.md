# Implementation plan: `mmdr-node`

## Goal

Create a publishable, locally installable Node package that renders Mermaid source to SVG through
`../mermaid-rs-renderer.feat-font-file`. This is the package Mote will later use for server-side
rendering; implement and test it now, but do not modify Mote or the renderer fork.

Node is locked to **25.2.1** in `mise.toml`. Pin the renderer fork at commit
`6befcf99b0d7e64145d376556277a33b651e838f` and record the binary/font hashes.

## Required result

- ESM API: `renderMermaid(source, options) → Promise<string>`; include TypeScript declarations.
  Support Mote's light/dark theme variables, timeout/cancellation, and explicit renderer errors.
- Execute the packaged binary asynchronously with `spawn`/`execFile`, an argument array, and
  `shell: false`; send diagram source over stdin. Never invoke a shell or block the event loop.
- Always use the fork's repeatable `--font-file`. Do not use host font discovery, `PATH` fallback,
  `fastText`, Chromium, browser Mermaid, or a CDN.
- Use a small JS wrapper plus per-platform packages selected by exact-version
  `optionalDependencies` and `os`/`cpu`/`libc` metadata. Binaries must retain executable bits.
  Keep wrapper and platform package versions synchronized.
- No lifecycle scripts or postinstall/runtime binary downloads. Cached offline installs and
  `--ignore-scripts` must work. Missing/unsupported native packages must produce a clear error.
- Bound concurrency, runtime, and stdout; support abort cleanup. Cache successful SVG by source,
  renderer version, theme, and font digests, with bounded size/count and in-flight coalescing.
- Treat SVG as untrusted: reject scripts, event handlers, external resources, and malformed
  output; provide deterministic ID namespacing. One bad render must not poison later renders.
- Package only required files. Include README, licenses, supported-platform matrix, API/errors,
  font behavior, installation/troubleshooting, and examples usable from a local path or tarball.

## Execute in this order

1. **Font first.** Download the official static **JetBrains Mono Regular TTF** and its OFL
   license from a tagged JetBrainsMono release (prefer v2.304) into `fonts/`. Record its SHA-256.
   Mote's Mermaid theme requests `Jetbrains Mono`, so configure mmdr with the actual family name
   `JetBrains Mono, monospace`; do not substitute Inter. Use the same static regular face on all
   hosts and verify that mmdr resolves it.
2. **Native binary.** Inspect the fork's `--font-file` documentation/tests and its CLI. Build or
   reuse its release binary, then copy the pinned artifact into the appropriate platform package;
   runtime code must never reference the fork's `target/` directory. Build at least darwin-arm64.
   If `ssh als` is available, build/test linux-x64 glibc there too; otherwise mark it unverified.
3. **Package and API.** Scaffold the wrapper/platform workspaces and implement rendering, binary
   resolution, font configuration, types, bounded execution/cache, and SVG safety. Keep runtime
   dependencies minimal; prefer Node's standard library and test runner.
4. **Tests.** Cover success in both themes, exact repeatability, font-file use, malformed Mermaid,
   missing/invalid binary and font, timeout/abort, concurrency/coalescing/cache bounds, unsafe
   SVG, and missing optional native packages. Include Mote's exact flowchart/sequence fixtures
   from `tests/e2e/render.spec.js`, plus gantt, long labels, and non-Latin labels. Inspect non-Latin
   output rather than treating exit code 0 as visual correctness.
5. **Install and compatibility tests.** Run `npm pack`; install the tarballs into a temporary
   consumer using `--ignore-scripts` and render a diagram. Test cached offline install and omitted
   optional dependencies. Check cross-platform lockfile/deployment behavior when Linux is available.
6. **Finish.** Run the complete test suite, inspect package contents and executable permissions,
   and document all verified/unverified platforms and measurements. Leave usable tarballs and a
   short handoff explaining how Mote should call the package.

## Acceptance

A clean consumer can install the local tarball without scripts or a compiler and asynchronously
render Mote's diagrams to deterministic SVG. Repeated runs are byte-identical; cross-host bytes
are compared where testable. No test relies on a system-installed mmdr or font. Any unsupported
platform or non-Latin fidelity gap is explicit, not silently ignored.

## Relevant references and advice to apply

- [Fork: `--font-file`](https://github.com/1jehuang/mermaid-rs-renderer/tree/feat/font-file#pinning-text-measurement-with---font-file)
  and local `../mermaid-rs-renderer.feat-font-file/README.md`: static face, matching family name,
  repeatable fallback files; fonts affect measurement but are not embedded in SVG.
- [npm `package.json`](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/): use
  `os`/`cpu`/`libc` and optional dependencies; handle their absence at runtime.
- [esbuild PR #1621](https://github.com/evanw/esbuild/pull/1621): platform optional packages avoid
  postinstall-download failures with proxies, offline/read-only installs, and disabled scripts.
- [sharp installation](https://sharp.pixelplumbing.com/install/#cross-platform): test Linux libc
  selection and cross-platform lockfiles/deployment rather than assuming the build host is enough.
- [Node `child_process`](https://nodejs.org/api/child_process.html): asynchronous `execFile`/`spawn`
  without a shell avoids shell injection and event-loop blocking.
