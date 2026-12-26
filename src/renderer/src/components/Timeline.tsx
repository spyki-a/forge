import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import type { Clip, Track } from '@shared/timeline'
import { Eye, EyeOff, Loader2, Plus, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import {
  clipEnd,
  formatTimecode,
  laneOrder,
  lastClipEnd,
  projectDuration,
  nearestTransitionTarget,
  MAX_TRACKS
} from '@shared/timeline'
import { gapAt } from '@shared/edit/recipes'
import { clipKind, kindsPresent, styleFor } from '@shared/edit/clipKind'
import { followScroll, laneIndexAt, zoomToFit } from '@shared/edit/follow'
import { snapFrame, snapTargets, splitFrameAt, trimHandlePx } from '@shared/edit/snap'
import { OWN_SOUND_OFF, ownSoundOff } from '@shared/edit/splitVocals'
import { STOP_SPLIT, splitProgressLine } from '@shared/splitModel'
import { ClipMenu, useSplitModelAsked, type ClipMenuTarget } from './ClipMenu'
import { Meter } from './Meter'
import { startVoiceOver, stopVoiceOver } from '../recorder'
import { useEditor } from '../store'
import { useCatalog } from '../catalog'
import { VolumeEnvelope } from './VolumeEnvelope'
import { ClipWaveform } from './ClipWaveform'
import { FadeHandles } from './FadeHandles'
import { isAssetDrag, readDragPayload, type DragPayload } from '../dragPayload'
import { dropOnTrack } from '../dropHandlers'
import { followPointer } from '../drag'
import { isMenuPress } from '../menuPress'
import { releaseFieldFocus } from '../shortcutKeys'
import { onePress } from './tools/shared'

type DragMode = 'move' | 'trim-start' | 'trim-end'

const TRACK_HEIGHT = 62
/** The sticky ruler above the lanes, `h-7`. Lane 0 starts below it. */
const RULER_HEIGHT = 28
/*
 * Wide enough for an audio row, which carries the most: its name, mute, solo,
 * the voice-over button, VO, the meter and Remove. At 128 the row overflowed
 * and Remove, the last of them, was pushed out of the column where nobody
 * could see or press it.
 */
const HEADER_WIDTH = 172
/** Snap threshold in screen pixels — converted to frames using the zoom. */
const SNAP_PX = 7

export function Timeline(): ReactNode {
  const project = useEditor((s) => s.project)
  const zoom = useEditor((s) => s.zoom)
  const selectedClipId = useEditor((s) => s.selectedClipId)
  const setPlayhead = useEditor((s) => s.setPlayhead)
  const setZoom = useEditor((s) => s.setZoom)
  const select = useEditor((s) => s.select)
  const selectMore = useEditor((s) => s.selectMore)
  const selectMany = useEditor((s) => s.selectMany)
  const selectGapAt = useEditor((s) => s.selectGapAt)
  const selectedClipIds = useEditor((s) => s.selectedClipIds)
  const selectedGap = useEditor((s) => s.selectedGap)
  const moveSelectionTo = useEditor((s) => s.moveSelectionTo)
  const dropExternal = useEditor((s) => s.dropExternal)
  const rangeIn = useEditor((s) => s.rangeIn)
  const rangeOut = useEditor((s) => s.rangeOut)
  const setRangeIn = useEditor((s) => s.setRangeIn)
  const setRangeOut = useEditor((s) => s.setRangeOut)
  const clearRange = useEditor((s) => s.clearRange)
  const hiddenKinds = useEditor((s) => s.hiddenKinds)
  const toggleKind = useEditor((s) => s.toggleKind)
  const moveClip = useEditor((s) => s.moveClip)
  const placePoolAsset = useEditor((s) => s.placePoolAsset)
  const trimClipStart = useEditor((s) => s.trimClipStart)
  const trimClipEnd = useEditor((s) => s.trimClipEnd)
  const begin = useEditor((s) => s.begin)
  const commit = useEditor((s) => s.commit)
  const addTrack = useEditor((s) => s.addTrack)
  const removeTrack = useEditor((s) => s.removeTrack)
  const toggleTrackMuted = useEditor((s) => s.toggleTrackMuted)
  const toggleTrackSolo = useEditor((s) => s.toggleTrackSolo)
  const toggleTrackDialogue = useEditor((s) => s.toggleTrackDialogue)
  const recording = useEditor((s) => s.recording)
  const toggleTrackHidden = useEditor((s) => s.toggleTrackHidden)
  const placeLibraryAsset = useEditor((s) => s.placeLibraryAsset)
  const placeTitle = useEditor((s) => s.placeTitle)
  const placeLibraryGraphic = useEditor((s) => s.placeLibraryGraphic)
  const setTransition = useEditor((s) => s.setTransition)
  const notify = useEditor((s) => s.notify)
  const clearTransition = useEditor((s) => s.clearTransition)
  const allTransitions = useCatalog((s) => s.transitions)
  const [dropTarget, setDropTarget] = useState<{
    trackId: string
    frame: number
    /** Set while dragging a transition: the cut it would snap to. */
    cutFrame: number | null
  } | null>(null)

  const laneRef = useRef<HTMLDivElement | null>(null)
  const drag = useRef<{
    mode: DragMode
    clipId: string
    startX: number
    origin: Clip
    /** Every clip travelling with this one, when several are selected. */
    group: string[] | null
    /** Where each of them started, so the move is applied to the ORIGIN. */
    groupOrigins: Map<string, number> | null
    /** Whether this drag's begin() opened the undo group (only then does its release commit it). */
    opened: boolean
  } | null>(null)

  /**
   * A marquee in progress: where it started and where the pointer is now.
   *
   * In state rather than a ref because it is drawn — a rubber band nobody can
   * see is indistinguishable from a drag that did nothing.
   */
  const [marquee, setMarquee] = useState<{
    x0: number
    y0: number
    x1: number
    y1: number
  } | null>(null)

  /** The right-click menu's target, or null when it is closed. */
  const [clipMenu, setClipMenu] = useState<ClipMenuTarget | null>(null)

  /**
   * Which lane the pointer is over, or null when it is off the stack.
   *
   * Dragging a clip only ever read `clientX`, so a clip could never leave the
   * track it was born on. That is the whole of "no freedom to move between
   * layers" — and it is why picture-in-picture felt pointless, since there was
   * no way to get a second video above a first one to be in front OF.
   */
  const lanesRef = useRef<Track[]>([])

  const laneAt = useCallback(
    (clientY: number): Track | null => {
      const lane = laneRef.current
      if (!lane) return null
      // The lanes scroll under the pointer once the stack is taller than the view.
      const index = laneIndexAt({
        y: clientY - lane.getBoundingClientRect().top,
        scrollTop: lane.scrollTop,
        rulerHeight: RULER_HEIGHT,
        trackHeight: TRACK_HEIGHT
      })
      return lanesRef.current[index] ?? null
    },
    []
  )

  /** A drop on a track: dropOnTrack (../dropHandlers.ts) — a transition attaches to a cut, everything else becomes a clip. */
  const handleDrop = useCallback(
    (payload: DragPayload, trackId: string, trackKind: 'video' | 'audio', frame: number): Promise<void> =>
      dropOnTrack(payload, trackId, trackKind, frame, {
        project: () => useEditor.getState().project,
        notify,
        setTransition,
        select,
        placePoolAsset,
        placeTitle,
        placeLibraryGraphic,
        placeLibraryAsset
      }),
    [notify, placeLibraryAsset, placeLibraryGraphic, placePoolAsset, placeTitle, setTransition, select]
  )

  const fps = project.settings.fps
  const duration = Math.max(projectDuration(project), Math.round(fps * 10))
  // Drawn to its last clip, which a split song's quiet original can be: past the film's own end (timeline.ts projectDuration).
  const drawn = Math.max(duration, lastClipEnd(project))
  const laneWidth = drawn * zoom + 400

  /** `frame` snapped to 0, the playhead, or an edge of a clip not in `skip` (the ones being dragged): shared/edit/snap.ts. */
  const snap = useCallback(
    (frame: number, skip: ReadonlySet<string>): number => {
      const { project, playhead } = useEditor.getState()
      return snapFrame(frame, snapTargets(project, playhead, skip), SNAP_PX / zoom)
    },
    [zoom]
  )

  const frameFromEvent = useCallback(
    (clientX: number): number => {
      const lane = laneRef.current
      if (!lane) return 0
      const rect = lane.getBoundingClientRect()
      return Math.max(0, Math.round((clientX - rect.left + lane.scrollLeft) / zoom))
    },
    [zoom]
  )

  const onRulerPointer = useCallback(
    (event: ReactPointerEvent) => {
      event.preventDefault()
      releaseFieldFocus(document.activeElement)
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      setPlayhead(frameFromEvent(event.clientX))
    },
    [frameFromEvent, setPlayhead]
  )

  const onRulerMove = useCallback(
    (event: ReactPointerEvent) => {
      if (event.buttons !== 1) return
      setPlayhead(frameFromEvent(event.clientX))
    },
    [frameFromEvent, setPlayhead]
  )

  /** What a held clip or edge does at each move and at its release, as of the last render: the zoom can change under a held drag. */
  const heldDrag = useRef({ move: (_at: { clientX: number; clientY: number }): void => undefined, end: (): void => undefined })

  const startDrag = useCallback(
    (mode: DragMode, clip: Clip) => (event: ReactPointerEvent) => {
      if (isMenuPress(event)) return
      event.preventDefault()
      event.stopPropagation()
      /*
       * A cancelled press does not move the focus (measured): a text box kept
       * it, so the next Cmd+Z undid the box's typing, not this drag, and Space
       * typed into it. The ruler and the playhead do the same.
       */
      releaseFieldFocus(document.activeElement)
      ;(event.target as HTMLElement).setPointerCapture(event.pointerId)

      /*
       * Modified clicks change the selection and start no drag.
       *
       * Shift or cmd on a clip means "also this one" — beginning a move on the
       * same gesture would slide whatever was just added by however far the
       * hand wobbled before the button came up.
       */
      if (event.shiftKey || event.metaKey || event.ctrlKey) {
        selectMore(clip.id, event.shiftKey ? 'range' : 'toggle')
        return
      }

      /*
       * Dragging one of several moves ALL of them.
       *
       * Clicking a clip that is already part of the selection keeps that
       * selection — otherwise picking four clips and then grabbing one of them
       * to move the group would silently drop the other three, which is the
       * single most surprising thing a multi-select can do.
       */
      const selection = useEditor.getState().selectedClipIds
      const group = selection.includes(clip.id) ? selection : [clip.id]
      if (!selection.includes(clip.id)) select(clip.id)

      // A second press while a drag is still held (a second finger, a pen and a finger) keeps the group the first opened.
      const held = drag.current?.opened ?? false
      drag.current = {
        mode,
        clipId: clip.id,
        startX: event.clientX,
        origin: { ...clip },
        group: mode === 'move' && group.length > 1 ? group : null,
        groupOrigins:
          mode === 'move' && group.length > 1
            ? new Map(
                useEditor
                  .getState()
                  .project.clips.filter((c) => group.includes(c.id))
                  .map((c) => [c.id, c.start])
              )
            : null,
        opened: false
      }
      drag.current.opened = begin() || held
      followPointer(event.pointerId, (e) => heldDrag.current.move(e), () => heldDrag.current.end())
    },
    [select, selectMore, begin]
  )

  const onClipMove = useCallback(
    (event: { clientX: number; clientY: number }) => {
      const state = drag.current
      if (!state) return
      const deltaFrames = (event.clientX - state.startX) / zoom
      const origin = state.origin
      // The clips being dragged are not targets: their own edges pulled a slow drag back to where it already was.
      const dragged = new Set(state.group ?? [state.clipId])

      if (state.mode === 'move' && state.group && state.groupOrigins) {
        /*
         * Several at once: one offset, applied to where each STARTED.
         *
         * Against the origins rather than against current positions, for the
         * same reason a single drag is: accumulating a delta each frame lets
         * rounding and any clamp drift, and a group drifting is a group that
         * no longer holds its shape. No track change while several are
         * selected — moving four clips between lanes has no single obvious
         * answer, and guessing one would rearrange the timeline silently.
         */
        const origins = state.groupOrigins
        const earliest = Math.min(...origins.values())
        const wanted = Math.round(snap(origins.get(state.clipId)! + deltaFrames, dragged)) -
          origins.get(state.clipId)!
        const shift = Math.max(wanted, -earliest)
        moveSelectionTo(origins, shift)
      } else if (state.mode === 'move') {
        /*
         * Sideways in time, upwards in layers — one gesture, both axes.
         *
         * Only onto a lane of the same kind: a video has nothing to be on an
         * audio track, and silently dropping it there would look like the drag
         * failing. A locked lane is refused for the same reason. In either
         * case the clip keeps the track it has and the horizontal move still
         * happens, so the drag never feels stuck.
         */
        const over = laneAt(event.clientY)
        const originKind = lanesRef.current.find((t) => t.id === origin.trackId)?.kind
        const target = over && over.kind === originKind && !over.locked ? over.id : undefined
        moveClip(state.clipId, snap(origin.start + deltaFrames, dragged), target)
      } else if (state.mode === 'trim-start') {
        trimClipStart(state.clipId, snap(origin.start + deltaFrames, dragged))
      } else {
        trimClipEnd(state.clipId, snap(clipEnd(origin) + deltaFrames, dragged))
      }
    },
    [zoom, snap, moveClip, moveSelectionTo, trimClipStart, trimClipEnd, laneAt]
  )

  /** Which lane the marquee began in, for reporting only. */
  const marqueeTrack = useRef<string | null>(null)

  /**
   * Every clip the rubber band touches.
   *
   * Touches, not encloses: a band dragged across the middle of a row of shots
   * is unambiguously meant to take them, and requiring full containment means
   * the band has to be dragged past both ends of every clip — which on a zoomed
   * timeline is off-screen in both directions.
   */
  const clipsInBand = useCallback(
    (band: { x0: number; y0: number; x1: number; y1: number }): string[] => {
      const from = frameFromEvent(Math.min(band.x0, band.x1))
      const to = frameFromEvent(Math.max(band.x0, band.x1))
      const top = Math.min(band.y0, band.y1)
      const bottom = Math.max(band.y0, band.y1)

      const lanesTouched = new Set<string>()
      for (const track of lanesRef.current) {
        // Measured NOW, not when the row was drawn: the lanes scroll, and a
        // box remembered from the last render is where the row used to be.
        const row = laneNodes.current.get(track.id)?.getBoundingClientRect()
        if (row && row.top < bottom && row.bottom > top) lanesTouched.add(track.id)
      }

      return useEditor
        .getState()
        .project.clips.filter(
          (c) => lanesTouched.has(c.trackId) && c.start < to && clipEnd(c) > from
        )
        .map((c) => c.id)
    },
    [frameFromEvent]
  )

  /** Each lane's row, so a band can be tested against where it is on screen now. */
  const laneNodes = useRef(new Map<string, HTMLDivElement>())

  /*
   * One vertical scroll for the whole stack.
   *
   * The lanes are the scroller, in both directions. The track headers sit in
   * their own column so they stay put sideways, and they follow the lanes up
   * and down by being shifted, not by scrolling themselves: when the column
   * was its own scroller the V/A names and the clips beside them moved apart
   * the moment there were more tracks than fit.
   */
  const headerRowsRef = useRef<HTMLDivElement | null>(null)
  const syncHeaders = useCallback(() => {
    const lane = laneRef.current
    const rows = headerRowsRef.current
    if (!lane || !rows) return
    rows.style.transform = `translateY(${-lane.scrollTop}px)`
    // The lanes' sideways scrollbar takes room at the bottom that the header column does not have: end the names where the lanes end.
    if (rows.parentElement) rows.parentElement.style.marginBottom = `${lane.offsetHeight - lane.clientHeight}px`
  }, [])
  // After every render too: a removed track can shorten the stack and move the scroll without a scroll event reaching a fresh node.
  useEffect(syncHeaders)

  /** ⇧Z — the whole project, in the width there is. */
  const fitToWindow = useCallback(() => {
    const lane = laneRef.current
    if (!lane) return
    setZoom(zoomToFit(lastClipEnd(useEditor.getState().project), lane.clientWidth))
    lane.scrollLeft = 0
  }, [setZoom])

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const typing = e.target instanceof HTMLElement &&
        (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))
      if (typing) return
      if (e.key === 'Z' && e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        fitToWindow()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [fitToWindow])

  const endDrag = useCallback(() => {
    if (!drag.current) return
    const opened = drag.current.opened
    drag.current = null
    if (opened) commit()
  }, [commit])
  heldDrag.current = { move: onClipMove, end: endDrag }

  /* --------------------------------------------------------------- ruler */

  const secondsStep = zoom * fps > 90 ? 1 : zoom * fps > 26 ? 5 : zoom * fps > 9 ? 15 : 60
  const ticks: number[] = []
  for (let f = 0; f <= drawn + fps * secondsStep; f += fps * secondsStep) ticks.push(f)

  // Highest video layer at the top, the way every NLE shows it. See laneOrder.
  const lanes = laneOrder(project.tracks)
  // Read by the drag handler, which is created before `lanes` exists and must
  // not be rebuilt on every track change.
  lanesRef.current = lanes

  /*
   * Which kinds are actually on this timeline.
   *
   * The legend shows what is there and nothing else: a row of nine swatches
   * where six can never match anything is a row nobody reads.
   */
  const present = kindsPresent(
    project.clips.map((c) =>
      clipKind(
        c,
        project.assets.find((a) => a.id === c.assetId),
        project.tracks.find((t) => t.id === c.trackId),
        fps
      )
    )
  )

  return (
    /*
     * `select-none` on the whole timeline.
     *
     * Reported: dragging a clip highlighted the text under the pointer — the
     * clip's own name, the track labels, the timecodes — in browser blue, and
     * it stayed highlighted after the drop. Every drag gesture here is a drag
     * of an OBJECT, and none of this text is meant to be selectable, so the
     * browser's default is simply wrong for this surface. It gets worse with a
     * marquee, which drags across the labels by definition.
     *
     * Here rather than on each draggable thing: a drag that starts on a clip
     * can end anywhere in the lane, and the selection follows the pointer
     * rather than staying with the element it began on.
     */
    <div className="flex h-full select-none flex-col border-t border-ink-800 bg-ink-900">
      {clipMenu && <ClipMenu target={clipMenu} onClose={() => setClipMenu(null)} />}

      {/*
        The strip above the tracks: what is on this timeline, and which stretch
        of it is being worked on. Both are about FINDING things — the colours so
        a sound effect is not one more grey box in a row of thirty, the in and
        out so playback stops running the whole reel to check two seconds.
      */}
      <div className="flex h-7 items-center gap-1 border-b border-ink-800 px-2 text-[10px]">
        {present.map((style) => {
          const off = hiddenKinds.includes(style.kind)
          return (
            <button
              key={style.kind}
              onClick={() => toggleKind(style.kind)}
              title={off ? `Show ${style.label}` : `Dim ${style.label} — they stay in the export`}
              className={`flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors hover:bg-ink-800 ${
                off ? 'text-ink-600' : 'text-ink-300'
              }`}
            >
              <span className={`size-2 rounded-[2px] ${style.dot} ${off ? 'opacity-25' : ''}`} />
              {style.label}
            </button>
          )
        })}

        {/* In a narrow window the split's line is what gives way (min-w-0), never the marks. */}
        <div className="ml-auto flex min-w-0 items-center gap-1">
          <SplitProgressLine />
          <button
            onClick={() => setRangeIn(useEditor.getState().playhead)}
            title="Mark in at the playhead (I)"
            className="shrink-0 rounded px-1.5 py-0.5 text-ink-400 transition-colors hover:bg-ink-800 hover:text-accent-400"
          >
            Mark in
          </button>
          <button
            onClick={() => setRangeOut(useEditor.getState().playhead)}
            title="Mark out at the playhead (O)"
            className="shrink-0 rounded px-1.5 py-0.5 text-ink-400 transition-colors hover:bg-ink-800 hover:text-accent-400"
          >
            Mark out
          </button>
          {(rangeIn !== null || rangeOut !== null) && (
            <button
              onClick={clearRange}
              title="Clear the range"
              className="shrink-0 rounded px-1.5 py-0.5 text-accent-400 transition-colors hover:bg-ink-800"
            >
              {formatTimecode(Math.max(0, (rangeOut ?? duration) - (rangeIn ?? 0)), fps)} ✕
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-1 overflow-hidden">
        {/*
          Track headers stay put while the lanes scroll sideways, and move with
          them up and down (syncHeaders): the column never scrolls on its own.
          A wheel over it scrolls the lanes.
        */}
        <div
          data-timeline-headers
          className="flex shrink-0 flex-col overflow-hidden border-r border-ink-800 bg-ink-850"
          style={{ width: HEADER_WIDTH }}
          onWheel={(e) => {
            const lane = laneRef.current
            if (lane) lane.scrollTop += e.deltaY
          }}
        >
          <div className="relative z-10 flex h-7 shrink-0 items-center justify-between border-b border-ink-800 bg-ink-850 px-2">
            <span className="text-[9.5px] uppercase tracking-wide text-ink-600">Tracks</span>
            <div className="flex gap-0.5">
              <button
                onClick={() => addTrack('video')}
                disabled={project.tracks.length >= MAX_TRACKS}
                title="Add a video track"
                className="flex items-center rounded px-1 text-[9.5px] text-ink-400 hover:bg-ink-800 hover:text-ink-200 disabled:opacity-30"
              >
                <Plus size={9} />V
              </button>
              <button
                onClick={() => addTrack('audio')}
                disabled={project.tracks.length >= MAX_TRACKS}
                title="Add an audio track"
                className="flex items-center rounded px-1 text-[9.5px] text-ink-400 hover:bg-ink-800 hover:text-ink-200 disabled:opacity-30"
              >
                <Plus size={9} />A
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
          <div ref={headerRowsRef}>
          {lanes.map((track) => {
            const isOnlyVideo =
              track.kind === 'video' && project.tracks.filter((t) => t.kind === 'video').length === 1
            return (
              <div
                key={track.id}
                className="group flex items-center gap-1 border-b border-ink-800 px-2 text-[11px] text-ink-400"
                style={{ height: TRACK_HEIGHT }}
              >
                <span
                  title={track.name}
                  className={`w-9 shrink-0 truncate font-medium ${
                    track.hidden || track.muted ? 'text-ink-600' : 'text-ink-200'
                  }`}
                >
                  {track.name}
                </span>

                {/*
                  Picture and sound are separate toggles now, on every track
                  that has both. A video track had only the eye, so its own
                  sound could never be muted from here — and the export ignored
                  the flag anyway. The tooltips say exactly what each drops,
                  because "excluded from export" on both was no longer true of
                  either.
                */}
                {track.kind === 'video' && (
                  <button
                    onClick={() => toggleTrackHidden(track.id)}
                    title={
                      track.hidden
                        ? 'Hidden — picture AND sound left out of the preview and export'
                        : 'Visible — click to hide this track, picture and sound'
                    }
                    className={`rounded p-0.5 hover:bg-ink-800 ${
                      track.hidden ? 'text-amber-800' : 'text-ink-600 hover:text-ink-200'
                    }`}
                  >
                    {track.hidden ? <EyeOff size={11} /> : <Eye size={11} />}
                  </button>
                )}
                <button
                  onClick={() => toggleTrackMuted(track.id)}
                  title={
                    track.muted
                      ? track.kind === 'video'
                        ? 'Muted — the picture plays, its own sound does not'
                        : 'Muted — left out of the preview and export'
                      : 'Audible — click to mute'
                  }
                  className={`rounded p-0.5 hover:bg-ink-800 ${
                    track.muted ? 'text-amber-800' : 'text-ink-600 hover:text-ink-200'
                  }`}
                >
                  {track.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                </button>
                <button
                  onClick={() => toggleTrackSolo(track.id)}
                  title={
                    track.solo
                      ? 'Soloed — only soloed tracks are heard'
                      : 'Solo — hear only this track (and any others soloed)'
                  }
                  className={`rounded px-0.5 text-[9px] font-bold leading-none hover:bg-ink-800 ${
                    track.solo ? 'text-emerald-800' : 'text-ink-600 hover:text-ink-200'
                  }`}
                >
                  S
                </button>
                {/*
                  Record a voice-over onto this track. One button through the
                  whole cycle — arm and count in, stop, saving — so what it will
                  do next is always what it shows, and pressing it during the
                  count-in cancels with nothing recorded.
                */}
                {track.kind === 'audio' && (
                  <button
                    onClick={() => {
                      if (recording?.trackId === track.id) void stopVoiceOver()
                      else if (!recording) void startVoiceOver(track.id)
                    }}
                    disabled={
                      track.locked ||
                      (recording !== null && recording.trackId !== track.id) ||
                      recording?.phase === 'saving'
                    }
                    title={
                      recording?.trackId === track.id
                        ? recording.phase === 'counting'
                          ? `Starting in ${recording.count} — click to cancel`
                          : recording.phase === 'recording'
                            ? 'Recording — click to stop and keep the take'
                            : 'Saving the take…'
                        : 'Record a voice-over here, over the edit as it plays (headphones stop the mic hearing it)'
                    }
                    className={`flex size-3.5 shrink-0 items-center justify-center rounded-full text-[8px] font-bold leading-none transition-colors disabled:opacity-30 ${
                      recording?.trackId === track.id
                        ? recording.phase === 'recording'
                          ? 'animate-pulse bg-red-500 text-white'
                          : 'bg-red-500/30 text-red-800'
                        : 'text-red-800/70 hover:text-red-800'
                    }`}
                  >
                    {recording?.trackId === track.id && recording.phase === 'counting' ? (
                      recording.count
                    ) : (
                      <span className="block size-2 rounded-full bg-current" />
                    )}
                  </button>
                )}
                {track.kind === 'audio' && (
                  <button
                    onClick={() => toggleTrackDialogue(track.id)}
                    title={
                      track.dialogue
                        ? 'Speech — music marked to duck steps back under this track'
                        : 'Mark as speech, so music ducks under it (a voice-over, an interview)'
                    }
                    className={`rounded px-0.5 text-[9px] font-bold leading-none hover:bg-ink-800 ${
                      track.dialogue ? 'text-teal-800' : 'text-ink-600 hover:text-ink-200'
                    }`}
                  >
                    VO
                  </button>
                )}

                {/*
                  This track's own level, measured after its gain — so a
                  muted or un-soloed track reads silent, as it sounds.
                */}
                <Meter source={track.id} width={18} height={4} title={`${track.name} peak`} />

                {/* The track above composites over the one below, as in Resolve. */}
                <span className="ml-auto shrink-0 text-[9px] text-ink-600">
                  {track.kind === 'video' && track.id === lanes[0]?.id ? 'top' : ''}
                </span>

                <button
                  onClick={() => removeTrack(track.id)}
                  disabled={isOnlyVideo}
                  title={isOnlyVideo ? 'The last video track cannot be removed' : 'Remove track and its clips'}
                  data-track-remove
                  /*
                    Always drawn, quietly: shown only under the pointer it was
                    invisible on a touch screen, which has no hover.
                  */
                  className="shrink-0 rounded p-0.5 text-ink-600 opacity-60 transition group-hover:opacity-100 hover:bg-ink-800 hover:text-red-800 disabled:opacity-0"
                >
                  <Trash2 size={10} />
                </button>
              </div>
            )
          })}
          </div>
          </div>
        </div>

        <div ref={laneRef} data-timeline-lanes onScroll={syncHeaders} className="timeline-scroll relative flex-1 overflow-auto">
          {/*
            The rubber band, in viewport coordinates and outside the scrolling
            content: it follows the POINTER, which does not scroll with the
            lane underneath it.
          */}
          {marquee && (
            <div
              className="pointer-events-none fixed z-40 rounded-sm border border-accent-400 bg-accent-500/15"
              style={{
                left: Math.min(marquee.x0, marquee.x1),
                top: Math.min(marquee.y0, marquee.y1),
                width: Math.abs(marquee.x1 - marquee.x0),
                height: Math.abs(marquee.y1 - marquee.y0)
              }}
            />
          )}
          <div style={{ width: laneWidth }} className="relative">
            {/*
              An empty timeline says what to do, over the lanes rather than
              instead of them: the tracks are the drop target, so hiding them
              would remove the thing the message is pointing at.

              Inside the lane area, which is what is `relative` here. It first
              shipped one level up, in the track-header column, where the
              nearest positioned ancestor was the whole window — so the words
              "drag media onto a track" were painted over the preview. Absolute
              and anchored left: in flow it would push the lanes down while
              empty and jump them back up when the first clip lands, and
              centred on a lane wider than the view it can end up off-screen.
            */}
            {project.clips.length === 0 && (
              <div className="pointer-events-none absolute left-4 top-9 z-10 flex flex-col gap-0.5">
                <div className="text-[12px] text-ink-400">Drag media onto a track</div>
                <div className="text-[11px] text-ink-600">
                  or drop files here — they land where you drop them
                </div>
              </div>
            )}
            <div
              className="sticky top-0 z-20 h-7 cursor-ew-resize select-none border-b border-ink-800 bg-ink-850"
              onPointerDown={onRulerPointer}
              onPointerMove={onRulerMove}
            >
              {ticks.map((frame) => (
                <div
                  key={frame}
                  className="pointer-events-none absolute top-0 h-full border-l border-ink-700 pl-1 text-[10px] leading-7 text-ink-600"
                  style={{ left: frame * zoom }}
                >
                  {formatTimecode(frame, fps)}
                </div>
              ))}

              {/*
                The stretch being worked on, drawn ON the ruler where the in and
                out points are set. Everything outside it is dimmed rather than
                hidden: the rest of the timeline is still there and still
                editable, it is simply not what playback is about right now.
              */}
              {(rangeIn !== null || rangeOut !== null) && (
                <div
                  className="pointer-events-none absolute bottom-0 h-1.5 rounded-sm bg-accent-500/70"
                  style={{
                    left: (rangeIn ?? 0) * zoom,
                    width: Math.max(2, ((rangeOut ?? duration) - (rangeIn ?? 0)) * zoom)
                  }}
                />
              )}
              {rangeIn !== null && (
                <div
                  className="pointer-events-none absolute bottom-0 h-3 w-[3px] bg-accent-400"
                  style={{ left: rangeIn * zoom }}
                />
              )}
              {rangeOut !== null && (
                <div
                  className="pointer-events-none absolute bottom-0 h-3 w-[3px] bg-accent-400"
                  style={{ left: rangeOut * zoom - 3 }}
                />
              )}
            </div>

            {lanes.map((track) => (
              <div
                key={track.id}
                ref={(node) => {
                  // Measured, not computed from an index: lanes are a fixed
                  // height today and a band that assumed so would silently
                  // select the wrong row the day one of them is not.
                  if (node) laneNodes.current.set(track.id, node)
                  else laneNodes.current.delete(track.id)
                }}
                className={`relative border-b border-ink-800 ${
                  track.hidden || track.muted ? 'opacity-40' : ''
                } ${dropTarget?.trackId === track.id ? 'bg-accent-500/10' : ''}`}
                style={{ height: TRACK_HEIGHT }}
                onPointerDown={(e) => {
                  /*
                   * Empty lane: either pick the gap under the pointer, or drag
                   * out a marquee. Both start the same way, so the decision is
                   * made on the way UP — a click that never moved is a click.
                   */
                  if (isMenuPress(e)) return
                  const box = laneRef.current?.getBoundingClientRect()
                  if (!box) return
                  ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
                  setMarquee({
                    x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY
                  })
                  marqueeTrack.current = track.id
                }}
                onPointerMove={(e) => {
                  if (!marquee) return
                  setMarquee((m) => (m ? { ...m, x1: e.clientX, y1: e.clientY } : m))
                }}
                onPointerUp={(e) => {
                  const band = marquee
                  setMarquee(null)
                  if (!band) return
                  const moved =
                    Math.abs(band.x1 - band.x0) > 3 || Math.abs(band.y1 - band.y0) > 3
                  if (!moved) {
                    // A plain click on emptiness: take the gap if there is one,
                    // and otherwise drop the selection.
                    const frame = frameFromEvent(e.clientX)
                    const gap = gapAt(useEditor.getState().project, track.id, frame)
                    if (gap) selectGapAt(track.id, frame)
                    else select(null)
                    return
                  }
                  selectMany(clipsInBand(band))
                }}
                onPointerCancel={() => setMarquee(null)}
                onDragOver={(e) => {
                  if (!isAssetDrag(e) && !e.dataTransfer.types.includes('Files')) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'copy'
                  const frame = frameFromEvent(e.clientX)
                  // dataTransfer contents are unreadable during dragover, so the
                  // snap preview is computed for any drag and simply ignored for
                  // kinds that do not snap.
                  const snap = nearestTransitionTarget(
                    project,
                    track.id,
                    frame,
                    Math.round(project.settings.fps / 2)
                  )
                  setDropTarget({
                    trackId: track.id,
                    frame,
                    cutFrame: snap.clip ? snap.clip.start : null
                  })
                }}
                onDragLeave={() =>
                  setDropTarget((current) => (current?.trackId === track.id ? null : current))
                }
                onDrop={(e) => {
                  e.preventDefault()
                  setDropTarget(null)
                  /*
                   * Files from the desktop land on the lane they were dropped
                   * on, at the frame they were dropped at. Only the Media grid
                   * took an external drop before, so the obvious gesture —
                   * drag a clip straight onto the track you want it on — did
                   * nothing.
                   */
                  const files = Array.from(e.dataTransfer.files)
                  if (files.length > 0) {
                    const paths = files
                      .map((file) => window.forge.getPathForFile(file))
                      .filter((path) => path.length > 0)
                    if (paths.length > 0) {
                      void dropExternal(paths, track.id, frameFromEvent(e.clientX))
                    }
                    return
                  }
                  const payload = readDragPayload(e)
                  if (!payload) return
                  void handleDrop(payload, track.id, track.kind, frameFromEvent(e.clientX))
                }}
              >
                {/*
                  A selected gap, shown as a thing rather than as absence.
                  Clicking a hole has to give some feedback or it reads as the
                  click having missed; Delete then closes it.
                */}
                {selectedGap?.trackId === track.id && (
                  <div
                    className="pointer-events-none absolute top-1.5 bottom-1.5 rounded border border-dashed border-accent-400 bg-accent-500/15"
                    style={{
                      left: selectedGap.start * zoom,
                      width: Math.max(2, selectedGap.duration * zoom)
                    }}
                  />
                )}

                {project.clips
                  .filter((c) => c.trackId === track.id && c.transitionIn)
                  .map((clip) => {
                    const transition = clip.transitionIn!
                    const width = Math.max(18, transition.durationFrames * zoom)
                    const selected = clip.id === selectedClipId
                    const label =
                      allTransitions.find((t) => t.id === transition.id)?.label ?? transition.id
                    return (
                      <button
                        key={`tr-${clip.id}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          select(clip.id)
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation()
                          clearTransition(clip.id)
                        }}
                        title={`${label} · ${transition.durationFrames} frames — click to edit, double-click to remove`}
                        // Centred on the cut: a transition consumes time from
                        // both clips, so showing it inside only one misrepresents it.
                        className={`absolute top-1 z-10 flex items-center justify-center overflow-hidden rounded border text-[9px] font-semibold transition-colors ${
                          selected
                            ? 'border-accent-300 bg-accent-300 text-ink-950'
                            : 'border-accent-400 bg-accent-500 text-ink-950 hover:bg-accent-400'
                        }`}
                        style={{
                          left: clip.start * zoom,
                          width,
                          height: TRACK_HEIGHT - 8
                        }}
                      >
                        <span
                          className="pointer-events-none absolute inset-0 opacity-30"
                          style={{
                            backgroundImage:
                              'repeating-linear-gradient(45deg, rgba(0,0,0,0.7) 0 2px, transparent 2px 5px)'
                          }}
                        />
                        <span className="relative">{width > 46 ? label : '⋈'}</span>
                      </button>
                    )
                  })}

                {project.clips
                  .filter((c) => c.trackId === track.id)
                  .map((clip) => {
                    const asset = project.assets.find((a) => a.id === clip.assetId)
                    const selected = selectedClipIds.includes(clip.id)
                    /*
                      Coloured by what it IS. Every clip used to be the same
                      grey box, so a reel of thirty was a grey wall and finding
                      the music meant clicking through them.
                    */
                    const kind = styleFor(clipKind(clip, asset, track, fps))
                    const width = Math.max(6, clip.duration * zoom)
                    // Never more than half the clip between the two, so a short clip still moves (snap.ts).
                    const handle = trimHandlePx(width)
                    const quiet = asset?.hasAudio === true && ownSoundOff(clip)
                    return (
                      <div
                        key={clip.id}
                        className={`group/clip absolute top-1.5 bottom-1.5 overflow-hidden rounded-md border text-[11px] transition-colors ${
                          selected ? kind.selected : kind.idle
                        } ${hiddenKinds.includes(kind.kind) ? 'opacity-15' : ''} ${
                          asset?.offline ? 'border-red-500/70' : ''
                        }`}
                        style={{ left: clip.start * zoom, width }}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          // Right-clicking OUTSIDE the selection makes this the
                          // selection first, so the menu always acts on what
                          // was clicked. Inside it, the group is kept.
                          if (!useEditor.getState().selectedClipIds.includes(clip.id)) {
                            select(clip.id)
                          }
                          // The frame under the pointer, kept inside the clip: what "Split here" cuts at.
                          const frame = splitFrameAt(clip, e.clientX - e.currentTarget.getBoundingClientRect().left, zoom)
                          setClipMenu({ clipId: clip.id, x: e.clientX, y: e.clientY, frame })
                        }}
                        onPointerDown={startDrag('move', clip)}
                      >
                        {/*
                          The sound itself, underneath everything.

                          First in the clip so it paints behind the name and
                          behind the volume line — it is what they are both
                          about, not something to read over.
                        */}
                        {/*
                          Missing media, striped. The clip is still here and
                          still editable — what is gone is the file — so it is
                          marked rather than hidden or removed.
                        */}
                        {asset?.offline && (
                          <span
                            className="pointer-events-none absolute inset-0 opacity-40"
                            style={{
                              backgroundImage:
                                'repeating-linear-gradient(45deg, rgb(239 68 68 / 0.55) 0 4px, transparent 4px 9px)'
                            }}
                          />
                        )}

                        {asset?.hasAudio && (
                          <ClipWaveform
                            clip={clip}
                            asset={asset}
                            zoom={zoom}
                            height={TRACK_HEIGHT - 12}
                            fps={fps}
                            selected={selected}
                            quiet={quiet}
                          />
                        )}

                        <div className="pointer-events-none relative">
                          <div className="truncate px-2 pt-1 text-ink-200">
                            {/* Takes the pointer for its title; a press on it is still the clip's. */}
                            {quiet && (
                              <span title={OWN_SOUND_OFF} className="pointer-events-auto mr-1">
                                <VolumeX size={11} aria-label={OWN_SOUND_OFF} className="inline align-[-1px] text-amber-800" />
                              </span>
                            )}
                            {asset?.name ?? 'missing'}
                          </div>
                          <div className="px-2 text-[10px] text-ink-400">
                            {formatTimecode(clip.duration, fps)}
                          </div>
                        </div>

                        {/*
                          The volume line, on the clip that makes the sound.

                          Only where there IS sound: a line over a photograph
                          is a control that cannot do anything, and so is one
                          over a clip whose own sound is off. Its container
                          takes no pointer events — only the line and its
                          points do — so the body still drags and the edges
                          still trim.
                        */}
                        {asset?.hasAudio && !quiet && (
                          <VolumeEnvelope
                            clip={clip}
                            zoom={zoom}
                            height={TRACK_HEIGHT - 12}
                          />
                        )}

                        {/*
                          Trim handles. Wide enough to hit, narrow enough not to
                          eat the body — and above the volume line, so an edge
                          the line happens to pass through still trims. On a
                          short clip they narrow (a quarter of it each at most),
                          and on one too short for that there are none: it
                          moves, and zooming in brings them back.
                        */}
                        {handle > 0 && (
                          <>
                            <div
                              className="absolute left-0 top-0 z-20 h-full cursor-w-resize bg-transparent hover:bg-accent-500/60"
                              style={{ width: handle }}
                              onPointerDown={startDrag('trim-start', clip)}
                            />
                            <div
                              className="absolute right-0 top-0 z-20 h-full cursor-e-resize bg-transparent hover:bg-accent-500/60"
                              style={{ width: handle }}
                              onPointerDown={startDrag('trim-end', clip)}
                            />
                          </>
                        )}

                        {/*
                          Fade grips, above even the trim handles.

                          They overlap the top of both trim strips by a few
                          pixels, which is the same compromise Resolve makes —
                          the corner is where everyone reaches for a fade, and
                          the rest of the strip's height still trims. They only
                          become a target when the clip is hovered or selected,
                          so a timeline of clips nobody is fading loses nothing.
                        */}
                        {asset?.hasAudio && (
                          <FadeHandles
                            clip={clip}
                            zoom={zoom}
                            height={TRACK_HEIGHT - 12}
                            selected={selected}
                          />
                        )}
                      </div>
                    )
                  })}
              </div>
            ))}

            {dropTarget && (
              <div
                className={`pointer-events-none absolute top-7 z-20 ${
                  dropTarget.cutFrame === null ? 'w-0.5 bg-accent-400' : 'w-1 bg-accent-400'
                }`}
                style={{
                  left: (dropTarget.cutFrame ?? dropTarget.frame) * zoom,
                  height: project.tracks.length * TRACK_HEIGHT
                }}
              />
            )}

            <Playhead
              laneRef={laneRef}
              zoom={zoom}
              fps={fps}
              height={RULER_HEIGHT + project.tracks.length * TRACK_HEIGHT}
              frameFromEvent={frameFromEvent}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Split vocals and music under way, left of the marks: near where it was
 * pressed and always in view. On its own because its number moves several
 * times a second, and while `Timeline` read it every clip would be redrawn
 * each time (as with the playhead below).
 */
function SplitProgressLine(): ReactNode {
  const splitting = useEditor((s) => s.splitting)
  const stopSplit = useEditor((s) => s.stopSplit)
  useSplitModelAsked()
  if (!splitting) return null
  const line = splitProgressLine(splitting)
  return (
    <span data-split-progress="" className="mr-1 flex min-w-0 items-center gap-1 text-ink-300">
      <Loader2 size={10} className="shrink-0 animate-spin" />
      <span title={line} className="truncate tabular-nums">
        {line}
      </span>
      <button
        onClick={(e) => {
          // It goes with its own press, and what stands there then must not take the rest of a double-click.
          if (e.detail === 1) onePress()
          stopSplit()
        }}
        title={STOP_SPLIT}
        aria-label={STOP_SPLIT}
        className="shrink-0 rounded p-0.5 text-ink-400 transition-colors hover:bg-ink-800 hover:text-red-800"
      >
        <X size={10} />
      </button>
    </span>
  )
}

/**
 * The playhead: its line, its head and the scroll that keeps it on screen.
 *
 * On its own because it is all of the timeline that moves with the playhead.
 * While `Timeline` itself read it, every lane and every clip was redrawn on
 * every frame played: 300 clips ran at about 20 frames a second where 9 ran
 * at 60 (measured in the test page, fine-tuning Round 9).
 */
function Playhead({
  laneRef,
  zoom,
  fps,
  height,
  frameFromEvent
}: {
  laneRef: RefObject<HTMLDivElement | null>
  zoom: number
  fps: number
  height: number
  frameFromEvent: (clientX: number) => number
}): ReactNode {
  const playhead = useEditor((s) => s.playhead)
  const playing = useEditor((s) => s.playing)
  const setPlayhead = useEditor((s) => s.setPlayhead)
  /** True while the playhead's own head is being dragged. */
  const scrubbingHead = useRef(false)

  /*
   * Keep the playhead on screen.
   *
   * Runs on every playhead change, playing or not, and does nothing at all
   * while the playhead is already in view — which is most of the time. That
   * matters: assigning `scrollLeft` unconditionally would fight anyone dragging
   * the scrollbar, so `followScroll` returns null rather than "where you
   * already are".
   *
   * `revealClip` needs nothing extra from here: it moves the playhead onto the
   * clip, and this reacts to that.
   */
  useEffect(() => {
    const lane = laneRef.current
    if (!lane) return
    const next = followScroll({
      playheadPx: playhead * zoom,
      scrollLeft: lane.scrollLeft,
      viewWidth: lane.clientWidth,
      contentWidth: lane.scrollWidth,
      playing
    })
    if (next !== null) lane.scrollLeft = next
  }, [playhead, playing, zoom])

  /*
   * The playhead, with a head you can actually grab.
   *
   * It was a one-pixel line and a six-pixel arrow: nothing to aim at,
   * so the only way to move it was to hit the ruler exactly. Premiere
   * and CapCut both give it a head wide enough to be a target and tall
   * enough to read against the ruler, and drag it from anywhere down
   * the line. The line stays one pixel — a thick one hides the frame
   * it is pointing at, which is the one thing it must not do.
   */
  return (
    <div
      className="absolute top-0 z-30 w-px bg-accent-500"
      style={{ left: playhead * zoom, height }}
    >
      <div
        onPointerDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          releaseFieldFocus(document.activeElement)
          ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
          scrubbingHead.current = true
        }}
        onPointerMove={(e) => {
          if (scrubbingHead.current) setPlayhead(frameFromEvent(e.clientX))
        }}
        onPointerUp={() => {
          scrubbingHead.current = false
        }}
        onPointerCancel={() => {
          scrubbingHead.current = false
        }}
        title={`${formatTimecode(playhead, fps)} — drag to scrub`}
        /*
          A house shape: flat top to read the timecode against, point at
          the bottom landing exactly on the line. Pulled left by half its
          width so the POINT is on the frame, not its left edge — an
          off-by-half-a-head is a playhead that lies about where it is.
        */
        /*
          Sticky, so the head stays on the ruler when the lanes are
          scrolled down: the line runs the whole stack, and a head left
          at its top would scroll out of reach with the first track.
        */
        className="sticky top-0 h-[15px] w-[13px] cursor-ew-resize bg-accent-500"
        style={{
          marginLeft: -6,
          clipPath: 'polygon(0 0, 100% 0, 100% 62%, 50% 100%, 0 62%)'
        }}
      />
    </div>
  )
}

export { HEADER_WIDTH }
