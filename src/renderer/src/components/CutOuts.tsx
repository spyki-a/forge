import { useEffect, type ReactNode } from 'react'
import { CUTTING_FAILED, CUT_NOT_HERE, FILM_CUTTING_FAILED, FILM_WITHOUT_IT_WHOLE, MAKE_THEM_AGAIN, NEEDS_THE_FINDER, NEEDS_THE_PERSON_FINDER, NOTHING_FOUND, NO_PERSON_FOUND, WITHOUT_IT_WHOLE, makingAgain, type WholeBecause } from '@shared/cutoutCalls'
import { standIns } from '@shared/edit/print'
import { STOP_PEOPLE_MODEL } from '@shared/peopleModel'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { STOP_SUBJECT_MODEL, subjectFetchText, subjectModelLabel } from '@shared/subjectModel'
import { personFetchText, personFinderLabel } from '../personFinder'
import { useEditor } from '../store'
import { HelperPointer } from './SettingsPanel'
import { once } from './tools/shared'

export const cutLine = 'text-[10px] leading-snug text-ink-500'
export const cutPress = 'rounded bg-ink-800 px-1.5 py-0.5 text-[10px] text-ink-300 hover:bg-ink-700'

/**
 * Why a person or thing is not cut out, with the press that would do it:
 * getting the subject finder, installing the AI helper, or cutting it again.
 * `left`: it was cut out, and its outline is not on this computer; else the
 * photo was printed whole, and the tick over this line asks again. `film`: it
 * is a video, whose finder is another one.
 */
export function WhyWhole({ because, left, film = false, cutAgain }: { because: WholeBecause | undefined; left: boolean; film?: boolean; cutAgain: () => void }): ReactNode {
  const finder = useEditor((s) => (film ? s.personModel : s.subjectModel))
  const fetching = useEditor((s) => (film ? s.personFetch : s.subjectFetch))
  const ask = useEditor((s) => (film ? s.askPersonFinder : s.refreshSubjectModel))
  const get = useEditor((s) => (film ? s.getPersonFinder : s.getSubjectModel))
  const cancel = useEditor((s) => (film ? s.stopPersonFinder : s.cancelSubjectModel))
  const helper = useEditor((s) => helperCan(s.helperStatus, film ? SIDECAR_METHODS.people : SIDECAR_METHODS.salient))
  const needsFinder = because === 'finder'
  useEffect(() => {
    if (needsFinder) void ask()
  }, [needsFinder, ask])

  if (because === 'none') return <p className={cutLine}>{film ? NO_PERSON_FOUND : NOTHING_FOUND}</p>
  if (because === 'helper' && !helper)
    return (
      <p className={cutLine}>
        {left && `${CUT_NOT_HERE} `}Cutting out <HelperPointer />. {!left && (film ? FILM_WITHOUT_IT_WHOLE : WITHOUT_IT_WHOLE)}
      </p>
    )
  const getIt = async (): Promise<void> => {
    await get()
    // What the press was for.
    if (useEditor.getState()[film ? 'personModel' : 'subjectModel']?.present) cutAgain()
  }
  const missing = needsFinder && !finder?.present
  return (
    <div className="space-y-1">
      <p className={cutLine}>
        {because === 'failed' && `${film ? FILM_CUTTING_FAILED : CUTTING_FAILED} `}
        {left ? CUT_NOT_HERE : missing && (film ? NEEDS_THE_PERSON_FINDER : NEEDS_THE_FINDER)}
      </p>
      {missing && fetching ? (
        <div className="flex items-center gap-2">
          <span className={cutLine}>{film ? personFetchText(fetching) : subjectFetchText(fetching)}</span>
          <button title={film ? STOP_PEOPLE_MODEL : STOP_SUBJECT_MODEL} onClick={once(cancel)} className={cutPress}>
            Stop
          </button>
        </div>
      ) : missing ? (
        finder && (
          <button onClick={once(() => void getIt())} className={cutPress}>
            {film ? personFinderLabel(finder) : subjectModelLabel(finder)}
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
  const filmsAgain = useEditor((s) => s.filmsAgain)
  const stopFilmsAgain = useEditor((s) => s.stopFilmsAgain)
  const whole = standIns(project)
  if (whole.length === 0) return null
  const running = filmsAgain !== null || whole.some((c) => printing[c.id])
  const one = whole.find((c) => printedWhole[c.id] !== undefined)
  const film = project.assets.some((a) => a.id === one?.assetId && a.cutout?.film)
  return (
    <div data-pool-cutouts="" className="border-b border-ink-800 px-3 py-1.5">
      {running ? (
        <div role="status" className="flex items-center gap-2">
          <span className={cutLine}>{makingAgain(whole.length)}</span>
          <button
            title="Stop: the rest stay whole"
            onClick={once(() => {
              whole.forEach((c) => stopPrinting(c.id))
              stopFilmsAgain()
            })}
            className={cutPress}
          >
            Stop
          </button>
        </div>
      ) : (
        <WhyWhole because={one && printedWhole[one.id]} left film={film} cutAgain={() => void makeCutOutsAgain()} />
      )}
    </div>
  )
}
