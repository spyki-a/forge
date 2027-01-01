import { useEffect, useState, type ReactNode } from 'react'
import {
  CLEARING,
  CLEAR_ALL_IN_USE,
  CLEAR_FAILED,
  CLEAR_FILES,
  CLEAR_THEM,
  CLEAR_TITLE,
  CLEAR_WAITS_EXPORT,
  CLEAR_WAITS_PREVIEW,
  FILES_MEASURING,
  FILES_NOT_MEASURED,
  FILES_TITLE,
  KEEP_THEM,
  KEPT_NAMES,
  KEPT_NONE,
  KEPT_ROWS,
  SHOW_TITLE,
  WORKING_FILES,
  clearQuestion,
  clearedLine,
  type AppFilesSizes
} from '@shared/appFiles'
import { formatBytes } from '@shared/assets/pack'
import { useEditor } from '../../store'
import { revealLabel } from '../MediaPool'
import { heading, small } from '../SettingsPanel'
import { once } from '../tools/shared'

const line = 'text-[10.5px] leading-snug text-ink-500'

/** An export being prepared by this page, waiting or running. Main sees the last two only (src/main/appFiles.ts). */
const exportUnderWay = (s: ReturnType<typeof useEditor.getState>): boolean =>
  s.exportPreparing !== null || s.jobs.some((job) => job.presetId === 'render' && (job.status === 'queued' || job.status === 'running'))

const intoView = (el: HTMLElement | null): void => el?.scrollIntoView({ block: 'nearest' })

/**
 * Files (Settings > Security, updates, logs; shared/appFiles.ts): the
 * size of each kind, and Clear for the working ones alone.
 *
 * Measured when the page opens and again at Clear, so that the question names
 * what would go now: on an open page a file used a moment ago is soon one that
 * is not in use. While an export is prepared, waits or runs there is no Clear
 * and no question, and main refuses one by itself.
 */
export function FilesSection(): ReactNode {
  const exporting = useEditor(exportUnderWay)
  const [sizes, setSizes] = useState<AppFilesSizes | 'failed' | null>(null)
  const [step, setStep] = useState<'rest' | 'measuring' | 'asking' | 'clearing'>('rest')
  const [said, setSaid] = useState<string | null>(null)

  const measure = async (): Promise<AppFilesSizes | null> => {
    try {
      const now = await window.forge.measureFiles()
      setSizes(now)
      return now
    } catch {
      setSizes('failed')
      return null
    }
  }
  useEffect(() => {
    void measure()
  }, [])
  // An export came or went: the question, and what the last press was told, are no longer true.
  useEffect(() => {
    setStep((at) => (at === 'asking' ? 'rest' : at))
    setSaid(null)
  }, [exporting])

  const ask = async (): Promise<void> => {
    setSaid(null)
    setStep('measuring')
    const now = await measure()
    const goes = now !== null && now.working.free > 0
    setStep(goes && !exportUnderWay(useEditor.getState()) ? 'asking' : 'rest')
    if (now && !goes && now.working.bytes > 0) setSaid(CLEAR_ALL_IN_USE)
  }
  const clear = async (): Promise<void> => {
    if (exportUnderWay(useEditor.getState())) return
    setStep('clearing')
    try {
      const answer = await window.forge.clearFiles()
      if (answer.kind === 'busy') setSaid(answer.with === 'export' ? CLEAR_WAITS_EXPORT : CLEAR_WAITS_PREVIEW)
      else {
        setSizes(answer.sizes)
        setSaid(clearedLine(answer.freed, answer.sizes.working.bytes))
      }
    } catch {
      setSaid(CLEAR_FAILED)
    }
    setStep('rest')
  }

  const known = sizes === 'failed' ? null : sizes
  const empty = known?.working.bytes === 0
  const sizeOf = (bytes: number | undefined, none: string): string => (bytes === undefined ? FILES_MEASURING : bytes === 0 ? none : formatBytes(bytes))
  const note = exporting ? CLEAR_WAITS_EXPORT : said

  return (
    <section data-files="" className="space-y-1.5">
      <h3 className={heading}>{FILES_TITLE}</h3>
      {sizes === 'failed' ? (
        <p className={line}>{FILES_NOT_MEASURED}</p>
      ) : (
        <>
          <Row id="working" name={WORKING_FILES} size={sizeOf(known?.working.bytes, formatBytes(0))}>
            <button type="button" data-files-clear="" title={CLEAR_TITLE} className={small} disabled={exporting || known === null || empty || step !== 'rest'} onClick={once(() => void ask())}>
              {CLEAR_FILES}
            </button>
          </Row>
          {(step === 'asking' || step === 'clearing') && known && (
            <div ref={intoView} data-files-ask="" className="space-y-1 rounded border border-ink-800 p-2">
              <p className="text-[10.5px] leading-snug text-ink-300">{clearQuestion(known.working.free)}</p>
              <div className="flex gap-1">
                <button type="button" className={small} disabled={step === 'clearing'} onClick={once(() => void clear())}>
                  {step === 'clearing' ? CLEARING : CLEAR_THEM}
                </button>
                <button type="button" className={small} disabled={step === 'clearing'} onClick={once(() => setStep('rest'))}>
                  {KEEP_THEM}
                </button>
              </div>
            </div>
          )}
          {note && step !== 'clearing' && (
            <p data-files-note="" className="text-[10.5px] leading-snug text-ink-300">
              {note}
            </p>
          )}
          {KEPT_ROWS.map((row) => {
            const folder = known?.kept[row].folder ?? null
            return (
              <Row key={row} id={row} name={KEPT_NAMES[row]} size={sizeOf(known?.kept[row].bytes, KEPT_NONE)}>
                {folder !== null && (
                  <button type="button" data-files-show={row} title={SHOW_TITLE} className={small} onClick={() => void window.forge.revealPath(folder)}>
                    {revealLabel(typeof navigator === 'undefined' ? '' : navigator.platform)}
                  </button>
                )}
              </Row>
            )
          })}
        </>
      )}
    </section>
  )
}

function Row({ id, name, size, children }: { id: string; name: string; size: string; children: ReactNode }): ReactNode {
  return (
    <div data-files-row={id} className="flex min-h-[22px] items-center justify-between gap-2 text-[11px] text-ink-300">
      <span className="min-w-0">
        {name}
        <span className="text-ink-500"> · {size}</span>
      </span>
      {children}
    </div>
  )
}
