import { samePath } from '@shared/assetPath'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { caughtError } from '@shared/errorText'
import { blocksOf, postersBegin } from '@shared/posters/arrange'
import { clockOf, type Clock } from '@shared/posters/clock'
import { FINEST, silentTail, soundBegins } from '@shared/posters/head'
import { wordsHeard } from '@shared/posters/heard'
import { followPicks } from '@shared/posters/lines'
import { boxOf, linesSaid } from '@shared/posters/saidLines'
import { lastUnder } from '@shared/posters/songAgain'
import { songsWhole } from '@shared/posters/songWhole'
import { namedSong, silentIn, songsFor, timingOf, unnamed, voicesOf, withNamed, withPicked, type Timing } from '@shared/posters/sounds'
import { secondsOf } from '@shared/posters/times'
import type { PosterList } from '@shared/posters/types'
import { linesOf } from '@shared/posters/words'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS, type ModelStatus } from '@shared/sidecar/protocol'
import { transcribeGate } from '@shared/sidecar/row'
import type { SidecarStatus } from '@shared/sidecar/status'
import { clipEnd, framesToSeconds, secondsToFrames, type Clip, type Frames, type MediaAsset, type Project } from '@shared/timeline'

/**
 * When the posters of "My words, my photos" come: the store's half of the
 * Timing fold. The beats of the song and the words of a recording are found
 * out by the AI helper, once a file; where they cannot be, the posters go by
 * the length of their lines and the fold says why. What the times are is
 * shared/posters/'s (clock.ts).
 */

/** Why the posters go by length for now, though a song or a voice is to set their times. */
export type TimesLack =
  | 'none' | 'muted' | 'no-helper' | 'starting'
  /** The file is not where it was. */
  | 'missing'
  /** The song's beats: being found, not to be read, or there are none. */
  | 'reading' | 'unread' | 'no-beat'
  /** The recording's words: never read yet, being read, or there are none. */
  | 'unheard' | 'listening' | 'wordless'

export interface PosterTimes {
  by: Timing
  lacks: TimesLack | null
  /** The file it is about, and how many recordings there are. */
  asset: string | null
  name: string
  takes: number
  /** Which part of a long song is read. */
  from?: number
  /** A sound that nobody has said the name of, and the times hang on it: a song, or somebody's voice. */
  asks?: { asset: string; name: string }
  /** The beats of a song that sets no times are being found: it may be over too soon, and is played again on its bars. */
  finding?: true
}

export interface PosterTimesState {
  /** Goes up when the beats of a song are known, or cannot be: the plan is another one. */
  posterBeats: number
  /** What sets the posters' times, and what is in its way. */
  posterTimes: () => PosterTimes
  /** A choice of the person's. Nothing moves before the next Build. */
  setPosterTiming: (timing: Timing) => void
  /** A file is chosen, brought in as Upload brings one, and laid on an audio track of its own from where the posters begin. */
  addPosterSound: (kind: 'song' | 'voice') => Promise<void>
  /** Whether a song that is over before the posters are is played again. Nothing moves before the next Build. */
  setPosterSongOnce: (once: boolean) => void
  /** What a sound on the timeline is, as the person says it. */
  namePosterSound: (asset: string, kind: 'song' | 'voice') => void
  /** The words of the recordings that were never read, one file after the other. */
  hearPosterVoice: () => Promise<void>
  /** What was said in the recordings, into the box: a sentence a line, in the place of what is there. They are listened to first where nobody has. */
  usePosterWords: () => Promise<void>
  /** What a press on that comes to. Null: there is nothing to press, for want of a recording, of what hears one, or of any words that are not in the box already. */
  posterWordsSaid: () => 'use' | 'instead' | 'listening' | null
  /** Asks for the beats of the song that is there now. `again`: though they could not be read before. */
  readPosterBeats: (again?: boolean) => void
}

interface Host extends PosterTimesState {
  posterList: () => PosterList
  project: Project
  projectGeneration: number
  past: Project[]
  helperStatus: SidecarStatus | null
  speechModel: Pick<ModelStatus, 'present'> | null
  transcribing: Record<string, { progress: number | null }>
  update: (recipe: (project: Project) => Project) => void
  notify: (message: string, kind?: 'info' | 'error') => void
  importDropped: (paths: string[]) => Promise<void>
  transcribeAsset: (assetId: string) => Promise<'done' | 'cancelled' | 'failed' | 'refused'>
  cancelTranscribe: (assetId: string) => void
}

export interface TimesStore {
  get: () => Host
  set: (patch: Partial<PosterTimesState>) => void
  /** What the person chose, as one undo step (posters.ts). */
  change: (recipe: (now: PosterList) => PosterList) => void
  /** What was typed goes into the project now. */
  settle: () => void
  /** Writes the project with no undo step, and every sound at the level it has beside the others. */
  landSound: (write: (project: Project) => Project) => void
}

export const NO_SOUND_TRACK = 'There is no track left for it. Remove one, then drag the file from Upload onto an audio track.'
export const NO_SOUND_FILE = 'That file has no sound. It is in Upload.'
export const NO_TRACK_FOR_VOICE = 'There is no track left for your voice alone. Remove one first.'
export const NO_WORDS_SAID = 'No words are heard in your recording.'

/** A song up to this long is read whole, so that a cut at its end changes no beat of it. */
const WHOLE_UP_TO_MS = 12 * 60_000
/** How often it is looked how far the words are. */
const LOOK_MS = 200

export interface PosterTimesPart {
  state: PosterTimesState
  /** What the posters are timed by now. */
  clock: () => Clock
  /** The beats or the words are not here and will be: a Build waits for them, and says nothing of the posters before. */
  waits: () => boolean
  /** Asks for the beats of the song there is. `opened`: the tile has just come up, and what could not be read is tried once more. */
  ask: (opened?: boolean) => void
  /** Until all is known that a Build needs for its times. False: stopped. `say`: what it is at, and how far of 1. */
  ready: (signal: AbortSignal, say: (line: string, share: number) => void) => Promise<boolean>
}

export function createPosterTimes({ get, set, change, settle, landSound }: TimesStore): PosterTimesPart {
  /** By file and by the part that was read. */
  const read = new Map<string, MusicAnalysis | null>()
  const failed = new Set<string>()
  /** By file: the seconds of nothing before the sound of a song and after it. */
  const silent = new Map<string, { head: number; tail: number }>()
  let asking: { key: string; done: Promise<void> } | null = null

  const news = (): void => set({ posterBeats: get().posterBeats + 1 })
  const assetOf = (project: Project, id: string): MediaAsset | undefined => project.assets.find((a) => a.id === id)

  interface Want { key: string; path: string; startMs: number; endMs: number }
  /** What is asked of the helper for this piece of a song. Null: its file is not here. */
  function wanted(project: Project, piece: Clip): Want | null {
    const asset = assetOf(project, piece.assetId)
    if (!asset?.path || asset.offline) return null
    const { fps } = project.settings
    const ms = (frames: number): number => Math.round(framesToSeconds(frames, fps) * 1000)
    const whole = ms(asset.durationFrames) <= WHOLE_UP_TO_MS
    // Of a long mix twelve minutes from where its clip begins, by the whole minute: a drag of its edge asks for no other part at each step.
    const startMs = whole ? 0 : Math.floor(ms(piece.inPoint) / 60_000) * 60_000
    const endMs = whole ? ms(asset.durationFrames) : Math.min(ms(asset.durationFrames), startMs + WHOLE_UP_TO_MS)
    return { key: `${asset.path}|${startMs}-${endMs}`, path: asset.path, startMs, endMs }
  }
  /** Where the posters and the recordings may be over, and a little more. */
  function reaches(project: Project): Frames {
    const { settings: { fps }, posters } = project
    const typed = linesOf(posters?.words ?? '').reduce((sum, line, i, all) => sum + secondsOf(line, posters?.lines[i], i === all.length - 1), 0)
    return Math.max(postersBegin(project) + typed * fps, ...blocksOf(project.clips, fps).map((b) => b.to), ...voicesOf(project).map(clipEnd)) + 2 * fps
  }
  /** The song's pieces as the person has them, whose beats are wanted: all when a song sets the times, else the last one where it may be over too soon. */
  function pieces(project: Project): Clip[] {
    const all = songsFor(songsWhole(project))
    if (timingOf(project) === 'song') return all
    const last = lastUnder(project, all)
    return last && namedSong(project, last) && !project.posters?.songOnce && clipEnd(last) < reaches(project) ? [last] : []
  }
  const wants = (project: Project): Want[] => pieces(project).flatMap((piece) => wanted(project, piece) ?? [])
  const toRead = (project: Project): Want | undefined => wants(project).find(({ key }) => !read.has(key) && !failed.has(key))
  const clockNow = (project: Project): Clock =>
    clockOf(project, (piece) => {
      const want = wanted(project, piece)
      if (!want) return null
      const got = read.get(want.key)
      const quiet = silent.get(want.path)
      const sounds = quiet && { sounds: { from: quiet.head, to: framesToSeconds(assetOf(project, piece.assetId)!.durationFrames, project.settings.fps) - quiet.tail } }
      if (got) return { of: got, fromMs: want.startMs, ...sounds }
      // Nobody will find them: it could not be read, it has none, or there is no helper.
      const { helperStatus: helper } = get()
      const never = read.has(want.key) || failed.has(want.key) || (helper !== null && helper.state !== 'starting' && !helperCan(helper, SIDECAR_METHODS.beats))
      return never ? { of: null, fromMs: want.startMs, ...sounds } : null
    })
  /** The beats of a song that sets no times are still to be found. */
  const findsSong = (project: Project, helper: Host['helperStatus']): boolean => timingOf(project) !== 'song' && helperCan(helper, SIDECAR_METHODS.beats) && toRead(project) !== undefined

  function askBeats(): Promise<void> {
    const want = toRead(get().project)
    if (!want || !helperCan(get().helperStatus, SIDECAR_METHODS.beats)) return asking?.done ?? Promise.resolve()
    if (asking?.key === want.key) return asking.done
    const { key, path, startMs, endMs } = want
    const mine = { key, done: Promise.resolve() }
    asking = mine
    mine.done = Promise.resolve()
      .then(() => window.forge.analyseBeats(path, { startMs, endMs }))
      .then(
        (analysis) => void read.set(key, analysis),
        () => void failed.add(key)
      )
      .then(() => {
        if (asking === mine) asking = null
        news()
      })
    return mine.done
  }

  /** Of a song that nobody can say a good place in: it is played again from its first sound to its last, or a file that opens on silence was a hole in the music each time round. */
  async function askSilent(): Promise<void> {
    const { project } = get()
    for (const { key, path } of wants(project)) {
      if (silent.has(path) || read.get(key)?.loop) continue
      try {
        const drawn = await window.forge.peaks(path, FINEST)
        silent.set(path, { head: soundBegins(drawn, 'song'), tail: silentTail(drawn) })
        news()
      } catch {
        // It is played again as it is.
      }
    }
  }

  /** The recordings whose words nobody has read. */
  const unheard = (project: Project): string[] => [...new Set(voicesOf(project).map((c) => c.assetId))].filter((id) => !project.transcripts[id] && !assetOf(project, id)?.offline)

  let last: { project: Project; helper: unknown; speech: unknown; transcribing: unknown; beats: number; asking: unknown; got: PosterTimes } | null = null
  function posterTimes(): PosterTimes {
    const { project, helperStatus, speechModel, transcribing, posterBeats } = get()
    if (last?.project === project && last.helper === helperStatus && last.speech === speechModel && last.transcribing === transcribing && last.beats === posterBeats && last.asking === asking) return last.got
    const asked = unnamed(project)
    const made = { ...timesIn(project, helperStatus, speechModel, transcribing), ...(asked ? { asks: { asset: asked, name: assetOf(project, asked)?.name ?? '' } } : {}), ...(findsSong(project, helperStatus) ? { finding: true as const } : {}) }
    // The same object while it says the same: the page asks in a selector.
    const got = last && JSON.stringify(last.got) === JSON.stringify(made) ? last.got : made
    last = { project, helper: helperStatus, speech: speechModel, transcribing, beats: posterBeats, asking, got }
    return got
  }

  function timesIn(project: Project, helper: Host['helperStatus'], speech: Host['speechModel'], transcribing: Host['transcribing']): PosterTimes {
    const by = timingOf(project)
    const none: PosterTimes = { by, lacks: null, asset: null, name: '', takes: 0 }
    if (by === 'length') return none
    const about = (id: string, lacks: TimesLack | null, takes = 0): PosterTimes => ({ by, lacks, asset: id, name: assetOf(project, id)?.name ?? '', takes })
    if (by === 'song') {
      const [song] = pieces(project)
      if (!song) return { ...none, lacks: silentIn(project).song ? 'muted' : 'none' }
      const next = toRead(project)
      if (next && helperCan(helper, SIDECAR_METHODS.beats)) return { ...about(song.assetId, 'reading'), from: next.startMs }
      if (clockNow(project).by === 'song') return about(song.assetId, null)
      if (next) return about(song.assetId, helper === null || helper.state === 'starting' ? 'starting' : 'no-helper')
      const all = wants(project)
      return about(song.assetId, all.length === 0 ? 'missing' : all.some(({ key }) => failed.has(key)) ? 'unread' : 'no-beat')
    }
    const voices = voicesOf(project)
    if (voices.length === 0) return { ...none, lacks: silentIn(project).voice ? 'muted' : 'none' }
    const files = new Set(voices.map((c) => c.assetId)).size
    const [next] = unheard(project)
    const running = unheard(project).find((id) => transcribing[id])
    if (running) return about(running, 'listening', files)
    if (next) return about(next, transcribeGate(helper, speech) === 'starting' ? 'starting' : 'unheard', files)
    const gone = voices.find((c) => !project.transcripts[c.assetId])
    const words = wordsHeard(voices, project.transcripts, project.settings.fps, project.talk?.pauses).length > 0
    return about((!words && gone ? gone : voices[0]).assetId, words ? null : gone ? 'missing' : 'wordless', files)
  }

  let timed: { project: Project; beats: number; helper: unknown; clock: Clock } | null = null
  function clock(): Clock {
    const { project, posterBeats, helperStatus } = get()
    if (timed?.project === project && timed.beats === posterBeats && timed.helper === helperStatus) return timed.clock
    const made = clockNow(project)
    timed = { project, beats: posterBeats, helper: helperStatus, clock: made }
    return made
  }

  const canHear = (): boolean => transcribeGate(get().helperStatus, get().speechModel) === 'ready'
  /** Its words are being read, or will be. */
  const hears = (lacks: TimesLack | null): boolean => lacks === 'listening' || (lacks === 'unheard' && canHear())
  function waits(): boolean {
    const { lacks, finding } = posterTimes()
    return lacks === 'reading' || hears(lacks) || finding === true
  }

  async function ready(signal: AbortSignal, say: (line: string, share: number) => void): Promise<boolean> {
    const stopped = new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))
    while (!signal.aborted && waits()) {
      const { lacks, asset } = posterTimes()
      if (!hears(lacks)) {
        say('Finding the beats of the song…', 0)
        await Promise.race([askBeats(), stopped])
        continue
      }
      const began = lacks === 'unheard'
      const job = began ? get().transcribeAsset(asset!) : null
      let outcome: Awaited<ReturnType<Host['transcribeAsset']>> | null = null
      void job?.then((came) => (outcome = came))
      for (;;) {
        await Promise.race([new Promise((go) => setTimeout(go, LOOK_MS)), stopped, ...(job ? [job] : [])])
        const now = get().transcribing[asset!]
        if (signal.aborted || !now) break
        say('Listening to your voice…', now.progress ?? 0)
      }
      if (signal.aborted) {
        if (began) get().cancelTranscribe(asset!)
        return false
      }
      await job
      // Stopped where it is shown as well, in Upload; or it could not be read, and the posters go by length.
      if (outcome === 'cancelled') return false
      if (!get().project.transcripts[asset!]) break
    }
    await Promise.race([askSilent(), stopped])
    return !signal.aborted
  }

  async function addPosterSound(kind: 'song' | 'voice'): Promise<void> {
    const { projectGeneration: generation } = get()
    const here = (): boolean => get().projectGeneration === generation
    let path: string | undefined
    try {
      ;[path] = await window.forge.pickMedia(kind === 'song' ? { one: true, sound: true } : { one: true })
    } catch (err) {
      get().notify(caughtError(err, 'posters'))
    }
    if (!path || !here()) return
    const chosen = path
    settle()
    const { past } = get()
    await get().importDropped([chosen])
    if (!here()) return
    const brought = get().past
    const asset = get().project.assets.find((a) => samePath(a.source ?? a.path, chosen))
    // It could not be read, and that was said.
    if (!asset) return
    if (!asset.hasAudio) return get().notify(NO_SOUND_FILE, 'info')
    const opens = await soundOpens(asset, kind)
    // An Undo took the file away while it was looked at.
    if (!here() || !assetOf(get().project, asset.id)) return
    settle()
    const lay = (p: Project): Project | null => withPicked(p, asset, kind, postersBegin(p), opens)
    if (!lay(get().project)) return get().notify(NO_SOUND_TRACK, 'info')
    // Where the file brought an undo step the clip is in it.
    if (brought !== past && get().past === brought) landSound((p) => lay(p) ?? p)
    else get().update((p) => lay(p) ?? p)
    void askBeats()
  }

  /** The frame a file is laid from, without the silence it begins with. */
  async function soundOpens({ path, durationFrames }: MediaAsset, kind: 'song' | 'voice'): Promise<Frames> {
    try {
      return Math.min(durationFrames - 1, secondsToFrames(soundBegins(await window.forge.peaks(path, FINEST), kind), get().project.settings.fps))
    } catch {
      return 0
    }
  }

  function namePosterSound(id: string, kind: 'song' | 'voice'): void {
    settle()
    if (!withNamed(get().project, id, kind)) return get().notify(NO_TRACK_FOR_VOICE, 'info')
    get().update((p) => withNamed(p, id, kind) ?? p)
    void askBeats()
  }

  async function hearPosterVoice(): Promise<void> {
    const { projectGeneration: generation } = get()
    for (const id of unheard(get().project)) {
      if ((await get().transcribeAsset(id)) !== 'done' || get().projectGeneration !== generation) return
    }
  }

  /* ------------------------------------------------------- the words that were said */

  let said: { clips: unknown; tracks: unknown; transcripts: unknown; text: string } | null = null
  /** What was said, as it would stand in the box. */
  function saidWords(): string {
    const { project } = get()
    if (said?.clips !== project.clips || said.tracks !== project.tracks || said.transcripts !== project.transcripts) {
      const { fps } = project.settings
      said = { clips: project.clips, tracks: project.tracks, transcripts: project.transcripts, text: boxOf(linesSaid(wordsHeard(voicesOf(project), project.transcripts, fps, project.talk?.pauses), fps)) }
    }
    return said!.text
  }

  function posterWordsSaid(): 'use' | 'instead' | 'listening' | null {
    const { project, transcribing } = get()
    const voices = voicesOf(project)
    if (voices.length === 0) return null
    if (voices.some((c) => transcribing[c.assetId])) return 'listening'
    const { words } = get().posterList()
    if (unheard(project).length > 0 ? !canHear() : saidWords() === '' || saidWords() === words) return null
    return linesOf(words).length === 0 ? 'use' : 'instead'
  }

  async function usePosterWords(): Promise<void> {
    const { projectGeneration: generation } = get()
    const { words } = get().posterList()
    if (unheard(get().project).length > 0) await hearPosterVoice()
    // Stopped, or something was typed meanwhile that nobody has asked to be replaced.
    if (get().projectGeneration !== generation || unheard(get().project).length > 0 || get().posterList().words !== words) return
    const text = saidWords()
    if (text === '') return get().notify(NO_WORDS_SAID, 'info')
    change((now) => ({ ...now, words: text, lines: followPicks(linesOf(now.words), linesOf(text), now.lines) }))
  }

  return {
    clock, waits, ready,
    ask: (opened = false) => {
      if (opened) failed.clear()
      void askBeats()
    },
    state: {
      posterBeats: 0,
      posterTimes,
      setPosterTiming: (timing) => change((now) => (now.timing === timing ? now : { ...now, timing })),
      setPosterSongOnce: (once) =>
        change(({ songOnce: _, ...now }) => ({ ...now, ...(once ? { songOnce: true as const } : {}) })),
      addPosterSound,
      namePosterSound,
      hearPosterVoice,
      usePosterWords,
      posterWordsSaid,
      readPosterBeats: (again = false) => {
        if (again) {
          failed.clear()
          news()
        }
        void askBeats()
      }
    }
  }
}
