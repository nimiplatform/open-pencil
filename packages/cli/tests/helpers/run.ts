import { CLI_ENTRY } from '#cli-tests/helpers/paths'

import { repoPath } from '@open-pencil/test-support/paths'

export interface CLIResult {
  stdout: string
  stderr: string
  exitCode: number
}

export interface CLIRunOptions {
  /** Text piped to the CLI's standard input. */
  stdin?: string
  /** Variables added to the test's own environment. */
  env?: Record<string, string>
  /** The directory the CLI runs in, which relative output paths land in. */
  cwd?: string
}

/**
 * Runs the CLI from source as a subprocess, with the Bun that runs the tests rather than whatever
 * `bun` a child's PATH resolves (version shims can differ or fail there), and returns its output
 * trimmed.
 */
export async function runCLI(args: string[], options: CLIRunOptions = {}): Promise<CLIResult> {
  // A CLI child is a normal Bun process and does not read the test preload.
  const offlineFonts = repoPath('tests/helpers/fonts/offline-web.ts')
  const proc = Bun.spawn([process.execPath, '--preload', offlineFonts, CLI_ENTRY, ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    stdin: options.stdin === undefined ? undefined : Buffer.from(options.stdin),
    // Passed always: a child spawned without `env` gets the environment Bun started with, not
    // the variables the test preload sets, such as `OPENPENCIL_FONT_DIRS`.
    env: { ...process.env, ...options.env },
    cwd: options.cwd
  })
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text()
  ])
  return { stdout: stdout.trim(), stderr: stderr.trim(), exitCode: await proc.exited }
}
