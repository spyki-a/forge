import { samePath } from '@shared/assetPath'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { caughtError } from '@shared/errorText'
import { postersBegin } from '@shared/posters/arrange'
import { clockOf, type Clock } from '@shared/posters/clock'
import { silentIn, songFor, timingOf, voicesOf, withSound, type Timing } from '@shared/posters/sounds'
import type { PosterList } from '@shared/posters/types'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS, type ModelStatus } from '@shared/sidecar/protocol'
import { transcribeGate } from '@shared/sidecar/row'
import type { SidecarStatus } from '@shared/sidecar/status'
import { framesToSeconds, type MediaAsset, type Project } from '@shared/timeline'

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
  /** The song's beats: being found, not to be read, or there are none. */
  | 'reading' | 'unread' | 'no-beat'
  /** The recording's words: never read yet, or being read. */
  | 'unheard' | 'listening'

export interface PosterTimes {
  by: Timing
  lacks: TimesLack | null
  /** The file it is about, and how many recordings there are. */
  asset: string | null
  name: string
  takes: number
  /** Which part of a long song is read. */
  from?: number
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
  /** The words of the recordings that were never read, one file after the other. */
  hearPosterVoice: () => Promise<void>
  /** Asks for the beats of the song that is there now. `again`: though they could not be read before. */
  readPosterBeats: (again?: boolean) => void
}

interface Host extends PosterTimesState {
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
  /** Writes the project with no undo step, and every sound at the level it has beside the others. */
  landSound: (write: (project: Project) => Project) => void
}

export const NO_SOUND_TRACK = 'There is no track left for it. Remove one, then drag the file from Upload onto an audio track.'
export const NO_SOUND_FILE = 'That file has no sound. It is in Upload.'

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

export function createPosterTimes({ get, set, change, landSound }: TimesStore): PosterTimesPart {
  /** By file and by the part that was read. */
  const read = new Map<string, MusicAnalysis | null>()
  const failed = new Set<string>()
  let asking: { key: string; done: Promise<void> } | null = null

  const news = (): void => set({ posterBeats: get().posterBeats + 1 })
  const assetOf = (project: Project, id: string): MediaAsset | undefined => project.assets.find((a) => a.id === id)

  /** What is asked of the helper for the song there is. */
  function wanted(project: Project): { key: string; path: string; startMs: number; endMs: number } | null {
    if (timingOf(project) !== 'song') return null
    const song = songFor(project)
    const asset = song && assetOf(project, song.assetId)
    if (!song || !asset?.path || asset.offline) return null
    const { fps } = project.settings
    const ms = (frames: number): number => Math.round(framesToSeconds(frames, fps) * 1000)
    const whole = ms(asset.durationFrames) <= WHOLE_UP_TO_MS
    // Of a long mix twelve minutes from where its clip begins, by the whole minute: a drag of its edge asks for no other part at each step.
    const startMs = whole ? 0 : Math.floor(ms(song.inPoint) / 60_000) * 60_000
    const endMs = whole ? ms(asset.durationFrames) : Math.min(ms(asset.durationFrames), startMs + WHOLE_UP_TO_MS)
    return { key: `${asset.path}|${startMs}-${endMs}`, path: asset.path, startMs, endMs }
  }

  function askBeats(): Promise<void> {
    const want = wanted(get().project)
    if (!want || read.has(want.key) || failed.has(want.key) || !helperCan(get().helperStatus, SIDECAR_METHODS.beats)) return asking?.done ?? Promise.resolve()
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

  /** The recordings whose words nobody has read. */
  const unheard = (project: Project): string[] => [...new Set(voicesOf(project).map((c) => c.assetId))].filter((id) => !project.transcripts[id])

  let last: { project: Project; helper: unknown; speech: unknown; transcribing: unknown; beats: number; asking: unknown; got: PosterTimes } | null = null
  function posterTimes(): PosterTimes {
    const { project, helperStatus, speechModel, transcribing, posterBeats } = get()
    if (last?.project === project && last.helper === helperStatus && last.speech === speechModel && last.transcribing === transcribing && last.beats === posterBeats && last.asking === asking) return last.got
    const made = timesIn(project, helperStatus, speechModel, transcribing)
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
      const song = songFor(project)
      if (!song) return { ...none, lacks: silentIn(project).song ? 'muted' : 'none' }
      const want = wanted(project)
      if (!want || failed.has(want.key)) return about(song.assetId, 'unread')
      if (read.has(want.key)) return about(song.assetId, clockOf(project, { of: read.get(want.key)!, fromMs: want.startMs }).by === 'song' ? null : 'no-beat')
      if (helperCan(helper, SIDECAR_METHODS.beats)) return { ...about(song.assetId, 'reading'), from: want.startMs }
      return about(song.assetId, helper === null || helper.state === 'starting' ? 'starting' : 'no-helper')
    }
    const voices = voicesOf(project)
    if (voices.length === 0) return { ...none, lacks: silentIn(project).voice ? 'muted' : 'none' }
    const files = new Set(voices.map((c) => c.assetId)).size
    const [next] = unheard(project)
    const running = unheard(project).find((id) => transcribing[id])
    if (running) return about(running, 'listening', files)
    return next ? about(next, transcribeGate(helper, speech) === 'starting' ? 'starting' : 'unheard', files) : about(voices[0].assetId, null, files)
  }

  let timed: { project: Project; beats: number; clock: Clock } | null = null
  function clock(): Clock {
    const { project, posterBeats } = get()
    if (timed?.project === project && timed.beats === posterBeats) return timed.clock
    const want = wanted(project)
    const made = clockOf(project, want && read.has(want.key) ? { of: read.get(want.key)!, fromMs: want.startMs } : null)
    timed = { project, beats: posterBeats, clock: made }
    return made
  }

  const canHear = (): boolean => transcribeGate(get().helperStatus, get().speechModel) === 'ready'
  function waits(): boolean {
    const { lacks } = posterTimes()
    return lacks === 'reading' || lacks === 'listening' || (lacks === 'unheard' && canHear())
  }

  async function ready(signal: AbortSignal, say: (line: string, share: number) => void): Promise<boolean> {
    const stopped = new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }))
    while (!signal.aborted && waits()) {
      const { lacks, asset } = posterTimes()
      if (lacks === 'reading') {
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
      if (!get().project.transcripts[asset!]) return true
    }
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
    const { past } = get()
    await get().importDropped([chosen])
    if (!here()) return
    const asset = get().project.assets.find((a) => samePath(a.source ?? a.path, chosen))
    // It could not be read, and that was said.
    if (!asset) return
    if (!asset.hasAudio) return get().notify(NO_SOUND_FILE, 'info')
    const lay = (p: Project): Project | null => withSound(p, asset, kind, postersBegin(p))
    if (!lay(get().project)) return get().notify(NO_SOUND_TRACK, 'info')
    // Where the file brought an undo step the clip is in it.
    if (get().past !== past) landSound((p) => lay(p) ?? p)
    else get().update((p) => lay(p) ?? p)
    void askBeats()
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
      addPosterSound,
      hearPosterVoice: async () => {
        const { projectGeneration: generation } = get()
        for (const id of unheard(get().project)) {
          if ((await get().transcribeAsset(id)) !== 'done' || get().projectGeneration !== generation) return
        }
      },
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
