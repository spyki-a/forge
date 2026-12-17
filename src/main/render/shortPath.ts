import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { win32 } from 'node:path'
import { isLocalAbsolutePath } from '@shared/localPath'
import { isPrintableAscii } from './filterNames'

/*
 * The fonts folder libass is handed, by its Windows short (8.3) path when its
 * own path has a letter outside printable ASCII.
 *
 * Measured on the Windows build this app ships (ffmpeg master of 2018-12-17,
 * CI run 50069442597, tests/integration/nonLatinExport.int.test.ts): with the
 * fonts folder under a folder named in letters outside the system's code
 * page, libass given the folder by its full path chose ArialMT, a fallback,
 * and so did a name relative to the working folder. The same folder under
 * the system's temp folder on C:, given by the short path cmd.exe answered
 * for it (`C:\Users\RUNNER~1\...\FORGE-~1\A6C1~1\fonts`, all ASCII), made
 * libass choose NotoSansDevanagari-Regular, the face in the folder. On the
 * runner's D: drive short names are off: cmd.exe answered the long path, its
 * letters turned into '?' by the console's code page, so an answer can be
 * printable ASCII and still wrong; '?' is never part of a real Windows path.
 *
 * So the answer is used only when it is printable ASCII with no '?', an
 * absolute local path, and stats as the very same folder (the same volume,
 * the same file id): cmd.exe given a working folder it refuses (a share)
 * runs in the Windows folder instead, and that answer must not get through.
 * The folder is only the child's working folder, never in its command or
 * arguments, and nothing here logs or puts the folder in an error.
 */

/** cmd.exe's arguments, exactly as measured: no AutoRun, the command as written, the short form of `.`. */
export const SHORT_PATH_ARGS: readonly string[] = ['/d', '/s', '/c', 'for %I in (.) do @echo %~sI']

/** How long cmd.exe is given before the folder goes as it is. */
export const SHORT_PATH_TIMEOUT_MS = 5000

/** Only on Windows, only for a folder whose path has a character outside printable ASCII. */
export function needsShortPath(folder: string | undefined, platform: NodeJS.Platform = process.platform): folder is string {
  return platform === 'win32' && folder !== undefined && !isPrintableAscii(folder)
}

/**
 * cmd.exe by its absolute path under the system root: a bare `cmd.exe` is
 * looked for in the child's working folder first, and that is the fonts
 * folder.
 */
export function cmdPath(env: NodeJS.ProcessEnv = process.env): string {
  return win32.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', 'cmd.exe')
}

export interface ShortPathRunOptions {
  cwd: string
  windowsHide: true
  timeout: number
}

export type ShortPathRunner = (file: string, args: readonly string[], options: ShortPathRunOptions) => Promise<{ stdout: string }>

/** The real runner. `latin1`: every byte above 0x7F stays a character outside ASCII, so a code page's letters are refused below. */
const runCmd: ShortPathRunner = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(file, [...args], { ...options, encoding: 'latin1' }, (err, stdout) => (err ? reject(err) : resolve({ stdout: String(stdout) })))
  })

/** What the identity check reads of a path: injectable for tests. */
export type ShortPathStat = (path: string, options: { bigint: true }) => Promise<{ isDirectory(): boolean; dev: bigint; ino: bigint }>

/** The same folder: both directories, on one volume, with one file id that is not zero. */
async function sameFolder(a: string, b: string, statOf: ShortPathStat): Promise<boolean> {
  try {
    const [x, y] = await Promise.all([statOf(a, { bigint: true }), statOf(b, { bigint: true })])
    return x.isDirectory() && y.isDirectory() && x.ino !== 0n && x.dev === y.dev && x.ino === y.ino
  } catch {
    return false
  }
}

/**
 * The folder's short path, or `null`. Never throws: a failed, slow or
 * unusable answer is `null`, and the caller hands the folder as it is.
 */
export async function windowsShortPath(
  folder: string,
  o: { run?: ShortPathRunner; env?: NodeJS.ProcessEnv; stat?: ShortPathStat } = {}
): Promise<string | null> {
  try {
    const { stdout } = await (o.run ?? runCmd)(cmdPath(o.env), SHORT_PATH_ARGS, { cwd: folder, windowsHide: true, timeout: SHORT_PATH_TIMEOUT_MS })
    const lines = String(stdout)
      .split(/\r?\n|\r/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    const answer = lines[lines.length - 1] ?? ''
    if (answer.length === 0 || !isPrintableAscii(answer) || answer.includes('?')) return null
    if (!win32.isAbsolute(answer) || !isLocalAbsolutePath(answer)) return null
    return (await sameFolder(folder, answer, o.stat ?? stat)) ? answer : null
  } catch {
    return null
  }
}
