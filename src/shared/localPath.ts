import { PLAIN_FILE_NOT_LOCAL } from './errorText'

/**
 * What a refusal of such a path says, wherever it reaches the screen: that
 * the file is on a share or online, and the way out (copy it here, or map
 * the share to a drive letter). Never "no longer where it was": the file may
 * be right there on the share, and the person would look for the wrong thing.
 */
export const NOT_A_LOCAL_FILE = PLAIN_FILE_NOT_LOCAL

/**
 * Is this a file on THIS computer, named from the top of a disk?
 *
 * A project names its media by path, and a project can come from anyone: the
 * security review (B5) found that a path in a stranger's project was handed
 * as it stood to `access()` on open and to ffmpeg on Export. On Windows a
 * `\\host\share\a.jpg` path makes the system reach out to that host — and
 * offer it a hashed form of the person's login — before anything is shown;
 * and ffmpeg reads `https://…`, `concat:…`, `tcp://…` and the rest as
 * addresses to fetch, not as files.
 *
 * So this is an ALLOW rule, not a list of things to refuse: the two shapes
 * a local absolute path has, and nothing else.
 *
 *  - A Windows drive path, `C:\…` or `C:/…`. A drive letter is not an
 *    address's scheme (CLAUDE.md: a drive-letter colon is not content).
 *  - A path from the root, `/…` — but never `//…`, nor `/\…` or `\/…`, which
 *    Windows reads as a share exactly as it reads `\\…`.
 *
 * Refused: a share in any spelling (`\\host\share`, `//host/share`,
 * `\\?\UNC\…`, `\\.\…`, `\\?\C:\…`), any `name:` before the path (`file:`,
 * `http:`, `smb:`, `concat:`, `subfile,` is not a path either), a relative
 * path (`a.mp4`, `..\a.mp4`, `\a.mp4`, which is relative to the current
 * drive), an empty string, and anything holding a NUL or a line break.
 *
 * Both shapes are accepted on both systems, on purpose: a project saved on
 * the Mac and opened on Windows (or the other way) carries the other shape,
 * and its relative path is what finds the footage (relink.ts). Each shape is
 * harmless on the other system — a drive path on a Mac is a name that is not
 * there, and `/x` on Windows is the root of the current drive — and neither
 * ever reaches a network.
 */
export function isLocalAbsolutePath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0) return false
  if (/[\0\r\n]/.test(path)) return false
  // Two separators at the start, in any mix, is a share or a device path on Windows.
  if (/^[\\/][\\/]/.test(path)) return false
  if (/^[A-Za-z]:[\\/]/.test(path)) return true
  return path.startsWith('/')
}
