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
import { ReportCard, type ReportCardProps } from '../../src/renderer/src/components/ReportProblem'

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
    // The page hands main its three values, never a log or an address.
    expect([...source.matchAll(/\.(?:sendReport|copyReport)\(\{ message, email, includeLog \}\)/g)]).toHaveLength(2)
  })
})
