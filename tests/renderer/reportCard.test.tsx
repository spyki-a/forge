import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  REPORT_CANCEL,
  REPORT_CLOSE,
  REPORT_EMAIL_REFUSED,
  REPORT_INCLUDE_LOG,
  REPORT_LOG_EMPTY,
  REPORT_NOT_SENT,
  REPORT_SENT,
  REPORT_SHOWN_LINE,
  canSendReport,
  emailRefusal,
  logCutNote,
  type ReportPreview
} from '@shared/report'
import { ReportCard, ReportProblem, dropReportDraft, reportDraft, type ReportCardProps } from '../../src/renderer/src/components/ReportProblem'

/*
 * Help > Report a Problem…'s card, each face rendered (ReportCard holds no
 * state, so every face is a set of props): the report shown under the line
 * that nothing is sent until Send, the log box going with its switch, Send
 * live only with words written, the failure's plain line with Copy still
 * there, and Close once sent. And the stateful half: opening calls main's
 * preview only; Send is the one place a report is sent.
 */

const PREVIEW: ReportPreview = { version: '1.0.0', system: 'macOS 15.5, Apple silicon', lines: ['first log line', 'second log line'], cut: 0 }
const noop = (): void => undefined

function card(over: Partial<ReportCardProps> = {}): string {
  return renderToStaticMarkup(
    createElement(ReportCard, {
      preview: PREVIEW,
      message: '',
      email: '',
      includeLog: true,
      status: 'idle',
      error: null,
      copied: false,
      onMessage: noop,
      onEmail: noop,
      onIncludeLog: noop,
      onSend: noop,
      onCopy: noop,
      onClose: noop,
      ...over
    })
  )
}

const text = (markup: string): string => markup.replace(/<[^>]+>/g, '\n').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
const lines = (markup: string): string[] => text(markup).split('\n').map((l) => l.trim()).filter(Boolean)
const sendButton = (markup: string): string => /<button[^>]*data-report-send=""[^>]*>/.exec(markup)![0]

describe('the card’s faces', () => {
  it('shows the report as it will go, under the line that nothing is sent until Send', () => {
    const markup = card()
    const shown = lines(markup)
    expect(shown).toContain(REPORT_SHOWN_LINE)
    expect(shown).toEqual(expect.arrayContaining(['Version', '1.0.0', 'System', 'macOS 15.5, Apple silicon', REPORT_INCLUDE_LOG]))
    expect(markup).toContain('first log line\nsecond log line')
    expect(markup).toMatch(/role="switch" aria-checked="true" data-report-include-log=""/)
  })

  it('takes the log out of the box with the switch off', () => {
    const markup = card({ includeLog: false })
    expect(markup).not.toContain('first log line')
    expect(markup).not.toContain('data-report-log')
    expect(markup).toMatch(/aria-checked="false" data-report-include-log=""/)
  })

  it('says when the log was cut to fit, before anything is sent, and when it is empty', () => {
    expect(lines(card({ preview: { ...PREVIEW, cut: 12 } })).join(' ')).toContain(logCutNote(12))
    expect(lines(card({ preview: { ...PREVIEW, lines: [] } }))).toContain(REPORT_LOG_EMPTY)
  })

  it('has Send live only with words written, and not while a send is out', () => {
    expect(sendButton(card())).toContain('disabled=""')
    expect(sendButton(card({ message: '   ' }))).toContain('disabled=""')
    expect(sendButton(card({ message: 'It froze.' }))).not.toContain('disabled=""')
    expect(sendButton(card({ message: 'It froze.', status: 'sending' }))).toContain('disabled=""')
    expect(canSendReport('It froze.', false)).toBe(true)
    expect(canSendReport('', false)).toBe(false)
  })

  it('has Send dead while the card shows no report: a report carries only lines the card showed', () => {
    expect(sendButton(card({ preview: null, message: 'It froze.' }))).toContain('disabled=""')
    expect(sendButton(card({ preview: null, message: 'It froze.', error: REPORT_NOT_SENT }))).toContain('disabled=""')
  })

  it('keeps Cancel, Copy and Send on screen: the card does not scroll, the log box gives up height, nothing else does', () => {
    const markup = card({ preview: { ...PREVIEW, cut: 12 }, message: 'It froze.', error: REPORT_NOT_SENT, copied: true })
    const opening = (attr: string): string => {
      const found = [...markup.matchAll(new RegExp(`<[a-z]+[^>]*${attr}[^>]*>`, 'g'))]
      expect(found, attr).toHaveLength(1)
      return found[0][0]
    }
    const classes = (tag: string): string[] => /class="([^"]*)"/.exec(tag)![1].split(/\s+/)
    const cardClasses = classes(opening('data-report-card="idle"'))
    expect(cardClasses).toEqual(expect.arrayContaining(['flex', 'flex-col', 'max-h-full', 'overflow-hidden']))
    expect(cardClasses).not.toContain('overflow-y-auto')
    expect(classes(opening('data-report-preview=""'))).toContain('min-h-0')
    expect(classes(opening('data-report-log=""'))).toEqual(expect.arrayContaining(['min-h-0', 'overflow-y-auto']))
    for (const attr of ['data-report-buttons=""', 'data-report-error=""', 'data-report-cut=""', 'data-report-message=""']) {
      const tag = attr === 'data-report-message=""' ? /<label[^>]*>(?=<span[^>]*>What happened\?)/.exec(markup)![0] : opening(attr)
      expect(classes(tag), attr).toContain('shrink-0')
    }
    // It is a dialog, named by its title, and the words box takes the keys first.
    expect(markup).toMatch(/role="dialog" aria-modal="true" aria-labelledby="report-title"/)
    expect(markup).toMatch(/<h2 id="report-title"/)
    expect(opening('data-report-message=""')).toMatch(/autofocus|autoFocus/i)
  })

  it('after a failure: the plain sentence, and Copy still there', () => {
    const shown = lines(card({ message: 'It froze.', error: REPORT_NOT_SENT }))
    expect(shown).toContain(REPORT_NOT_SENT)
    expect(shown).toContain('Copy')
    expect(shown).toContain(REPORT_CANCEL)
  })

  it('after a send: "Sent. Thank you." and Close', () => {
    const shown = lines(card({ status: 'sent' }))
    expect(shown).toContain(REPORT_SENT)
    expect(shown).toContain(REPORT_CLOSE)
    expect(shown).not.toContain(REPORT_CANCEL)
  })

  it('refuses an email that is not one address on the card, and passes an empty one', () => {
    expect(emailRefusal('not an address')).toBe(REPORT_EMAIL_REFUSED)
    expect(emailRefusal('')).toBeNull()
    expect(emailRefusal('  ana@example.com ')).toBeNull()
  })
})

describe('the card opens no link (the owner’s decision of 2026-12-08: the repository goes private)', () => {
  const source = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'components', 'ReportProblem.tsx'), 'utf8')
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('no face has a line to a GitHub page, or any link or extra button', () => {
    for (const over of [{ preview: null }, {}, { error: REPORT_NOT_SENT }, { copied: true }, { status: 'sent' as const }, { preview: null, error: REPORT_NOT_SENT }]) {
      const markup = card(over)
      expect(markup, JSON.stringify(over)).not.toMatch(/GitHub|github\.com|data-report-issues/i)
      expect(markup, JSON.stringify(over)).not.toMatch(/<a\b|href=/)
    }
  })

  it('the failure’s sentence is the one it was before the GitHub line: Copy, and send it another way', () => {
    expect(REPORT_NOT_SENT).toBe('The report could not be sent. Press Copy to keep it, and send it another way.')
  })

  it('has no window.open by any spelling, no openExternal and no href', () => {
    expect([...code.matchAll(/\bwindow\s*(?:\.|\[)\s*['"`]?open\b/g)]).toHaveLength(0)
    expect([...source.matchAll(/openExternal|href=/g)]).toHaveLength(0)
  })
})

describe("the harness's made-up log lines (src/renderer/src/harness/census.ts)", () => {
  it('are in the shape the log writes: the file-name rule and the rest leave every one unchanged', async () => {
    const { REPORT_HARNESS_LINES, REPORT_HARNESS_LONG_LINES } = await import('../../src/renderer/src/harness/census')
    const { redactText } = await import('@shared/logText')
    expect(REPORT_HARNESS_LONG_LINES).toHaveLength(200)
    for (const line of [...REPORT_HARNESS_LINES, ...REPORT_HARNESS_LONG_LINES]) expect(redactText(line, { home: '', secrets: [] }), line).toBe(line)
    // Still the tallest face: lines of real length.
    expect(Math.max(...REPORT_HARNESS_LONG_LINES.map((line) => line.length))).toBeGreaterThan(300)
  })
})

describe('the card’s own calls to main', () => {
  const source = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'components', 'ReportProblem.tsx'), 'utf8')

  it('opening asks for the preview only; Send is the one place a report is sent, after the email is checked', () => {
    expect([...source.matchAll(/window\.forge\s*\.reportPreview\(\)/g)]).toHaveLength(1)
    const sends = [...source.matchAll(/window\.forge\s*\.sendReport\(/g)]
    expect(sends).toHaveLength(1)
    const sendFn = source.indexOf('const send = (): void => {')
    const copyFn = source.indexOf('const copy = (): void => {')
    expect(sendFn).toBeGreaterThan(0)
    expect(sends[0].index!).toBeGreaterThan(sendFn)
    expect(sends[0].index!).toBeLessThan(copyFn)
    expect(source.indexOf('emailRefusal(email)', sendFn)).toBeLessThan(sends[0].index!)
    // The page hands main its three values, never a log or an address; Copy hands it no email at all (the copied text may be pasted anywhere).
    expect([...source.matchAll(/\.sendReport\(\{ message, email, includeLog \}\)/g)]).toHaveLength(1)
    expect([...source.matchAll(/\.copyReport\(\{ message, email: '', includeLog \}\)/g)]).toHaveLength(1)
    expect([...source.matchAll(/\.copyReport\(/g)]).toHaveLength(1)
  })
})

/*
 * At 911x430, a small Windows laptop's page, the buttons were drawn over the
 * log and its switch. How it is laid out there is a browser's to show (seen in
 * Chromium 149 at 430, 599, 601, 652 and 872 px); what is held is which parts scroll.
 */
describe('in a window too short for the whole card', () => {
  it('what is filled in and shown scrolls; the title, what a press answers and the buttons never do', () => {
    const markup = card({ error: 'It could not be sent', copied: true, message: 'x' })
    const from = markup.indexOf('<div class="contents short:')
    expect(from).toBeGreaterThan(markup.indexOf('id="report-title"'))
    expect(markup.slice(from, markup.indexOf('>', from))).toMatch(/ short:flex short:min-h-0 [^"]*short:overflow-y-auto/)
    // Its own end: the tag that closes it.
    let deep = 0
    const to = [...markup.slice(from).matchAll(/<(\/?)div\b/g)].find((tag) => (deep += tag[1] ? -1 : 1) === 0)!.index + from
    for (const part of ['data-report-message', 'data-report-email', 'data-report-preview', 'data-report-include-log', 'data-report-log']) {
      expect(markup.indexOf(part), part).toBeGreaterThan(from)
      expect(markup.indexOf(part), part).toBeLessThan(to)
    }
    for (const part of ['data-report-error', 'data-report-buttons', 'data-report-send']) expect(markup.indexOf(part), part).toBeGreaterThan(to)
    // `contents` in every other window, so the card is laid out there as it always was.
    const styles = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'styles.css'), 'utf8')
    expect([...styles.matchAll(/^@custom-variant short \(@media \(max-height: 600px\)\);$/gm)]).toHaveLength(1)
  })
})

/*
 * The words typed are kept while the app runs (the polish audit's round 1,
 * item 16): Escape and the X close the card as before, and the words are back
 * when it opens again; Cancel and a report sent empty them.
 */
describe('the draft', () => {
  type Element = { type: unknown; props: { children?: unknown; onClick?: (e: { detail: number }) => void; [k: string]: unknown } }
  /** A press with the keyboard: no burst of clicks to wait for (that is settingsWindow.test.tsx's). */
  const KEY = { detail: 0 }
  const elements = (node: unknown): Element[] => {
    if (Array.isArray(node)) return node.flatMap(elements)
    if (!node || typeof node !== 'object' || !('props' in node)) return []
    const el = node as Element
    return [el, ...elements(el.props.children)]
  }
  const source = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'components', 'ReportProblem.tsx'), 'utf8')

  it('opens with the words typed before it was closed', () => {
    reportDraft.message = 'The export stopped at 80 percent'
    reportDraft.email = 'me@example.com'
    try {
      const markup = renderToStaticMarkup(createElement(ReportProblem, { onClose: noop }))
      expect(markup).toMatch(/<textarea[^>]*data-report-message=""[^>]*>The export stopped at 80 percent<\/textarea>/)
      expect(markup).toMatch(/data-report-email=""[^>]*value="me@example.com"/)
    } finally {
      dropReportDraft()
    }
    // And empty once dropped.
    expect(renderToStaticMarkup(createElement(ReportProblem, { onClose: noop }))).toMatch(/<textarea[^>]*data-report-message=""[^>]*><\/textarea>/)
  })

  it('Cancel calls its own press; the X calls close (the draft stays); with no Cancel press given, Cancel is close', () => {
    const pressed: string[] = []
    const tree = ReportCard({ ...cardProps(), onClose: () => pressed.push('close'), onCancel: () => pressed.push('cancel') })
    const buttons = elements(tree).filter((e) => e.type === 'button')
    buttons.find((b) => b.props['aria-label'] === REPORT_CLOSE)!.props.onClick!(KEY)
    buttons.find((b) => b.props.children === REPORT_CANCEL)!.props.onClick!(KEY)
    expect(pressed).toEqual(['close', 'cancel'])
    const plain = elements(ReportCard({ ...cardProps(), onClose: () => pressed.push('close') })).filter((e) => e.type === 'button')
    plain.find((b) => b.props.children === REPORT_CANCEL)!.props.onClick!(KEY)
    expect(pressed.at(-1)).toBe('close')
  })

  it('the card keeps the draft as it is typed, drops it on Cancel and on a report sent, and nowhere else', () => {
    expect([...source.matchAll(/reportDraft\.message = text/g)]).toHaveLength(1)
    // The box shows what is sent: a key goes from the words as they are typed (main takes it out again, report.ts).
    expect(source).toMatch(/onMessage=\{\(typed\) => \{\s*(?:\/\/[^\n]*\n\s*)?const text = withoutKeys\(typed\)\s*setMessage\(text\)\s*reportDraft\.message = text/)
    expect([...source.matchAll(/reportDraft\.email = text/g)]).toHaveLength(1)
    // Two drops: the Cancel press and the report sent (the function's own line is not a call).
    const drops = [...source.matchAll(/(?<!function )dropReportDraft\(\)/g)]
    expect(drops).toHaveLength(2)
    const sent = source.indexOf("setStatus('sent')")
    const failed = source.indexOf(".catch((err: unknown) => {", sent)
    expect(drops.some((d) => d.index! > sent && d.index! < failed)).toBe(true)
    expect(source).toMatch(/onCancel=\{\(\) => \{\s*dropReportDraft\(\)\s*onClose\(\)\s*\}\}/)
    // Escape still closes, as before: no drop there.
    expect(source).toMatch(/if \(e\.key === 'Escape'\) \{\s*\/\/[^\n]*\n\s*e\.preventDefault\(\)\s*\n\s*onClose\(\)/)
  })
})

function cardProps(): ReportCardProps {
  return {
    preview: PREVIEW,
    message: '',
    email: '',
    includeLog: true,
    status: 'idle',
    error: null,
    copied: false,
    onMessage: noop,
    onEmail: noop,
    onIncludeLog: noop,
    onSend: noop,
    onCopy: noop,
    onClose: noop
  }
}
