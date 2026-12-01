import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeSvg } from '../src/svg.js'

const PREFIX = 'mmdr-test-'

function clean (body) {
  return sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">${body}</svg>`, { idPrefix: PREFIX })
}

test('namespaces ids and internal references deterministically', () => {
  const svg = clean('<defs><marker id="arrow-0"><path d="M0 0"/></marker></defs><path marker-end="url(#arrow-0)" fill="url(#arrow-0)"/>')
  assert.match(svg, /id="mmdr-test-arrow-0"/)
  assert.match(svg, /url\(#mmdr-test-arrow-0\)/g)
  assert.doesNotMatch(svg, /id="arrow-0"/)
  assert.equal(clean('<defs><marker id="arrow-0"/></defs>'), clean('<defs><marker id="arrow-0"/></defs>'))
})

test('rejects scripts, event handlers, foreignObject, and external resources', () => {
  const cases = [
    ['<script>alert(1)</script>', /not allowed/],
    ['<g onload="alert(1)"/>', /event handler/],
    ['<foreignObject><div/></foreignObject>', /not allowed/],
    ['<a href="https://example.com">x</a>', /external resource/],
    ['<a xlink:href="//example.com/x">x</a>', /external resource/],
    ['<image href="data:image/svg+xml,x"/>', /not allowed/],
    ['<g style="background:url(https://example.com/x)"/>', /external CSS/],
    ['<g style="@import url(https://example.com/x);"/>', /@import/]
  ]
  for (const [body, message] of cases) {
    assert.throws(() => clean(body), (error) => {
      assert.equal(error.code, 'UNSAFE_SVG')
      assert.match(error.message, message)
      return true
    })
  }
})

test('allows internal links, safe styles, and encoded label text', () => {
  assert.doesNotThrow(() => clean('<a href="#target"><text>go</text></a><g id="target" style="fill:#fff"/>'))
  const styled = clean('<style>svg{fill:#fff}.x{stroke:url(#paint)}</style><linearGradient id="paint"/>')
  assert.match(styled, /url\(#mmdr-test-paint\)/)
  assert.match(styled, /id="mmdr-test-paint"/)
  assert.doesNotThrow(() => clean('<text>&lt;script&gt;alert(1)&lt;/script&gt;</text>'))
})

test('rejects malformed or non-renderer output', () => {
  const cases = [
    '',
    'not svg',
    '<svg><g></svg>',
    '<svg></svg><svg></svg>',
    '<svg><g id="x"/><g id="x"/></svg>',
    '<!DOCTYPE svg><svg/>',
    '<?xml version="1.0"?><svg/>',
    '<svg><g></svg>'
  ]
  for (const value of cases) {
    assert.throws(() => sanitizeSvg(value, { idPrefix: PREFIX }), (error) => {
      assert.ok(['INVALID_OUTPUT', 'UNSAFE_SVG'].includes(error.code), value)
      return true
    })
  }
})
