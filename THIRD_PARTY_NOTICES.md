# Third-party notices

## mmdr / mermaid-rs-renderer

`mmdr-node` distributes prebuilt binaries from the `feat/font-file` fork of
[`1jehuang/mermaid-rs-renderer`](https://github.com/1jehuang/mermaid-rs-renderer),
pinned at commit `6befcf99b0d7e64145d376556277a33b651e838f` (version `0.3.1`).

The renderer is MIT licensed. Its license text is reproduced below.

```text
MIT License

Copyright (c) 2026 mermaid-rs-renderer contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## JetBrains Mono

`mmdr-node` packages the static regular face of JetBrains Mono **v2.304** for
deterministic text measurement:

- Source tag: <https://github.com/JetBrains/JetBrainsMono/tree/v2.304>
- Font: <https://raw.githubusercontent.com/JetBrains/JetBrainsMono/v2.304/fonts/ttf/JetBrainsMono-Regular.ttf>
- License: <https://raw.githubusercontent.com/JetBrains/JetBrainsMono/v2.304/OFL.txt>
- Family: `JetBrains Mono`, style `Regular`
- SHA-256: `a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f`
- License SHA-256: `30f0c136e3c88e422d0791acd97238870f9054a9729bc34cf2ff0d4ed8cac4ad`

JetBrains Mono is licensed under the SIL Open Font License, Version 1.1.
The complete license text is in [`fonts/OFL.txt`](fonts/OFL.txt).

The font is used only for layout measurement. It is not embedded in the
returned SVG; see the README's font behavior section.
