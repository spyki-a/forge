import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  REPORT_ADDRESS,
  REPORT_EMAIL_REFUSED,
  REPORT_MAX_BYTES,
  REPORT_MESSAGE_MAX,
  REPORT_EMAIL_MAX,
  REPORT_NEEDS_WORDS,
  REPORT_NOT_SENT,
  REPORT_TIMEOUT_MS,
  reportText,
  type ReportBody
} from '@shared/report'
import { PLAIN_NO_NETWORK, PLAIN_TOO_SLOW, plainError } from '@shared/errorText'
import { answerHead, copyReport, forgetReport, reportPreview, sendReport, type ReportDeps } from '../src/main/report'
import { flushLog, initLog, lastLogLines, wrapHandler, writeLog } from '../src/main/log'

/*
 * Help > Report a Problem, main's half (src/main/report.ts), with the network
 * and the clipboard stood in and, where the log matters, the REAL log writer
 * on a temp folder (never userData, never the settings file; the saved key is
 * made up). What it holds: nothing is sent when the card opens; Send sends
 * one request to the fixed address, no cookie, no key, no redirect followed,
 * with the lines the card showed and not anything the page hands over; a
 * failure is one of the app's own sentences and never carries the email or
 * the person's words into the log; the saved key and the home folder are in
 * no report.
 */

const scratch: string[] = []
afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

interface Call {
  url: string
  init: RequestInit
}

function deps(over: Partial<ReportDeps> & { answer?: () => Promise<Response> | Response } = {}): ReportDeps & { calls: Call[]; copied: string[] } {
  const calls: Call[] = []
  const copied: string[] = []
  const lines = ['2026-12-03T10:00:00.000Z info app 3dit 1.0.0 started', '2026-12-03T10:00:05.000Z error ipc render:start failed: The video engine could not finish this.']
  return {
    version: () => '1.0.0',
    system: () => 'macOS 15.5, Apple silicon',
    lines: () => [...lines],
    fetch: async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return over.answer ? over.answer() : new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } })
    },
    writeClipboard: (text: string) => void copied.push(text),
    ...over,
    calls,
    copied
  }
}

const sentBody = (call: Call): ReportBody => JSON.parse(String(call.init.body)) as ReportBody

beforeEach(() => forgetReport())

describe('opening the card', () => {
  it('reads main’s version, system and log lines, and sends nothing', () => {
    const d = deps()
    const preview = reportPreview(d)
    expect(preview).toEqual({ version: '1.0.0', system: 'macOS 15.5, Apple silicon', lines: d.lines(200), cut: 0 })
    expect(d.calls).toHaveLength(0)
    expect(d.copied).toHaveLength(0)
  })
})

describe('Send', () => {
  it('sends one request to the fixed address: POST, JSON, no cookie, no key, no redirect followed, a time limit', async () => {
    const d = deps()
    reportPreview(d)
    await expect(sendReport({ message: '  The export stopped at 40%.  ', email: 'ana@example.com', includeLog: true }, d)).resolves.toEqual({ ok: true })
    expect(d.calls).toHaveLength(1)
    const [call] = d.calls
    expect(call.url).toBe(REPORT_ADDRESS)
    expect(call.init.method).toBe('POST')
    expect(call.init.redirect).toBe('error')
    expect(call.init.credentials).toBe('omit')
    expect(call.init.headers).toEqual({ 'content-type': 'application/json' })
    expect(call.init.signal).toBeInstanceOf(AbortSignal)
    expect(sentBody(call)).toEqual({
      version: '1.0.0',
      system: 'macOS 15.5, Apple silicon',
      message: 'The export stopped at 40%.',
      email: 'ana@example.com',
      log: d.lines(200)
    })
    expect(REPORT_TIMEOUT_MS).toBe(15_000)
  })

  it('sends the lines the card SHOWED, never what the page hands over, and never to an address the page names', async () => {
    let lines = ['shown line one', 'shown line two']
    const d = deps({ lines: () => [...lines] })
    const shown = reportPreview(d).lines
    // The log grows after the card opened: what goes is still what was shown.
    lines = [...lines, 'written after the card opened']
    await sendReport({ message: 'It froze.', email: '', includeLog: true, log: ['made up by a page'], lines: ['made up'], address: 'https://elsewhere.example/', url: 'https://elsewhere.example/' }, d)
    expect(d.calls.map((c) => c.url)).toEqual([REPORT_ADDRESS])
    const body = sentBody(d.calls[0])
    expect(body.log).toEqual(shown)
    expect(Object.keys(body).sort()).toEqual(['email', 'log', 'message', 'system', 'version'])
    expect(JSON.stringify(body)).not.toMatch(/made up|elsewhere|written after/)
  })

  it('sends no log with the switch off', async () => {
    const d = deps()
    reportPreview(d)
    await sendReport({ message: 'It froze.', email: '', includeLog: false }, d)
    expect(sentBody(d.calls[0]).log).toEqual([])
  })

  it('refuses an empty message and an email that is not one address BEFORE anything is sent, naming neither', async () => {
    const d = deps()
    reportPreview(d)
    await expect(sendReport({ message: '   ', email: '', includeLog: true }, d)).rejects.toThrow(REPORT_NEEDS_WORDS)
    const refusal = sendReport({ message: 'It froze.', email: 'jane.doe at example.com', includeLog: true }, d)
    await expect(refusal).rejects.toThrow(REPORT_EMAIL_REFUSED)
    await refusal.catch((err: Error) => {
      expect(err.message).toBe(REPORT_EMAIL_REFUSED)
      expect(err.message).not.toMatch(/jane|example/)
    })
    expect(d.calls).toHaveLength(0)
  })

  it('reads a 404, a 405, a page served with 200 and {"ok":false} as "could not be sent", never a crash', async () => {
    const answers = [
      () => new Response('Not found', { status: 404 }),
      () => new Response('', { status: 405 }),
      () => new Response('<!doctype html><title>3dit</title>', { status: 200 }),
      () => new Response('{"ok":false}', { status: 429 }),
      () => new Response('{"ok":false}', { status: 200 })
    ]
    for (const answer of answers) {
      const d = deps({ answer })
      reportPreview(d)
      const sent = sendReport({ message: 'It froze.', email: '', includeLog: true }, d)
      await expect(sent).rejects.toThrow(REPORT_NOT_SENT)
      // On screen it is the sentence itself, no address and no status.
      const shown = await sent.catch((err: unknown) => plainError(err))
      expect(shown).toBe(REPORT_NOT_SENT)
      expect(shown).not.toMatch(/3dit\.meme|40\d|https?:/)
    }
  })

  it('says no network, too slow, or could not be sent for a request that never got an answer', async () => {
    const offline = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND 3dit.meme'), { code: 'ENOTFOUND' }) })
    const redirect = Object.assign(new TypeError('fetch failed'), { cause: new Error('unexpected redirect') })
    for (const [err, sentence] of [
      [offline, PLAIN_NO_NETWORK],
      [redirect, REPORT_NOT_SENT]
    ] as const) {
      const d = deps({ fetch: async () => Promise.reject(err) })
      reportPreview(d)
      await expect(sendReport({ message: 'It froze.', email: '', includeLog: true }, d)).rejects.toThrow(sentence)
    }
    // The time limit: a receiver that never answers is given up on, and said as too slow.
    const d = deps({
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise<Response>((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))
    })
    reportPreview(d)
    await expect(sendReport({ message: 'It froze.', email: '', includeLog: true }, d)).rejects.toThrow(PLAIN_TOO_SLOW)
  })

  it('stays under the size limit with the longest message and email and a log that had to be cut', async () => {
    const long = Array.from({ length: 200 }, (_, i) => `${i} ${'x'.repeat(1990)}`)
    const d = deps({ lines: () => long })
    const preview = reportPreview(d)
    expect(preview.cut).toBeGreaterThan(0)
    await sendReport({ message: '\u0001'.repeat(REPORT_MESSAGE_MAX + 100), email: '', includeLog: true }, d)
    const body = String(d.calls[0].init.body)
    expect(Buffer.byteLength(body, 'utf8')).toBeLessThanOrEqual(REPORT_MAX_BYTES)
    expect((JSON.parse(body) as ReportBody).log).toEqual(preview.lines)
    expect(REPORT_EMAIL_MAX).toBe(200)
  })
})

describe('a card that was shown no log', () => {
  it('sends nothing and copies nothing when the card had no preview: the log is never read fresh for a Send', async () => {
    let read = 0
    const d = deps({ lines: () => (read++, ['a line nobody was shown']) })
    await expect(sendReport({ message: 'It froze.', email: '', includeLog: true }, d)).rejects.toThrow(REPORT_NOT_SENT)
    await expect(copyReport({ message: 'It froze.', email: '', includeLog: true }, d)).rejects.toThrow(REPORT_NOT_SENT)
    expect(d.calls).toHaveLength(0)
    expect(d.copied).toHaveLength(0)
    expect(read).toBe(0)
    // The person's own refusals still come first.
    await expect(sendReport({ message: '  ', email: '', includeLog: true }, d)).rejects.toThrow(REPORT_NEEDS_WORDS)
  })

  it('does not reuse an earlier opening’s lines when this opening’s read failed', async () => {
    const d = deps()
    reportPreview(d)
    const failing = deps({ lines: () => { throw new Error('the log could not be read') } })
    expect(() => reportPreview(failing)).toThrow()
    await expect(sendReport({ message: 'It froze.', email: '', includeLog: true }, failing)).rejects.toThrow(REPORT_NOT_SENT)
    expect(failing.calls).toHaveLength(0)
  })
})

describe('one send at a time', () => {
  it('refuses a second Send while the first is out, and takes one again after its answer', async () => {
    let release: (r: Response) => void = () => undefined
    const d = deps({ answer: () => new Promise<Response>((r) => (release = r)) })
    reportPreview(d)
    const first = sendReport({ message: 'It froze.', email: '', includeLog: true }, d)
    await expect(sendReport({ message: 'It froze.', email: '', includeLog: true }, d)).rejects.toThrow(REPORT_NOT_SENT)
    await Promise.resolve()
    expect(d.calls).toHaveLength(1)
    release(new Response('{"ok":true}', { status: 200 }))
    await expect(first).resolves.toEqual({ ok: true })
    const again = deps()
    await expect(sendReport({ message: 'It froze.', email: '', includeLog: true }, again)).resolves.toEqual({ ok: true })
    expect(again.calls).toHaveLength(1)
  })

  it('reads no more than 4 KB of an answer, however long the receiver goes on', async () => {
    let pulled = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        if (pulled > 1000) controller.close()
        else controller.enqueue(new Uint8Array(1024).fill(32))
      }
    })
    const head = await answerHead(new Response(stream))
    expect(head.length).toBe(4096)
    expect(pulled).toBeLessThan(10)
    expect(await answerHead(new Response('{"ok":true}'))).toBe('{"ok":true}')
  })
})

describe('Copy', () => {
  it('puts the same report on the clipboard, and sends nothing', async () => {
    const d = deps()
    const preview = reportPreview(d)
    await copyReport({ message: 'It froze.', email: 'ana@example.com', includeLog: true, log: ['made up'] }, d)
    expect(d.calls).toHaveLength(0)
    expect(d.copied).toEqual([
      reportText({ version: '1.0.0', system: 'macOS 15.5, Apple silicon', message: 'It froze.', email: 'ana@example.com', log: preview.lines })
    ])
    // The email typed is for the receiver only: the copied text never holds it (the owner's answer of 2026-12-08).
    expect(d.copied[0]).not.toContain('ana@example.com')
    expect(d.copied[0]).toContain('It froze.')
  })
})

describe('what never reaches a report or the log', () => {
  let dir = ''
  const KEY = 'made-up-saved-key-q7w8'
  const HOME = '/Users/jana'

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-report-log-'))
    scratch.push(dir)
    initLog({ dir, home: HOME, secrets: () => [KEY] })
  })
  afterEach(() => flushLog())

  it('the saved key, the home folder and the file name: the report’s lines are the log’s, read back clean', async () => {
    writeLog('error', 'app', `model ask failed with ${KEY} at ${HOME}/Movies/Bride 5:30pm.mov`)
    flushLog()
    // A line that reached the file some other way (an older build): the read-back takes them out too.
    appendFileSync(join(dir, 'main.log'), `2026-12-03T10:00:00.000Z error app raw ${KEY} in C:\\Users\\Jana\\AppData\n`)
    const d = deps({ lines: (n) => lastLogLines(n) })
    const preview = reportPreview(d)
    expect(preview.lines.length).toBeGreaterThanOrEqual(2)
    await sendReport({ message: 'It froze.', email: '', includeLog: true }, d)
    await copyReport({ message: 'It froze.', email: '', includeLog: true }, d)
    for (const text of [preview.lines.join('\n'), String(d.calls[0].init.body), d.copied[0]]) {
      expect(text).not.toContain(KEY)
      expect(text).not.toMatch(/\/Users\/jana|Users\\+Jana/i)
      // Since 2026-12-08 the file's name goes too (withoutFileNames); the line is still there, with its extension.
      expect(text).not.toContain('Bride')
      expect(text).toContain('at [file].mov')
    }
  })

  it('the key of a bot, pasted into the words with BotFather’s whole message: Send and Copy both leave it out', async () => {
    const bot = `7123456789:${'A'.repeat(35)}`
    const d = deps()
    reportPreview(d)
    const input = { message: `It says my key is wrong:\nUse this token to access the HTTP API:\n${bot}`, email: '', includeLog: true }
    await sendReport(input, d)
    await copyReport(input, d)
    for (const text of [String(d.calls[0].init.body), d.copied[0]]) {
      expect(text).not.toContain('A'.repeat(35))
      expect(text).toContain('[key]')
      expect(text).toContain('It says my key is wrong')
    }
  })

  it('the email and the person’s words: a failed Send through the channel wrapper writes only the app’s sentence', async () => {
    reportPreview(deps())
    const send = wrapHandler('report:send', (_e: unknown, input: unknown) => sendReport(input, deps({ answer: () => new Response('', { status: 404 }) })))
    const refuse = wrapHandler('report:send', (_e: unknown, input: unknown) => sendReport(input, deps()))
    await expect(send({}, { message: 'My wedding film for Priya froze', email: 'priya.r@example.com', includeLog: true })).rejects.toThrow(REPORT_NOT_SENT)
    await expect(refuse({}, { message: 'My wedding film for Priya froze', email: 'priya.r at example', includeLog: true })).rejects.toThrow(REPORT_EMAIL_REFUSED)
    flushLog()
    const log = readFileSync(join(dir, 'main.log'), 'utf8')
    expect(log).toContain(`report:send failed: ${REPORT_NOT_SENT}`)
    expect(log).toContain(`report:send failed: ${REPORT_EMAIL_REFUSED}`)
    expect(log).not.toMatch(/priya|wedding/i)
  })
})
