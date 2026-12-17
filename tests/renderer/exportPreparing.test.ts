import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useEditor } from '../../src/renderer/src/store'
import { preparingDetail } from '@shared/render/exportHeadline'

/*
 * Round 2, items 2 and 9, in the export flow itself (ExportStrip.tsx
 * `onExport`): one id per press, the Preparing row set after the dialog and
 * cleared at the end, the X's stop asked before the export is queued, and no
 * second flow while one prepares. The flow runs only in the app (its dialog
 * and its bakes need the window), so its wiring is read from the source, each
 * anchor counted; the store's half and the row's words run here.
 */

const strip = readFileSync(resolve(__dirname, '../../src/renderer/src/components/ExportStrip.tsx'), 'utf8')
const WHOLE = /const onExport = useCallback\([\s\S]*?\n {2}\}, \[([^\]]*)\]\)\n/g
const wholes = [...strip.matchAll(WHOLE)]
const onExport = wholes.length === 1 ? wholes[0][0] : ''
const count = (text: string, needle: string): number => text.split(needle).length - 1
const at = (needle: string): number => {
  expect(count(onExport, needle), needle).toBe(1)
  return onExport.indexOf(needle)
}

describe('the export flow’s preparation (ExportStrip.tsx onExport)', () => {
  it('is one callback, found once', () => {
    expect(wholes).toHaveLength(1)
    expect(onExport).toContain('await window.forge.startRender({')
  })

  it('starts no second flow while one prepares: the guard comes first, is set before the work and cleared at its end', () => {
    expect(count(strip, 'const preparingRef = useRef(false)')).toBe(1)
    const read = at('const state = useEditor.getState()')
    const guard = at('if (preparingRef.current) return')
    // The first statement after the click's read of the store: before any early return or any await.
    expect(onExport.slice(read, guard).replace('const state = useEditor.getState()', '').trim()).toBe('')
    const set = at('preparingRef.current = true')
    expect(set).toBeLessThan(at('    try {\n'))
    expect(set).toBeLessThan(onExport.indexOf('await '))
    const finale = onExport.slice(at('} finally {'))
    expect(finale).toContain('preparingRef.current = false')
  })

  it('makes one id per press and hands it to both bakes and to main', () => {
    at('const exportId = newExportId()')
    expect(onExport).toMatch(/await bakeForExport\(useEditor\.getState\(\)\.project, canvas, liveBakers,[\s\S]*?\),\n\s*exportId,\n\s*control\('cards'\)\n\s*\)/)
    at("() => bakeCaptions(exported, canvas, exportId, control('captions')),")
    const render = onExport.slice(at('await window.forge.startRender({'))
    expect(render.slice(0, render.indexOf('})'))).toMatch(/\n\s*exportId,\n/)
  })

  it('shows the Preparing row once the file is chosen, and takes it away at the end, only if it is still its own', () => {
    const chosen = at('if (!chosen) return')
    const row = at("useEditor.getState().setExportPreparing({ id: exportId, name: baseNameOf(outputPath), stage: 'ready', done: 0, total: 0 })")
    expect(row).toBeGreaterThan(chosen)
    expect(row).toBeLessThan(at('await bakeForExport('))
    expect(onExport.slice(at('} finally {'))).toContain(
      'if (useEditor.getState().exportPreparing?.id === exportId) useEditor.getState().setExportPreparing(null)'
    )
  })

  it('asks the X between the bakes and the queue: stopped, no export starts and nothing is said', () => {
    at('const stopped = (): boolean => useEditor.getState().exportPreparing?.id !== exportId')
    const ask = at('if (stopped()) return')
    expect(ask).toBeGreaterThan(at('await captionBakeOrFallback('))
    expect(ask).toBeLessThan(at('await window.forge.startRender({'))
    // The fallback's notice is not said for a stopped bake, and a stopped card loop's ExportStopped is not shown.
    at("(message) => stopped() || notify(message, 'info')")
    at("if (!(err instanceof ExportStopped)) notify(caughtError(err, 'export'))")
  })

  it('an X pressed while main was queueing the export cancels that export: asked once more, right after startRender answers', () => {
    const queued = at('const queued = await window.forge.startRender({')
    const late = at('if (stopped()) void window.forge.cancelRender(queued.id)')
    expect(late).toBeGreaterThan(queued)
    // Nothing between the call's end and the question but its comment.
    const between = onExport.slice(queued, late)
    const after = between.slice(between.lastIndexOf('\n      })\n') + '\n      })\n'.length)
    expect(after.trim().split('\n').every((line) => line.trim().startsWith('//'))).toBe(true)
    expect(late).toBeLessThan(at('} catch (err) {'))
  })

  it('the row’s X is the store’s stop, and the Exports list is there while a preparation is', () => {
    expect(count(strip, 'onClick={stopExportPreparing}')).toBe(1)
    expect(count(strip, '{(jobs.length > 0 || preparing) && (')).toBe(1)
  })
})

describe('the store’s preparing row', () => {
  const row = { id: '0123456789ab', name: 'A.mp4', stage: 'ready' as const, done: 0, total: 0 }

  it('moves only for its own export, and the X takes it away', () => {
    const s = (): ReturnType<typeof useEditor.getState> => useEditor.getState()
    s().setExportPreparing(row)
    s().advanceExportPreparing('ba9876543210', 'cards', 5, 9)
    expect(s().exportPreparing).toEqual(row)
    s().advanceExportPreparing(row.id, 'cards', 2, 9)
    expect(s().exportPreparing).toMatchObject({ stage: 'cards', done: 2, total: 9 })
    s().stopExportPreparing()
    expect(s().exportPreparing).toBeNull()
    // A loop that reports after the stop brings nothing back.
    s().advanceExportPreparing(row.id, 'captions', 3, 9)
    expect(s().exportPreparing).toBeNull()
  })

  it('says what is being drawn, and how far', () => {
    expect(preparingDetail({ stage: 'ready', done: 0, total: 0 })).toBe('getting ready')
    expect(preparingDetail({ stage: 'cards', done: 0, total: 0 })).toBe('getting ready')
    expect(preparingDetail({ stage: 'cards', done: 3, total: 12 })).toBe('drawing the cards · 3 of 12')
    expect(preparingDetail({ stage: 'captions', done: 40, total: 160 })).toBe('drawing the captions · 40 of 160')
  })
})
