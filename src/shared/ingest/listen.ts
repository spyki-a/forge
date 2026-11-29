/**
 * "Transcribe with Whisper" for a link (the clip maker's lane 2, piece 3;
 * design 7): on the owner's press, main downloads the link's SOUND only —
 * the Audio kind's own yt-dlp route, m4a copied out — into a folder of the
 * link's own, hands it to the AI helper's transcription with the speech model
 * chosen in Settings and the project's Listen for words, and removes the
 * sound when the words are made, when it fails and when it is cancelled. The
 * words come back in the link's own time (milliseconds from the video's
 * start, as a caption track's are): the WHOLE video is always fetched, even
 * with Just a part of it set, because the rows must be in the video's clock
 * and Clip download cuts by them.
 *
 * Pure: the channel names, the request's check, the download's request and
 * the words made into a Transcript, so a test can hold each without electron.
 */

import { joinSplitNumbers, segmentIntoSentences, VOCABULARY_MAX_CHARS, type Transcript, type Word } from '../transcript'
import type { IngestRequest } from './args'
import { parseLink, type ParsedLink } from './url'

/** The press, its X, and the progress main sends while it runs. */
export const LISTEN_CHANNELS = {
  /** `{ url, initialPrompt? }` → Transcript, in the link's own time. */
  listen: 'ingest:listen',
  /** `{ url }`: stops the press for that link at whichever stage it is in; nothing when none runs. */
  cancel: 'ingest:listenCancel',
  /** ListenProgress, while it runs. */
  progress: 'ingest:listenProgress'
} as const

/** Main's two stages: the sound downloading, then the words being made. */
export type ListenStage = 'sound' | 'words'

export interface ListenProgress {
  /** `linkCacheKey` of the link. */
  linkKey: string
  stage: ListenStage
  /** 0–1, or null while it is not known. */
  progress: number | null
}

/** A press for another link while one runs: refused, as one Analyse at a time is (nothing queues behind it). */
export const LISTEN_BUSY = 'Whisper is already transcribing another link. Stop it, or wait for it to finish.'

/** Each press downloads into a folder of its own inside the link's, named so. */
export const LISTEN_STAGING_PREFIX = '.listen-'

/**
 * What one hour of a link's sound costs to download, in megabytes: YouTube's
 * m4a (format 140, AAC) is about 129.5 kbit/s, 129.5 × 3600 / 8 ≈ 58 MB.
 * Reasoned from the format's published rate, not measured here (no network).
 */
export const SOUND_MB_PER_HOUR = 58

/** `ingest:listen`'s payload, checked: a link yt-dlp can read, and the Listen for words bounded as asr:transcribe bounds them. */
export function listenRequest(payload: unknown): { link: ParsedLink; initialPrompt?: string } {
  const { url, initialPrompt } = (payload ?? {}) as { url?: unknown; initialPrompt?: unknown }
  if (typeof url !== 'string') throw new Error('Transcribing a link needs the link')
  const link = parseLink(url)
  if (!link) throw new Error('That is not a link yt-dlp can read')
  const prompt = typeof initialPrompt === 'string' && initialPrompt.trim() ? initialPrompt.slice(0, VOCABULARY_MAX_CHARS) : undefined
  return prompt ? { link, initialPrompt: prompt } : { link }
}

/** `ingest:listenCancel`'s payload, checked: the link whose press to stop. */
export function listenCancelRequest(payload: unknown): { link: ParsedLink } | null {
  const { url } = (payload ?? {}) as { url?: unknown }
  if (typeof url !== 'string') return null
  const link = parseLink(url)
  return link ? { link } : null
}

/**
 * The download a press makes: the Audio kind's (`buildYtDlpArgs` with
 * `kind: 'audio'`, m4a: the stream YouTube stores, copied out, no re-encode),
 * the WHOLE video and never a range. `quality` is not read for audio.
 */
export function listenSoundRequest(link: ParsedLink): IngestRequest {
  return { url: link.url, kind: 'audio', quality: '1080p', audioFormat: 'm4a', range: null, exact: false }
}

/** What the AI helper's transcription answers (asr.py, as `asr:transcribe` reads it). */
export interface HeardWords {
  language: string
  durationMs: number
  model: string
  words: Word[]
}

/**
 * The helper's words as the link's transcript, made exactly as `asr:transcribe`
 * makes a file's: the number words the transcriber split joined first, then
 * segmented into sentences. Keyed `url:<linkKey>` as a caption track's
 * transcript is (`runCaptions`); `model` is the speech model's own name, so
 * the graphics pass reads these words as Whisper's (director/run.ts
 * `wordSourceOf`: anything not `youtube-…`), with their confidences.
 */
export function heardTranscript(heard: HeardWords, linkKey: string): Transcript {
  const words = joinSplitNumbers(heard.words)
  return {
    assetId: `url:${linkKey}`,
    language: heard.language,
    model: heard.model,
    durationMs: heard.durationMs,
    words,
    segments: segmentIntoSentences(words)
  }
}

/** A press whose transcription found no words: said on its failure line. */
export const LISTEN_NO_WORDS = 'The speech model heard no words in it.'

/**
 * A press that finished while the box shows another link's words: those are
 * not replaced under the owner's eyes (the store holds one link's words at a
 * time), and this notice says the finished words were not kept.
 */
export const LISTEN_NOT_KEPT = 'The speech model finished, but another link’s words are in the tile now, so they were not kept. Paste that link again and press Transcribe with Whisper.'

/**
 * A Clip download of words the speech model made, collected when those words
 * are no longer on screen (a reload, or the link's captions fetched over
 * them): the clip lands without them, and the notice says why.
 */
export const HEARD_WORDS_GONE = 'the words the speech model made for it are no longer in the tile'
