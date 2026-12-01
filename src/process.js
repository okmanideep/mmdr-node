import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { ErrorCodes, MmdrError, reasonOrAbort } from './errors.js'

const STDERR_LIMIT = 64 * 1024

/**
 * Execute the packaged mmdr binary asynchronously. The diagram is sent over
 * stdin; no shell, PATH lookup, temporary shell script, or host font discovery
 * is involved.
 *
 * @param {{
 *   binaryPath: string,
 *   source: string,
 *   config: object,
 *   fontPaths: string[],
 *   signal: AbortSignal,
 *   maxOutputBytes: number
 * }} options
 */
export async function runMermaidProcess (options) {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'mmdr-node-'))
  const configPath = path.join(directory, 'config.json')
  try {
    await fsp.writeFile(configPath, JSON.stringify(options.config), { mode: 0o600 })
    const args = [
      '--input', '-',
      '--outputFormat', 'svg',
      '--configFile', configPath
    ]
    for (const fontPath of options.fontPaths) args.push('--font-file', fontPath)

    return await new Promise((resolve, reject) => {
      let settled = false
      let stdoutBytes = 0
      let stderrBytes = 0
      const stdout = []
      const stderr = []
      const child = spawn(options.binaryPath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      })

      const cleanup = () => {
        options.signal.removeEventListener('abort', onAbort)
      }
      const settle = (fn, value) => {
        if (settled) return
        settled = true
        cleanup()
        fn(value)
      }
      const kill = () => {
        try {
          child.kill('SIGKILL')
        } catch {
          // The process may already have exited.
        }
      }
      const fail = (error) => {
        kill()
        settle(reject, error)
      }
      const onAbort = () => fail(reasonOrAbort(options.signal.reason))

      options.signal.addEventListener('abort', onAbort, { once: true })
      if (options.signal.aborted) {
        onAbort()
        return
      }

      child.on('error', (cause) => {
        fail(new MmdrError(ErrorCodes.SPAWN_FAILED, `Could not start the packaged mmdr binary at ${options.binaryPath}: ${cause.message}`, { cause }))
      })

      child.stdout.on('data', (chunk) => {
        stdoutBytes += chunk.length
        if (stdoutBytes > options.maxOutputBytes) {
          fail(new MmdrError(ErrorCodes.OUTPUT_TOO_LARGE, `mmdr produced more than ${options.maxOutputBytes} bytes of SVG output`))
          return
        }
        stdout.push(chunk)
      })

      child.stderr.on('data', (chunk) => {
        stderrBytes += chunk.length
        if (stderrBytes <= STDERR_LIMIT) {
          stderr.push(chunk)
        } else if (stderrBytes - chunk.length <= STDERR_LIMIT) {
          const remaining = STDERR_LIMIT - (stderrBytes - chunk.length)
          stderr.push(chunk.subarray(0, Math.max(0, remaining)))
          stderr.push(Buffer.from('\n[stderr truncated]'))
        }
      })

      child.on('close', (code, signal) => {
        if (settled) return
        const stderrText = Buffer.concat(stderr).toString('utf8').trim()
        if (options.signal.aborted) {
          settle(reject, reasonOrAbort(options.signal.reason))
          return
        }
        if (code !== 0) {
          const suffix = stderrText ? `: ${stderrText}` : ''
          settle(reject, new MmdrError(
            ErrorCodes.RENDERER_FAILED,
            `mmdr failed with exit code ${code}${signal ? ` (signal ${signal})` : ''}${suffix}`,
            { exitCode: code, signal, stderr: stderrText }
          ))
          return
        }
        if (stderrText.includes('text metrics will be approximate')) {
          settle(reject, new MmdrError(
            ErrorCodes.FONT_NOT_RESOLVED,
            `mmdr could not resolve the packaged JetBrains Mono face; refusing approximate text metrics. ${stderrText}`,
            { stderr: stderrText }
          ))
          return
        }
        const svg = Buffer.concat(stdout).toString('utf8')
        if (svg.trim() === '') {
          settle(reject, new MmdrError(ErrorCodes.INVALID_OUTPUT, 'mmdr exited successfully but wrote no SVG output', { stderr: stderrText }))
          return
        }
        settle(resolve, { svg, stderr: stderrText })
      })

      child.stdin.on('error', (cause) => {
        if (cause && cause.code === 'EPIPE') return
        fail(new MmdrError(ErrorCodes.SPAWN_FAILED, `Could not write the Mermaid source to mmdr stdin: ${cause.message}`, { cause }))
      })
      child.stdin.end(options.source)
    })
  } finally {
    await fsp.rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}
