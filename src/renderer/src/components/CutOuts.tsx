import { useEffect, type ReactNode } from 'react'
import { CUTTING_FAILED, CUT_NOT_HERE, MAKE_THEM_AGAIN, NEEDS_THE_FINDER, NOTHING_FOUND, WITHOUT_IT_WHOLE, makingAgain, type WholeBecause } from '@shared/cutoutCalls'
import { standIns } from '@shared/edit/print'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { STOP_SUBJECT_MODEL, subjectFetchText, subjectModelLabel } from '@shared/subjectModel'
import { useEditor } from '../store'
import { HelperPointer } from './SettingsPanel'
import { once } from './tools/shared'

export const cutLine = 'text-[10px] leading-snug text-ink-500'
export const cutPress = 'rounded bg-ink-800 px-1.5 py-0.5 text-[10px] text-ink-300 hover:bg-ink-700'

/**
 * Why a person or thing is not cut out, with the press that would do it:
 * getting the subject finder, installing the AI helper, or cutting it again.
 * `left`: it was cut out, and its outline is not on this computer; else the
 * photo was printed whole, and the tick over this line asks again.
 */
export function WhyWhole({ because, left, cutAgain }: { because: WholeBecause | undefined; left: boolean; cutAgain: () => void }): ReactNode {
  const finder = useEditor((s) => s.subjectModel)
  const fetching = useEditor((s) => s.subjectFetch)
  const ask = useEditor((s) => s.refreshSubjectModel)
  const get = useEditor((s) => s.getSubjectModel)
  const cancel = useEditor((s) => s.cancelSubjectModel)
  const helper = useEditor((s) => helperCan(s.helperStatus, SIDECAR_METHODS.salient))
  const needsFinder = because === 'finder'
  useEffect(() => {
    if (needsFinder) void ask()
  }, [needsFinder, ask])

  if (because === 'none') return <p className={cutLine}>{NOTHING_FOUND}</p>
  if (because === 'helper' && !helper)
    return (
      <p className={cutLine}>
        {left && `${CUT_NOT_HERE} `}Cutting out <HelperPointer />. {!left && WITHOUT_IT_WHOLE}
      </p>
    )
  const getIt = async (): Promise<void> => {
    await get()
    // What the press was for.
    if (useEditor.getState().subjectModel?.present) cutAgain()
  }
  const missing = needsFinder && !finder?.present
  return (
    <div className="space-y-1">
      <p className={cutLine}>
        {because === 'failed' && `${CUTTING_FAILED} `}
        {left ? CUT_NOT_HERE : missing && NEEDS_THE_FINDER}
      </p>
      {missing && fetching ? (
        <div className="flex items-center gap-2">
          <span className={cutLine}>{subjectFetchText(fetching)}</span>
          <button title={STOP_SUBJECT_MODEL} onClick={once(cancel)} className={cutPress}>
            Stop
          </button>
        </div>
      ) : missing ? (
        finder && (
          <button onClick={once(() => void getIt())} className={cutPress}>
            {subjectModelLabel(finder)}
          </button>
        )
      ) : (
        left && (
          <button onClick={once(cutAgain)} className={cutPress}>
            {MAKE_THEM_AGAIN}
          </button>
        )
      )}
    </div>
  )
}

/** Over the project's files: the cut-outs left on another computer, and the one press that makes them all again. */
export function CutOutsBar(): ReactNode {
  const project = useEditor((s) => s.project)
  const printing = useEditor((s) => s.printing)
  const printedWhole = useEditor((s) => s.printedWhole)
  const makeCutOutsAgain = useEditor((s) => s.makeCutOutsAgain)
  const stopPrinting = useEditor((s) => s.stopPrinting)
  const whole = standIns(project)
  if (whole.length === 0) return null
  const running = whole.some((c) => printing[c.id])
  const because = whole.map((c) => printedWhole[c.id]).find((why) => why !== undefined)
  return (
    <div data-pool-cutouts="" className="border-b border-ink-800 px-3 py-1.5">
      {running ? (
        <div role="status" className="flex items-center gap-2">
          <span className={cutLine}>{makingAgain(whole.length)}</span>
          <button title="Stop: the rest stay whole" onClick={once(() => whole.forEach((c) => stopPrinting(c.id)))} className={cutPress}>
            Stop
          </button>
        </div>
      ) : (
        <WhyWhole because={because} left cutAgain={() => void makeCutOutsAgain()} />
      )}
    </div>
  )
}
