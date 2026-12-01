# Packaged font

This directory contains the official static regular face from the
[JetBrains Mono v2.304 release](https://github.com/JetBrains/JetBrainsMono/tree/v2.304).

| File | Source | SHA-256 |
|:--|:--|:--|
| `JetBrainsMono-Regular.ttf` | `fonts/ttf/JetBrainsMono-Regular.ttf` at tag `v2.304` | `a0bf60ef0f83c5ed4d7a75d45838548b1f6873372dfac88f71804491898d138f` |
| `OFL.txt` | `OFL.txt` at tag `v2.304` | `30f0c136e3c88e422d0791acd97238870f9054a9729bc34cf2ff0d4ed8cac4ad` |

The internal family name is `JetBrains Mono` (verified with `fc-scan`). mmdr is
always invoked with `--font-file` pointing at this file, and the config always
sets `themeVariables.fontFamily` to `JetBrains Mono, monospace`.

`mmdr` warns and uses approximate metrics when it cannot resolve the configured
family. `mmdr-node` treats that warning as a `FONT_NOT_RESOLVED` error.

The font is **not embedded in SVG**. It pins layout measurement; the viewing
page must provide the font (or its own fallback) for final text rendering.
