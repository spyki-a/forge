import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'

/*
 * The report receiver (cloud/report/functions/api/report.js): the Cloudflare
 * Pages Function the owner adds to their site, tested as the plain exported
 * function it is, with a made-up KV and made-up requests. Nothing is deployed
 * and nothing contacts Cloudflare. Mutation-checked: the runner is
 * tests/output/_session-keep/beta-report-log/report-mutations.py.
 */

// A plain JavaScript file outside the TypeScript project: imported by a name the compiler does not follow.
const RECEIVER = '../cloud/report/functions/api/report.js'
type OnRequest = (context: { request: Request; env: { REPORTS: FakeKv } }) => Promise<Response>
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
    const lying = new Request('https://3dit.meme/api/report', { method: 'POST', body: stream, headers: { 'cf-connecting-ip': '203.0.113.8' }, duplex: 'half' } as RequestInit)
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
      email: 'e'.repeat(300),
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
    expect((kept.email as string).length).toBe(200)
    expect(kept.log).toHaveLength(200)
    expect(kept.log.every((line) => typeof line === 'string' && line.length <= 2000)).toBe(true)
    // The newest lines are the ones kept.
    expect(kept.log.at(-1)!.startsWith('249 ')).toBe(true)
    expect(kept.log[0].startsWith('50 ')).toBe(true)
    expect(kept.log.at(-1)!.length).toBe(2000)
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
})
