import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ErrorBoundary } from '../../src/renderer/src/components/ErrorBoundary'
import { PLAIN_FILE_GONE, SOMETHING_WENT_WRONG } from '@shared/errorText'

/*
 * The crash screen (docs/BETA.md R2 item 5): it showed the error's message and
 * React's component stack in a <pre>. Now a plain sentence; the stack goes to
 * the log only.
 */
function crashed(error: Error): string {
  const boundary = new ErrorBoundary({ children: null })
  boundary.state = { error }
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
