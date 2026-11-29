import { describe, expect, it } from 'vitest'
import { buildYtDlpArgs, outputStem } from '@shared/ingest/args'
import { parseLink, linkCacheKey } from '@shared/ingest/url'
import { heardTranscript, listenCancelRequest, listenRequest, listenSoundRequest, LISTEN_CHANNELS, SOUND_MB_PER_HOUR } from '@shared/ingest/listen'
import { checkLinkClip } from '@shared/ingest/linkClip'
import { wordSourceOf } from '@shared/director/run'
import { VOCABULARY_MAX_CHARS, type Word } from '@shared/transcript'

/*
 * "Transcribe with Whisper" for a link, its pure half (shared/ingest/listen.ts;
 * the clip maker's lane 2, piece 3): the request main accepts, the download it
 * makes (the Audio kind's, the whole video), the words made into the link's
 * transcript, and the Clip download job that carries such words. Every word is
 * made up.
 */

const URL = 'https://www.youtube.com/watch?v=MadeUpTalk7&t=42s&list=PLmadeup'
const link = parseLink(URL)!

const word = (index: number, text: string, startMs: number, confidence: number | null = 0.9): Word => ({
  index,
  text,
  startMs,
  endMs: startMs + 300,
  confidence
})

describe('the press, as main reads it', () => {
  it('takes a link yt-dlp can read and the Listen for words, bounded as asr:transcribe bounds them, and refuses anything else', () => {
    expect(listenRequest({ url: URL }).link.url).toBe(link.url)
    expect(listenRequest({ url: URL })).not.toHaveProperty('initialPrompt')
    expect(listenRequest({ url: URL, initialPrompt: '  ' })).not.toHaveProperty('initialPrompt')
    expect(listenRequest({ url: URL, initialPrompt: 'Zorvath, Quelmira' }).initialPrompt).toBe('Zorvath, Quelmira')
    expect(listenRequest({ url: URL, initialPrompt: 'z'.repeat(VOCABULARY_MAX_CHARS + 50) }).initialPrompt).toHaveLength(VOCABULARY_MAX_CHARS)
    expect(() => listenRequest({})).toThrow(/needs the link/)
    expect(() => listenRequest({ url: 'not a link' })).toThrow(/not a link/)
    expect(() => listenRequest(null)).toThrow(/needs the link/)
    expect(listenCancelRequest({ url: URL })?.link.url).toBe(link.url)
    expect(listenCancelRequest({ url: 7 })).toBeNull()
    expect(listenCancelRequest(undefined)).toBeNull()
    expect(new Set(Object.values(LISTEN_CHANNELS)).size).toBe(3)
  })

  it('downloads the Audio kind’s m4a, the WHOLE video, into a file named from the link’s key', () => {
    const request = listenSoundRequest(link)
    expect(request).toMatchObject({ url: link.url, kind: 'audio', audioFormat: 'm4a', range: null, exact: false })
    const stem = outputStem(link, request)
    expect(stem).toBe(`${link.key}.audio-m4a`)
    const { args } = buildYtDlpArgs(request, { ffmpegPath: '/ff/ffmpeg', destDir: '/cache/.listen-x', stem })
    // m4a copied out, as the Audio kind takes it: no re-encode, no section.
    const x = args.indexOf('-x')
    expect(args.slice(x, x + 3)).toEqual(['-x', '--audio-format', 'm4a'])
    expect(args).not.toContain('--download-sections')
    expect(args).not.toContain('mp3')
    expect(args[args.indexOf('-o') + 1]).toBe(`${link.key}.audio-m4a.%(ext)s`)
    expect(args[args.indexOf('-f') + 1]).toMatch(/^bestaudio/)
    expect(SOUND_MB_PER_HOUR).toBe(58)
  })
})

describe('the words, as the link’s transcript', () => {
  it('joins the number words the transcriber split, segments them, keys them as a caption track’s are, and keeps the speech model’s name', () => {
    const linkKey = linkCacheKey(link)
    const heard = {
      language: 'en',
      durationMs: 60_000,
      model: 'faster-whisper/small/int8',
      words: [word(0, 'zor', 1_000), word(1, 'plim', 1_400), word(2, '$2', 1_800), word(3, ',500.', 2_000), word(4, 'tavek', 4_000)]
    }
    const t = heardTranscript(heard, linkKey)
    expect(t.assetId).toBe(`url:${linkKey}`)
    expect(t.model).toBe('faster-whisper/small/int8')
    expect(t.words.map((w) => w.text)).toEqual(['zor', 'plim', '$2,500.', 'tavek'])
    // In the link's own time: the words keep the times the helper gave, from the video's start.
    expect(t.words[0].startMs).toBe(1_000)
    expect(t.words[3].startMs).toBe(4_000)
    expect(t.segments.length).toBeGreaterThan(0)
    // Trusted as Whisper's, never as a site's automatic track (a number on which waits for Keep).
    expect(wordSourceOf(t)).toBe('whisper')
  })
})

describe('a Clip download of the speech model’s words, checked in main', () => {
  const good = (patch: Record<string, unknown> = {}): unknown => ({
    transcriptFrom: {
      linkKey: linkCacheKey(link),
      keys: [],
      bySpeechModel: true,
      range: { startMs: 1_000, endMs: 5_000 },
      run: { from: 0, to: 3 },
      headOffsetMs: 0,
      words: { count: 4, first: 'zor', last: 'tavek' },
      ...patch
    },
    credit: null
  })

  it('keeps one marked as the speech model’s with no track, and its mark', () => {
    const kept = checkLinkClip(good())
    expect(kept?.transcriptFrom.bySpeechModel).toBe(true)
    expect(kept?.transcriptFrom.keys).toEqual([])
  })

  it('refuses one that names tracks while marked as the speech model’s, or a mark that is not exactly true', () => {
    expect(() => checkLinkClip(good({ keys: ['en-orig'] }))).toThrow(/caption tracks/)
    expect(() => checkLinkClip(good({ bySpeechModel: 'yes' }))).toThrow(/could not be read/)
    expect(() => checkLinkClip(good({ bySpeechModel: false }))).toThrow(/could not be read/)
    // No mark and no track is still refused: captions' words always name one.
    expect(() => checkLinkClip(good({ bySpeechModel: undefined }))).toThrow(/caption tracks/)
    // Captions' words, as before: no mark on the way back.
    expect(checkLinkClip(good({ bySpeechModel: undefined, keys: ['en-orig'] }))?.transcriptFrom).not.toHaveProperty('bySpeechModel')
  })
})
