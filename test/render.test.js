import test from 'node:test'
import assert from 'node:assert/strict'
import { clearCache, getStats, MmdrError, renderMermaid } from '../src/index.js'

const FLOWCHART = 'flowchart TD\n  A[Start] --> B[Middle]\n  B --> C[End]\n'
const SEQUENCE = 'sequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi\n'
const GANTT = 'gantt\n  title Project\n  dateFormat YYYY-MM-DD\n  section A\n  Task 1 :a1, 2024-01-01, 30d\n  Task 2 :after a1, 20d\n'
const LONG = 'flowchart LR\n  A[This is a very long label with many words that should wrap or expand] --> B[Short]\n'
const CYRILLIC = 'flowchart LR\n  A[Привет] --> B[Мир]\n'
const CHINESE = 'flowchart LR\n  A[你好] --> B[世界]\n'
const ARABIC = 'flowchart LR\n  A[مرحبا] --> B[العالم]\n'

function bigFlowchart (count = 160) {
  const lines = ['flowchart LR']
  for (let i = 0; i < count; i++) lines.push(`  N${i}[Node ${i}] --> N${i + 1}[Node ${i + 1}]`)
  return `${lines.join('\n')}\n`
}

test('renders Mote light and dark flowchart fixtures', async () => {
  clearCache()
  const light = await renderMermaid(FLOWCHART)
  assert.match(light, /^<svg /)
  assert.match(light, /font-family="JetBrains Mono,monospace"/)
  assert.match(light, />Start</)
  assert.match(light, />Middle</)
  assert.match(light, />End</)

  const dark = await renderMermaid(FLOWCHART, { theme: 'dark' })
  assert.match(dark, /fill="#22262C"/)
  assert.match(dark, /fill="#282C34"/)
  assert.match(dark, /#9AA2B1/)
  assert.match(dark, /font-family="JetBrains Mono,monospace"/)
  assert.notEqual(light, dark)
})

test('renders themeVariables.fontSize from both a number and a px string', async () => {
  clearCache()
  const numeric = await renderMermaid(FLOWCHART, { themeVariables: { fontSize: 18 } })
  clearCache()
  const stringPx = await renderMermaid(FLOWCHART, { themeVariables: { fontSize: '18px' } })
  clearCache()
  const larger = await renderMermaid(FLOWCHART, { themeVariables: { fontSize: 24 } })
  assert.equal(stringPx, numeric)
  assert.notEqual(larger, numeric)
  assert.match(numeric, /font-size="18"/)
  assert.match(larger, /font-size="24"/)
})

test('renders the sequence fixture and deterministic IDs', async () => {
  clearCache()
  const svg = await renderMermaid(SEQUENCE)
  assert.match(svg, />Alice</)
  assert.match(svg, />Bob</)
  assert.match(svg, />Hello</)
  assert.match(svg, />Hi</)
  assert.match(svg, /id="mmdr-[0-9a-f]{12}-arrow-0"/)
  assert.match(svg, /url\(#mmdr-[0-9a-f]{12}-arrow-seq-0\)/)
})

test('repeated uncached renders are byte-identical', async () => {
  clearCache()
  const first = await renderMermaid(FLOWCHART)
  clearCache()
  const second = await renderMermaid(FLOWCHART)
  assert.equal(second, first)

  const firstDark = await renderMermaid(FLOWCHART, { theme: 'dark' })
  clearCache()
  const secondDark = await renderMermaid(FLOWCHART, { theme: 'dark' })
  assert.equal(secondDark, firstDark)
})

test('caches successful SVG and coalesces concurrent identical renders', async () => {
  clearCache()
  const before = getStats()
  const first = renderMermaid(FLOWCHART)
  const second = renderMermaid(FLOWCHART)
  const [a, b] = await Promise.all([first, second])
  const during = getStats()
  assert.equal(a, b)
  assert.ok(during.coalesced > before.coalesced, 'second concurrent call should coalesce')
  assert.equal(getStats().inFlight, 0)

  const cached = await renderMermaid(FLOWCHART)
  assert.equal(cached, a)
  assert.ok(getStats().cache.hits >= 1)
})

test('cache can be disabled without breaking repeatability', async () => {
  clearCache()
  const a = await renderMermaid(FLOWCHART, { cache: false })
  const b = await renderMermaid(FLOWCHART, { cache: false })
  assert.equal(a, b)
  assert.equal(getStats().cache.entries, 0)
})

test('renders gantt, long labels, and non-Latin labels', async () => {
  clearCache()
  const gantt = await renderMermaid(GANTT)
  assert.match(gantt, />Task 1</)
  assert.match(gantt, />Task 2</)

  const long = await renderMermaid(LONG)
  assert.match(long, /This is a very long/)
  assert.match(long, /label with many words/)

  const cyrillic = await renderMermaid(CYRILLIC)
  assert.match(cyrillic, /Привет/)
  assert.match(cyrillic, /Мир/)

  const chinese = await renderMermaid(CHINESE)
  assert.match(chinese, /你好/)
  assert.match(chinese, /世界/)

  const arabic = await renderMermaid(ARABIC)
  assert.match(arabic, /مرحبا/)
  assert.match(arabic, /العالم/)
})

test('malformed Mermaid rejects explicitly and does not poison later renders', async () => {
  clearCache()
  await assert.rejects(renderMermaid('not a diagram\n'), (error) => {
    assert.ok(error instanceof MmdrError)
    assert.equal(error.code, 'RENDERER_FAILED')
    assert.match(error.message, /unknown or missing Mermaid diagram header/)
    return true
  })
  const svg = await renderMermaid(FLOWCHART)
  assert.match(svg, />Start</)
})

test('timeout aborts the child and later renders still work', async () => {
  clearCache()
  const source = bigFlowchart()
  await assert.rejects(renderMermaid(source, { timeoutMs: 5 }), (error) => {
    assert.ok(error instanceof MmdrError)
    assert.equal(error.code, 'TIMEOUT')
    return true
  })
  const svg = await renderMermaid(FLOWCHART)
  assert.match(svg, />Start</)
})

test('already-aborted and in-flight abort signals reject with AbortError', async () => {
  clearCache()
  const already = new AbortController()
  already.abort()
  await assert.rejects(renderMermaid(FLOWCHART, { signal: already.signal }), (error) => {
    assert.equal(error.name, 'AbortError')
    assert.equal(error.code, 'ABORTED')
    return true
  })

  const controller = new AbortController()
  const pending = renderMermaid(bigFlowchart(), { signal: controller.signal, timeoutMs: 10_000 })
  setTimeout(() => controller.abort(), 0)
  await assert.rejects(pending, (error) => {
    assert.equal(error.code, 'ABORTED')
    return true
  })
  const svg = await renderMermaid(FLOWCHART)
  assert.match(svg, />Start</)
})

test('external Mermaid links are rejected as unsafe SVG', async () => {
  clearCache()
  const linked = 'flowchart LR\n  A[Start] --> B[End]\n  click A "https://example.com"\n'
  await assert.rejects(renderMermaid(linked), (error) => {
    assert.equal(error.code, 'UNSAFE_SVG')
    assert.match(error.message, /external resource/)
    return true
  })
  const svg = await renderMermaid(FLOWCHART)
  assert.match(svg, />Start</)
})

test('additional missing or invalid font files reject before rendering', async () => {
  clearCache()
  await assert.rejects(renderMermaid(FLOWCHART, { fontFiles: ['/definitely/missing/font.ttf'] }), (error) => {
    assert.equal(error.code, 'FONT_MISSING')
    return true
  })
  await assert.rejects(renderMermaid(FLOWCHART, { fontFiles: [new URL('./render.test.js', import.meta.url).pathname] }), (error) => {
    assert.equal(error.code, 'FONT_INVALID')
    return true
  })
  const svg = await renderMermaid(FLOWCHART)
  assert.match(svg, />Start</)
})
