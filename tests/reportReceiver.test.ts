import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanMessage, formatLine, LOG_LINE_MAX } from '../src/shared/logText'
import { fitLog, isEmailShape, REPORT_EMAIL_MAX, REPORT_LOG_LINES, REPORT_MAX_BYTES, REPORT_MESSAGE_MAX, reportBody, reportBytes } from '../src/shared/report'

/*
 * The report receiver (cloud/report/functions/api/report.js): the Cloudflare
 * Pages Function the owner adds to their site, tested as the plain exported
 * function it is, with a made-up KV and made-up requests. Nothing is deployed
 * and nothing contacts Cloudflare. Mutation-checked: the runner is
 * tests/output/_session-keep/beta-report-log/report-mutations.py.
 */

// A plain JavaScript file outside the TypeScript project: imported by a name the compiler does not follow.
const RECEIVER = '../cloud/report/functions/api/report.js'
type OnRequest = (context: { request: Request; env: { REPORTS: FakeKv; RATE_SALT?: string } }) => Promise<Response>
const { onRequest } = (await import(/* @vite-ignore */ RECEIVER)) as { onRequest: OnRequest }

class FakeKv {
  store = new Map<string, { value: string; ttl?: number }>()
  async get(key: string): Promise<string | null> {
    return this.store.get(key)?.value ?? null
  }
  async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    this.store.set(key, { value, ttl: options?.expirationTtl })
  }
  reports(): [string, { value: string; ttl?: number }][] {
    return [...this.store].filter(([k]) => k.startsWith('report:'))
  }
  counters(): [string, { value: string; ttl?: number }][] {
    return [...this.store].filter(([k]) => k.startsWith('rate:'))
  }
}

const REPORT = { version: '0.1.0-beta.1', system: 'macOS 15.5, Apple silicon', message: 'The export stopped at 40%.', email: 'ana@example.com', log: ['line one', 'line two'] }

function post(body: string, ip = '203.0.113.7', headers: Record<string, string> = {}): Request {
  return new Request('https://3dit.meme/api/report', { method: 'POST', body, headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...headers } })
}

async function ask(kv: FakeKv, request: Request): Promise<{ status: number; body: unknown }> {
  const response = await onRequest({ request, env: { REPORTS: kv } })
  return { status: response.status, body: await response.json() }
}

describe('the receiver', () => {
  it('takes a report, answers {"ok":true}, keeps it 180 days under report:<time>:<random>', async () => {
    const kv = new FakeKv()
    expect(await ask(kv, post(JSON.stringify(REPORT)))).toEqual({ status: 200, body: { ok: true } })
    const reports = kv.reports()
    expect(reports).toHaveLength(1)
    const [key, { value, ttl }] = reports[0]
    expect(key).toMatch(/^report:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z:[0-9a-f-]{36}$/)
    expect(ttl).toBe(180 * 24 * 60 * 60)
    const kept = JSON.parse(value) as Record<string, unknown>
    expect(kept).toMatchObject(REPORT)
  })

  it('answers anything but POST with 405, and stores nothing', async () => {
    const kv = new FakeKv()
    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
      const res = await ask(kv, new Request('https://3dit.meme/api/report', { method }))
      expect(res, method).toEqual({ status: 405, body: { ok: false } })
    }
    expect(kv.store.size).toBe(0)
  })

  it('refuses a body over 64 KB with 413, by its length and by what it actually holds', async () => {
    const kv = new FakeKv()
    const big = JSON.stringify({ ...REPORT, message: 'x'.repeat(70 * 1024) })
    expect(await ask(kv, post(big))).toEqual({ status: 413, body: { ok: false } })
    // A sender that lies about the length (or sends none) is cut off by what arrives.
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 80; i++) controller.enqueue(new Uint8Array(1024).fill(120))
        controller.close()
      }
    })
    const lying = new Request('https://3dit.meme/api/report', { method: 'POST', body: stream, headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.8' }, duplex: 'half' } as RequestInit)
    expect(await ask(kv, lying)).toEqual({ status: 413, body: { ok: false } })
    expect(kv.reports()).toHaveLength(0)
    // Exactly 64 KB is taken as a size (it is not a report, so 400).
    expect((await ask(kv, post(' '.repeat(64 * 1024)))).status).toBe(400)
  })

  it('keeps only the app’s fields, each capped again: the sender is not trusted', async () => {
    const kv = new FakeKv()
    const sent = {
      version: 'v'.repeat(100),
      system: 's'.repeat(200),
      message: 'm'.repeat(5000),
      // An address of the right shape but past the cap: cut to 200 it is no longer one address, so nothing of it is kept.
      email: `${'e'.repeat(288)}@example.com`,
      // 250 lines, the last three each longer than a line may be (the body stays under 64 KB), and two that are not text.
      log: [...Array.from({ length: 250 }, (_, i) => `${i} ${'l'.repeat(i >= 247 ? 2500 : 20)}`), 42, { a: 1 }],
      ip: '198.51.100.1',
      cookie: 'session=1',
      extra: { nested: true }
    }
    expect((await ask(kv, post(JSON.stringify(sent)))).status).toBe(200)
    const kept = JSON.parse(kv.reports()[0][1].value) as Record<string, unknown> & { log: string[] }
    expect(Object.keys(kept).sort()).toEqual(['email', 'log', 'message', 'received', 'system', 'version'])
    expect((kept.version as string).length).toBe(40)
    expect((kept.system as string).length).toBe(80)
    expect((kept.message as string).length).toBe(4000)
    expect(kept.email).toBe('')
    expect(kept.log).toHaveLength(200)
    expect(kept.log.every((line) => typeof line === 'string' && line.length <= 2100)).toBe(true)
    // The newest lines are the ones kept.
    expect(kept.log.at(-1)!.startsWith('249 ')).toBe(true)
    expect(kept.log[0].startsWith('50 ')).toBe(true)
    expect(kept.log.at(-1)!.length).toBe(2100)
  })

  // The app's own report at its limits, built as the app builds it: lines written by the log at LOG_LINE_MAX (plus the
  // line's prefix), fitted by fitLog, the longest message and a valid 200-character email. What was shown is what is
  // kept: a cap of 2,000 on a line cut every one of these (the prefix pushes each to 2,038).
  it("keeps the app's own report at its limits field for field", async () => {
    const at = new Date('2026-12-03T09:00:00.000Z')
    const written = Array.from({ length: REPORT_LOG_LINES }, (_, i) =>
      formatLine(at, 'error', 'helper', cleanMessage(`${i} ${'x'.repeat(5000)}`, { home: '', secrets: [] }))
    )
    expect(written.every((line) => line.length > LOG_LINE_MAX)).toBe(true)
    const version = '0.1.0-beta.1'
    const system = 'macOS 15.5, Apple silicon'
    const fitted = fitLog(written, version, system)
    expect(fitted.lines.length).toBeGreaterThan(0)
    const email = `${'a'.repeat(REPORT_EMAIL_MAX - '@example.com'.length)}@example.com`
    expect(email).toHaveLength(REPORT_EMAIL_MAX)
    expect(isEmailShape(email)).toBe(true)
    const body = reportBody({ message: 'm'.repeat(REPORT_MESSAGE_MAX), email, includeLog: true }, version, system, fitted.lines)
    expect(reportBytes(body)).toBeLessThanOrEqual(REPORT_MAX_BYTES)
    const kv = new FakeKv()
    expect(await ask(kv, post(JSON.stringify(body)))).toEqual({ status: 200, body: { ok: true } })
    const kept = JSON.parse(kv.reports()[0][1].value) as Record<string, unknown>
    for (const field of ['version', 'system', 'message', 'email', 'log'] as const) expect(kept[field], field).toEqual(body[field])
  })

  it('refuses what is not a report with 400: not JSON, an array, no message', async () => {
    const kv = new FakeKv()
    for (const body of ['not json', '[1,2]', JSON.stringify({ ...REPORT, message: '   ' }), JSON.stringify({ ...REPORT, message: 7 })]) {
      expect(await ask(kv, post(body)), body).toEqual({ status: 400, body: { ok: false } })
    }
    expect(kv.reports()).toHaveLength(0)
  })

  it('takes at most 20 an hour from one sender (429 after), counted under a hash of the address and the day, never the address', async () => {
    const kv = new FakeKv()
    for (let i = 0; i < 20; i++) expect((await ask(kv, post(JSON.stringify(REPORT), '203.0.113.9'))).status).toBe(200)
    expect(await ask(kv, post(JSON.stringify(REPORT), '203.0.113.9'))).toEqual({ status: 429, body: { ok: false } })
    expect(kv.reports()).toHaveLength(20)
    // Another sender is not held up.
    expect((await ask(kv, post(JSON.stringify(REPORT), '203.0.113.10'))).status).toBe(200)
    // The address is nowhere in the store, in keys or values.
    const everything = JSON.stringify([...kv.store])
    expect(everything).not.toContain('203.0.113')
    // The counter's key is the SHA-256 of the address with the day, then the hour, and goes within two hours.
    const now = new Date().toISOString()
    const hash = createHash('sha256').update(`203.0.113.9|${now.slice(0, 10)}`).digest('hex')
    const counters = kv.counters()
    expect(counters.map(([k]) => k)).toContain(`rate:${hash}:${now.slice(11, 13)}`)
    for (const [, { ttl }] of counters) expect(ttl).toBeLessThanOrEqual(2 * 60 * 60)
  })

  it('answers {"ok":false} with no detail when its store is missing, and has no way to read a report', async () => {
    const res = await onRequest({ request: post(JSON.stringify(REPORT)), env: {} as { REPORTS: FakeKv } })
    expect(res.status).toBe(500)
    expect(await res.text()).toBe('{"ok":false}')
    // A GET with a report's key names nothing back.
    const kv = new FakeKv()
    await ask(kv, post(JSON.stringify(REPORT)))
    const [key] = kv.reports()[0]
    const read = await onRequest({ request: new Request(`https://3dit.meme/api/report?key=${encodeURIComponent(key)}`), env: { REPORTS: kv } })
    expect(read.status).toBe(405)
    expect(await read.text()).toBe('{"ok":false}')
  })

  it('takes only application/json: a plain-text form another site makes a visitor send is refused (415) and stored nowhere', async () => {
    const kv = new FakeKv()
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', '']) {
      const request = new Request('https://3dit.meme/api/report', { method: 'POST', body: JSON.stringify(REPORT), headers: { 'cf-connecting-ip': '203.0.113.20', ...(type ? { 'content-type': type } : {}) } })
      if (!type) request.headers.delete('content-type')
      expect(await ask(kv, request), type || 'no type').toEqual({ status: 415, body: { ok: false } })
    }
    expect(kv.store.size).toBe(0)
    // The app's own request, with or without a charset, is taken.
    expect((await ask(kv, post(JSON.stringify(REPORT), '203.0.113.21', { 'content-type': 'application/json; charset=utf-8' }))).status).toBe(200)
  })

  it('keeps an email only when it is one address, by the app’s own rule', async () => {
    const kv = new FakeKv()
    for (const email of ['ana@example.com\nbcc@evil.example', 'ana@example.com, bo@example.com', 'not an address', 'ana@']) {
      expect((await ask(kv, post(JSON.stringify({ ...REPORT, email }), '203.0.113.30'))).status).toBe(200)
    }
    for (const [, { value }] of kv.reports()) expect((JSON.parse(value) as { email: string }).email).toBe('')
    const good = new FakeKv()
    await ask(good, post(JSON.stringify(REPORT), '203.0.113.31'))
    expect((JSON.parse(good.reports()[0][1].value) as { email: string }).email).toBe('ana@example.com')
    // The same shape as the app's (src/shared/report.ts isEmailShape), character for character.
    const shape = (file: string, anchor: RegExp): string => {
      const found = [...readFileSync(join(__dirname, '..', file), 'utf8').matchAll(anchor)]
      expect(found, file).toHaveLength(1)
      return found[0][1]
    }
    expect(shape('cloud/report/functions/api/report.js', /const EMAIL_SHAPE = (\/\^.*\$\/)\n/g)).toBe(shape('src/shared/report.ts', /return (\/\^.*\$\/)\.test\(email\)/g))
  })

  it('mixes the site’s secret into the counter’s code when the owner set one', async () => {
    const kv = new FakeKv()
    const request = post(JSON.stringify(REPORT), '203.0.113.40')
    const response = await onRequest({ request, env: { REPORTS: kv, RATE_SALT: 'made-up-salt' } })
    expect(response.status).toBe(200)
    const now = new Date().toISOString()
    const bare = createHash('sha256').update(`203.0.113.40|${now.slice(0, 10)}`).digest('hex')
    const salted = createHash('sha256').update(`203.0.113.40|${now.slice(0, 10)}|made-up-salt`).digest('hex')
    const keys = kv.counters().map(([k]) => k)
    expect(keys).toContain(`rate:${salted}:${now.slice(11, 13)}`)
    expect(keys.join()).not.toContain(bare)
    expect(JSON.stringify([...kv.store])).not.toContain('made-up-salt')
  })
})
