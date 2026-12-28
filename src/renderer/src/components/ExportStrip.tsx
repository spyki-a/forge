import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { caughtError, plainError } from '@shared/errorText'
import { AlertTriangle, CheckCircle2, Download, FolderOpen, Loader2, X } from 'lucide-react'
import { projectDuration } from '@shared/timeline'
import { ASPECTS, useEditor, type AspectKey } from '../store'
import { captionBakeOrFallback, captionRoute } from '@shared/graphics/fromTimeline'
import { bakeCaptions } from '../captionBake'
import { catalogFamilies, useCatalog } from '../catalog'
import {
  encodeSpecOf,
  isBuiltIn,
  newPresetId,
  saneChoice,
  type ExportPreset
} from '@shared/render/presets'
import { containerFor, encoderInfo, usableEncoder } from '@shared/render/encode'
import {
  barsNotice,
  exportCanvas,
  exportFileName,
  exportRange,
  formatRemaining,
  timeRemainingMs
} from '@shared/render/exportShape'
import { exportHeadline, preparingDetail } from '@shared/render/exportHeadline'
import { ExportSettings } from './ExportSettings'
import { bakeForExport } from '@shared/render/exportBake'
import { ExportStopped, newExportId, type PrepControl } from '@shared/render/exportId'
import { liveBakers } from '../exportBakers'
import { takeGraphicBakeNotes } from '../graphicCanvas'
import { baseNameOf, offlineAssets } from '@shared/project/relink'
import { MAKE_THEM_AGAIN, stillPrinting } from '@shared/cutoutCalls'
import { isNotMade } from '@shared/edit/print'
import { BigButton } from './ui/Tile'
import { REFRAME_PRESET, reframeJobLabel } from '@shared/reframe/job'
import { HELPER_PRESET, helperJobKind, helperJobLabel } from '@shared/sidecar/install'
import type { Job } from '@shared/types'
import { Strip } from './ui/Strip'

/**
 * EXPORT: how the file is made, the button that makes it, and the exports
 * running and done (docs/WINDOW.md §3.17).
 *
 * A collapsible strip under OUTPUT. The Export button sits in the header, so
 * it is there with the strip closed, beside the running job's progress or,
 * once nothing runs, how the last export ended (done, or failed); the
 * body is the Inspector's export block moved here unchanged — ExportSettings
 * with "Only between the marks", the saved settings, and the Exports list,
 * which shows downloads too (Decision 7: the URL panel points here).
 *
 * The export flow and the File › Export listener moved with it, verbatim.
 * App.tsx renders this ALWAYS, and closing the strip hides its body by class
 * (ui/Strip.tsx), so the menu's export runs whether or not anyone has opened
 * the strip — tests/windowStrips.test.ts holds both.
 */
/**
 * A job's name in the list and the header: its file, or — for the reframe's
 * analysis (docs/CLIPS.md §4.8) — "Finding the subject · <file>", since the
 * file alone would read as an export of it; and for the AI helper's job
 * (§3a.4 "The EXPORT row") "Installing the AI helper", "Repairing …" or
 * "Updating …", with its stage in the speed column.
 */
export function jobName(job: Pick<Job, 'presetId' | 'inputName'> & { params?: Job['params'] }): string {
  if (job.presetId === REFRAME_PRESET) return reframeJobLabel(job)
  if (job.presetId === HELPER_PRESET) return helperJobLabel(helperJobKind(job.params))
  return job.inputName
}

/** Neither a reframe analysis nor the AI helper's job writes a file to show, and each waits on a queue of one. */
const ownQueue = (job: Pick<Job, 'presetId'>): boolean => job.presetId === REFRAME_PRESET || job.presetId === HELPER_PRESET

/**
 * A running job's X, and a waiting one's for those two and for an export
 * (presetId 'render', main/ipc.ts), which waits behind the one rendering:
 * cancelled before it starts, it never runs, and main removes its prepared
 * cards and captions (Round 2, item 8). A waiting download keeps none.
 */
export const cancellable = (job: Pick<Job, 'presetId' | 'status'>): boolean =>
  job.status === 'running' || (job.status === 'queued' && (ownQueue(job) || job.presetId === 'render'))

/**
 * What of the film is not here: files that are gone, by their names, or, when
 * nothing else is, printed pictures that are being made again. Those were
 * called missing under the line that said they are being printed.
 */
function notHere({ project, filmsAgain, printing }: ReturnType<typeof useEditor.getState>): { why: 'gone' | 'printing'; says: string } | null {
  const missing = offlineAssets(project)
  if (missing.length === 0) return null
  const coming = missing.filter((a) => filmsAgain?.queue.includes(a.id) || project.clips.some((c) => c.assetId === a.id && printing[c.id]))
  const gone = missing.filter((a) => !coming.includes(a))
  if (gone.length === 0) return { why: 'printing', says: stillPrinting(filmsAgain ? { at: filmsAgain.at, of: filmsAgain.queue.length } : { left: coming.length }) }
  return {
    why: 'gone',
    says:
      `Cannot export — ${gone.length} file${gone.length === 1 ? ' is' : 's are'} missing: ` +
      `${gone.slice(0, 3).map((a) => a.name).join(', ')}` +
      `${gone.length > 3 ? '…' : ''}. ${gone.every((a) => isNotMade(project, a)) ? `Press ${MAKE_THEM_AGAIN}` : 'Use Relink'} in Upload.`
  }
}

export function ExportStrip(): ReactNode {
  const project = useEditor((s) => s.project)
  const aspect = useEditor((s) => s.aspect)
  const jobs = useEditor((s) => s.jobs)
  const notify = useEditor((s) => s.notify)
  const preparing = useEditor((s) => s.exportPreparing)
  const stopExportPreparing = useEditor((s) => s.stopExportPreparing)
  const open = useEditor((s) => s.exportOpen)
  const setExportOpen = useEditor((s) => s.setExportOpen)

  const [exporting, setExporting] = useState(false)
  /** Export only between the in and out marks, when there are any. */
  const [useRange, setUseRange] = useState(true)
  const exportChoice = useEditor((s) => s.exportChoice)
  const exportPresets = useEditor((s) => s.exportPresets)
  const savePreset = useEditor((s) => s.savePreset)
  const removePreset = useEditor((s) => s.removePreset)
  /** '+ Save current''s name, while its field is shown (null: not naming). */
  const [naming, setNaming] = useState<string | null>(null)
  const rangeIn = useEditor((s) => s.rangeIn)
  const rangeOut = useEditor((s) => s.rangeOut)
  /*
   * With the strip closed, the box "Only between the marks" is out of sight,
   * so the header says it when the marks really cut the export (Round 2,
   * item 11): not when they cover the whole edit, nor with the box unticked.
   * Two short words, 'marks only': the header has about 70 px beside the
   * Export button in the column's own width, and the box's whole sentence
   * was cut off there (measured in the harness at 1100x680). Not while the
   * header's bar is shown (an export under way or being prepared): the bar
   * takes that room, and the words would be squeezed to a letter.
   */
  const markedNow = useRange ? exportRange(rangeIn, rangeOut, projectDuration(project)) : null
  /**
   * One preparation at a time. The header's button and the saved settings are
   * disabled while one runs, but File > Export reaches onExport through the
   * listener below, and a second flow drawing while the first one draws is
   * what Round 2's item 2 found.
   */
  const preparingRef = useRef(false)

  /**
   * Export, optionally through a saved preset.
   *
   * A preset carries the canvas, the quality, the loudness target and the
   * caption decision, so exporting the same edit as a reel and as a YouTube
   * cut is two clicks rather than six settings changed from memory twice. Its
   * suffix ends the name the save dialog suggests, so the three do not all
   * suggest one name; the name chosen there is the file written, unchanged.
   */
  const onExport = useCallback(async (preset?: ExportPreset) => {
    // Read at the moment of the click, not from the closure: the export is of
    // the edit as it is NOW, and the in/out marks are not project state.
    const state = useEditor.getState()
    if (preparingRef.current) return
    const current = state.project
    if (current.clips.length === 0) {
      notify('Add something to the timeline first', 'info')
      return
    }
    /*
     * Refuse before queueing, and NAME what is missing.
     *
     * An export with offline media does not fail cleanly — ffmpeg dies partway
     * with "No such file or directory" against a path, which reads as the
     * export being broken rather than as a file having moved. Only assets a
     * clip actually uses count: a stale pool entry nothing references does not
     * affect the render. What it says is read anew while it stands, and it goes
     * with its cause and with the project.
     */
    const away = notHere(state)
    if (away) {
      notify(away.says, away.why === 'gone' ? 'error' : 'info', (s) => {
        const still = s.projectGeneration === state.projectGeneration ? notHere(s) : null
        return still?.why === away.why ? still.says : null
      })
      return
    }
    // Only the marks, when that was asked for. Marks that enclose nothing are
    // refused rather than quietly exporting all ten minutes instead.
    const marked = useRange ? exportRange(state.rangeIn, state.rangeOut, projectDuration(current)) : null
    if (marked === 'empty') {
      notify('The in and out points mark nothing — move them apart, or untick “Only between the marks”', 'info')
      return
    }
    preparingRef.current = true
    setExporting(true)
    // This export's id: its cards and caption pictures are named by it, and main removes them when it ends (shared/render/exportId.ts).
    const exportId = newExportId()
    /*
     * The Preparing row's X (store `stopExportPreparing`) takes the row away;
     * the two drawing loops ask this between one card or picture and the
     * next, so the one being drawn is finished first: a stop is not instant.
     */
    const stopped = (): boolean => useEditor.getState().exportPreparing?.id !== exportId
    const control = (stage: 'cards' | 'captions'): PrepControl => ({
      stopped,
      progress: (done, total) => useEditor.getState().advanceExportPreparing(exportId, stage, done, total)
    })
    try {
      /*
       * The delivery: the preset's when exporting through one, otherwise the
       * panel's. An encoder this machine cannot run falls back to software
       * with a note, as Premiere does — a preset saved on the Mac naming
       * VideoToolbox still has to export on the Surface.
       */
      const choice = preset ? saneChoice(preset) : state.exportChoice
      await state.loadEncoders()
      const { encoder, note } = usableEncoder(choice.encoder, useEditor.getState().encoders)
      if (note) notify(note, 'info')
      const spec = encodeSpecOf({ ...choice, encoder })

      const wanted: AspectKey = preset?.aspect ?? aspect
      const canvas = exportCanvas(wanted, choice.resolution)
      // A name Windows accepts, ending in the setting's suffix or the shape (exportShape.ts).
      const suggested = exportFileName(current.name, preset ? preset.suffix : `-${wanted.replace(':', 'x')}`, marked !== null, spec.container)
      const chosen = await window.forge.chooseExportPath(suggested)
      if (!chosen) return
      /*
       * Exactly the path the dialog returned, which is the one its replace
       * question was about (Round 2, item 6). The muxer is named with -f in
       * the plan, so a name typed with another extension still holds the
       * right file.
       */
      const outputPath = chosen
      // A saved setting at another shape: clips that will not fill its frame get bars. Said now, after the dialog, and the export runs.
      const bars = barsNotice(current, aspect, wanted)
      if (bars) notify(bars, 'info')
      // Posters of their talk from before its last change: told, and the export goes on.
      const behind = useEditor.getState().talkToTell()
      if (behind) notify(behind, 'info')
      // The Exports list's first row from here until the export is queued (Round 2, item 9).
      useEditor.getState().setExportPreparing({ id: exportId, name: baseNameOf(outputPath), stage: 'ready', done: 0, total: 0 })

      /*
       * Draw the generated cards to disk, here, once — for THIS export.
       *
       * Text, colour cards and titles are drawn live in the preview from their
       * spec, so editing them never touches a file — which is what made typing
       * instant. The PNGs still have to exist for ffmpeg, and this is the one
       * moment they genuinely matter. They are drawn at the export's own
       * canvas and shape, into files of the export's own, and come back as a
       * copy of the project: the edit is not written to, so exporting adds no
       * undo steps, does not mark the project unsaved, and does not leave a
       * portrait paper run playing in a landscape preview. See exportBake.ts.
       */
      // A store bake's notes are not this export's: dropped before it, and the graphics' own taken after (each once).
      takeGraphicBakeNotes()
      const baked = await bakeForExport(useEditor.getState().project, canvas, liveBakers, (clip, err) =>
        notify(`A card could not be redrawn, so its last picture is used. ${caughtError(err, 'card redraw')}`),
        exportId,
        control('cards')
      )
      for (const note of takeGraphicBakeNotes()) notify(`A graphic was ${note}`)

      /*
       * A preset's loudness and captions, for THIS export only.
       *
       * Presets always stored both and the export never applied either, so
       * "Reel (-14 LUFS, captions)" exported at whatever the project happened
       * to be set to. Applied to the copy that is rendered, not to the edit:
       * exporting a wide cut without captions must not switch them off for
       * the reel.
       */
      const exported = preset
        ? {
            ...baked,
            settings: { ...baked.settings, loudness: preset.loudness ?? undefined },
            captions: { ...baked.captions, enabled: preset.captions }
          }
        : baked

      /*
       * Captions the canvas draws, here rather than by a second render pass.
       *
       * The route is the exported copy's (`captionRoute`, of the project, the
       * one the preview and the OUTPUT strip ask): a look libass cannot burn
       * in, caption looks in turn (each look in the painter's face and size),
       * or a track whose words hold a shaped script, which the Windows
       * build's libass draws unshaped (docs/CLIPS.md §16.66 (a)). Only the
       * pictures that actually differ get drawn — a still caption is one file
       * held for as long as it is on screen. Everything else about the export
       * is unchanged, which is the point: one pass, one encode.
       *
       * A bake that fails, or that draws nothing on a shaped track, must not
       * lose the export: no overlay goes to main, which burns the track in
       * plain with libass, and the strip says so, unshaped included where it is
       * (`captionBakeOrFallback`). The platform is read as SettingsPanel reads
       * it. A bake stopped by the Preparing row's X gives nothing, and says
       * nothing: the fallback's notice would be about an export that will not
       * start.
       *
       * Asked with the catalogue's font families, as the preview and the
       * OUTPUT strip ask (`catalogFamilies`): a face the page does not have is
       * no reason to draw the track (fine-tuning Round 5, item 13).
       */
      const routing = captionRoute(exported, catalogFamilies(useCatalog.getState().catalog))
      const captionOverlay =
        exported.captions.enabled && routing.route === 'canvas'
          ? await captionBakeOrFallback(
              routing,
              typeof navigator === 'undefined' ? '' : navigator.platform,
              () => bakeCaptions(exported, canvas, exportId, control('captions')),
              (message) => stopped() || notify(message)
            )
          : undefined
      // Stopped: no export starts, and nothing is said (the person pressed the X).
      if (stopped()) return

      const queued = await window.forge.startRender({
        // The copy pointing at the export's freshly drawn cards.
        project: exported,
        outputPath,
        exportId,
        canvas,
        encode: spec,
        range: marked ?? undefined,
        captionOverlay: captionOverlay
          ? {
              listPath: captionOverlay.listPath,
              y: captionOverlay.y,
              height: captionOverlay.height
            }
          : undefined
      })
      // The X pressed while main was queueing it: the row is gone, so its export is cancelled too, as a waiting export's own X does.
      if (stopped()) void window.forge.cancelRender(queued.id)
    } catch (err) {
      // The cards' loop stopped by the X (`ExportStopped`): nothing to say.
      if (!(err instanceof ExportStopped)) notify(caughtError(err, 'export'))
    } finally {
      if (useEditor.getState().exportPreparing?.id === exportId) useEditor.getState().setExportPreparing(null)
      preparingRef.current = false
      setExporting(false)
    }
    // `useRange` has to be here: a callback that closes over a stale toggle
    // exports with whatever it was when the edit last changed.
  }, [aspect, notify, useRange])

  /*
   * The File > Export… menu item, which cannot call this directly.
   *
   * The export flow lives here, in the panel that owns it, and the menu is in
   * the main process. A counter in the store is the join: the menu increments
   * it, this reacts to the change. Skipping the first value matters — without
   * it, mounting the strip would start an export nobody asked for.
   *
   * This component is always mounted (App.tsx renders it unconditionally, and
   * closing the strip only hides its body), so File › Export works with EXPORT
   * shut. Keep the listener here, in the component itself: moved into anything
   * that renders only while the strip is open, the menu item would do nothing.
   */
  const exportRequests = useEditor((s) => s.exportRequests)
  const seenExportRequest = useRef(exportRequests)
  useEffect(() => {
    if (exportRequests === seenExportRequest.current) return
    seenExportRequest.current = exportRequests
    void onExport()
  }, [exportRequests, onExport])

  /*
   * What the header says about the jobs, closed or open: one under way, as a
   * bar; otherwise how the last export ended. The list with the details is in
   * the body, which is hidden while the strip is shut — and both strips start
   * shut — so without this an export's result showed nowhere (exportHeadline).
   */
  const headline = exportHeadline(jobs)
  const active = headline?.kind === 'running' || headline?.kind === 'waiting' ? headline.job : null
  /** An export being prepared, in the same bar when no job is under way (its X is in the list). */
  const preparingPercent = preparing && preparing.total > 0 ? Math.round((preparing.done / preparing.total) * 100) : 0
  const percent = active ? Math.round(active.progress * 100) : preparingPercent

  return (
    <Strip
      id="export"
      name="EXPORT"
      open={open}
      onToggle={() => setExportOpen(!open)}
      showTitle="Show the export settings and the exports"
      hideTitle="Hide the export settings"
      summary={!active && !preparing && markedNow !== null && markedNow !== 'empty' ? 'marks only' : undefined}
      aside={
        <>
          {(active || preparing) && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              title={
                !active
                  ? `Preparing: ${preparing?.name} · ${preparing ? preparingDetail(preparing) : ''}`
                  : headline?.kind === 'running'
                    ? `Running: ${jobName(active)} — ${percent}%`
                    : `Waiting: ${jobName(active)} — it starts when the one before it ends`
              }
              className="h-1 w-14 shrink-0 overflow-hidden rounded-full bg-ink-800"
            >
              <div className="h-full bg-accent-500 transition-[width]" style={{ width: `${percent}%` }} />
            </div>
          )}
          {headline?.kind === 'done' && (
            <button
              type="button"
              onClick={() => void window.forge.revealPath(headline.job.output)}
              title={`Done: ${headline.job.inputName} — Show in folder`}
              className="flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[10.5px] text-accent-400 hover:bg-ink-850"
            >
              <CheckCircle2 size={12} aria-hidden />
              Done
            </button>
          )}
          {headline?.kind === 'failed' && (
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              title={`Failed: ${headline.job.inputName}${headline.job.error ? ` — ${plainError(headline.job.error).replace(/\.$/, '')}` : ''}. Open EXPORT to see the list.`}
              className="flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[10.5px] font-medium text-red-800 hover:bg-ink-850"
            >
              <AlertTriangle size={12} aria-hidden />
              Failed
            </button>
          )}
          {/*
            A big button, raised: the one action of the strip (WINDOW.md §2
            "Style" — neumorphism for tiles and big buttons only). Busy while
            the export is being prepared, which shows it pressed. Small, so
            the header keeps the 28 px the closed strip is budgeted.
          */}
          <BigButton
            icon={Download}
            pressedIcon={Loader2}
            busy={exporting}
            disabled={exporting}
            onClick={() => void onExport()}
            size="sm"
            className="shrink-0"
          >
            Export
          </BigButton>
        </>
      }
    >
      <div className="p-3">
        <div className="mb-3">
          <ExportSettings aspect={aspect} useRange={useRange} setUseRange={setUseRange} />
        </div>

        {/*
          Saved settings, one click each.
          
          The same ad goes out as a reel, a square and a wide cut, and each of
          those is six decisions made again from memory. A preset carries all
          six, and its suffix ends the name the save dialog suggests, so two
          of them do not suggest one name.
        */}
        <div className="mt-2">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wide text-ink-600">
              Saved settings
            </span>
            <button
              onClick={() =>
                setNaming((was) =>
                  was === null ? `${ASPECTS[aspect].label} ${exportChoice.resolution} ${encoderInfo(exportChoice.encoder).label}` : null
                )
              }
              className="rounded px-1.5 py-0.5 text-[10px] text-ink-400 hover:bg-ink-800 hover:text-ink-200"
            >
              + Save current
            </button>
          </div>
          {/*
            The name, asked here: window.prompt does nothing in Electron, so
            '+ Save current' saved nothing and said nothing (Round 2, item 7).
            Enter saves, Escape closes.
          */}
          {naming !== null && (
            <form
              className="mb-1 flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault()
                const name = naming.trim()
                if (!name) return
                // Everything the panel shows, as it shows it — a preset that
                // saved less than was on screen would export something else.
                void savePreset({
                  id: newPresetId(),
                  name,
                  aspect,
                  ...exportChoice,
                  loudness: project.settings.loudness ?? null,
                  captions: project.captions.enabled,
                  suffix: `-${aspect.replace(':', 'x')}-${exportChoice.resolution}`
                })
                setNaming(null)
              }}
            >
              <input
                autoFocus
                aria-label="Name these settings"
                value={naming}
                maxLength={60}
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    setNaming(null)
                  }
                }}
                className="min-w-0 flex-1 rounded bg-ink-850 px-2 py-1 text-[11px] text-ink-200 outline-none"
              />
              <button
                type="submit"
                disabled={naming.trim() === ''}
                className="shrink-0 rounded bg-ink-850 px-2 py-1 text-[11px] text-ink-300 hover:bg-ink-800 hover:text-ink-100 disabled:opacity-50"
              >
                Save
              </button>
            </form>
          )}
          <div className="space-y-1">
            {exportPresets.map((item) => (
              <div key={item.id} className="group/preset flex items-center gap-1">
                <button
                  onClick={() => void onExport(item)}
                  disabled={exporting}
                  title={`${item.aspect} · ${item.resolution} · ${encoderInfo(item.encoder).label} · ${
                    item.bitrateKbps === null ? `CRF ${item.crf}` : `${item.bitrateKbps / 1000} Mbps`
                  } · .${containerFor(item.encoder, item.container)}${item.loudness === null ? '' : ` · ${item.loudness} LUFS`}${
                    item.captions ? ' · captions' : ''
                  }`}
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded bg-ink-850 px-2 py-1 text-left text-[11px] text-ink-300 transition-colors hover:bg-ink-800 hover:text-ink-100 disabled:opacity-50"
                >
                  <Download size={11} className="shrink-0 text-ink-500" />
                  <span className="truncate">{item.name}</span>
                </button>
                {!isBuiltIn(item) && (
                  <button
                    onClick={() => void removePreset(item.id)}
                    title="Forget these settings"
                    className="rounded p-1 text-ink-600 opacity-0 transition-opacity hover:text-red-800 group-hover/preset:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-60"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/*
        The Exports list, under the settings. It scrolled on its own in the
        Inspector, pinned under the panel's scroller so a running export could
        not fall off-screen; here the strip's body scrolls and the header
        carries the running job's bar, so it is plain.
      */}
      {(jobs.length > 0 || preparing) && (
        <div className="border-t border-ink-700 bg-ink-900">
          <div className="flex items-center justify-between border-b border-ink-800 px-3 py-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-ink-400">Exports</span>
            <button
              onClick={() => void window.forge.clearFinished()}
              className="text-[10px] text-ink-600 hover:text-ink-200"
            >
              Clear
            </button>
          </div>
          <div>
            {/*
              The export being prepared, first, in a row's own shape: its
              cards and captions are drawn before it is queued, which on a
              long edit is a wait (Round 2, item 9). Its X stops the drawing
              after the card or picture under way, and no export starts.
            */}
            {preparing && (
              <div className="border-b border-ink-850 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] text-ink-200">{preparing.name}</span>
                  <button
                    onClick={stopExportPreparing}
                    title="Cancel"
                    className="shrink-0 rounded p-0.5 text-ink-600 hover:bg-ink-800 hover:text-ink-200"
                  >
                    <X size={11} />
                  </button>
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-ink-800">
                  <div className="h-full bg-accent-500 transition-[width]" style={{ width: `${preparingPercent}%` }} />
                </div>
                <div className="mt-1 flex justify-between gap-2 text-[10px] text-ink-600">
                  <span className="shrink-0">Preparing</span>
                  <span className="min-w-0 text-right tabular-nums [overflow-wrap:anywhere]">{preparingDetail(preparing)}</span>
                </div>
              </div>
            )}
            {jobs.map((job) => (
              <div key={job.id} className="border-b border-ink-850 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] text-ink-200">{jobName(job)}</span>
                  {cancellable(job) && (
                    <button
                      onClick={() => void window.forge.cancelRender(job.id)}
                      title="Cancel"
                      className="shrink-0 rounded p-0.5 text-ink-600 hover:bg-ink-800 hover:text-ink-200"
                    >
                      <X size={11} />
                    </button>
                  )}
                  {job.status === 'done' && !ownQueue(job) && (
                    <button
                      onClick={() => void window.forge.revealPath(job.output)}
                      title="Show in folder"
                      className="shrink-0 rounded p-0.5 text-ink-600 hover:bg-ink-800 hover:text-ink-200"
                    >
                      <FolderOpen size={11} />
                    </button>
                  )}
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-ink-800">
                  <div
                    className={`h-full transition-[width] ${
                      job.status === 'failed'
                        ? 'bg-red-500'
                        : job.status === 'cancelled'
                          ? 'bg-ink-600'
                          : 'bg-accent-500'
                    }`}
                    style={{ width: `${Math.round(job.progress * 100)}%` }}
                  />
                </div>
                {/*
                  The speed column wraps rather than clipping: the AI helper's
                  job puts its stage here, and "checking the AI helper · beats
                  · 2 of 6 · 1m left" is wider than the strip at its floor.
                */}
                <div className="mt-1 flex justify-between gap-2 text-[10px] text-ink-600">
                  <span className="shrink-0 capitalize">{job.status}</span>
                  <span className="min-w-0 text-right tabular-nums [overflow-wrap:anywhere]">
                    {/* An export's row: how far, never ffmpeg's bare speed ('1.23x'). Other rows keep their words here. */}
                    {job.presetId === 'render' ? `${Math.round(job.progress * 100)}%` : (job.speed ?? `${Math.round(job.progress * 100)}%`)}
                    {/*
                      Time left, from the rate so far. Recomputed on every
                      progress report, which is what re-renders this row.
                    */}
                    {job.status === 'running' &&
                      (() => {
                        const left = timeRemainingMs(job.progress, job.startedAt, Date.now())
                        return left === null ? null : ` · ${formatRemaining(left)}`
                      })()}
                  </span>
                </div>
                {job.error && (
                  <div className="mt-1 line-clamp-3 text-[10px] leading-snug text-red-800">{plainError(job.error)}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </Strip>
  )
}
