import { type ReactNode } from 'react'
import { cutoutProgressLine, isUncut } from '@shared/cutoutCalls'
import type { PrintLook } from '@shared/cutout'
import { FIRST_LOOK, isNotMade, printedFrom } from '@shared/edit/print'
import { DOT_SIZES } from '@shared/render/dots'
import type { Clip, MediaAsset } from '@shared/timeline'
import { stepStarts, writeInStep } from '../oneStep'
import { useEditor } from '../store'
import { WhyWhole, cutLine as line, cutPress as small } from './CutOuts'
import { once } from './tools/shared'

const SIZES = [
  { name: 'Fine', dot: DOT_SIZES.fine },
  { name: 'Medium', dot: DOT_SIZES.medium },
  { name: 'Large', dot: DOT_SIZES.large }
]

const chip = (on: boolean): string => `flex-1 rounded px-1.5 py-0.5 text-[10px] ${on ? 'bg-ink-700 text-ink-200' : 'bg-ink-800 text-ink-500 hover:bg-ink-700'}`
const label = 'min-w-14 shrink-0 text-[10.5px] text-ink-400'

/**
 * A photo as printed dots, in the Trimmer dock under the shadow: the photo or
 * its print, and the print's dots, its two colours, and whether the person or
 * thing is cut out. Each change is another print (printing.ts); the photo
 * itself is never changed.
 */
export function PrintPanel({ clip, asset }: { clip: Clip; asset: MediaAsset }): ReactNode {
  const setPrintedDots = useEditor((s) => s.setPrintedDots)
  const stopPrinting = useEditor((s) => s.stopPrinting)
  const makeCutOutsAgain = useEditor((s) => s.makeCutOutsAgain)
  const running = useEditor((s) => s.printing[clip.id])
  const because = useEditor((s) => s.printedWhole[clip.id])
  const photoHere = useEditor((s) => printedFrom(s.project, asset) !== null)
  const notMade = useEditor((s) => isNotMade(s.project, asset))
  const print = asset.cutout
  const look: PrintLook = running?.look ?? print?.look ?? FIRST_LOOK
  const cut = running ? running.cut : print !== undefined && print.cut !== 'whole'
  const dots = Boolean(print) || Boolean(running)
  // It is not here, or its outline was left on another computer and it is printed whole until it is cut again.
  const again = notMade || (print !== undefined && isUncut(asset.path))
  const cutAgain = (): void => {
    if (again) void makeCutOutsAgain()
    // Unless the photo was put back while the finder came.
    else if (useEditor.getState().printedWhole[clip.id]) void setPrintedDots(clip.id, cut ? {} : { cut: true })
  }

  /** One press is one choice: a double-click's second click asks for nothing. */
  const choose = (on: boolean, run: () => void) => (e: { detail: number }): void => {
    if (e.detail < 2 && !on) run()
  }
  return (
    <div className="space-y-1.5" data-print-panel="">
      <div className="flex gap-1">
        <button
          title="The photo as it is"
          aria-pressed={!dots}
          disabled={!photoHere}
          onClick={choose(!dots, () => void setPrintedDots(clip.id, null))}
          className={chip(!dots)}
        >
          Photo
        </button>
        <button
          title="Print this picture in dots of one colour, like a poster"
          aria-pressed={dots}
          onClick={choose(dots, () => void setPrintedDots(clip.id, {}))}
          className={chip(dots)}
        >
          Printed dots
        </button>
      </div>
      {dots && photoHere && (
        <>
          <div className="flex items-center gap-1">
            <span className={label}>Dots</span>
            {SIZES.map(({ name, dot }) => (
              <button key={name} aria-pressed={look.dot === dot} onClick={choose(look.dot === dot, () => void setPrintedDots(clip.id, { dot }))} className={chip(look.dot === dot)}>
                {name}
              </button>
            ))}
          </div>
          <Colour name="Ink" title="The colour of the dots" value={look.ink} set={(ink) => void setPrintedDots(clip.id, { ink })} />
          <Colour name="Paper" title="The colour between the dots" value={look.paper} set={(paper) => void setPrintedDots(clip.id, { paper })} />
          {look.ground !== undefined && <Colour name="Behind" title="The colour behind what is cut out" value={look.ground} set={(ground) => void setPrintedDots(clip.id, { ground })} />}
          <label className="flex cursor-pointer items-center gap-2 text-[10.5px] text-ink-400">
            <input type="checkbox" checked={cut} onChange={(e) => void setPrintedDots(clip.id, { cut: e.target.checked })} />
            Cut out the person or thing
          </label>
          {!running && (because !== undefined || again) && <WhyWhole because={because} left={cut || notMade} cutAgain={cutAgain} />}
        </>
      )}
      {running?.slow && (
        <div role="status" className="flex items-center gap-2">
          <span className={line}>{cutoutProgressLine(running)}</span>
          <button
            title="Stop: the picture stays as it is"
            onClick={once(() => stopPrinting(clip.id))}
            className={small}
          >
            Stop
          </button>
        </div>
      )}
    </div>
  )
}

function Colour({ name, title, value, set }: { name: string; title: string; value: string; set: (colour: string) => void }): ReactNode {
  return (
    <div className="flex items-center gap-2">
      <span className={label}>{name}</span>
      <input
        type="color"
        aria-label={name}
        title={title}
        value={value}
        {...stepStarts}
        onChange={(e) => writeInStep(e, () => set(e.target.value))}
        className="h-6 w-10 cursor-pointer rounded border border-ink-700 bg-ink-800"
      />
      <span className="font-mono text-[10px] text-ink-600">{value}</span>
    </div>
  )
}
