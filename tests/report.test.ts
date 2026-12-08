import { describe, expect, it } from 'vitest'
import {
  REPORT_ADDRESS,
  REPORT_EMAIL_MAX,
  REPORT_LOG_LINES,
  REPORT_MAX_BYTES,
  REPORT_MESSAGE_MAX,
  fitLog,
  isEmailShape,
  logCutNote,
  readReportInput,
  receiverSaidYes,
  reportBody,
  reportBytes,
  reportText,
  systemLabel
} from '@shared/report'

/*
 * Help > Report a Problem, the pure half (src/shared/report.ts): how the
 * page's input is read, the email's shape, the system line, the log fitted to
 * the size limit before the card shows it, the text Copy writes, and what
 * counts as the receiver's yes. Each guard was mutation-checked (the runner is
 * tests/output/_session-keep/beta-report-log/report-mutations.py).
 */

describe("the page's input, read as a stranger's", () => {
  it('trims and caps the message and keeps only the three fields', () => {
    const read = readReportInput({ message: `  ${'a'.repeat(REPORT_MESSAGE_MAX + 50)}  `, email: ' ana@example.com ', includeLog: true, log: ['made up'], address: 'https://elsewhere.example/' })
    expect(read.message).toHaveLength(REPORT_MESSAGE_MAX)
    expect(read.email).toBe('ana@example.com')
    expect(read.includeLog).toBe(true)
    expect(Object.keys(read).sort()).toEqual(['email', 'includeLog', 'message'])
  })

  it('reads a non-string as empty, and the log switch as on only when it is exactly true', () => {
    expect(readReportInput({ message: 42, email: ['x'], includeLog: 'yes' })).toEqual({ message: '', email: '', includeLog: false })
    expect(readReportInput(null)).toEqual({ message: '', email: '', includeLog: false })
    expect(readReportInput('a string')).toEqual({ message: '', email: '', includeLog: false })
    expect(readReportInput({ message: 'm', includeLog: 1 }).includeLog).toBe(false)
  })

  it('does not cut an over-long email into a shorter address: it stays too long, and is refused', () => {
    const long = `${'a'.repeat(REPORT_EMAIL_MAX)}@example.com`
    const read = readReportInput({ message: 'm', email: long })
    expect(read.email.length).toBeGreaterThan(REPORT_EMAIL_MAX)
    expect(isEmailShape(read.email)).toBe(false)
  })
})

describe("an email's shape", () => {
  it('takes one ordinary address', () => {
    for (const ok of ['ana@example.com', 'ana.b+beta@mail.example.co.uk', 'x_y@studio.in']) expect(isEmailShape(ok), ok).toBe(true)
  })
  it('refuses anything that is not one address', () => {
    for (const bad of ['', 'not an address', 'ana@', '@example.com', 'ana@example', 'ana@@example.com', 'ana@example.com, bo@example.com', 'ana @example.com', 'a@b.c', 'ana@example.com\nBcc: x@y.com']) {
      expect(isEmailShape(bad), JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('the system, in a person’s words', () => {
  it('names macOS by its version and chip, and Windows 10 or 11 by its build', () => {
    expect(systemLabel('darwin', '15.5.0', 'arm64')).toBe('macOS 15.5, Apple silicon')
    expect(systemLabel('darwin', '14.0.0', 'x64')).toBe('macOS 14, Intel')
    expect(systemLabel('win32', '10.0.22631', 'x64')).toBe('Windows 11, x64')
    expect(systemLabel('win32', '10.0.19045', 'x64')).toBe('Windows 10, x64')
    expect(systemLabel('win32', '10.0.22000', 'arm64')).toBe('Windows 11, arm64')
  })
})

describe('the log, fitted before the card shows it', () => {
  const version = '0.1.0-beta.1'
  const system = 'macOS 15.5, Apple silicon'

  it('keeps every line when they fit, and says none were left out', () => {
    const lines = Array.from({ length: REPORT_LOG_LINES }, (_, i) => `2026-12-03T10:00:00.000Z info app line ${i}`)
    expect(fitLog(lines, version, system)).toEqual({ lines, cut: 0 })
  })

  it('leaves the OLDEST lines out when they do not fit, and the body stays under the limit with the longest message and email', () => {
    const lines = Array.from({ length: REPORT_LOG_LINES }, (_, i) => `${String(i).padStart(4, '0')} ${'é'.repeat(1990)}`)
    const fitted = fitLog(lines, version, system)
    expect(fitted.cut).toBeGreaterThan(0)
    expect(fitted.cut + fitted.lines.length).toBe(REPORT_LOG_LINES)
    // The newest are kept, in order.
    expect(fitted.lines.at(-1)).toBe(lines.at(-1))
    expect(fitted.lines[0]).toBe(lines[fitted.cut])
    // The worst message and email: every character a control character, written \u0001 in the body (6 bytes each).
    const worst = reportBody(
      { message: '\u0001'.repeat(REPORT_MESSAGE_MAX), email: '\u0001'.repeat(REPORT_EMAIL_MAX), includeLog: true },
      version,
      system,
      fitted.lines
    )
    expect(reportBytes(worst)).toBeLessThanOrEqual(REPORT_MAX_BYTES)
    // And it is a tight fit: one more line would not be under the limit.
    expect(reportBytes({ ...worst, log: lines.slice(fitted.cut - 1) })).toBeGreaterThan(REPORT_MAX_BYTES)
  })

  it('says how many it left out in a plain sentence', () => {
    expect(logCutNote(12)).toBe('The oldest 12 lines were left out to keep the report small.')
  })
})

describe('the body and the text Copy writes', () => {
  it('sends the log only with the switch on', () => {
    const on = reportBody({ message: 'It froze.', email: '', includeLog: true }, '1.0.0', 'Windows 11, x64', ['a', 'b'])
    const off = reportBody({ message: 'It froze.', email: '', includeLog: false }, '1.0.0', 'Windows 11, x64', ['a', 'b'])
    expect(on).toEqual({ version: '1.0.0', system: 'Windows 11, x64', message: 'It froze.', email: '', log: ['a', 'b'] })
    expect(off.log).toEqual([])
  })

  it('writes the same fields as text, but never the email (the card points Copy at a public page)', () => {
    const text = reportText({ version: '1.0.0', system: 'Windows 11, x64', message: 'It froze.', email: 'ana@example.com', log: ['line one', 'line two'] })
    expect(text).toBe('What happened?\nIt froze.\n\nVersion: 1.0.0\nSystem: Windows 11, x64\n\nThe last lines of the log:\nline one\nline two\n')
    expect(text).not.toContain('ana@example.com')
    expect(text).not.toMatch(/Email/)
    expect(reportText({ version: 'v', system: 's', message: 'm', email: '', log: [] })).not.toMatch(/Email|log/)
  })
})

describe("the receiver's yes", () => {
  it('is only a 2xx carrying {"ok":true}', () => {
    expect(receiverSaidYes(200, '{"ok":true}')).toBe(true)
    expect(receiverSaidYes(201, '{"ok":true}')).toBe(true)
  })
  it('is not a 404 or 405 (the receiver not yet there), a page served with 200, or {"ok":false}', () => {
    expect(receiverSaidYes(404, '{"ok":true}')).toBe(false)
    expect(receiverSaidYes(405, '')).toBe(false)
    expect(receiverSaidYes(200, '<!doctype html><title>3dit</title>')).toBe(false)
    expect(receiverSaidYes(200, '{"ok":false}')).toBe(false)
    expect(receiverSaidYes(200, '{"ok":"true"}')).toBe(false)
    expect(receiverSaidYes(302, '{"ok":true}')).toBe(false)
  })
})

describe('where a report goes', () => {
  it('is the owner’s own site, over https, fixed in the app', () => {
    expect(REPORT_ADDRESS).toBe('https://3dit.meme/api/report')
  })
})
