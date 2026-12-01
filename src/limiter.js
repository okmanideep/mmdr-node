import { abortError } from './errors.js'

/**
 * Small FIFO concurrency limiter. Queue waiters can be aborted before start.
 * @param {number} limit
 */
export function createLimiter (limit) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('limiter limit must be a positive integer')
  let active = 0
  const queue = []

  function pump () {
    while (active < limit && queue.length > 0) {
      const entry = queue.shift()
      if (entry.signal) entry.signal.removeEventListener('abort', entry.onAbort)
      if (entry.signal?.aborted) {
        entry.reject(abortError())
        continue
      }
      entry.started = true
      active++
      Promise.resolve()
        .then(entry.task)
        .then(
          (value) => {
            active--
            entry.resolve(value)
            pump()
          },
          (error) => {
            active--
            entry.reject(error)
            pump()
          }
        )
    }
  }

  /** @param {() => Promise<any>} task @param {{signal?: AbortSignal}} [options] */
  function run (task, options = {}) {
    return new Promise((resolve, reject) => {
      const signal = options.signal
      if (signal?.aborted) {
        reject(abortError())
        return
      }
      const entry = { task, resolve, reject, signal, started: false }
      entry.onAbort = () => {
        if (entry.started) return
        const at = queue.indexOf(entry)
        if (at !== -1) queue.splice(at, 1)
        reject(abortError())
      }
      signal?.addEventListener('abort', entry.onAbort, { once: true })
      queue.push(entry)
      pump()
    })
  }

  return {
    run,
    get active () { return active },
    get pending () { return queue.length }
  }
}
