import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { installDropGuard } from '../../src/renderer/src/dropGuard'

/*
 * Security review 2026-12-01, B1, the renderer's half: a file or a link let go
 * outside the three drop areas must not be left to the browser, whose own
 * answer is to open it in place of the editor. Fired with real DOM events
 * (Node's Event and EventTarget: dispatch, cancel and defaultPrevented are the
 * standard's own), in the order the page has them: a drop area's handler
 * first (React listens on the root, inside the document), the guard after.
 */

const root = join(__dirname, '..', '..')

interface Drag {
  event: Event
  dataTransfer: { dropEffect: string; types: string[] }
}

/** A drag event as the browser sends it: cancelable, with its data transfer. */
function drag(type: 'dragover' | 'drop', types: string[]): Drag {
  const event = new Event(type, { cancelable: true, bubbles: true })
  const dataTransfer = { dropEffect: 'move', types }
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  return { event, dataTransfer }
}

/** A part of the window: the Shelf, the strips, the top bar (no drop handler of its own). */
class Part extends EventTarget {
  constructor(readonly tagName = 'DIV') {
    super()
  }
}

describe('a drop outside the three drop areas', () => {
  it("is refused: a stranger's page, a photo or a link dropped on the Shelf opens nothing", () => {
    const shelf = new Part()
    installDropGuard(shelf)
    for (const types of [['Files'], ['text/uri-list', 'text/plain']]) {
      for (const type of ['dragover', 'drop'] as const) {
        const d = drag(type, types)
        shelf.dispatchEvent(d.event)
        // The browser opens what was dropped only when no one cancelled the event.
        expect(d.event.defaultPrevented, `${type} ${types.join(',')}`).toBe(true)
        expect(d.dataTransfer.dropEffect).toBe('none')
      }
    }
  })

  it('leaves a drop area\'s drop exactly as the area set it (the Upload panel, the picture, the timeline still import)', () => {
    const preview = new Part()
    // The picture's handler (Preview.tsx onDragOver): Files or an app drag, cancelled and shown as a copy.
    preview.addEventListener('dragover', (e) => {
      const t = (e as unknown as Drag).dataTransfer
      if (!t.types.includes('Files')) return
      e.preventDefault()
      t.dropEffect = 'copy'
    })
    installDropGuard(preview)
    const d = drag('dragover', ['Files'])
    preview.dispatchEvent(d.event)
    expect(d.event.defaultPrevented).toBe(true)
    expect(d.dataTransfer.dropEffect).toBe('copy')
  })

  it('lets words or a link go into a text box, but never files', () => {
    const box = new Part('INPUT')
    installDropGuard(box)
    const words = drag('drop', ['text/plain'])
    box.dispatchEvent(words.event)
    expect(words.event.defaultPrevented).toBe(false)
    const files = drag('drop', ['Files'])
    box.dispatchEvent(files.event)
    expect(files.event.defaultPrevented).toBe(true)
  })

  it('refuses a link dropped on a slider, a check box or a box that cannot be typed in (the browser would open it there)', () => {
    const parts: { name: string; part: Part }[] = [
      { name: 'range', part: Object.assign(new Part('INPUT'), { type: 'range' }) },
      { name: 'checkbox', part: Object.assign(new Part('INPUT'), { type: 'checkbox' }) },
      { name: 'color', part: Object.assign(new Part('INPUT'), { type: 'color' }) },
      { name: 'read-only text', part: Object.assign(new Part('INPUT'), { type: 'text', readOnly: true }) },
      { name: 'disabled text area', part: Object.assign(new Part('TEXTAREA'), { disabled: true }) }
    ]
    for (const { name, part } of parts) {
      installDropGuard(part)
      for (const type of ['dragover', 'drop'] as const) {
        const d = drag(type, ['text/uri-list'])
        part.dispatchEvent(d.event)
        expect(d.event.defaultPrevented, `${name} ${type}`).toBe(true)
        expect(d.dataTransfer.dropEffect, `${name} ${type}`).toBe('none')
      }
    }
    // A text box that can be typed in still takes the words: the relaxed rule did not close it.
    for (const box of [Object.assign(new Part('INPUT'), { type: 'url' }), new Part('TEXTAREA')]) {
      installDropGuard(box)
      const words = drag('drop', ['text/uri-list'])
      box.dispatchEvent(words.event)
      expect(words.event.defaultPrevented).toBe(false)
    }
  })

  it('listens after the drop areas (not in the capture phase) and comes off cleanly', () => {
    const calls: { type: string; capture: unknown }[] = []
    const target = {
      addEventListener: (type: string, _l: unknown, capture?: unknown) => calls.push({ type, capture }),
      removeEventListener: (type: string) => calls.push({ type: `-${type}`, capture: undefined })
    }
    const off = installDropGuard(target)
    expect(calls).toEqual([
      { type: 'dragover', capture: undefined },
      { type: 'drop', capture: undefined }
    ])
    off()
    expect(calls.map((c) => c.type)).toEqual(expect.arrayContaining(['-dragover', '-drop']))
  })
})

describe("the editor's page", () => {
  it('installs the guard on its document, once', () => {
    const main = readFileSync(join(root, 'src/renderer/src/main.tsx'), 'utf8')
    expect([...main.matchAll(/installDropGuard\(/g)]).toHaveLength(1)
    expect(main).toContain('installDropGuard(document)\n')
  })
})
