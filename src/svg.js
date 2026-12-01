import { ErrorCodes, MmdrError } from './errors.js'

const INVALID = ErrorCodes.INVALID_OUTPUT
const UNSAFE = ErrorCodes.UNSAFE_SVG

const FORBIDDEN_ELEMENTS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'audio',
  'video',
  'canvas',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'link',
  'meta',
  'base',
  'image',
  'feimage',
  'animate',
  'animatetransform',
  'animatecolor',
  'set'
])

const URL_ATTRIBUTES = new Set(['href', 'xlink:href', 'src'])
const IDREF_ATTRIBUTES = new Set(['aria-labelledby', 'aria-describedby'])

function invalid (message) {
  return new MmdrError(INVALID, `Refusing malformed SVG from mmdr: ${message}`)
}

function unsafe (message) {
  return new MmdrError(UNSAFE, `Refusing unsafe SVG from mmdr: ${message}`)
}

function decodeXmlEntities (value) {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    const lower = entity.toLowerCase()
    if (lower === 'amp') return '&'
    if (lower === 'lt') return '<'
    if (lower === 'gt') return '>'
    if (lower === 'quot') return '"'
    if (lower === 'apos') return "'"
    const code = lower.startsWith('#x') ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10)
    return Number.isFinite(code) ? String.fromCodePoint(code) : match
  })
}

function checkStyleText (value) {
  const decoded = decodeXmlEntities(value)
  if (/@import/i.test(decoded)) throw unsafe('CSS @import is not allowed')
  if (/expression\s*\(/i.test(decoded)) throw unsafe('CSS expression() is not allowed')
  if (/javascript:|vbscript:|data:text\/html|behavior\s*:|-moz-binding/i.test(decoded)) {
    throw unsafe('executable CSS is not allowed')
  }
  for (const match of decoded.matchAll(/url\s*\(\s*(['"]?)([^)'"\s]+)/gi)) {
    const target = match[2].trim()
    if (!target.startsWith('#')) throw unsafe(`external CSS url() is not allowed: ${target}`)
  }
}

function checkAttribute (name, value) {
  const lowerName = name.toLowerCase()
  if (/^on/i.test(lowerName)) throw unsafe(`event handler attribute ${name} is not allowed`)
  if (/^on/i.test(decodeXmlEntities(lowerName))) throw unsafe(`event handler attribute ${name} is not allowed`)
  const decoded = decodeXmlEntities(value)
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(decoded)) throw unsafe(`control characters in ${name}`)
  if (/javascript:|vbscript:|data:text\/html|expression\s*\(/i.test(decoded)) {
    throw unsafe(`executable URL/expression in ${name}`)
  }
  if (URL_ATTRIBUTES.has(lowerName)) {
    const target = decoded.trim()
    if (target !== '' && !target.startsWith('#')) {
      throw unsafe(`external resource in ${name}: ${target}`)
    }
  }
  if (lowerName === 'xmlns' || lowerName === 'xmlns:xlink') {
    if (decoded !== 'http://www.w3.org/2000/svg' && decoded !== 'http://www.w3.org/1999/xlink') {
      throw unsafe(`unexpected XML namespace: ${decoded}`)
    }
  }
  if (lowerName === 'style') checkStyleText(decoded)
}

function parseSvg (input) {
  let svg = input
  if (svg.charCodeAt(0) === 0xfeff) svg = svg.slice(1)
  svg = svg.trim()
  if (svg === '') throw invalid('empty output')
  if (/^<\?xml/i.test(svg)) throw invalid('XML declarations are not expected from mmdr')
  if (/^<!DOCTYPE/i.test(svg)) throw unsafe('DOCTYPE is not allowed')

  const tokens = []
  const stack = []
  let rootSeen = false
  let rootClosed = false
  let index = 0

  while (index < svg.length) {
    const lt = svg.indexOf('<', index)
    if (lt === -1) {
      const text = svg.slice(index)
      if (text) tokens.push({ type: 'text', value: text, inStyle: stack[stack.length - 1] === 'style' })
      break
    }
    if (lt > index) {
      tokens.push({ type: 'text', value: svg.slice(index, lt), inStyle: stack[stack.length - 1] === 'style' })
    }
    if (svg.startsWith('<!--', lt)) {
      const end = svg.indexOf('-->', lt + 4)
      if (end === -1) throw invalid('unterminated comment')
      tokens.push({ type: 'comment', value: svg.slice(lt, end + 3) })
      index = end + 3
      continue
    }
    if (svg.startsWith('<![CDATA[', lt)) throw invalid('CDATA is not expected from mmdr')
    if (svg.startsWith('<!', lt) || svg.startsWith('<?', lt)) throw unsafe('DOCTYPE/processing instruction is not allowed')

    if (svg[lt + 1] === '/') {
      const match = /^<\/([A-Za-z][A-Za-z0-9:_.-]*)\s*>/.exec(svg.slice(lt))
      if (!match) throw invalid('bad closing tag')
      const name = match[1]
      const lower = name.toLowerCase()
      const expected = stack.pop()
      if (!expected || expected !== lower) throw invalid(`unexpected closing tag </${name}>`)
      tokens.push({ type: 'close', name })
      index = lt + match[0].length
      if (stack.length === 0) {
        if (lower !== 'svg') throw invalid('root element must be <svg>')
        rootClosed = true
      }
      continue
    }

    const nameMatch = /^<([A-Za-z][A-Za-z0-9:_.-]*)/.exec(svg.slice(lt))
    if (!nameMatch) throw invalid('bad opening tag')
    const name = nameMatch[1]
    const lower = name.toLowerCase()
    if (FORBIDDEN_ELEMENTS.has(lower)) throw unsafe(`<${name}> is not allowed`)
    if (!rootSeen) {
      if (lower !== 'svg') throw invalid('root element must be <svg>')
      rootSeen = true
    } else if (rootClosed) {
      throw invalid('multiple root elements')
    }

    let cursor = lt + nameMatch[0].length
    const attrs = []
    const seenAttrs = new Set()
    let selfClosing = false
    for (;;) {
      while (cursor < svg.length && /\s/.test(svg[cursor])) cursor++
      if (cursor >= svg.length) throw invalid('unterminated opening tag')
      if (svg[cursor] === '>') {
        cursor++
        break
      }
      if (svg[cursor] === '/' && svg[cursor + 1] === '>') {
        selfClosing = true
        cursor += 2
        break
      }
      const attrMatch = /^([A-Za-z_:][A-Za-z0-9:_.-]*)/.exec(svg.slice(cursor))
      if (!attrMatch) throw invalid(`bad attribute in <${name}>`)
      const attrName = attrMatch[1]
      if (seenAttrs.has(attrName.toLowerCase())) throw invalid(`duplicate attribute ${attrName}`)
      seenAttrs.add(attrName.toLowerCase())
      cursor += attrMatch[0].length
      while (cursor < svg.length && /\s/.test(svg[cursor])) cursor++
      if (svg[cursor] !== '=') throw invalid(`attribute ${attrName} has no value`)
      cursor++
      while (cursor < svg.length && /\s/.test(svg[cursor])) cursor++
      const quote = svg[cursor]
      if (quote !== '"' && quote !== "'") throw invalid(`attribute ${attrName} is not quoted`)
      const end = svg.indexOf(quote, cursor + 1)
      if (end === -1) throw invalid(`unterminated attribute ${attrName}`)
      const value = svg.slice(cursor + 1, end)
      if (value.includes('<')) throw invalid(`raw '<' in attribute ${attrName}`)
      checkAttribute(attrName, value)
      attrs.push({ name: attrName, quote, value })
      cursor = end + 1
    }

    tokens.push({ type: 'open', name, attrs, selfClosing })
    if (!selfClosing) stack.push(lower)
    if (selfClosing && stack.length === 0) rootClosed = true
    index = cursor
  }

  if (!rootSeen) throw invalid('missing <svg> root')
  if (stack.length !== 0) throw invalid(`unclosed <${stack[stack.length - 1]}>`)
  if (!rootClosed) throw invalid('missing </svg>')

  let seenRoot = false
  let seenRootClose = false
  for (const token of tokens) {
    if (token.type === 'text') {
      if (token.inStyle) checkStyleText(token.value)
      if (!seenRoot && token.value.trim()) throw invalid('text before <svg>')
      if (seenRootClose && token.value.trim()) throw invalid('text after </svg>')
    } else if (token.type === 'open' && token.name.toLowerCase() === 'svg') {
      if (seenRoot) throw invalid('multiple <svg> roots')
      seenRoot = true
    } else if (token.type === 'close' && token.name.toLowerCase() === 'svg') {
      seenRootClose = true
    }
  }
  return tokens
}

function escapeRegExp (value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function rewriteReferences (value, idMap) {
  let result = value
  for (const [oldId, newId] of idMap) {
    result = result.replace(new RegExp(`#${escapeRegExp(oldId)}(?![A-Za-z0-9_.:-])`, 'g'), `#${newId}`)
  }
  return result
}

function rewriteIdList (value, idMap) {
  return value
    .split(/(\s+)/)
    .map((part) => idMap.get(part) ?? rewriteReferences(part, idMap))
    .join('')
}

/**
 * Validate untrusted renderer SVG, reject active/external content, and rewrite
 * every id plus internal reference with a deterministic prefix.
 *
 * @param {string} input
 * @param {{idPrefix?: string, key?: string}} [options]
 * @returns {string}
 */
export function sanitizeSvg (input, options = {}) {
  if (typeof input !== 'string') throw invalid('renderer output is not a string')
  const tokens = parseSvg(input)

  const idMap = new Map()
  for (const token of tokens) {
    if (token.type !== 'open') continue
    for (const attr of token.attrs) {
      if (attr.name.toLowerCase() !== 'id') continue
      const id = attr.value
      if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(id)) throw invalid(`invalid id ${JSON.stringify(id)}`)
      if (idMap.has(id)) throw invalid(`duplicate id ${JSON.stringify(id)}`)
      idMap.set(id, '')
    }
  }

  if (idMap.size > 0 && !options.idPrefix) throw new Error('internal error: missing deterministic idPrefix')
  const prefix = options.idPrefix ?? ''
  for (const [oldId] of idMap) idMap.set(oldId, `${prefix}${oldId}`)

  const out = []
  for (const token of tokens) {
    if (token.type === 'text') {
      out.push(token.inStyle ? rewriteReferences(token.value, idMap) : token.value)
      continue
    }
    if (token.type === 'comment') {
      out.push(token.value)
      continue
    }
    if (token.type === 'close') {
      out.push(`</${token.name}>`)
      continue
    }
    const attrs = token.attrs.map((attr) => {
      const lower = attr.name.toLowerCase()
      let value = attr.value
      if (lower === 'id') {
        value = idMap.get(value) ?? value
      } else if (URL_ATTRIBUTES.has(lower) || IDREF_ATTRIBUTES.has(lower) || lower === 'style' || /\burl\s*\(/i.test(value)) {
        value = lower === 'aria-labelledby' || lower === 'aria-describedby'
          ? rewriteIdList(value, idMap)
          : rewriteReferences(value, idMap)
      }
      return `${attr.name}=${attr.quote}${value}${attr.quote}`
    })
    out.push(`<${token.name}${attrs.length ? ` ${attrs.join(' ')}` : ''}${token.selfClosing ? '/>' : '>'}`)
  }
  return out.join('')
}
