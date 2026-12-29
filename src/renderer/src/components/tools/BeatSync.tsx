import { useMemo, useState, type ReactNode } from 'react'
import { Crop, Layers, Loader2, Mic, Music, Plus } from 'lucide-react'
import { ON_THE_BIGGEST_HIT, REEL_RULE } from '@shared/automation/reel'
import { heardUnder, reelFiles } from '@shared/automation/reelItems'
import { NOTHING_IN, clockOf, linesBefore, muteUnder, reelCount, underLine } from '@shared/automation/reelLines'
import { addMusicLineFor } from '@shared/edit/addMusic'
import { songClip } from '@shared/edit/song'
import { songsWhole } from '@shared/posters/songWhole'
import { REEL_PACES, framesToSeconds, type ReelPace } from '@shared/timeline'
import { buildRunning, buildWaitsLine, useEditor } from '../../store'
import { MusicRange } from '../MusicRange'
import { lit } from '../ui/lit'
import { ReelItems } from './ReelItems'
import { once, onePress, useBakeStatus, useMusicClip } from './shared'
import { SourceLine } from './SourceLine'

/**
 * The Beat sync / Cut to words tile: the beat-synced reel (docs/WINDOW.md
 * §3.10, §6 Step 10).
 *
 * The reel's section of the Automation panel, moved as it was. The rule writes
 * ordinary clips onto the timeline, each labelled with why it fired, and Clear
 * removes exactly its own output — nothing is hidden, which is what keeps an
 * automated edit auditable (docs/AUTOMATION.md §6).
 *
 * With a video in it the reel is cut from the song's hits, at a pace that is
 * chosen here (shared/automation/beatCuts.ts), and what a video cannot do yet,
 * depth and the sung words, is not shown. A reel of photos is what it was.
 *
 * Motion and Transitions are read by One photo too, which mirrors both
 * (OnePhoto.tsx) — the same store fields, so either panel sets them for both.
 * Depth parallax is set here alone: the Depth / Parallax panel that mirrored it
 * (DepthParallax.tsx) is not shown since 2026-12-23, and its facts are here and
 * in One photo.
 */
const PACES: Record<ReelPace, { name: string; about: string }> = {
  calm: { name: 'Calm', about: 'About 3 seconds a piece' },
  normal: { name: 'Normal', about: 'About 2 seconds a piece' },
  fast: { name: 'Fast', about: 'About 1 second a piece' }
}

/** What a running build has taken with it. A fieldset is as wide as its widest row unless it is told otherwise. */
const HELD = 'min-w-0 disabled:opacity-50'

export function BeatSync(): ReactNode {
  const project = useEditor((s) => s.project)
  const buildReel = useEditor((s) => s.buildReel)
  const clearReel = useEditor((s) => s.clearReel)
  const reelBuilding = useEditor((s) => s.reelBuilding)
  // Which reel runs (Round 7, item 2): the button, Stop and progress row are this tile's only while its own build runs.
  const reelMaker = useEditor((s) => s.reelMaker)
  const building = reelBuilding && reelMaker !== 'One photo'
  const reelMotion = useEditor((s) => s.reelMotion)
  const setReelMotion = useEditor((s) => s.setReelMotion)
  const reelTransitions = useEditor((s) => s.reelTransitions)
  const setReelTransitions = useEditor((s) => s.setReelTransitions)
  const reelParallax = useEditor((s) => s.reelParallax)
  const setReelParallax = useEditor((s) => s.setReelParallax)
  const reelLyrics = useEditor((s) => s.reelLyrics)
  const setReelLyrics = useEditor((s) => s.setReelLyrics)
  const reelStage = useEditor((s) => s.reelStage)
  // The reel's own reading of the sung words (Round 7, item 10): the bar's progress when no bake reports one.
  const reelProgress = useEditor((s) => s.reelProgress)
  const cancelReel = useEditor((s) => s.cancelReel)
  const addMusicToTimeline = useEditor((s) => s.addMusic)
  const addMusicNote = useEditor((s) => s.addMusicNote)
  // The grid writes onto the same lane: its run holds this build back (below).
  const gridBuilding = useEditor((s) => s.gridBuilding)
  const otherBuild = useEditor((s) => buildRunning(s, 'beat-sync'))

  const [adding, setAdding] = useState(false)
  const videoCuts = useEditor((s) => s.videoCuts)
  const told = useEditor((s) => s.reelTold)
  const { setReelPace, setReelWhole, muteUnderReel, revealClip } = useEditor.getState()

  const { assets, beatReel, clips, talk, tracks, transcripts, settings: { fps } } = project
  const files = useMemo(() => reelFiles(project), [assets, beatReel, clips, talk, tracks, transcripts])
  const photoIn = files.on.some((file) => file.kind === 'image')
  const videoIn = files.on.some((file) => file.kind === 'video')
  const { pace = 'normal', whole = false } = beatReel ?? {}
  const before = useMemo(
    () => (videoIn ? linesBefore(files, { known: videoCuts, fps, pace, song: songClip(songsWhole(project))?.duration ?? null }) : []),
    [files, videoCuts, fps, pace]
  )
  const under = useMemo(() => (videoIn ? heardUnder(project).length : 0), [files])

  const reel = useMemo(() => clips.filter((clip) => clip.generatedBy?.rule === REEL_RULE), [clips])
  const reelShots = reel.length
  const videoPlaced = reel.some((clip) => assets.find((asset) => asset.id === clip.assetId)?.kind === 'video')
  const biggest = reel.find((clip) => clip.generatedBy?.reason === ON_THE_BIGGEST_HIT)

  const { musicClip, musicAsset } = useMusicClip()
  // The line under Add music, re-read against the timeline as it is now (a snapshot can go false).
  const addMusicText = addMusicLineFor(project, addMusicNote)
  const { bakeMessage, bakeProgress } = useBakeStatus()
  const progress = bakeProgress ?? reelProgress

  const addMusic = async (): Promise<void> => {
    setAdding(true)
    try {
      // The picker, the import, and the song onto the first audio track (store.ts addMusic).
      await addMusicToTimeline()
    } finally {
      setAdding(false)
    }
  }

  return (
    <section className="space-y-2 border-b border-ink-800 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-200">
          <Music size={12} className="text-accent-400" />
          Beat-synced reel
        </span>
        <span className="text-[10px] text-ink-600">{reelCount(files)}</span>
      </div>

      {/* Upload a file, and what the reel takes: the photos and videos, and the song (step 12). */}
      <SourceLine tool="beat-sync" />

      {/* A build has taken its choices with it: what is pressed meanwhile would be in the tile and not in the reel. */}
      {files.all.length > 0 && (
        <fieldset disabled={building} className={HELD}>
          <ReelItems files={files} />
        </fieldset>
      )}

      <p className="text-[10.5px] leading-snug text-ink-600">
        {videoIn
          ? 'Cuts your videos and photos to the music: longer pieces where it is quiet, shorter where it is loud, and a cut on the big hits.'
          : 'Cuts your photos to the music — pacing set by tempo, treatment by how loud the moment is.'}
      </p>

      {musicClip && musicAsset ? (
        <MusicRange clip={musicClip} asset={musicAsset} />
      ) : (
        <button
          onClick={() => void addMusic()}
          disabled={adding}
          className="flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-ink-700 px-2 py-3 text-[11px] text-ink-400 hover:border-accent-500 hover:text-ink-200 disabled:opacity-40"
        >
          {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
          Add music
        </button>
      )}
      {/* Why the song Add music chose is in the media only (shared/edit/addMusic.ts): only while that is still true, and gone once a song is on an audio track. */}
      {!musicClip && addMusicText !== null && (
        <p data-add-music-note="" className="text-[10.5px] leading-snug text-ink-600">
          {addMusicText}
        </p>
      )}

      <fieldset disabled={building} className={`space-y-2 ${HELD}`}>
        {videoIn && (
          <>
            <div role="group" aria-label="Pace" className="space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[10.5px] text-ink-400">Pace</span>
                <span className="text-[10px] text-ink-600">{PACES[pace].about}</span>
              </div>
              <div className="flex gap-1">
                {REEL_PACES.map((one) => (
                  <button
                    key={one}
                    type="button"
                    data-reel-pace={one}
                    aria-pressed={pace === one}
                    onClick={() => setReelPace(one)}
                    className={`flex-1 rounded px-1.5 py-1 text-[10.5px] ${lit(pace === one)}`}
                  >
                    {PACES[one].name}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-start gap-2 rounded p-1 hover:bg-ink-850">
              <input
                type="checkbox"
                checked={!whole}
                onChange={(e) => setReelWhole(!e.target.checked)}
                className="mt-0.5 shrink-0 accent-accent-500"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[11px] text-ink-200">
                  <Crop size={11} className="text-accent-400" />
                  Fill the frame
                </span>
                <span className="mt-0.5 block text-[10px] leading-snug text-ink-600">
                  Cuts the sides off a picture of another shape, a photo too. Off: the
                  whole picture, with black beside it.
                </span>
              </span>
            </label>
          </>
        )}

        {/* A video has its own movement. */}
        {(photoIn || !videoIn) && (
          <div className="flex items-center gap-2" title={videoIn ? 'Your photos move by themselves. Your videos do not.' : undefined}>
            <span className="w-20 shrink-0 text-[10.5px] text-ink-400">Motion</span>
            <input
              type="range"
              min={0}
              max={35}
              step={1}
              value={Math.round(reelMotion * 100)}
              onChange={(e) => setReelMotion(Number(e.target.value) / 100)}
              className="min-w-0 flex-1"
            />
            <span className="w-14 shrink-0 text-right font-mono text-[10px] tabular-nums text-ink-600">
              {reelMotion === 0 ? 'none' : `${Math.round(reelMotion * 100)}%`}
            </span>
          </div>
        )}

        {!videoIn && (
          <label className="flex cursor-pointer items-start gap-2 rounded p-1 hover:bg-ink-850">
            <input
              type="checkbox"
              checked={reelParallax}
              onChange={(e) => setReelParallax(e.target.checked)}
              className="mt-0.5 shrink-0 accent-accent-500"
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-[11px] text-ink-200">
                <Layers size={11} className="text-accent-400" />
                Depth parallax
              </span>
              <span className="mt-0.5 block text-[10px] leading-snug text-ink-600">
                Cuts each photo into depth planes so near things move faster than far
                ones. Takes about 11 to 14 seconds per photo the first time, then it is
                kept on this computer, not in the project file; the first photo on this
                computer also downloads the depth model and, unless you have it already,
                the subject finder. Photos too flat to separate keep the ordinary move.
              </span>
            </span>
          </label>
        )}

        {!videoIn && (
          <label className="flex cursor-pointer items-start gap-2 rounded p-1 hover:bg-ink-850">
            <input
              type="checkbox"
              checked={reelLyrics}
              onChange={(e) => setReelLyrics(e.target.checked)}
              className="mt-0.5 shrink-0 accent-accent-500"
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-[11px] text-ink-200">
                <Mic size={11} className="text-accent-400" />
                Cut to the words
              </span>
              <span className="mt-0.5 block text-[10px] leading-snug text-ink-600">
                Splits the song, reads the vocal, and puts cuts on the words that
                land hardest — a “b” or a “t” has a real attack in it, where a
                word starting on a vowel has none. Kept where they were sung
                rather than dragged onto the beat, which is the whole point.
                Instrumental tracks fall back to beats on their own.
              </span>
            </span>
          </label>
        )}

        {(photoIn || !videoIn) && (
          <div className="flex items-center gap-2" title={videoIn ? 'Between two photos. A cut into a video or out of one is plain.' : undefined}>
            <span className="w-20 shrink-0 text-[10.5px] text-ink-400">Transitions</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(reelTransitions * 100)}
              onChange={(e) => setReelTransitions(Number(e.target.value) / 100)}
              className="min-w-0 flex-1"
            />
            <span className="w-14 shrink-0 text-right font-mono text-[10px] tabular-nums text-ink-600">
              {reelTransitions === 0 ? 'cuts' : `${Math.round(reelTransitions * 100)}%`}
            </span>
          </div>
        )}
      </fieldset>

      {before.map((line) => (
        <p key={line} data-reel-line="" className="text-[10.5px] leading-snug text-ink-600">
          {line}
        </p>
      ))}
      {under > 0 && (
        <div className="flex items-end gap-2">
          <p data-reel-line="" className="min-w-0 flex-1 text-[10.5px] leading-snug text-ink-600">
            {underLine(under)}
          </p>
          {/* It goes with its line, and Build comes up under the pointer. */}
          <button
            type="button"
            data-reel-mute=""
            onClick={once(muteUnderReel)}
            className="shrink-0 rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-400 hover:bg-ink-700 hover:text-ink-200"
          >
            {muteUnder(under)}
          </button>
        </div>
      )}

      {/* A double-click is one press (UI round 1, decisions U21 and U22), as in One photo: Stop comes in under the end of Build, Build under Clear, and with a shot selected Clear closes the dock and slides the panel. */}
      <div
        className="flex gap-1"
        onClickCapture={(e) => {
          // A key press has detail 0.
          if (e.detail > 1) e.stopPropagation()
          if (e.detail === 1) onePress()
        }}
      >
        <button
          onClick={() => void buildReel()}
          disabled={reelBuilding || gridBuilding || files.on.length === 0 || !musicClip || otherBuild !== null}
          className="flex flex-1 items-center justify-center gap-1.5 rounded bg-accent-500 px-2 py-1.5 text-[11px] font-medium text-ink-950 hover:bg-accent-400 disabled:opacity-40"
        >
          {building ? <Loader2 size={12} className="animate-spin" /> : <Music size={12} />}
          {/* One word while it builds: the stage is in the progress row below, once (Round 7, item 16). */}
          {building ? 'Building' : reelShots > 0 ? 'Rebuild' : 'Analyse & build'}
        </button>
        {building && (
          <button
            onClick={cancelReel}
            className="rounded bg-ink-800 px-2 py-1.5 text-[11px] text-ink-400 hover:bg-ink-700 hover:text-ink-200"
          >
            Stop
          </button>
        )}
        {!reelBuilding && reelShots > 0 && (
          <button
            onClick={clearReel}
            className="rounded bg-ink-800 px-2 py-1.5 text-[11px] text-ink-400 hover:bg-ink-700 hover:text-ink-200"
          >
            Clear
          </button>
        )}
      </div>
      {/* Another maker is building: its result would wipe this one's or slide past it (Round 7, item 2). */}
      {otherBuild !== null && (
        <p data-build-waits="" className="text-[10.5px] leading-snug text-ink-600">
          {buildWaitsLine(otherBuild)}
        </p>
      )}

      {building && (
        <div className="space-y-1 rounded bg-ink-950/60 px-2 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[10.5px] text-ink-300">
              {bakeMessage ?? reelStage ?? 'analysing the music'}
            </span>
            {/* The stage beside the helper's own message; without one it is the line on the left. */}
            {bakeMessage && reelStage && (
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-600">
                {reelStage}
              </span>
            )}
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-ink-800">
            <div
              className={`h-full bg-accent-500 ${progress === null ? 'w-1/3 animate-pulse' : ''}`}
              style={progress === null ? undefined : { width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {musicClip && files.all.length === 0 && (
        <div className="text-[10.5px] leading-snug text-amber-800">
          Upload some photos or videos — they are what the cuts are made of.
        </div>
      )}
      {files.all.length > 0 && files.on.length === 0 && <div className="text-[10.5px] leading-snug text-amber-800">{NOTHING_IN}</div>}
      {reelShots > 0 && (
        <div className="text-[10.5px] text-emerald-800">
          {reelShots === 1 ? '1 shot placed. It is an ordinary clip.' : `${reelShots} shots placed. Every one is an ordinary clip.`}
        </div>
      )}
      {told !== null && reel.some((clip) => clip.id === told.clip) && told.lines.map((line) => (
        <p key={line} data-reel-told="" className="text-[10.5px] leading-snug text-ink-600">
          {line}
        </p>
      ))}
      {biggest && (
        <button
          type="button"
          data-reel-biggest=""
          title="Goes there and selects the piece"
          onClick={once(() => revealClip(biggest.id))}
          className="rounded text-left text-[10.5px] text-ink-400 underline decoration-dotted underline-offset-2 hover:text-ink-200"
        >
          The biggest hit is at {clockOf(framesToSeconds(biggest.start, fps))}
        </button>
      )}
      {videoPlaced && (
        <p data-reel-hint="" className="text-[10.5px] leading-snug text-ink-600">
          To show another moment, select a piece and drag the Moment bar in the Trimmer.
          Rebuild starts again: moments you moved are lost. Undo brings them back.
        </p>
      )}
    </section>
  )
}
