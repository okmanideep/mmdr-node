/** Bounded LRU cache for sanitized SVG strings. */
export class SvgCache {
  /**
   * @param {{maxEntries?: number, maxBytes?: number}} [options]
   */
  constructor (options = {}) {
    this.maxEntries = options.maxEntries ?? 100
    this.maxBytes = options.maxBytes ?? 16 * 1024 * 1024
    if (!Number.isInteger(this.maxEntries) || this.maxEntries < 1) throw new Error('cache maxEntries must be a positive integer')
    if (!Number.isInteger(this.maxBytes) || this.maxBytes < 1) throw new Error('cache maxBytes must be a positive integer')
    /** @type {Map<string, {value: string, bytes: number}>} */
    this.entries = new Map()
    this.bytes = 0
    this.hits = 0
    this.misses = 0
    this.evictions = 0
  }

  /** @param {string} key */
  get (key) {
    const entry = this.entries.get(key)
    if (!entry) {
      this.misses++
      return undefined
    }
    this.entries.delete(key)
    this.entries.set(key, entry)
    this.hits++
    return entry.value
  }

  /** @param {string} key @param {string} value */
  set (key, value) {
    const bytes = Buffer.byteLength(value, 'utf8')
    if (bytes > this.maxBytes) return false
    const existing = this.entries.get(key)
    if (existing) {
      this.bytes -= existing.bytes
      this.entries.delete(key)
    }
    this.entries.set(key, { value, bytes })
    this.bytes += bytes
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      const removed = this.entries.get(oldest)
      this.entries.delete(oldest)
      this.bytes -= removed.bytes
      this.evictions++
    }
    return true
  }

  clear () {
    this.entries.clear()
    this.bytes = 0
  }

  stats () {
    return {
      entries: this.entries.size,
      bytes: this.bytes,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions
    }
  }
}
