import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  REPORT_CANCEL,
  REPORT_CLOSE,
  REPORT_EMAIL_REFUSED,
  REPORT_INCLUDE_LOG,
  REPORT_ISSUES_ADDRESS,
  REPORT_ISSUES_LINK,
  REPORT_ISSUES_PUBLIC,
  REPORT_LOG_EMPTY,
  REPORT_NOT_SENT,
  REPORT_SENT,
  REPORT_SHOWN_LINE,
  canSendReport,
  emailRefusal,
  logCutNote,
  type ReportPreview
} from '@shared/report'
import { linkToOpen } from '@shared/windowGuard'
import { ReportCard, openIssuesPage, type ReportCardProps } from '../../src/renderer/src/components/ReportProblem'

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
    for (const attr of ['data-report-buttons=""', 'data-report-error=""', 'data-report-cut=""', 'data-report-message=""', 'data-report-issues-line=""']) {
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

describe("the link to the project's issues page (the owner's answer of 2026-12-08)", () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows in every face but after a send that worked: before the report arrives, idle, after a failure, with Copied', () => {
    expect(lines(card({ status: 'sent' as const }))).not.toContain(REPORT_ISSUES_LINK)
    expect(lines(card({ status: 'sent' as const }))).not.toContain(REPORT_ISSUES_PUBLIC)
    for (const over of [{ preview: null }, {}, { error: REPORT_NOT_SENT }, { copied: true }, { preview: null, error: REPORT_NOT_SENT }]) {
      const markup = card(over)
      const shown = lines(markup)
      expect(shown, JSON.stringify(over)).toContain(REPORT_ISSUES_LINK)
      expect(shown, JSON.stringify(over)).toContain(REPORT_ISSUES_PUBLIC)
      // The first sentence is the link, a button the page presses, not an <a> that would try to leave the editor.
      expect(markup).toMatch(new RegExp(`<button type="button" data-report-issues=""[^>]*>${REPORT_ISSUES_LINK.replace(/'/g, '(?:&#x27;|&#39;|\')').replace(/\./g, '\\.')}</button>`))
      expect(markup).not.toMatch(/<a\b/)
    }
    // The failure's sentence points at the same page.
    expect(REPORT_NOT_SENT).toMatch(/GitHub page/)
  })

  it('opens the fixed https address, through window.open only, which the window guard lets through', () => {
    expect(REPORT_ISSUES_ADDRESS).toBe('https://github.com/spyki-a/forge/issues')
    expect(linkToOpen(REPORT_ISSUES_ADDRESS)).toBe(REPORT_ISSUES_ADDRESS)
    const opened: unknown[][] = []
    vi.stubGlobal('window', { open: (...args: unknown[]) => opened.push(args) })
    openIssuesPage()
    expect(opened).toEqual([[REPORT_ISSUES_ADDRESS, '_blank', 'noopener,noreferrer']])
  })

  it('is the card\'s only window.open, and its address is the constant, never one from props or the network', () => {
    const source = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'components', 'ReportProblem.tsx'), 'utf8')
    const opens = [...source.matchAll(/window\.open\(([^,)]*)/g)]
    expect(opens).toHaveLength(1)
    expect(opens[0][1].trim()).toBe('REPORT_ISSUES_ADDRESS')
    // Nor an open reached another way: window['open'], or window.open held in a name and called later.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect([...code.matchAll(/\bwindow\s*(?:\.|\[)\s*['"`]?open\b/g)]).toHaveLength(1)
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
    // The page hands main its three values, never a log or an address; Copy hands it no email at all (the copied text is for a public page).
    expect([...source.matchAll(/\.sendReport\(\{ message, email, includeLog \}\)/g)]).toHaveLength(1)
    expect([...source.matchAll(/\.copyReport\(\{ message, email: '', includeLog \}\)/g)]).toHaveLength(1)
    expect([...source.matchAll(/\.copyReport\(/g)]).toHaveLength(1)
  })
})
