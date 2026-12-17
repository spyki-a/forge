import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ErrorBoundary } from '../../src/renderer/src/components/ErrorBoundary'
import { PLAIN_FILE_GONE, SOMETHING_WENT_WRONG } from '@shared/errorText'

/*
 * The crash screen (docs/BETA.md R2 item 5): it showed the error's message and
 * React's component stack in a <pre>. Now a plain sentence; the stack goes to
 * the log only.
 */
/**
 * The boundary as React drives it: the error in its state, then
 * componentDidCatch with the component stack (where the old code stored the
 * stack it drew in a <pre>), then a render. setState is applied at once, as
 * React would before the next render.
 */
function crashed(error: Error): string {
  const boundary = new ErrorBoundary({ children: null })
  boundary.state = { error }
  boundary.setState = ((patch: object) => {
    boundary.state = { ...boundary.state, ...patch }
  }) as typeof boundary.setState
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  try {
    boundary.componentDidCatch(error, { componentStack: '\n    at Panel (/Users/someone/app/Panel.tsx:1:2)' } as never)
  } finally {
    log.mockRestore()
  }
  return renderToStaticMarkup(boundary.render() as React.ReactElement)
}

describe('the crash screen', () => {
  it('says what happened in plain words: no message, no folder, no stack', () => {
    const err = new Error("ENOENT: no such file or directory, open '/Users/someone/Movies/a.mov'")
    err.stack = `Error: ENOENT\n    at read (/Users/someone/app/index.js:1:2)`
    const html = crashed(err)
    expect(html).toContain('Something in the interface crashed')
    expect(html).toContain(PLAIN_FILE_GONE)
    for (const raw of ['ENOENT', 'someone', '    at ', '<pre']) expect(html, raw).not.toContain(raw)
    expect(crashed(new TypeError("Cannot read properties of undefined (reading 'x')"))).toContain(SOMETHING_WENT_WRONG)
  })

  it('logs the error and its stack for the log file', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const err = new Error('boom')
    new ErrorBoundary({ children: null }).componentDidCatch(err, { componentStack: '\n    at Panel' } as never)
    expect(log.mock.calls[0]).toContain(err)
    log.mockRestore()
  })
})

/*
 * The window's own boundary (App.tsx, the polish audit's round 1, item 5):
 * inside App, so the autosave, the menu and the keys live on under the card,
 * with a Save on the card and the editing keys stopped while it shows. The
 * Shelf's and the fold-out's boundaries pass nothing and keep the card as it was.
 */
type Element = { type: unknown; props: { children?: unknown; onClick?: () => void; [k: string]: unknown } }

/** Every element of a rendered tree, depth first. */
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!node || typeof node !== 'object' || !('props' in node)) return []
  const el = node as Element
  return [el, ...elements(el.props.children)]
}
const text = (el: Element): string =>
  elements(el)
    .flatMap((e) => (Array.isArray(e.props.children) ? e.props.children : [e.props.children]))
    .filter((c): c is string => typeof c === 'string')
    .join('')
const button = (tree: unknown, label: string): Element | undefined =>
  elements(tree).find((e) => e.type === 'button' && text(e) === label)

function boundary(props: Partial<ConstructorParameters<typeof ErrorBoundary>[0]> = {}): ErrorBoundary {
  const b = new ErrorBoundary({ children: null, ...props })
  b.state = { error: new Error('boom') }
  b.setState = ((patch: object) => {
    b.state = { ...b.state, ...patch }
  }) as typeof b.setState
  return b
}

describe('the window’s crash card', () => {
  it('has a Save that calls the save it was given', () => {
    let saved = 0
    const b = boundary({ onSave: () => saved++ })
    const save = button(b.render(), 'Save')
    expect(save).toBeDefined()
    save!.props.onClick!()
    expect(saved).toBe(1)
    expect(renderToStaticMarkup(b.render() as React.ReactElement)).toContain('>Save</button>')
  })

  it('a boundary given no save (the Shelf’s, the fold-out’s) has no Save', () => {
    const b = boundary()
    expect(button(b.render(), 'Save')).toBeUndefined()
    expect(button(b.render(), 'Try again')).toBeDefined()
    expect(renderToStaticMarkup(b.render() as React.ReactElement)).not.toContain('>Save</button>')
  })

  it('says when it shows and when Try again takes it away', () => {
    const told: boolean[] = []
    const b = boundary({ onCrashChange: (down) => told.push(down) })
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      b.componentDidCatch(new Error('boom'), { componentStack: '' } as never)
    } finally {
      log.mockRestore()
    }
    expect(told).toEqual([true])
    button(b.render(), 'Try again')!.props.onClick!()
    expect(told).toEqual([true, false])
    expect(b.state.error).toBeNull()
  })
})
