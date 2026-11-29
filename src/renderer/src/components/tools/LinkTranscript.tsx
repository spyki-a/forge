import type { ReactNode } from 'react'
import { AudioLines, Ear, FileText, Loader2, PanelLeftClose, PanelLeftOpen, Plus, Scissors, X } from 'lucide-react'
import { foldoutShowsWords } from '@shared/foldout'
import { clipSelected, linkSourceFor, sourceIsFile, useEditor, urlSourceFor, wordsShown, type UrlSource } from '../../store'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { fileSourceKey } from '@shared/tileSource'
import { formatMark } from '@shared/ingest/section'
import { runOfChapter, runRange } from '@shared/ingest/wordRun'
import type { LinkChapter } from '@shared/ingest/args'
import { TranscriptRows } from './TranscriptRows'
import { NEEDS_SPEECH_MODEL, speechModelName } from '@shared/asr/speechModel'
import { transcribeGate } from '@shared/sidecar/row'
import { CLIP_IT_CARD } from '@shared/bestclips/cardClip'
import { HelperPointer } from '../SettingsPanel'
import { SpeechModelPress, transcribeWhy } from '../MediaPool'
import { lit } from '../ui/lit'

/**
 * A link's transcript (docs/CLIPS.md §3b.1–3b.5, sheets 25 and 26), in two
 * parts since the clip maker's layout (the user's sketch of 2026-11-27: the
 * transcript unfolds beside the picture, "so that when the trim create wont
 * ever collide"):
 *
 * IN THE URL TILE, three parts IngestPanel places: **Get transcript**
 * (`GetTranscriptButton`), on a row of its own (it shared one with Analyse
 * until the user moved Analyse to the end of Best clips' row of choices,
 * 2026-11-27 evening); at that row's end, once the words are ready, the
 * **Transcript** toggle (`LinkTranscriptToggle`), lit while the fold-out
 * panel shows them, that opens and closes it on them; and under the row its
 * short status lines (`LinkTranscriptStatus`) — reading, fetching, the
 * failure, the language to choose, and a video with no captions (its chapter
 * chips set the tile's From and To there). The panel opens on them
 * by itself when they arrive, from Get transcript's own handler
 * (`getTranscript` is left as it was). Nothing long is drawn here: the 240 px
 * column also holds the Trimmer.
 *
 * IN THE PANEL (`LinkWords`, the fold-out's Transcript tab, Foldout.tsx): the
 * chapter chips, rows of `time | text` to pick a run of words from — by click
 * and shift-click, by the Start and End handles, or by a chip — the run's
 * length with its read-only From and To, and Clip it, whose button reads
 * **Clip download** (the user's name, beside Get's **Full download**, sheet
 * 25's "Clip downloads"): it downloads exactly that run's span and lands it
 * with its words and the link's credit. **Add another clip** keeps the rows
 * and clears the run.
 *
 * YouTube's own caption track, fetched by yt-dlp with no media and no model:
 * none of this needs the AI helper. A video with no captions says so, and its
 * From and To fields (IngestPanel's) stay how a range is set; **Listen to it**
 * would transcribe it with the helper, and is greyed until that is built.
 * Its reason is honest (docs/CLIPS.md §3a.4): by `asr.transcribe` and the
 * speech model, "needs the AI helper" (a pointer to Settings), "needs the
 * speech model", or, with both, "soon".
 *
 * YOUR OWN VIDEO (the clip maker's lane 2, piece 2): when the tile's source
 * is a file of the project (store `tileFile`, chosen with Choose), Get
 * transcript is not drawn (a file has no captions to fetch); **Transcribe
 * with Whisper** is, after it (`TranscribeWithWhisper`), with its own status
 * lines (`FileWordsStatus`); and the panel's rows are the project's
 * transcript of the file, with ONE button in place of Clip download: **Clip
 * it**, which places the picked stretch of the file with no download
 * (store `clipItFromFile`). No chapter chips: a file has none.
 *
 * No hook but the store's, so a test can call it as a function and press what
 * it returns.
 */

export const GET_TRANSCRIPT_TITLE = 'Fetch the video’s captions as words to pick a clip from — nothing else is downloaded'
export const CLIP_DOWNLOAD_TITLE = 'Download only the words you picked and put them on the timeline'
export const ADD_ANOTHER_TITLE = 'Keep the transcript and pick another run'
export const LISTEN_TITLE = 'Transcribe the sound with the AI helper — downloads the audio and the speech model'
export const PICK_CHAPTER_TITLE = 'Pick this chapter’s words'
export const RANGE_CHAPTER_TITLE = 'Set From and To to this chapter'
/** The toggle that opens and closes the panel beside the picture on the link's words (the Clips toggle's way). */
export const TRANSCRIPT_TOGGLE = 'Transcript'
export const LINK_TRANSCRIPT_TOGGLE_TITLE = 'Show or hide the link’s words, beside the picture'
/** The same toggle while the tile's source is the person's own video. */
export const FILE_TRANSCRIPT_TOGGLE_TITLE = 'Show or hide your video’s words, beside the picture'

/*
 * The person's own video as the tile's source (the clip maker's lane 2,
 * piece 2, design 7 and 8). "Whisper" is the owner's word for the speech
 * model's transcription and is written ONLY on this button, its title and its
 * status lines; everywhere else it is "the speech model".
 */
/** The button in Get transcript's row, after it: the speech model transcribes the tile's own video. */
export const WHISPER_BUTTON = 'Transcribe with Whisper'
/** Its title, with the speech model chosen in Settings (small, medium, large-v3). */
export const whisperTitle = (model: string): string =>
  `Transcribe your video’s sound on this computer with the ${model} speech model chosen in Settings, listening for the project’s Listen for words`
/** Its title when the video has words already: a press transcribes it again. */
export const whisperAgainTitle = (model: string): string =>
  `Transcribe your video again with the ${model} speech model chosen in Settings — the words it has now are replaced`
/** While it runs, under the row (the per cent follows when the AI helper says how far it is). */
export const WHISPER_RUNNING = 'Whisper is transcribing your video…'
export const STOP_WHISPER = 'Stop transcribing'
/** The last press failed (the reason was its own notice). */
export const WHISPER_FAILED = 'Whisper could not transcribe your video. Press Transcribe with Whisper to try again.'
/** The video has no words yet, and Whisper can be pressed. */
export const FILE_NO_WORDS = 'Your video has no words yet. Transcribe with Whisper to pick a clip from them.'
/** Clip it on the video's words, the panel's one button in place of Clip download. */
export const CLIP_IT_FILE_TITLE = 'Put just the words you picked of your video on the timeline — nothing is downloaded'
/** Clip it placed the run. */
export const FILE_CLIPPED = 'It is on the timeline.'

/** The languages offered when the video's details name none (§7.1, "the user's pick from a list"). */
export const CAPTION_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'te', label: 'Telugu' },
  { code: 'ta', label: 'Tamil' },
  { code: 'es', label: 'Spanish' }
]

function Chapters({ chapters, onPick, title }: { chapters: LinkChapter[]; onPick: (c: LinkChapter) => void; title: string }): ReactNode {
  if (chapters.length === 0) return null
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {chapters.map((chapter, i) => (
        <button
          key={i}
          type="button"
          data-chapter={i}
          onClick={() => onPick(chapter)}
          title={title}
          className="max-w-full truncate rounded-full bg-ink-850 px-2 py-0.5 text-[10.5px] text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-200"
        >
          {chapter.title || formatMark(chapter.start_time * 1000)}
        </button>
      ))}
    </div>
  )
}

function Words({ source }: { source: UrlSource }): ReactNode {
  const setUrlRun = useEditor((s) => s.setUrlRun)
  const clipItFromLink = useEditor((s) => s.clipItFromLink)
  const clipItFromFile = useEditor((s) => s.clipItFromFile)
  const addAnotherClip = useEditor((s) => s.addAnotherClip)
  const busy = useEditor((s) => s.ingest.busy)
  const t = source.transcript
  if (!t) return null
  const run = source.run
  const range = run ? runRange(t, run) : null

  return (
    <>
      <Chapters
        chapters={source.meta?.chapters ?? []}
        title={PICK_CHAPTER_TITLE}
        onPick={(chapter) => {
          const picked = runOfChapter(t, chapter)
          if (picked) setUrlRun(picked)
        }}
      />

      <div className="mt-2">
        <TranscriptRows transcript={t} run={run} anchorRow={source.anchorRow} onChange={(next, anchor) => setUrlRun(next, anchor)} />
      </div>

      {range ? (
        <div className="mt-2 space-y-1">
          <p className="text-[10.5px] text-ink-300">
            <span className="tabular-nums">{formatMark(range.endMs - range.startMs)}</span> selected
          </p>
          {/* sheet 12's fields, kept: here they mirror the run, read-only (§3b.5) */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="flex items-center gap-1.5">
              <span className="text-[10.5px] text-ink-500">From</span>
              <input
                readOnly
                value={formatMark(range.startMs)}
                data-mirror="from"
                className="w-[72px] rounded border border-ink-800 bg-ink-900 px-1.5 py-1 text-center text-[11px] tabular-nums text-ink-400 outline-none"
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-[10.5px] text-ink-500">To</span>
              <input
                readOnly
                value={formatMark(range.endMs)}
                data-mirror="to"
                className="w-[72px] rounded border border-ink-800 bg-ink-900 px-1.5 py-1 text-center text-[11px] tabular-nums text-ink-400 outline-none"
              />
            </label>
          </div>
          <p className="text-[10px] text-ink-600">set by the words you picked</p>
        </div>
      ) : (
        <p className="mt-2 text-[10.5px] leading-snug text-ink-500">
          Click a row to pick its words; shift-click another row, or a word, to extend. Or drag Start and End.
        </p>
      )}

      {source.clipped ? (
        <div className="mt-2 space-y-1.5">
          <p className="text-[10.5px] leading-snug text-ink-500">
            {source.file ? FILE_CLIPPED : 'Clipping — it lands on the timeline when the download is done.'}
          </p>
          <button
            type="button"
            onClick={() => addAnotherClip()}
            title={ADD_ANOTHER_TITLE}
            className="flex items-center gap-1.5 rounded bg-ink-850 px-2.5 py-1 text-[11px] text-ink-300 transition-colors hover:bg-ink-800 hover:text-ink-100"
          >
            <Plus size={12} />
            Add another clip
          </button>
        </div>
      ) : source.file ? (
        // The person's own video: nothing to download, so the one button is Clip it (the card's word), and it places the run.
        <button
          type="button"
          data-file-clip-it=""
          onClick={() => clipItFromFile()}
          disabled={!run}
          title={CLIP_IT_FILE_TITLE}
          className="mt-2 flex items-center gap-1.5 rounded bg-accent-500 px-3 py-1.5 text-[11px] font-medium text-ink-950 transition-colors hover:bg-accent-400 disabled:opacity-40"
        >
          <Scissors size={12} />
          {CLIP_IT_CARD}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void clipItFromLink()}
          disabled={!run || busy}
          title={CLIP_DOWNLOAD_TITLE}
          className="mt-2 flex items-center gap-1.5 rounded bg-accent-500 px-3 py-1.5 text-[11px] font-medium text-ink-950 transition-colors hover:bg-accent-400 disabled:opacity-40"
        >
          <Scissors size={12} />
          Clip download
        </button>
      )}
    </>
  )
}

function NoCaptions({ source }: { source: UrlSource }): ReactNode {
  const setIngest = useEditor((s) => s.setIngest)
  const helperStatus = useEditor((s) => s.helperStatus)
  const speechModel = useEditor((s) => s.speechModel)
  const gate = transcribeGate(helperStatus, speechModel)
  return (
    <>
      {/* With no words, a chapter sets the From and To fields instead (§3b.3). */}
      <Chapters
        chapters={source.meta?.chapters ?? []}
        title={RANGE_CHAPTER_TITLE}
        onPick={(chapter) =>
          setIngest({ useRange: true, startMs: Math.round(chapter.start_time * 1000), endMs: Math.round(chapter.end_time * 1000) })
        }
      />
      <p className="mt-2 text-[11px] text-ink-300">This video has no captions</p>
      <div className="mt-1.5 flex items-center gap-2">
        {/*
          Whisper on the downloaded sound, through the AI helper (§3b.5, §3a).
          Not built in M0: greyed, and it never downloads anything.
        */}
        <button
          type="button"
          disabled
          title={LISTEN_TITLE}
          className="flex items-center gap-1.5 rounded bg-ink-850 px-2.5 py-1 text-[11px] text-ink-400 disabled:opacity-50"
        >
          <Ear size={12} />
          Listen to it
        </button>
        {gate === 'no-helper' ? (
          <HelperPointer className="text-[10px] text-ink-600" />
        ) : (
          <span className="text-[10px] text-ink-600">
            {gate === 'ready' ? 'soon' : gate === 'no-model' ? NEEDS_SPEECH_MODEL : 'the AI helper is starting'}
          </span>
        )}
      </div>
    </>
  )
}

function Languages({ onPick }: { onPick: (language: string) => void }): ReactNode {
  return (
    <div className="mt-2">
      <p className="text-[10.5px] text-ink-500">Choose the language</p>
      <div className="mt-1 flex flex-wrap gap-1">
        {CAPTION_LANGUAGES.map((language) => (
          <button
            key={language.code}
            type="button"
            data-language={language.code}
            onClick={() => onPick(language.code)}
            className="rounded bg-ink-850 px-2 py-0.5 text-[10.5px] text-ink-400 transition-colors hover:bg-ink-800 hover:text-ink-200"
          >
            {language.label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * The fold-out's Transcript tab on the link's words: everything that was under
 * Get transcript once the words were ready. Nothing while the box's link has
 * none (the tab then shows the other transcript, or its empty line).
 */
export function LinkWords(): ReactNode {
  const ingest = useEditor((s) => s.ingest)
  const urlSource = useEditor((s) => s.urlSource)
  const tileFile = useEditor((s) => s.tileFile)
  const project = useEditor((s) => s.project)
  const source = urlSourceFor({ urlSource, ingest, tileFile, project })
  if (source?.status !== 'ready') return null
  return <Words source={source} />
}

/**
 * Get transcript, and a language chosen: the words, once they arrive, unfold
 * beside the picture. Read through `getState` so the button and both language
 * lists share it with no hook of their own; `getTranscript` is left as it was.
 */
async function fetchWords(language?: string): Promise<void> {
  const pressedFor = tileSourceKey()
  await useEditor.getState().getTranscript(language)
  openOnArrival(pressedFor)
}

/** The tile's source right now, by key: the file chosen, else the link in the box (null with neither). */
function tileSourceKey(): string | null {
  const s = useEditor.getState()
  if (s.tileFile) return fileSourceKey(s.tileFile.assetId)
  const link = parseLink(s.ingest.url)
  return link ? linkCacheKey(link) : null
}

/**
 * The words that arrived unfold beside the picture, but only while the tile's
 * source is still the one the press was for: a Get transcript that ends after
 * Choose, or a Whisper press that ends after the way back to a link, would
 * otherwise open the panel on the other source's words.
 */
function openOnArrival(pressedFor: string | null): void {
  if (pressedFor !== null && tileSourceKey() === pressedFor && wordsShown(useEditor.getState())) {
    useEditor.getState().openFoldout('transcript', 'link')
  }
}

/**
 * Get transcript, on its own row of the URL tile with the Transcript toggle
 * at the row's end (it shared a row with Analyse until the user moved Analyse
 * to the end of Best clips' row of choices, 2026-11-27). Greyed until the box
 * holds a link, and while the link is being read.
 */
export function GetTranscriptButton(): ReactNode {
  const ingest = useEditor((s) => s.ingest)
  const urlSource = useEditor((s) => s.urlSource)
  // A file has no captions to fetch: its words are Transcribe with Whisper's.
  const file = useEditor((s) => sourceIsFile(s))
  const link = parseLink(ingest.url)
  const source = linkSourceFor({ urlSource, ingest })
  if (file) return null
  const fetching = source?.status === 'meta' || source?.status === 'captions'
  return (
    <button
      type="button"
      onClick={() => void fetchWords()}
      disabled={!link || fetching}
      title={GET_TRANSCRIPT_TITLE}
      className="flex items-center gap-1.5 rounded bg-ink-850 px-2.5 py-1 text-[11px] text-ink-300 transition-colors hover:bg-ink-800 hover:text-ink-100 disabled:opacity-40"
    >
      {fetching ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />}
      Get transcript
    </button>
  )
}

/**
 * The Transcript toggle: opens and closes the panel beside the picture on the
 * link's words. Drawn only while they are ready (before that, the panel would
 * only point back at Get transcript); at the end of Get transcript's row, lit
 * while the panel shows them (ui/lit.ts).
 */
export function LinkTranscriptToggle(): ReactNode {
  const toggleTranscript = useEditor((s) => s.toggleTranscript)
  const foldout = useEditor((s) => s.foldout)
  const clip = useEditor((s) => clipSelected(s))
  // The same value the store's toggleTranscript and the tab decide on, so pressed and the press cannot drift.
  const ready = useEditor((s) => wordsShown(s))
  const file = useEditor((s) => sourceIsFile(s))
  if (!ready) return null
  // Pressed while the panel shows the link's words, as shown (not merely asked for: shared/foldout.ts).
  const showing = foldoutShowsWords(foldout, 'link', { link: ready, clip })
  const Panel = showing ? PanelLeftClose : PanelLeftOpen
  return (
    <button
      type="button"
      data-link-transcript-toggle=""
      aria-pressed={showing}
      onClick={() => toggleTranscript('link')}
      title={file ? FILE_TRANSCRIPT_TOGGLE_TITLE : LINK_TRANSCRIPT_TOGGLE_TITLE}
      className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] transition-colors ${lit(showing)}`}
    >
      <Panel size={12} aria-hidden />
      {TRANSCRIPT_TOGGLE}
    </button>
  )
}

/**
 * What Get transcript is doing, in the URL tile under its row: reading the
 * link, fetching the captions, the failure, the language to choose, and a
 * video with no captions (its chapter chips set the tile's From and To). The
 * words themselves are the fold-out's Transcript tab (`LinkWords`).
 */
export function LinkTranscriptStatus(): ReactNode {
  const ingest = useEditor((s) => s.ingest)
  const urlSource = useEditor((s) => s.urlSource)
  const file = useEditor((s) => sourceIsFile(s))
  // The person's own video has its own lines: Whisper's (`FileWordsStatus`).
  if (file) return <FileWordsStatus />
  // Shown only while the box holds the link it belongs to.
  const source = linkSourceFor({ urlSource, ingest })
  // A language chosen by hand is offered again when it had nothing — unless
  // the video has no caption track in any language.
  const chosen = source !== null && source.meta !== null && source.meta.language === null && source.meta.hasCaptions !== false
  if (!source) return null

  return (
    <div data-link-status="">
      {source.status === 'meta' && <p className="mt-1.5 text-[10.5px] text-ink-500">Reading the link…</p>}
      {source.status === 'captions' && <p className="mt-1.5 text-[10.5px] text-ink-500">Fetching the captions…</p>}
      {source.status === 'failed' && (
        <div className="mt-1.5 text-[10.5px] leading-snug">
          <p className="text-amber-800">Could not get the transcript.</p>
          <p className="text-ink-500">{source.error}</p>
        </div>
      )}
      {source.status === 'language' && <Languages onPick={(language) => void fetchWords(language)} />}
      {source.status === 'none' && (
        <>
          <NoCaptions source={source} />
          {chosen && <Languages onPick={(language) => void fetchWords(language)} />}
        </>
      )}
      {/* Ready: the words are the fold-out's Transcript tab (`LinkWords`), not drawn here. */}
    </div>
  )
}

/** The speech model chosen in Settings, by name (small, medium, large-v3), for Whisper's title. */
function chosenModel(choice: string | null, model: { model?: unknown } | null): string {
  return speechModelName(choice ?? model?.model)
}

/**
 * Whisper's press: the words, once they land, unfold beside the picture, as a
 * link's do after Get transcript (`fetchWords`). Only on words that landed:
 * a press that failed or was stopped leaves the panel as it was.
 */
async function transcribeAndShow(transcribe: () => Promise<string>): Promise<void> {
  const pressedFor = tileSourceKey()
  const outcome = await transcribe()
  if (outcome === 'done') openOnArrival(pressedFor)
}

/**
 * "Transcribe with Whisper" (design 7), in Get transcript's row after it:
 * the speech model transcribes the tile's own video (`transcribeSourceFile`,
 * the store's `transcribeAsset` on its file), and its words become the
 * project's transcript of it. Piece 2 draws it for the person's own video
 * only. Gated as every transcription in the app is (`transcribeGate`): greyed,
 * its title saying why, while the AI helper is not installed or starting or
 * the speech model is not on this computer; the lines under the row say the
 * rest (`FileWordsStatus`). Drawn quiet, as Get transcript is: an action, not
 * a choice, and not the solid accent. Nothing here ever downloads a model:
 * the speech model's own sized press does.
 */
export function TranscribeWithWhisper(): ReactNode {
  const file = useEditor((s) => s.tileFile)
  const project = useEditor((s) => s.project)
  const transcribing = useEditor((s) => s.transcribing)
  const helperStatus = useEditor((s) => s.helperStatus)
  const speechModel = useEditor((s) => s.speechModel)
  const choice = useEditor((s) => s.speechChoice)
  const transcribe = useEditor((s) => s.transcribeSourceFile)
  if (!file || !project.assets.some((a) => a.id === file.assetId)) return null
  const busy = Boolean(transcribing[file.assetId])
  const why = transcribeWhy(transcribeGate(helperStatus, speechModel))
  const model = chosenModel(choice, speechModel)
  const has = (project.transcripts[file.assetId]?.words.length ?? 0) > 0
  return (
    <button
      type="button"
      data-whisper=""
      onClick={() => void transcribeAndShow(transcribe)}
      disabled={busy || why !== null}
      title={!busy && why !== null ? why : has ? whisperAgainTitle(model) : whisperTitle(model)}
      className="flex items-center gap-1.5 rounded bg-ink-850 px-2.5 py-1 text-[11px] text-ink-300 transition-colors hover:bg-ink-800 hover:text-ink-100 disabled:opacity-40"
    >
      {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <AudioLines size={12} aria-hidden />}
      {WHISPER_BUTTON}
    </button>
  )
}

/**
 * What Whisper is doing for the person's own video, under Get transcript's
 * row: transcribing (with how far, and Stop), that the last press failed, why
 * the button is greyed (the pointer to Settings, the speech model's sized
 * press, the AI helper starting), or — with none of that and no words yet —
 * that the video has none yet. The words themselves are the fold-out's
 * Transcript tab (`LinkWords`).
 */
export function FileWordsStatus(): ReactNode {
  const file = useEditor((s) => s.tileFile)
  const project = useEditor((s) => s.project)
  const transcribing = useEditor((s) => s.transcribing)
  const helperStatus = useEditor((s) => s.helperStatus)
  const speechModel = useEditor((s) => s.speechModel)
  const cancel = useEditor((s) => s.cancelTranscribe)
  if (!file || !project.assets.some((a) => a.id === file.assetId)) return null
  const job = transcribing[file.assetId]
  const gate = transcribeGate(helperStatus, speechModel)
  const has = (project.transcripts[file.assetId]?.words.length ?? 0) > 0
  return (
    <div data-whisper-status="" aria-live="polite">
      {job ? (
        <div data-whisper-running="" className="mt-1.5 flex items-center gap-2 text-[10.5px] text-ink-500">
          <span className="min-w-0 flex-1">
            {WHISPER_RUNNING}
            {job.progress !== null && <span className="tabular-nums"> {Math.round(job.progress * 100)}%</span>}
          </span>
          <button
            type="button"
            data-whisper-stop=""
            onClick={() => cancel(file.assetId)}
            title={STOP_WHISPER}
            aria-label={STOP_WHISPER}
            className="shrink-0 rounded bg-ink-850 p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-100"
          >
            <X size={10} />
          </button>
        </div>
      ) : (
        <>
          {/* "Try again" only while it can be: with the helper or the speech model gone, the lines below say what is missing. */}
          {file.failed && gate === 'ready' && (
            <p data-whisper-failed="" className="mt-1.5 text-[10.5px] leading-snug text-amber-800">
              {WHISPER_FAILED}
            </p>
          )}
          {gate === 'no-helper' && (
            <p data-whisper-why="" className="mt-1.5 text-[10px] text-ink-600">
              {WHISPER_BUTTON} <HelperPointer />
            </p>
          )}
          {gate === 'starting' && (
            <p data-whisper-why="" className="mt-1.5 text-[10px] text-ink-600">
              {transcribeWhy(gate)}
            </p>
          )}
          {gate === 'no-model' && (
            <div className="mt-1.5">
              <SpeechModelPress inline />
            </div>
          )}
          {gate === 'ready' && !has && !file.failed && <p data-file-no-words="" className="mt-1.5 text-[10.5px] text-ink-500">{FILE_NO_WORDS}</p>}
        </>
      )}
    </div>
  )
}
