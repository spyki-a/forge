/**
 * An error, in the words the person needs (docs/BETA.md R2 item 5).
 *
 * Every toast, notice and status line that shows why something failed goes
 * through `plainError` (or `caughtError`, which is it plus a line in the log).
 * A raw error never reaches the screen: no channel name, no "Error:", no
 * stack, no exit code, and no folder path, which can hold the person's user
 * name (so this is a privacy matter too).
 *
 * What it does, in order:
 *
 * 1. `unwrapError`: the message as main wrote it. Electron's `invoke` rejects
 *    with "Error invoking remote method '<channel>': <Class>: <message>"; both
 *    prefixes go. The store matches on this text ('Cancelled', the speech
 *    model's "not downloaded yet") and never shows it.
 * 2. Folders go: an absolute path (POSIX, `~/`, a drive letter, UNC,
 *    `file://`) keeps only its last part, the file's own name.
 * 3. The failures the app knows get the app's own sentences: the AI helper
 *    not installed, stopped or unable to start, damaged, an install that
 *    failed, a part of it missing, too slow; a model server's refusal by its
 *    status (never its body); a project file that is not one; a file that is
 *    gone, cannot be opened, or cannot be read as media; no room on the disk;
 *    no network or nothing answering; a timeout; a link yt-dlp refused;
 *    ffmpeg's own failure. Word classes are read with the folders gone.
 * 4. Anything left that reads as a plain sentence is main's own (they are
 *    written to be shown: "That is not a link this app read") and is kept as
 *    it is.
 * 5. Anything else, a stack, an exit code, a program's output, words such as
 *    "undefined" or "JSON", is `SOMETHING_WENT_WRONG`, which never carries the
 *    raw text. `caughtError` puts the raw text in the log (console.error,
 *    which R11's log file reads through the window's console-message event:
 *    src/main/log.ts).
 *
 * Pure: `plainError` reads nothing and writes nothing, so it can run while a
 * panel draws. It is idempotent: each of its own sentences comes back
 * unchanged.
 */
import { HELPER_NEEDS_UPDATE, HELPER_NOT_INSTALLED } from './sidecar/status'
import { HELPER_PYTHON_MISSING, HELPER_RECEIPT_UNREADABLE } from './sidecar/helperPython'
import { REPORT_EMAIL_REFUSED, REPORT_NEEDS_WORDS, REPORT_NOT_SENT } from './report'
import { UPDATE_NOT_CHECKED } from './update'
import { STDERR_TAIL } from './logText'
// The sentence for a file on a share: its words are localPath.ts's, which imports nothing (tests/importRings.test.ts).
import { NOT_A_LOCAL_FILE } from './localPath'
import { BOT_KEY } from './telegramKey'

/* ----------------------------------------------------------- the sentences */

/** "Install it in Settings, then try again" is REEL_BEATS_NO_HELPER's own step. */
export const PLAIN_HELPER_NOT_INSTALLED = `${HELPER_NOT_INSTALLED}. Install it in Settings, then try again.`
export const PLAIN_HELPER_NEEDS_UPDATE = `${HELPER_NEEDS_UPDATE}. Update it in Settings, then try again.`
/** Main's "The AI helper stopped (code N)" without its code. */
export const PLAIN_HELPER_STOPPED = 'The AI helper stopped unexpectedly. Try again; if it stops again, repair it in Settings.'
/** A spawn that failed, Windows' 9009 (no Python where one was looked for) among them. */
export const PLAIN_HELPER_NO_START = 'The AI helper could not start. Repair or install it in Settings, then try again.'
/** The helper's "<part> unavailable: <why>" for a method whose module would not load. */
export const PLAIN_HELPER_PART_MISSING = 'That needs a part of the AI helper that is not working on this computer. Repair it in Settings, then try again.'
export const PLAIN_HELPER_TOO_SLOW = 'The AI helper took too long to answer. Try again.'
/** A damaged pack's reasons (helperPython.ts: its install record unreadable, its Python gone): Repair is the way out, as the row says. */
export const PLAIN_HELPER_DAMAGED = "The AI helper's files are damaged. Repair it in Settings, then try again."
/** An install or a repair that failed part way (install.ts "did not start from its new folder", pip.ts "pip could not install"). */
export const PLAIN_HELPER_INSTALL_FAILED = 'The AI helper could not be installed. Press Install or Repair in Settings to try again.'
export const PLAIN_FILE_GONE = 'A file this needs is no longer where it was. If it was moved, renamed or on a drive that was unplugged, put it back and try again.'
/**
 * A file named by a network share or an address, not a file of this computer
 * (security review B5, shared/localPath.ts). Refused where a file comes in
 * (import, relink, a look) and where one is read (the export, a waveform), so
 * nothing looks as if it works and then fails; a mapped drive letter is a
 * file of this computer and works. The words themselves are in
 * shared/localPath.ts, beside the rule.
 */
export const PLAIN_FILE_NOT_LOCAL = NOT_A_LOCAL_FILE
export const PLAIN_FILE_LOCKED = 'A file this needs could not be opened. It may be open in another app, or the app may not be allowed to use that folder.'
/** ffprobe's and ffmpeg's words for an input they cannot read: a damaged file, or one in a format they do not open. */
export const PLAIN_FILE_UNREADABLE = 'That file could not be read as a video, picture or sound. It may be damaged, or in a format the app does not open.'
export const PLAIN_DISK_FULL = 'There is not enough room on the disk. Free some space, then try again.'
/** ffmpeg's and Node's words when the system had no memory left to give. */
export const PLAIN_OUT_OF_MEMORY = 'The computer ran out of memory. Close some other apps, then try again.'
/** A name that did not resolve, a network that is down: only these are surely the internet. */
export const PLAIN_NO_NETWORK = 'The internet could not be reached. Check the connection, then try again.'
/**
 * A connection refused or dropped, or Node's bare "fetch failed": the same for
 * a model server on this computer (LM Studio, Ollama) that is not running as
 * for a host online, so the sentence names both.
 */
export const PLAIN_NO_ANSWER = 'Nothing answered. If a model on this computer was asked, check that its server is running; otherwise check the internet connection. Then try again.'
/** A model server's 401 or 403 (main/director.ts "The server returned N"). */
export const PLAIN_KEY_REFUSED = 'The server did not accept the key. Check the key in Settings > AI models, then try again.'
/** A model server's 404. */
export const PLAIN_SERVER_NOT_FOUND = 'The server has no such address or model. Check the address and the model in Settings > AI models.'
/** A model server's 429 or 5xx. */
export const PLAIN_SERVER_BUSY = 'The server is busy, or the account has used its allowance. Try again later.'
/** Any other refusal by a model server. */
export const PLAIN_SERVER_REFUSED = 'The server refused the request. Check the address, the model and the key in Settings > AI models.'
/** A project file that does not read as one (shared/project.ts ProjectFormatError). */
export const PLAIN_NOT_A_PROJECT = 'That file is not a project this app can open.'
/** yt-dlp's refusals of a link (HTTP errors, a page it cannot download, a site it does not know). */
export const PLAIN_LINK_UNREADABLE = 'That link could not be read. Check that it opens in a browser, then try again.'
/*
 * yt-dlp's refusals of a link by its own words (Round 6, item 4): a check the
 * app cannot pass, a sign-in it cannot give, a rate limit, no format it can
 * take, copy protection. Each names no flag, no tool and no site's own words.
 */
/** YouTube's "Sign in to confirm you're not a bot" and its captcha challenge. */
export const PLAIN_LINK_BOT_CHECK = 'The site asked to check that a person is watching, which the app cannot do. Try again later, or try another link.'
/** "Sign in to confirm your age", an age-restricted video. */
export const PLAIN_LINK_AGE = 'This video is age-restricted and needs a sign-in, which the app cannot do. Try another link.'
/** A private or members-only video, one for registered users, a login page. */
export const PLAIN_LINK_SIGN_IN = 'This video needs a sign-in, which the app cannot do. Try another link.'
/** HTTP 429, YouTube's session rate limit. */
export const PLAIN_LINK_BUSY = 'The site is turning requests away for now. Wait a while, then try again.'
/** "Requested format is not available": no stream the format selector takes (args/format.ts), not too high a quality. */
export const PLAIN_LINK_NO_FORMAT = 'This video is not offered in a form the app can download. Try another link.'
/** "This video is DRM protected". */
export const PLAIN_LINK_DRM = 'This video is copy-protected, so the app cannot download it. Try another link.'
/** ffmpeg's own failure with nothing more specific in its words: exports, bakes and cuts. */
export const PLAIN_ENGINE_FAILED = 'The video engine could not finish this. Check that the files it uses are still in place, then try again.'
export const PLAIN_TOO_SLOW = 'It took too long to answer. Try again.'
/** The model's answer would not parse (provider.ts), or is not the shape asked for (validate.ts, validateGraphics.ts). */
export const PLAIN_MODEL_UNREADABLE = "The model's answer could not be read. Try again, or try another model."
export const PLAIN_MODEL_CUT_OFF = "The model's answer was cut off before its end. Try again, or try another model."
export const PLAIN_APP_PART_MISSING = 'A part of the app is missing. Reinstall the app, then try again.'
/**
 * An export whose command line is longer than the system takes (Windows caps
 * it at 32,767 characters; spawn refuses with ENAMETOOLONG, the Mac's E2BIG):
 * every piece is an input on that line (docs/EFFECTS.md §47). A range export
 * keeps only the pieces it overlaps, so the marks are the way out. The app
 * takes that way by itself (render/parts.ts), so this is for what it cannot
 * part: the sound, which is made whole.
 */
export const PLAIN_TOO_MANY_PIECES = 'This edit has too many pieces for Windows to export in one go. Export it in parts, using Mark in and Mark out.'
/** An export that failed for no cause the app can name (`exportFailure`): not the engine's general sentence, which tells the person to check files. */
export const PLAIN_EXPORT_FAILED = 'The video engine could not finish this export. Try again. If it fails again, send a report with Help > Report a Problem.'
/** render:start's refusal of a name an export in the list is already writing (main/render/renderJob.ts `outputInUse`). */
export const PLAIN_EXPORT_NAME_IN_USE = 'Another export is already being saved under this name. Choose another name, or wait for it to finish.'
/** Everything the app cannot put in plain words. Never carries the raw text. */
export const SOMETHING_WENT_WRONG = 'Something went wrong. Try again; if it keeps happening, restart the app.'

/** Every sentence `plainError` writes itself (each passes through it unchanged). */
export const PLAIN_ERROR_SENTENCES = [
  PLAIN_HELPER_NOT_INSTALLED,
  PLAIN_HELPER_NEEDS_UPDATE,
  PLAIN_HELPER_STOPPED,
  PLAIN_HELPER_NO_START,
  PLAIN_HELPER_PART_MISSING,
  PLAIN_HELPER_TOO_SLOW,
  PLAIN_HELPER_DAMAGED,
  PLAIN_HELPER_INSTALL_FAILED,
  PLAIN_FILE_GONE,
  PLAIN_FILE_LOCKED,
  PLAIN_FILE_NOT_LOCAL,
  PLAIN_FILE_UNREADABLE,
  PLAIN_DISK_FULL,
  PLAIN_OUT_OF_MEMORY,
  PLAIN_NO_NETWORK,
  PLAIN_NO_ANSWER,
  PLAIN_KEY_REFUSED,
  PLAIN_SERVER_NOT_FOUND,
  PLAIN_SERVER_BUSY,
  PLAIN_SERVER_REFUSED,
  PLAIN_NOT_A_PROJECT,
  PLAIN_LINK_UNREADABLE,
  PLAIN_LINK_BOT_CHECK,
  PLAIN_LINK_AGE,
  PLAIN_LINK_SIGN_IN,
  PLAIN_LINK_BUSY,
  PLAIN_LINK_NO_FORMAT,
  PLAIN_LINK_DRM,
  PLAIN_ENGINE_FAILED,
  PLAIN_TOO_SLOW,
  PLAIN_MODEL_UNREADABLE,
  PLAIN_MODEL_CUT_OFF,
  PLAIN_APP_PART_MISSING,
  PLAIN_TOO_MANY_PIECES,
  PLAIN_EXPORT_FAILED,
  PLAIN_EXPORT_NAME_IN_USE,
  // Help > Report a Problem (src/shared/report.ts): main's own three; a 404 or a 405 from a receiver not yet there reads as the first.
  REPORT_NOT_SENT,
  REPORT_NEEDS_WORDS,
  REPORT_EMAIL_REFUSED,
  UPDATE_NOT_CHECKED,
  SOMETHING_WENT_WRONG
] as const

/* --------------------------------------------------------------- unwrap */

/** The thrown thing's own text: an Error's message, a string, an object's `message`, else its String. */
function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') return (err as { message: string }).message
  return String(err)
}

/**
 * Main's sentence without Electron's wrapping ("Error invoking remote method
 * '<channel>': ") and without a class name in front ("Error: ",
 * "SidecarError: ", "TypeError [ERR_X]: "). For matching only: never shown.
 */
export function unwrapError(err: unknown): string {
  let text = messageOf(err).trim()
  text = text.replace(/^Error invoking remote method '[^']*': /, '')
  // A class name, as many times as it was put in front (an Error whose message is another's "Error: …").
  for (;;) {
    const next = text.replace(/^[A-Za-z]*Error(?: \[[A-Z0-9_]+\])?: /, '')
    if (next === text) break
    text = next
  }
  return text
}

/* ---------------------------------------------------------------- paths */

/**
 * The folders of every absolute path, gone: what is left is the file's own
 * name. A path starts at `~/`, `file://`, a drive letter (`C:\`, `C:/`) that
 * no letter comes before (so "https://" is not one), a UNC `\\server\`, a
 * scheme with three slashes (`forge-media:///`) or one (`path:/`), the scheme
 * gone with the folders,
 * or a `/` at the start or after a space, quote, bracket or `=`. Its folders
 * may hold spaces ("my claude") and an apostrophe between two letters
 * ("O'Brien", "Jane's Passport"), never a space just before a separator, so
 * two paths in one line stay two names, and never a quote that closes one. A
 * path that ends at a separator (a folder, no file) keeps its last folder's
 * name, so the sentence still says which.
 */
export function withoutFolders(text: string): string {
  const inName = String.raw`(?:[^\\/\n'"\x60]|(?<=\p{L})'(?=\p{L}))`
  const lastInName = String.raw`(?:[^\\/\n'"\x60\s]|(?<=\p{L})'(?=\p{L}))`
  const segment = String.raw`(?:${inName}*${lastInName})?[\\/]`
  const start = String.raw`(?:file:\/\/|~[\\/]|(?<![A-Za-z])[A-Za-z]:[\\/]|\\\\|(?<![\w+.-])[a-z][a-z0-9+.-]*:\/\/\/|(?<![\w+.-])[a-z][a-z0-9+.-]+:\/(?![\\/\s])|(?<=^|[\s'"(\[=\x60]|: )\/)`
  return text.replace(new RegExp(`${start}(?:${segment})*`, 'gu'), (path: string, at: number, whole: string) => {
    const next = whole[at + path.length]
    const after = whole[at + path.length + 1]
    // A sentence's full stop is not a file's name; a dot file's leading dot (".venv") is.
    const stop = next === '.' && (after === undefined || /\s/.test(after))
    // A file's name follows: it stays, the folders go.
    if (next !== undefined && !stop && !/[\s'"\x60),;\]]/.test(next)) return ''
    // A folder and nothing after it: its own name, not nothing.
    return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
  })
}

/* ------------------------------------------------------------- classify */

/** Node's and the network's error codes, and the words their messages carry. */
const DISK_FULL = /\bENOSPC\b|no space left|disk (?:is )?full|not enough (?:free )?(?:disk )?space/i
/**
 * The system's own refusal of memory (ENOMEM), as Node and ffmpeg's `av_err2str` write it, and x264's. Not "out of
 * memory": a model that does not fit says that of itself.
 */
const NO_MEMORY = /\bENOMEM\b|cannot allocate memory|\bmalloc of size \d+ failed\b/i
/**
 * Surely the network: a name that did not resolve, a network down or unreachable. Python's and Windows' words for a
 * lost network too, as yt-dlp prints them mid-download ("<urlopen error [Errno 51] Network is unreachable>", "No route
 * to host", WinError 10050/10051/10065): before LINK_UNREADABLE, whose "Unable to download video data" they come in.
 */
const NO_NETWORK = /\b(?:ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN)\b|network is unreachable|no route to host|unreachable (?:network|host)|\bWinError 100(?:50|51|65)\b|getaddrinfo|nodename nor servname|name or service not known|temporary failure in name resolution|no address associated with hostname|net::ERR_(?:INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|ADDRESS_UNREACHABLE)\b|networkerror/i
/** Nothing answered: a local model server that is not running gives these as well as a host online (Node's fetch says only "fetch failed"). */
/** yt-dlp's last words after a download that kept dropping ("Giving up after 10 retries", "fragment 1 not found, unable to continue") are the same. */
/** Undici's own words for a body that broke off ("terminated", "other side closed"), only as the WHOLE message (Round 8, item 16): "terminated.mov could not be read" is a file's. */
const NO_ANSWER = /\b(?:ECONNREFUSED|ECONNRESET|ECONNABORTED)\b|connection (?:refused|reset)|socket hang up|fetch failed|failed to fetch|net::ERR_|giving up after \d+ retries|fragment \d+ not found, unable to continue|^(?:terminated|other side closed)$/i
const TIMED_OUT = /\bETIMEDOUT\b|\btimed out\b|\btimeout\b/i
const FILE_GONE = /\bENOENT\b|no such file or directory/i
const FILE_LOCKED = /\b(?:EACCES|EPERM|EBUSY|EROFS|EISDIR|ENOTDIR|EMFILE)\b|permission denied|operation not permitted|resource busy|read-only file system/i
/** ffprobe's and ffmpeg's words for an input they cannot read (probe.ts rejects with ffprobe's stderr). Not "Invalid argument": filters say it too. */
const FILE_UNREADABLE = /invalid data found when processing input|moov atom not found|could not find codec parameters|\bEnd of file\b|ffprobe returned output that could not be parsed/i
/** yt-dlp's refusals of a link (humanError keeps its last ERROR line). */
const LINK_UNREADABLE = /\bHTTP Error \d{3}\b|Unable to download (?:webpage|API page|video data)|Unsupported URL/i
/**
 * yt-dlp's own words for a link it refused (yt-dlp 2026.08.19's extractor
 * sources: youtube/_video.py, common.py, instagram.py, YoutubeDL.py), read in
 * this order, after the file rules so a file named "Too Many Requests.mov"
 * that ffprobe could not read is still a file. No rule on "Private video"
 * alone: that is a file's name as often as a refusal; yt-dlp's private line
 * carries "Sign in if you've been granted access".
 */
const LINK_REFUSED: readonly (readonly [RegExp, string])[] = [
  [/confirm you(?:'|’)re not a bot|captcha challenge before playback/i, PLAIN_LINK_BOT_CHECK],
  [/Sign in to confirm your age|\bage-restricted\b/i, PLAIN_LINK_AGE],
  [/Sign in if you(?:'|’)ve been granted access|only available for registered users|members-only content|redirected to the login page|Instagram sent an empty media response|Login details are needed/i, PLAIN_LINK_SIGN_IN],
  [/HTTP Error 429|Too Many Requests|rate-limited by YouTube|content isn(?:'|’)t available, try again later/i, PLAIN_LINK_BUSY],
  [/Requested format is not available/i, PLAIN_LINK_NO_FORMAT],
  [/\bDRM protected\b/i, PLAIN_LINK_DRM],
  /*
   * After every rule above: the fixed hint raise_login_required puts after a site's own sign-in
   * message (common.py _login_hint, each of its wordings: "any", "password",
   * "cookies", "session_cookies"), so a Twitter, TikTok or Vimeo line says the
   * sign-in sentence. The bot check and the age gate carry the same hint and
   * keep their own sentences, because they are read first.
   */
  [/\bUse --cookies, --cookies-from-browser, --username and --password|\bUse --username and --password, --netrc-cmd, or --netrc\b|\bUse --cookies-from-browser or --cookies for the authentication|\bUse --cookies for the authentication\b/i, PLAIN_LINK_SIGN_IN],
  // LAST: a refused request with no other reason in the line (Round 10, 10.18). With its ": Forbidden", so "HTTP Error 403.mp4" is a file.
  [/\bHTTP Error 403: Forbidden\b/i, PLAIN_LINK_BUSY]
]
/**
 * The same refusal of a PART of a video: yt-dlp hands the cut to ffmpeg, and
 * humanError (shared/ingest/args.ts) puts ffmpeg's reason after its exit. The
 * whole line from its start, with ffmpeg's own "(access denied)", so a file
 * named "Server returned 403 Forbidden.mp4" cannot be it.
 */
const PART_REFUSED = /^ffmpeg exited with code -?\d+: Server returned 403 Forbidden \(access denied\)/
/** The app's own words for a model or voice server's refusal, its body after them (main/director.ts, main/voice.ts): never a link yt-dlp refused. */
const APP_SERVER_REFUSAL = /^(?:Ollama|The voice endpoint) returned \d{3}\b/
/** ffmpeg failing with nothing more specific: its exit, its "Conversion failed!", its "[x @ 0x…]" lines. */
const ENGINE_FAILED = /ffmpeg exited with code|Conversion failed!|@ 0x[0-9a-f]+\]/i
/** A project file that does not read as one (shared/project.ts's ProjectFormatError sentences). */
const NOT_A_PROJECT = /^(?:Project file is not a JSON object|Project file has no project data|Project is missing its |Project setting "|This file is missing a usable schema version|\d+ clip\(s\) refer to media that is not in the project)/

/** The shapes of an API key or a token: never shown, never logged as written. */
const KEY_SHAPES = new RegExp(`\\bsk-[A-Za-z0-9_*-]{4,}|\\bBearer\\s+\\S+|\\bAIza[0-9A-Za-z_-]{10,}|${BOT_KEY}`, 'g')

/** A text with every key-shaped run taken out (for the log: main redacts only the configured key). */
export function withoutKeys(text: string): string {
  return text.replace(KEY_SHAPES, '[key]')
}

/**
 * What marks a text as not written for a person: more than one line, a stack
 * frame, an exit code or signal, an error code, a class name, a program's
 * function prefix ("flattenPath: "), braces, and the words the screen never
 * shows (docs/BETA.md rule B), plus the engine's own phrases.
 */
const INTERNAL = [
  /\n/,
  /^\s*at\s/m,
  /\bcode -?\d+\b/i,
  /\(-?\d{3,}\)/,
  /\bsignal SIG[A-Z]+\b/,
  /\bSIG(?:TERM|KILL|SEGV|ABRT|INT|HUP)\b/,
  /\bE(?!XPORT\b|DIT\b)[A-Z]{3,}\b/,
  /\bERR_[A-Z_]+\b/,
  /\b[A-Za-z]*Error\b/,
  /^[a-z]+[A-Z]\w*:/,
  /[{}]/,
  /\[object /,
  /\b(?:ffmpeg|ffprobe)\b/i,
  /\bsk-[A-Za-z0-9_*-]{4,}|\bBearer\s+\S|\bAIza[0-9A-Za-z_-]{10,}/,
  new RegExp(BOT_KEY),
  /\b(?:ipc|invoke|invoking|remote method|sidecar|null|undefined|NaN|json|slot|grid|fallback|stack|errno|syscall|spawn|stderr|stdout|exit(?:ed)? (?:with )?code|exit status|traceback|exception)\b/i,
  /cannot read propert|is not a function|is not defined|is not iterable|unexpected token|unexpected end|maximum call stack|failed to execute|out of memory/i
]

/** The longest a kept sentence may be: past it, it is a program's output, not a sentence. */
const LONGEST_KEPT = 240

/**
 * The sentence the person needs for a failure: see the file's comment. Pure.
 */
export function plainError(err: unknown): string {
  const raw = unwrapError(err)
  if (raw === '') return SOMETHING_WENT_WRONG
  // Already one of ours (idempotence: a stored plain line shown again).
  if ((PLAIN_ERROR_SENTENCES as readonly string[]).includes(raw)) return raw

  // The AI helper, by main's and the helper's own sentences (status.ts, client.ts, service.ts, rpc.py).
  if (raw === HELPER_NOT_INSTALLED) return PLAIN_HELPER_NOT_INSTALLED
  if (raw === HELPER_NEEDS_UPDATE) return PLAIN_HELPER_NEEDS_UPDATE
  if (raw === HELPER_RECEIPT_UNREADABLE || raw === HELPER_PYTHON_MISSING) return PLAIN_HELPER_DAMAGED
  // Before the start rule: an install whose new helper would not start says so as an install that failed.
  if (/^The AI helper did not start from its new folder\b/.test(raw) || /^pip could not install\b/.test(raw)) return PLAIN_HELPER_INSTALL_FAILED
  // Windows' "command not found", in main's own words only: a file named "IMG 9009.jpg" is not it.
  if (/^Could not start the AI helper\b/.test(raw) || /\(code 9009\)/.test(raw)) return PLAIN_HELPER_NO_START
  if (/^The AI helper stopped \((?:code|signal)\b/.test(raw) || /^Could not send [\w.]+:/.test(raw)) return PLAIN_HELPER_STOPPED
  if (/^[\w.]+ unavailable: /.test(raw) || /^Unknown method: /.test(raw)) return PLAIN_HELPER_PART_MISSING
  if (/^[a-z]+\.[A-Za-z]+ timed out$/.test(raw) || /^The AI helper did not answer within\b/.test(raw)) return PLAIN_HELPER_TOO_SLOW

  // A model's answer that would not parse (director/provider.ts), cut off or not.
  if (/^The model returned (?:JSON that does not parse|no JSON object)/.test(raw)) return /cut off/.test(raw) ? PLAIN_MODEL_CUT_OFF : PLAIN_MODEL_UNREADABLE
  // An answer that parsed but is not the plan's or the graphics' shape (validate.ts, validateGraphics.ts): its path is the schema's, not the person's.
  if (/^The (?:plan is|graphics are) not the shape asked for\b/.test(raw)) return PLAIN_MODEL_UNREADABLE

  // A model server's refusal (main/director.ts), by its status: never its body.
  const status = /^The server returned (\d{3})\b/.exec(raw)
  if (status) {
    const code = Number(status[1])
    if (code === 401 || code === 403) return PLAIN_KEY_REFUSED
    if (code === 404) return PLAIN_SERVER_NOT_FOUND
    if (code === 429 || code >= 500) return PLAIN_SERVER_BUSY
    return PLAIN_SERVER_REFUSED
  }
  if (NOT_A_PROJECT.test(raw)) return PLAIN_NOT_A_PROJECT

  // The machine's and the network's own failures, read with the folders gone (a folder called "timeout" is not one).
  const named = withoutFolders(raw).trim()
  if (DISK_FULL.test(named)) return PLAIN_DISK_FULL
  if (NO_MEMORY.test(named)) return PLAIN_OUT_OF_MEMORY
  // ffmpeg and ffprobe come with the app; anything else spawned (yt-dlp, fetched on first use) is not "reinstall".
  if (/\bspawn\b.*\b(?:ffmpeg|ffprobe)(?:\.exe)?\b.*\bENOENT\b/.test(named)) return PLAIN_APP_PART_MISSING
  if (/\bspawn\b.*\bENOENT\b/.test(named)) return SOMETHING_WENT_WRONG
  if (NO_NETWORK.test(named)) return PLAIN_NO_NETWORK
  if (NO_ANSWER.test(named)) return PLAIN_NO_ANSWER
  if (FILE_GONE.test(named)) return PLAIN_FILE_GONE
  if (FILE_LOCKED.test(named)) return PLAIN_FILE_LOCKED
  if (TIMED_OUT.test(named)) return PLAIN_TOO_SLOW
  if (FILE_UNREADABLE.test(named)) return PLAIN_FILE_UNREADABLE
  // A link yt-dlp refused by its own words: before LINK_UNREADABLE (a 429 is not a link to check) and before the length rule (its lines run to 390 characters).
  // Never for ffmpeg's own failure, whose file name may hold the same words ("Too Many Requests.mov"): yt-dlp's lines carry none of its marks.
  // Nor for the app's own refusal from a model or voice server (main/director.ts's Ollama line, main/voice.ts), whose body may say "Too Many Requests": it keeps the sentence it had.
  if (PART_REFUSED.test(named)) return PLAIN_LINK_BUSY
  if (!ENGINE_FAILED.test(named) && !APP_SERVER_REFUSAL.test(named)) for (const [words, sentence] of LINK_REFUSED) if (words.test(named)) return sentence
  if (LINK_UNREADABLE.test(named)) return PLAIN_LINK_UNREADABLE
  if (ENGINE_FAILED.test(named)) return PLAIN_ENGINE_FAILED

  // Main's own sentence, its folders gone, kept as written when nothing in it is a program's (and it has a word in it: not "42").
  if (named !== '' && named.length <= LONGEST_KEPT && /\p{L}{3,}/u.test(named) && !INTERNAL.some((mark) => mark.test(named))) return named
  return SOMETHING_WENT_WRONG
}

/**
 * `plainError` for a `catch`: the raw text goes to the log (console.error,
 * which R11's log file reads, src/main/log.ts), the sentence to the screen. The one
 * place a caught error's raw text is written anywhere.
 */
export function caughtError(err: unknown, where?: string): string {
  const plain = plainError(err)
  // The raw text with its stack, for the log; a key-shaped run taken out first (main redacts only the configured key).
  console.error(`[forge] ${where ?? 'failed'}:`, withoutKeys(err instanceof Error ? (err.stack ?? err.message) : messageOf(err)))
  return plain
}

/** The sentences that name a failed export's real cause, which `exportFailure` keeps. */
const EXPORT_CAUSES: readonly string[] = [
  PLAIN_FILE_GONE,
  PLAIN_FILE_LOCKED,
  PLAIN_FILE_NOT_LOCAL,
  PLAIN_FILE_UNREADABLE,
  PLAIN_DISK_FULL,
  PLAIN_OUT_OF_MEMORY,
  PLAIN_APP_PART_MISSING,
  PLAIN_TOO_MANY_PIECES
]

/** The system's refusal of a command line too long to start: Windows' ENAMETOOLONG, POSIX's E2BIG, on the error or its cause (main/ffmpeg/run.ts). */
export function tooLongToStart(err: unknown): boolean {
  const codeOf = (e: unknown): unknown => (e && typeof e === 'object' ? (e as { code?: unknown }).code : undefined)
  const cause = err && typeof err === 'object' ? (err as { cause?: unknown }).cause : undefined
  return [codeOf(err), codeOf(cause)].some((code) => code === 'ENAMETOOLONG' || code === 'E2BIG')
}

/**
 * What a failed export stores as its error (Round 2, items 5 and 10): the
 * export queue's executor is wrapped in it (main/queue.ts `withExportFailure`).
 *
 * A cancel comes back as it is. So does a failure whose plain sentence names
 * a real cause (a file gone, locked, not on this computer, unreadable, a full
 * disk, no memory left, a part of the app missing, too many pieces), so the
 * person knows what to do. A command line the system would not start becomes
 * PLAIN_TOO_MANY_PIECES. Everything else (ffmpeg's exit, the engine's general
 * sentence, a raw line such as "Option loop not found.") becomes
 * PLAIN_EXPORT_FAILED, with the original as its cause and ffmpeg's last lines
 * copied, so the log still gets them (shared/logText.ts `stderrTailOf`).
 * Pure.
 */
export function exportFailure(err: unknown): unknown {
  if (err instanceof Error && err.name === 'CancelledError') return err
  const tooLong = tooLongToStart(err)
  if (!tooLong && EXPORT_CAUSES.includes(plainError(err))) return err
  const plain = new Error(tooLong ? PLAIN_TOO_MANY_PIECES : PLAIN_EXPORT_FAILED, { cause: err })
  const tail = err && typeof err === 'object' ? (err as Record<string, unknown>)[STDERR_TAIL] : undefined
  if (tail !== undefined) Object.defineProperty(plain, STDERR_TAIL, { value: tail, enumerable: false })
  return plain
}
