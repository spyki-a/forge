import { useRef, useState, type ReactNode } from 'react'
import { Loader2, Sparkles, Wand2 } from 'lucide-react'
import { PROPS_NEED_WORDS, PROP_RULE, generatedCount, hasTranscribedClip } from '@shared/automation/apply'
import { entriesOfKind } from '@shared/assets/catalog'
import { useCatalog } from '../../catalog'
import { buildRunning, buildWaitsLine, useEditor } from '../../store'
import { onePress } from './shared'

/** The switch's words. */
export const PROP_SOUNDS = 'Prop sounds'
/** And its tooltip. */
export const PROP_SOUNDS_TITLE = 'Each prop lands with its own sound'

/**
 * The project's "Prop sounds" switch (`Project.propSounds`, on when absent),
 * the same markup as "Graphic sounds" in the OUTPUT strip. It is here, over
 * the pictures, and not beside that one: a prop is placed from this drawer,
 * by hand or on a word, and the person who has just heard it looks where they
 * pressed. First in the block, so that nothing the block says moves it.
 */
export function PropSoundsToggle(): ReactNode {
  const on = useEditor((s) => s.project.propSounds !== false)
  const setPropSounds = useEditor((s) => s.setPropSounds)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-prop-sounds=""
      title={PROP_SOUNDS_TITLE}
      onClick={() => setPropSounds(!on)}
      className="flex w-full items-center justify-between rounded bg-ink-800 px-2 py-1.5 text-[11px] text-ink-300 transition-colors hover:bg-ink-700 hover:text-ink-100"
    >
      <span>{PROP_SOUNDS}</span>
      <span
        aria-hidden
        className={`relative h-3 w-6 shrink-0 rounded-full transition-colors ${on ? 'bg-accent-500' : 'bg-ink-600'}`}
      >
        <span
          className={`absolute top-0.5 h-2 w-2 rounded-full bg-ink-950 transition-all ${on ? 'left-3.5' : 'left-0.5'}`}
        />
      </span>
    </button>
  )
}

/**
 * Place props on spoken words: props that pop up on the words they are named
 * by (docs/WINDOW.md §3.13, §6 Step 10). The props section of the Automation
 * panel and its "Why these fired" list; since UI round 1 (2026-12-23) a block
 * in the Library's Props drawer, over the pictures it places (Library.tsx).
 *
 * Its button places props rather than building one thing, and waits on its
 * own run only (a local flag), as it did in the Automation panel.
 *
 * No On/Off switch since 2026-12-09 (docs/PRODUCT.md 4.14, 6.2): it turned
 * nothing on, only revealed Frequency and Place props, which now show at
 * once. Nothing saved it (a store field only, never in a project or the
 * settings), so the field went with it.
 *
 * Place props says beforehand what a press would refuse (Round 7, item 21):
 * no prop at all, or no transcribed clip on the timeline (the clips the plan
 * reads, `hasTranscribedClip`). The app ships its own props, so no prop is a
 * damaged copy of it, and only greys the button: the drawer says so over this
 * block (PROPS_MISSING). While the catalogue is still loading it is not greyed
 * for that; the press's notice is the fallback. And it waits while a maker
 * builds (item 2): props are placed from the project as it is after their own
 * waits, but a build landing after them would still clear what they placed.
 *
 * NOTHING HERE MOVES UNDER THE POINTER (UI round 1, decisions U21 and U22). The
 * second click of a double-click on Clear used to fall on Place props, which
 * took its place, and the props came straight back. So the row of buttons takes
 * no click that is not the first of its burst (a key press has detail 0, and
 * works); Clear keeps its place while there is nothing to clear; and the block
 * keeps the height it was pressed at until the pointer leaves it, or a drawer
 * scrolled near its end would slide down, and bring what is above the row (the
 * slider) under the second click. When the press also closes the Trimmer dock
 * (a placed prop was selected) the drawer itself grows and slides all the same,
 * so the rest of the burst is dropped wherever it lands (onePress).
 */
export function Props3d(): ReactNode {
  const project = useEditor((s) => s.project)
  const propsPerMinute = useEditor((s) => s.propsPerMinute)
  const setPropsPerMinute = useEditor((s) => s.setPropsPerMinute)
  const applyPropRule = useEditor((s) => s.applyPropRule)
  const clearPropRule = useEditor((s) => s.clearPropRule)

  const otherBuild = useEditor((s) => buildRunning(s, null))
  // Loaded and holding no prop; null (still loading, or failed) greys nothing.
  const noProps = useCatalog((s) => s.catalog !== null && entriesOfKind(s.catalog, 'prop').length === 0)

  const [running, setRunning] = useState(false)
  const block = useRef<HTMLDivElement | null>(null)
  /** The height kept since the last press, in px. */
  const [kept, setKept] = useState(0)
  const placed = generatedCount(project, PROP_RULE)
  const transcribed = hasTranscribedClip(project)

  const run = async (): Promise<void> => {
    setRunning(true)
    try {
      await applyPropRule()
    } finally {
      setRunning(false)
    }
  }

  return (
    <div ref={block} data-props-block="" style={{ minHeight: kept }} onPointerLeave={() => setKept(0)}>
      <div className="border-b border-ink-800 p-3">
        <PropSoundsToggle />
      </div>
      <section className="space-y-2 border-b border-ink-800 p-3">
        <div className="flex items-center">
          <span className="flex items-center gap-1.5 text-[11.5px] text-ink-200">
            <Sparkles size={12} className="text-accent-400" />
            Place props on spoken words
          </span>
        </div>

        <p className="text-[10.5px] leading-snug text-ink-600">
          A prop appears when its word is spoken in a transcribed clip: fire on “flame”, a
          rocket on “launch”.
        </p>

        <div className="flex items-center gap-2">
          <span className="w-20 shrink-0 text-[10.5px] text-ink-400">Frequency</span>
          <input
            type="range"
            min={1}
            max={20}
            step={1}
            value={propsPerMinute}
            onChange={(e) => setPropsPerMinute(Number(e.target.value))}
            className="min-w-0 flex-1"
          />
          <span className="w-14 shrink-0 text-right font-mono text-[10px] tabular-nums text-ink-600">
            {propsPerMinute}/min
          </span>
        </div>

        <div
          className="flex gap-1"
          onClickCapture={(e) => {
            if (e.detail > 1) e.stopPropagation()
            else setKept((e.detail === 1 && block.current?.offsetHeight) || 0)
            if (e.detail === 1) onePress()
          }}
        >
          <button
            onClick={() => void run()}
            disabled={running || !transcribed || noProps || otherBuild !== null}
            className="flex flex-1 items-center justify-center gap-1.5 rounded bg-accent-500 px-2 py-1.5 text-[11px] font-medium text-ink-950 hover:bg-accent-400 disabled:opacity-40"
          >
            {running ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
            {placed > 0 ? 'Regenerate' : 'Place props'}
          </button>
          <button
            onClick={clearPropRule}
            className={`rounded bg-ink-800 px-2 py-1.5 text-[11px] text-ink-400 hover:bg-ink-700 hover:text-ink-200 ${
              placed > 0 ? '' : 'invisible'
            }`}
          >
            Clear
          </button>
        </div>

        {otherBuild !== null && (
          <p data-build-waits="" className="text-[10.5px] leading-snug text-ink-600">
            {buildWaitsLine(otherBuild)}
          </p>
        )}

        {!transcribed && (
          <div className="text-[10.5px] leading-snug text-amber-800">
            {PROPS_NEED_WORDS}
          </div>
        )}

        {placed > 0 && (
          <div className="text-[10.5px] text-emerald-800">
            {placed} placed. They are ordinary clips: move, trim or delete any of them.
          </div>
        )}
      </section>

      {placed > 0 && (
        <section className="border-b border-ink-800 p-3">
          <div className="mb-1.5 text-[10.5px] uppercase tracking-wide text-ink-600">Why these fired</div>
          <div data-props-reasons="" className="max-h-24 space-y-1 overflow-y-auto">
            {project.clips
              .filter((c) => c.generatedBy?.rule === PROP_RULE)
              .slice(0, 12)
              .map((clip) => (
                <div key={clip.id} className="truncate text-[10.5px] text-ink-400">
                  {clip.generatedBy?.reason}
                </div>
              ))}
          </div>
        </section>
      )}
    </div>
  )
}
