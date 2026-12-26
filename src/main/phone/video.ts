import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { PLAIN_LINK_AGE, PLAIN_LINK_BOT_CHECK, PLAIN_LINK_BUSY, PLAIN_LINK_SIGN_IN, PLAIN_NO_NETWORK, plainError } from '@shared/errorText'
import { captionKeys, type LinkMeta } from '@shared/ingest/args'
import type { CaptionFetch } from '@shared/ingest/captions'
import type { ReadProblem, ReadResult, Talk } from '@shared/talk'
import { marksIn, talkLines } from '@shared/talkText'
import type { IngestTool } from '../ingest/download'
import { YtDlpExitError } from '../ingest/exitError'
import type { LinkTool } from '../ingest/fresh'
import { CAPTIONS_TIMEOUT_MS, CaptionsTooBigError, LinkTimeoutError, META_TIMEOUT_MS, bounded, runCaptions, runMeta } from '../ingest/meta'

/**
 * A video id from the phone to its words: details, then captions, and nothing
 * else of the video is fetched. Its own runs of yt-dlp and its own folder,
 * never the window's (`linkRuns`, userData/url): there a second ask for one link
 * ends the first, and that is the person's own Get transcript. The copy of
 * yt-dlp is the one every link runs, fetched or renewed by the same rules.
 */

/** A stream that never closed answered with a length of 121 million seconds. */
const LONGEST_S = 4 * 60 * 60
/**
 * What captions may hold. A stranger writes them, main reads them with nobody
 * at the computer, and every question sends the whole talk to the AI. Four
 * hours of talk are about 220,000 characters, and the tracks of real videos
 * were 64 KB to 1 MB (2026-12-25).
 */
const MOST_BYTES = 8 * 1024 * 1024
const MOST_CHARACTERS = 600_000
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
/** The caption files are in here while they are read, and nowhere after it. */
const FILES = 'reading-'
/** The folders this run of the app made: another read of its own may still be in one. */
const live = new Set<string>()

export interface VideoDeps {
  /** The phone's own folder, userData/phone. */
  folder: string
  /** The app's one, which fetches yt-dlp or a newer copy when a link needs it (ingest/fresh.ts). */
  linkTool: LinkTool
  /** Milliseconds a run may take: the window's own limits, unless a test gives shorter ones. */
  limits?: { meta: number; captions: number }
}

/** A YouTube video's words, or the one reason why not. */
export async function readVideo(id: string, deps: VideoDeps, signal: AbortSignal = new AbortController().signal): Promise<ReadResult> {
  if (!VIDEO_ID.test(id)) return { ok: false, why: 'unknown' }
  const url = `https://www.youtube.com/watch?v=${id}`
  /** yt-dlp was started: until then, whatever went wrong is that there is none and none could be fetched. */
  let ran = false
  const run = <T>(ms: number, what: string, work: (tool: IngestTool, both: AbortSignal) => Promise<T>): Promise<T> =>
    deps.linkTool.use(
      (tool) => {
        ran = true
        return bounded(signal, ms, what, (both) => work(tool, both))
      },
      { signal }
    )
  const limits = deps.limits ?? { meta: META_TIMEOUT_MS, captions: CAPTIONS_TIMEOUT_MS }
  let files = ''
  try {
    const meta = await run(limits.meta, 'reading the link', (tool, both) => runMeta(url, tool, { signal: both }))
    const refused = refusalOf(meta)
    if (refused) return { ok: false, why: refused, ...(meta.duration === null ? {} : { length: meta.duration }) }
    const keys = captionKeys(meta.language) as string[]

    files = await ownFolder(deps.folder)
    const captions = await run(limits.captions, 'fetching the captions', (tool, both) => runCaptions(url, keys, tool, { signal: both, dir: files, maxBytes: MOST_BYTES }))
    const talk = await talkOf(id, meta, captions)
    if (talk.lines.reduce((n, line) => n + line.text.length, 0) > MOST_CHARACTERS) return { ok: false, why: 'tooMuch' }
    return talk.lines.length > 0 ? { ok: true, talk } : { ok: false, why: 'noCaptions' }
  } catch (err) {
    if (signal.aborted) return { ok: false, why: 'stopped' }
    return { ok: false, why: ran ? problemOf(err) : 'tool' }
  } finally {
    if (files) await rm(files, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * Why a video whose details came is not read, before any captions run is
 * started: one on a live stream had not ended after six minutes.
 */
function refusalOf(meta: LinkMeta): ReadProblem | null {
  if (/^(?:needs_auth|premium_only|subscriber_only|private)$/.test(meta.availability ?? '')) return 'signIn'
  if (/^(?:is_live|is_upcoming|post_live)$/.test(meta.live_status ?? '')) return 'live'
  if ((meta.duration ?? 0) > LONGEST_S) return 'long'
  if (meta.hasCaptions === false) return 'noCaptions'
  return captionKeys(meta.language) ? null : 'noLanguage'
}

/** A folder for this read alone. What a crash or a quit left of an earlier one goes first: it is a stranger's words. */
async function ownFolder(folder: string): Promise<string> {
  await mkdir(folder, { recursive: true })
  const left = (await readdir(folder)).filter((name) => name.startsWith(FILES) && !live.has(name))
  await Promise.all(left.map((name) => rm(join(folder, name), { recursive: true, force: true }).catch(() => undefined)))
  const own = await mkdtemp(join(folder, FILES))
  live.add(basename(own))
  return own
}

export async function talkOf(id: string, meta: LinkMeta, captions: CaptionFetch): Promise<Talk> {
  // Laughter is marked in the track itself; the automatic one keeps the video's own clock.
  const track = captions.tracks.find((t) => t.kind === 'asr') ?? captions.tracks[0]
  const marks = track ? marksIn(JSON.parse(await readFile(track.path, 'utf8'))) : { laughs: [], claps: [] }
  const lines = talkLines((captions.transcript?.segments ?? []).map((s) => ({ start: s.startMs / 1000, end: s.endMs / 1000, text: s.text })))
  return {
    v: 1,
    id,
    title: meta.title ?? '',
    channel: meta.channel ?? meta.uploader ?? '',
    length: meta.duration ?? lines.at(-1)?.end ?? 0,
    language: captions.keys[0],
    lines,
    chapters: meta.chapters.map((c) => ({ start: c.start_time, end: c.end_time, name: nameOf(c.title) })),
    replays: (meta.heatmap ?? []).map((h) => ({ start: h.start_time, end: h.end_time, value: h.value })),
    ...marks,
    readAt: Date.now()
  }
}

/** yt-dlp gives a chapter without a name one of its own, among them the one it adds when a video's first listed time is not 0:00. */
const nameOf = (title: string): string => title.replace(/\s+/g, ' ').trim().replace(/^<Untitled Chapter \d+>$/, '')

/** Which reason an error is. Its own words go nowhere: they hold the video's id and yt-dlp's flags. */
function problemOf(err: unknown): ReadProblem {
  if (err instanceof LinkTimeoutError) return 'slow'
  if (err instanceof CaptionsTooBigError) return 'tooMuch'
  const said = err instanceof Error ? err.message : ''
  if (/^private video/i.test(said)) return 'gone'
  const plain = plainError(said)
  if (plain === PLAIN_LINK_AGE || plain === PLAIN_LINK_SIGN_IN) return 'signIn'
  if (plain === PLAIN_LINK_BOT_CHECK || plain === PLAIN_LINK_BUSY) return 'busy'
  if (plain === PLAIN_NO_NETWORK) return 'offline'
  if (/\bvideo (?:is )?(?:unavailable|not available|no longer available|private)|\bhas been (?:removed|terminated)|\bdoes not exist\b/i.test(said)) return 'gone'
  // It failed for a reason of its own. An old copy most likely fails by its age; the newest was refused this video, and nobody knows why.
  if (err instanceof YtDlpExitError) return err.offline ? 'offline' : err.newestMissed ? 'tool' : 'gone'
  return 'unknown'
}
