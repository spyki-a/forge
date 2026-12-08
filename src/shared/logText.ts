/**
 * The app's log file, its pure half (docs/BETA.md R11): the form of a line,
 * what is taken out of it before it is written, the rotation's arithmetic and
 * the choice of the last lines. The writer is src/main/log.ts; nothing here
 * reads or writes anything, so all of it is tested without Electron.
 *
 * A line is `<ISO time> <level> <source> <message>`: one event, on one line
 * (line breaks inside the message become " | "), cut at LOG_LINE_MAX
 * characters AFTER everything below is taken out, so a cut can never leave
 * half a key behind.
 *
 * What never reaches the file:
 * - a key: the exact saved keys main's store holds, whatever their shape,
 *   as saved, percent-encoded or JSON-escaped (`withoutSecrets`, FIRST, so a
 *   shape rule cannot eat only a saved key's head), then every key-shaped run
 *   (`withoutLogKeys`: errorText's shapes and a few more);
 * - an account's folder: any `/Users/<name>`, `/home/<name>` or
 *   `<drive>:\Users\<name>`, in any case, slash, doubling, JSON escape or
 *   percent-encoding, the 8.3 short form too (`withoutUserFolders`), then the
 *   person's own home in all those forms (`withoutHome`), becomes "~", so a
 *   report built from the log never names the person's account;
 * - the few characters of a model's answer V8 quotes in a JSON parse error
 *   ("Unexpected token 'x', "...the answer..." is not valid JSON"): the quote
 *   becomes "…" (`withoutParseSnippet`). The log carries error messages and
 *   the app's own lines, never the words of the person's work;
 * - a file's name and its folders (`withoutFileNames`, LAST, the owner's
 *   answer of 2026-12-08): every path of the person's becomes "[file]" plus
 *   its extension, and a bare media or project file name too; the app's own
 *   code paths in a stack stay. What it cannot catch is written at the rule.
 */
import { withoutKeys } from './errorText'
import { ALL_EXTENSIONS } from './media'

export type LogLevel = 'error' | 'warn' | 'info'
export type LogSource = 'app' | 'page' | 'helper' | 'export' | 'model' | 'ipc'

/** The longest a written line's message may be. */
export const LOG_LINE_MAX = 2000
/** Past this size, main.log becomes main.1.log before the next write. */
export const LOG_ROTATE_BYTES = 1024 * 1024
/** The files, newest first: at most three. */
export const LOG_FILES = ['main.log', 'main.1.log', 'main.2.log'] as const
/** The folder under userData. */
export const LOG_FOLDER = 'logs'
/** A saved key shorter than this is not looked for (it would take letters out of every word). */
export const SECRET_MIN_LENGTH = 4

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Line breaks become " | ", so one event is one line. */
export function oneLine(text: string): string {
  return text.replace(/\r\n|\r|\n/g, ' | ')
}

/** A separator in any form a path is written in: either slash, doubled, JSON's "\/", or percent-encoded. */
const SEP = '(?:[\\\\/]|%2[Ff]|%5[Cc])+'
/** One folder name: any character but a separator, a line break, a quote or a character Windows refuses; %20 and its kind kept inside. */
const SEGMENT = `(?:%(?!2[Ff]|5[Cc])[0-9A-Fa-f]{2}|[^\\\\/\\r\\n\\t"'\`<>|*?:%]){1,64}`
/** Where a folder name ends: a separator, a space, a quote, a colon, a bracket or comma, or the end. */
const SEGMENT_END = `(?=${SEP}|[\\s"'\`),;:\\]]|$)`
const USER_FOLDER = new RegExp(`(?:\\b[A-Za-z](?::|%3[Aa]))?${SEP}(?:Users|home|Documents and Settings)${SEP}${SEGMENT}${SEGMENT_END}`, 'gi')

/**
 * Any account's folder becomes "~", whoever's it is and however it is
 * written: `/Users/<name>`, `/home/<name>`, `<drive>:\Users\<name>` in either
 * slash, in any case, doubled, JSON-escaped or percent-encoded (a page's
 * stack frame is a `file:///C:/Users/Jane%20Doe/...` address, the media
 * address is `?p=%2FUsers%2Fjane%2F...`), and the 8.3 short form Windows
 * puts in TEMP (`C:\Users\JANEDO~1`). The exact home below catches a home
 * that is not under such a folder.
 */
export function withoutUserFolders(text: string): string {
  return text.replace(USER_FOLDER, '~')
}

function encodedForms(form: string): string[] {
  const out = [form]
  try {
    out.push(encodeURI(form), encodeURIComponent(form))
  } catch {
    // A lone surrogate: no encoded form exists.
  }
  return out
}

/**
 * The home folder becomes "~". `home` is the folder as the system gives it
 * (`/Users/jane`, `C:\Users\Jane`); every form it can be written in is
 * looked for, in any case (both systems' folders ignore case): forward and
 * back slashes, doubled backslashes (a path inside JSON text), JSON's "\/",
 * and percent-encoded (a file: address). Only a whole folder name: home
 * `/Users/jane` leaves `/Users/janet` to `withoutUserFolders`. A home that is
 * empty or the root is not looked for.
 */
export function withoutHome(text: string, home: string): string {
  const trimmed = home.replace(/[\\/]+$/, '')
  if (trimmed.length < 2) return text
  const forward = trimmed.split('\\').join('/')
  const back = trimmed.split('/').join('\\')
  const forms = new Set<string>()
  for (const form of [trimmed, forward, back, back.split('\\').join('\\\\'), forward.split('/').join('\\/')]) {
    for (const each of encodedForms(form)) forms.add(each)
  }
  const pattern = [...forms]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')
  return text.replace(new RegExp(`(?:${pattern})(?![\\p{L}\\p{N}_])`, 'giu'), '~')
}

/** Every saved key that appears, exactly as saved, percent-encoded or JSON-escaped, becomes "[key]". */
export function withoutSecrets(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) {
    if (typeof secret !== 'string') continue
    const key = secret.trim()
    if (key.length < SECRET_MIN_LENGTH) continue
    const forms = new Set([...encodedForms(key), JSON.stringify(key).slice(1, -1)])
    for (const form of [...forms].sort((a, b) => b.length - a.length)) out = out.split(form).join('[key]')
  }
  return out
}

/** Key shapes the log takes out beyond errorText's: a Basic header, an api-key field, and Groq, GitHub and Hugging Face tokens. */
const LOG_KEY_SHAPES = [
  // "Authorization: Basic …", and a bare "Basic <base64>" that holds a digit, + / or = (so the word "basic" in a sentence stays).
  /\bauthorization["']?\s*[:=]\s*["']?basic\s+[^\s"',;}]+/gi,
  /\bBasic\s+(?=[A-Za-z0-9+/]*[0-9+/=])[A-Za-z0-9+/]{12,}={0,2}/g,
  /\b(?:x-)?api[-_]key\b["']?\s*[:=]\s*["']?[^\s"',;}]+/gi,
  /\b(?:gsk|ghp|gho|hf|github_pat)_[A-Za-z0-9_]{16,}/g
]

/** Every key-shaped run taken out: errorText's shapes, then the log's own. */
export function withoutLogKeys(text: string): string {
  return LOG_KEY_SHAPES.reduce((out, shape) => out.replace(shape, '[key]'), withoutKeys(text))
}

/** V8's quote of the text it could not parse (a model's answer, in this app) becomes "…". */
export function withoutParseSnippet(text: string): string {
  // The quote is not escaped inside (V8 writes `"{"a": tru wedding w"...`), so it runs to the last quote before the words.
  return text.replace(/, (?:\.\.\.)?"[^\n]*?"(?:\.\.\.)? is not valid JSON/g, ', "…" is not valid JSON')
}

/** What is taken out of every line before it is written, and before it is read back. */
export interface LogRedaction {
  home: string
  secrets: readonly string[]
}

/* ------------------------------------------------------- file names */

/** What a person's file's name and folders become in the log. */
export const FILE_WORD = '[file]'
/** What a person's folder (a path that ends at a separator) becomes. */
export const FOLDER_WORD = '[folder]'

/**
 * The extensions whose bare name (no folder before it) is taken out: every
 * media kind the app imports (src/shared/media.ts, so a new kind is covered
 * by itself), the project (.forge), a saved look (.forgelook, look.ts's
 * LOOK_EXTENSION: a test holds the two equal), a .cube grade, the caption
 * files, a picture's .svg, and the text, JSON and part files the app writes
 * beside them.
 */
/** A camera's own file kinds: not imported, but a name of the person's all the same. */
export const CAMERA_EXTENSIONS: readonly string[] = ['mts', 'm2ts', 'mxf', 'braw', 'r3d', 'cr2', 'cr3', 'nef', 'arw', 'dng', 'raf', 'orf', 'rw2']

export const LOG_FILE_EXTENSIONS: readonly string[] = [
  ...ALL_EXTENSIONS,
  'forge',
  'forgelook',
  'cube',
  'ass',
  'srt',
  'vtt',
  'svg',
  'txt',
  'json',
  'part',
  // A camera's own files, which a wedding's footage often arrives as even
  // though the app does not import them: AVCHD (.mts, .m2ts), broadcast
  // (.mxf), cinema raw (.braw, .r3d) and photo raw.
  ...CAMERA_EXTENSIONS
]

/**
 * Names the app makes itself, which carry nothing of the person's and help
 * find a fault: a failed export's graph script (main/render/renderJob.ts,
 * `graph-<uuid>.txt`). Its folders still go; the name stays.
 */
const APP_MADE_NAME = /^graph-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.txt$/i

/** The internal marks of one pass: a kept code path's number between two NULs, and "[file]" while the pass runs. */
const KEEP = '\u0000'
const FILE_MARK = '\u0001'

const EXT = `(?:${[...LOG_FILE_EXTENSIONS].sort((a, b) => b.length - a.length).join('|')})`
/** A separator in every form: either slash, doubled, or percent-encoded. */
const PATH_SEP = '(?:[\\\\/]|%2[Ff]|%5[Cc])'
/**
 * Where a person's path begins: a file: address; "~" then a separator (an
 * account or home folder the rules above already turned into "~"); a drive
 * letter with no letter or digit before it, its colon as written, escaped
 * for a filter (`C\:/`, `C\\:/`) or percent-encoded; a share (`\\server`);
 * or a separator at the line's start or after a space, a quote, a bracket,
 * `=`, a backtick, `;` (a second path joined to a first) or ": ", never a "/" with a space after it ("avc1 / 0x31…"
 * in ffmpeg's stream line is not a path). A lone backslash starts one only
 * when another follows in the same word (a JSON "\u00e9" is not a path).
 */
const ROOT =
  `(?:file:\\/\\/\\/?` +
  `|(?<![\\w~])~(?=${PATH_SEP})` +
  `|(?<![A-Za-z0-9])[A-Za-z](?:\\\\{0,2}:|%3[Aa])(?=${PATH_SEP}|~)` +
  `|(?<![\\w\\\\:])\\\\{2,4}(?=[A-Za-z0-9_.$-])` +
  `|(?<=^|[\\s'"(\\[=\`;]|: )(?:\\/|%2[Ff]|%5[Cc])(?=[^\\s\\/])` +
  `|(?<=^|[\\s'"(\\[=\`;]|: )\\\\(?=[^\\s\\\\'"]+\\\\))`
/** What may follow a file's extension for it to be the end of the name. */
const NAME_END = `(?=$|[\\s:,;)\\]}'"&#${KEEP}${FILE_MARK}]|\\.(?:$|\\s))`
/** One character of an unquoted path that has not hit a stop: ": ", " | " (a joined line), " -> ", a kept mark. */
const PATH_CHAR = `(?:(?!: | \\| | -> )[^\\n${KEEP}${FILE_MARK}])`
/**
 * Where an unquoted path with no known extension ends. Its name may hold
 * spaces, so with none of these after it the path runs to the line's end
 * and takes the app's own words after it too ("scan /Volumes/W/Ravi and
 * Sita failed" is written "scan [file]"): the safe direction, said plainly.
 */
const PATH_STOP = `(?=: |:$|\\.$|\\.\\s|[;)]|$| \\| | -> | -[a-z]|${KEEP}|${FILE_MARK})`

/** The app's own code: a marker folder, then a code file with its line and column, or the bundled ffmpeg/ffprobe; the AI helper's Python (its own forge_sidecar and its pack's site-packages) too. */
const CODE_MARKER = '(?:app\\.asar(?:\\.unpacked)?|node_modules|site-packages|forge_sidecar|out[\\\\/](?:main|preload|renderer)|src[\\\\/](?:main|renderer|shared|preload))'
const CODE_FILE = '(?:\\.(?:js|mjs|cjs|ts|tsx|html|map|node|py)(?::\\d+){0,2}|@ff(?:mpeg|probe)-installer[\\\\/][^\\\\/\\s\'"()]+[\\\\/]ff(?:mpeg|probe)(?:\\.exe)?)'
/** A whole code path: anything, a separator (or the start), a marker, a separator, then a code file at its very end. */
const CODE_PATH = new RegExp(`(?:^|[\\\\/])${CODE_MARKER}[\\\\/][^\\s'"()]*?${CODE_FILE}$`)
/** A media or project name in the part before the marker: then it is not the app's code, whatever follows. */
const MEDIA_BEFORE = new RegExp(`\\.${EXT}(?=[\\s'"),;\\]\\\\/]|$)`, 'i')

function isCodePath(text: string): boolean {
  const match = CODE_PATH.exec(text)
  return match !== null && !MEDIA_BEFORE.test(text.slice(0, match.index))
}

const KNOWN_EXTENSION = new RegExp(`\\.(${EXT})$`, 'i')

/**
 * "[file]" plus the name's extension in lower case, only a KNOWN one (a
 * name's "5.30pm" or "John.Smith" is no extension), the app's own name kept,
 * "[folder]" for a folder.
 */
function fileWord(path: string): string {
  if (/(?:[\\/]|%2[Ff]|%5[Cc])$/.test(path)) return FOLDER_WORD
  const name = path.split(/[\\/]|%2[Ff]|%5[Cc]/).pop() ?? ''
  if (APP_MADE_NAME.test(name)) return name
  const ext = KNOWN_EXTENSION.exec(name)
  return ext ? `${FILE_MARK}.${ext[1].toLowerCase()}` : FILE_MARK
}

const QUOTED_CODE = /\(([^()\n]+)\)|(['"])([^'"\n]+)\2/g
/** A stack frame with no brackets (Node's anonymous "at <path>:1:2", "at async <path>:1:2"), whose path may hold spaces ("/Volumes/3dit 0.1.0-beta.1-arm64/…"). */
const FRAME_CODE = /(?<=(?:^|\| )\s*at (?:async )?)[^|\n]+?:\d+:\d+(?=\s*$|\s\|)/g
const BARE_CODE = /(?<=^|[\s'"(\[=`])[^\s'"()[\]\n]+/g
const QUOTED_PATH = new RegExp(`(['"\`])(${ROOT}[^\\n${KEEP}]*?)\\1(?=$|[\\s:,;)\\]}]|\\.$|\\.\\s| ->)`, 'g')
const ROOTED_PATH = new RegExp(`${ROOT}(?:${PATH_CHAR}*?\\.${EXT}${NAME_END}|${PATH_CHAR}*?${PATH_STOP})`, 'gi')
/*
 * main's own sentences that start with a bare name, which may hold spaces
 * (src/main/imports.ts, readableStill: "<name> could not be read", "<name>
 * could not be converted…"): at the line's start or after ": ", the whole
 * name up to its extension. A NEW sentence of main's that starts with a
 * name must be added here.
 */
const OWN_SENTENCE = new RegExp(`(?<=^|: )(?:[^:\\n${KEEP}${FILE_MARK}\\\\/]|:(?! )){1,200}?\\.(${EXT})(?= could not be (?:read|converted)\\b)`, 'gi')
/*
 * A bare name with no space, or a relative path with no root ("thumbs/
 * Lakshmi.jpg"), ending in a known extension. "=" is no part of it (a
 * name starts after "=" by the look-behind), so "filename=[file].ass" is
 * not taken whole by a second pass.
 */
const BARE_NAME = new RegExp(`(?<=^|[\\s'"(\\[=\`])[^\\s'"=:<>|*?${KEEP}${FILE_MARK}]{1,120}\\.${EXT}${NAME_END}`, 'gi')

/**
 * Every file name and folder of the person's taken out of a text, for the
 * log (the owner's answer of 2026-12-08): a couple's names live in their
 * files' names. Run LAST in redactText, so the account folder is already
 * "~" where this under-reaches, and again on every line read back for a
 * report, so a line an earlier build wrote is clean in the report too.
 *
 * 1. The app's own code paths are set aside first and come back as they
 *    were: a stack frame in app.asar, out/main, node_modules or (in
 *    development) src/main…, with its line and column, and the bundled
 *    ffmpeg; inside brackets or quotes such a path may hold spaces
 *    ("C:\Program Files\3dit\…"), and so may a frame with no brackets
 *    ("at /Volumes/3dit 0.1.0-beta.1-arm64/…/index.js:12:5"). The AI
 *    helper's own Python frames are kept the same way. node:internal/… has
 *    no root and is never touched.
 * 2. A quoted path (Node's `open '<path>'`, Python's `"<path>"`, ffmpeg's
 *    `from '<path>':`, the export's command line): the closing quote is the
 *    same quote followed by the end of a word, so "Bride's" stays inside.
 * 3. An unquoted path: up to a known extension, else to ": ", ";", ")",
 *    " -> ", " -x" (the next flag), a closing full stop or the end. Its name
 *    may hold spaces, brackets and any letters.
 * 4. main's own sentences that start with a bare name (above).
 * 5. A bare name with a known extension and no space, or a relative path
 *    with no space ("thumbs/Lakshmi.jpg").
 * Each becomes "[file].<ext>" (the extension helps find a fault), a folder
 * "[folder]"; a graph script's own name stays. Running it twice changes
 * nothing.
 *
 * What it CANNOT catch, said plainly: a bare name with spaces in a sentence
 * the app does not know ("Bride 5.30pm.jpg" loses only its last word); a
 * bare name whose extension is not in the list; a quoted path whose name
 * holds the same quote followed by a space ('"the "best" day"' keeps
 * "day"); a project's, a clip's or a linked video's TITLE, which is no
 * path (a couple's names in a title stay); a path with no root (a relative
 * one) that holds a space or has no known extension; and the bytes already
 * on disk from an earlier build (Help > Show Logs opens the raw file; a
 * report's lines are cleaned as they are read).
 */
export function withoutFileNames(text: string): string {
  const kept: string[] = []
  const keep = (code: string): string => `${KEEP}${kept.push(code) - 1}${KEEP}`
  // An earlier pass's "[file]" (a line read back) becomes the pass's own mark, which no rule spans, so "[file].mov;[file].mov" is not taken whole as one bare name.
  let out = text.split(FILE_WORD).join(FILE_MARK)
  out = out.replace(QUOTED_CODE, (whole: string, inParens?: string, _q?: string, inQuotes?: string) =>
    isCodePath(inParens ?? inQuotes ?? '') ? (inParens !== undefined ? `(${keep(inParens)})` : keep(whole)) : whole
  )
  out = out.replace(FRAME_CODE, (frame: string) => (isCodePath(frame) ? keep(frame) : frame))
  out = out.replace(BARE_CODE, (token: string) => (isCodePath(token) ? keep(token) : token))
  out = out.replace(QUOTED_PATH, (_whole: string, quote: string, path: string) => `${quote}${fileWord(path)}${quote}`)
  out = out.replace(ROOTED_PATH, (path: string) => fileWord(path))
  out = out.replace(OWN_SENTENCE, (_name: string, ext: string) => `${FILE_MARK}.${ext.toLowerCase()}`)
  out = out.replace(BARE_NAME, (name: string) => fileWord(name))
  out = out.replace(new RegExp(`${KEEP}(\\d+)${KEEP}`, 'g'), (_m: string, n: string) => kept[Number(n)] ?? '')
  return out.split(FILE_MARK).join(FILE_WORD)
}

/** Keys, saved keys, the home folder, a parse quote and every file's name taken out of a text (a line read back goes through this again). */
export function redactText(text: string, redact: LogRedaction): string {
  // The exact saved keys FIRST: a key-shape rule could eat only a saved key's head ("sk-abcd" of "sk-abcd.efgh") and leave its tail.
  let out = withoutSecrets(text, redact.secrets)
  out = withoutLogKeys(out)
  out = withoutUserFolders(out)
  out = withoutHome(out, redact.home)
  out = withoutParseSnippet(out)
  // LAST: the account is already "~" where this rule under-reaches, and the parse quote is gone before it looks.
  return withoutFileNames(out)
}

/** A message made safe to write: one line, everything above taken out, and cut LAST. */
export function cleanMessage(message: string, redact: LogRedaction): string {
  const text = redactText(oneLine(message), redact)
  return text.length > LOG_LINE_MAX ? `${text.slice(0, LOG_LINE_MAX - 1)}…` : text
}

/** One line of the file, without its line ending. The message must already be clean. */
export function formatLine(at: Date, level: LogLevel, source: LogSource, message: string): string {
  return `${at.toISOString()} ${level} ${source} ${message}`
}

/** Whether the file must turn over before `adding` bytes go in: only a file with something in it. */
export function mustRotate(size: number, adding: number, limit = LOG_ROTATE_BYTES): boolean {
  return size > 0 && size + adding > limit
}

/**
 * The renames that turn the files over, in the order they must happen:
 * main.1.log to main.2.log (the old main.2.log goes), then main.log to
 * main.1.log. Names only; the writer joins them to the folder.
 */
export function rotationSteps(): Array<{ from: string; to: string }> {
  const steps: Array<{ from: string; to: string }> = []
  for (let i = LOG_FILES.length - 1; i > 0; i--) steps.push({ from: LOG_FILES[i - 1], to: LOG_FILES[i] })
  return steps
}

/**
 * The last `n` lines of the files' texts, newest file first in `texts`
 * (main.log, then main.1.log, …): the lines come back oldest first, empty
 * lines left out.
 */
export function lastLines(texts: readonly string[], n: number): string[] {
  if (!(n > 0)) return []
  const out: string[] = []
  for (const text of texts) {
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '')
    out.unshift(...lines.slice(Math.max(0, lines.length - (n - out.length))))
    if (out.length >= n) break
  }
  return out.slice(Math.max(0, out.length - n))
}

/** The source a console line belongs to, by the prefix main's lines carry. */
export function sourceOfConsoleLine(text: string): LogSource {
  if (/^\[(?:sidecar|helper)\]/.test(text)) return 'helper'
  if (/^\[forge\] export\b/.test(text)) return 'export'
  return 'app'
}

/** A job's source word, by its queue's preset. */
export function sourceOfJob(presetId: string): LogSource {
  if (presetId === 'render') return 'export'
  if (presetId === 'helper' || presetId.startsWith('helper')) return 'helper'
  return 'app'
}

/** The property a failed ffmpeg run's error carries its last stderr lines on (main/ffmpeg/run.ts). */
export const STDERR_TAIL = 'stderrTail'

/**
 * The last lines ffmpeg wrote to stderr before a failed run, as the run's
 * error carries them, for the log only: the error's message is the shorter
 * tail it always was, so nothing that reads the message changes. Empty for
 * anything else.
 */
export function stderrTailOf(err: unknown): string[] {
  const tail = err && typeof err === 'object' ? (err as Record<string, unknown>)[STDERR_TAIL] : undefined
  return Array.isArray(tail) ? tail.filter((line): line is string => typeof line === 'string') : []
}

/** One line to write. */
export interface LogEntry {
  level: LogLevel
  source: LogSource
  message: string
}

/**
 * What a finished job writes: one line with its kind and how long it took;
 * for a failure, then each of ffmpeg's last stderr lines (`tail`) as a line
 * of its own, so the 2,000-character cut of one line cannot hide the error at
 * their end. A cancel writes nothing. Never the job's input or its name.
 */
export function jobEntries(presetId: string, ms: number, outcome: 'done' | 'failed' | 'cancelled', tail: readonly string[] = []): LogEntry[] {
  if (outcome === 'cancelled') return []
  const source = sourceOfJob(presetId)
  const seconds = `${(Math.max(0, ms) / 1000).toFixed(1)} s`
  if (outcome === 'done') return [{ level: 'info', source, message: `${presetId} job done in ${seconds}` }]
  return [
    { level: 'error', source, message: `${presetId} job failed after ${seconds}${tail.length > 0 ? `; ffmpeg's last ${tail.length} lines follow` : ''}` },
    ...tail.map((line) => ({ level: 'error' as const, source, message: `ffmpeg: ${line}` }))
  ]
}

/** The first line written at start. */
export interface StartFacts {
  name: string
  version: string
  packaged: boolean
  platform: string
  systemVersion: string
  arch: string
  electron: string
  chrome: string
}

export function startMessage(f: StartFacts): string {
  return `${f.name} ${f.version} started (${f.packaged ? 'packaged' : 'development'}); ${f.platform} ${f.systemVersion}, ${f.arch}; Electron ${f.electron}, Chrome ${f.chrome}`
}
