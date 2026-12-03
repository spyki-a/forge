/**
 * The receiver for the app's Help > Report a Problem (cloud/report/README.md).
 *
 * A Cloudflare Pages Function: on the owner's site this file at
 * functions/api/report.js answers https://<site>/api/report. Plain
 * JavaScript, no dependency, no build step.
 *
 * Its rules, each tested (tests/reportReceiver.test.ts):
 * - POST only; anything else is 405.
 * - Sent as application/json only; anything else is 415. A web page can make
 *   its visitors' browsers send a plain-text form here without asking first,
 *   but not a JSON one (the browser asks with OPTIONS, which gets 405), so
 *   other sites cannot file reports through the people who visit them.
 * - A body over 64 KB is refused (413), read no further than that.
 * - JSON with the fields the app sends (src/shared/report.ts ReportBody) and
 *   nothing else kept, each capped again here: the sender is never trusted.
 * - Stored in the KV namespace bound as REPORTS, under
 *   "report:<ISO time>:<random>", for 180 days.
 * - At most 20 reports an hour from one sender: a counter in the same KV,
 *   keyed by a SHA-256 of the sender's address with the day (and the site's
 *   secret RATE_SALT when the owner set one: without it the code can be
 *   undone by trying every address, see the README), so the address itself is
 *   never stored; 429 beyond that.
 * - An email that is not one address is kept as '' (the owner must not reply
 *   to an address the sender did not give as theirs).
 * - The answer is {"ok":true} or {"ok":false}, with no detail.
 * - There is no way to read a report over the web: this answers POST only,
 *   and only with ok or not.
 */

const MAX_BYTES = 64 * 1024
const MAX_PER_HOUR = 20
const KEEP_SECONDS = 180 * 24 * 60 * 60
/**
 * Each field's cap. A log line is the app's whole written line: its message is
 * cut at 2,000 characters (src/shared/logText.ts LOG_LINE_MAX) AFTER a prefix
 * of up to 38 (`<ISO time> error helper `), and reading it back can lengthen a
 * short saved key's "[key]" by a character, so 2,100 keeps every line the app
 * writes whole (tests/reportReceiver.test.ts builds one at the app's limits).
 */
const CAPS = { version: 40, system: 80, message: 4000, email: 200, line: 2100, lines: 200 }
/** One address, as the app holds it (src/shared/report.ts isEmailShape): no spaces, one @, a host with a dot. */
const EMAIL_SHAPE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/

function answer(ok, status) {
  return new Response(JSON.stringify({ ok }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
  })
}

/** The body as text, read no further than MAX_BYTES + 1 bytes; null when it is larger. */
async function readCapped(request) {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BYTES) return null
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.byteLength
  }
  return new TextDecoder().decode(all)
}

function text(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

/** Only the app's fields, each capped; null when the message is missing. */
function keptFields(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const message = text(raw.message, CAPS.message).trim()
  if (message === '') return null
  const log = Array.isArray(raw.log)
    ? raw.log
        .filter((line) => typeof line === 'string')
        .slice(-CAPS.lines)
        .map((line) => line.slice(0, CAPS.line))
    : []
  return {
    version: text(raw.version, CAPS.version),
    system: text(raw.system, CAPS.system),
    message,
    email: oneAddress(text(raw.email, CAPS.email).trim()),
    log
  }
}

function oneAddress(email) {
  return EMAIL_SHAPE.test(email) ? email : ''
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The sender's counter key for this hour: a hash of the address and the day, then the hour; never the address. */
async function rateKey(address, now, salt) {
  const iso = now.toISOString()
  const secret = typeof salt === 'string' && salt !== '' ? `|${salt}` : ''
  return `rate:${await sha256(`${address}|${iso.slice(0, 10)}${secret}`)}:${iso.slice(11, 13)}`
}

export async function onRequest(context) {
  const { request, env } = context
  try {
    if (request.method !== 'POST') return answer(false, 405)
    const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    if (type !== 'application/json') return answer(false, 415)
    const body = await readCapped(request)
    if (body === null) return answer(false, 413)

    const now = new Date()
    const address = request.headers.get('cf-connecting-ip') || 'unknown'
    const counter = await rateKey(address, now, env.RATE_SALT)
    const sent = Number(await env.REPORTS.get(counter)) || 0
    if (sent >= MAX_PER_HOUR) return answer(false, 429)
    await env.REPORTS.put(counter, String(sent + 1), { expirationTtl: 2 * 60 * 60 })

    let raw
    try {
      raw = JSON.parse(body)
    } catch {
      return answer(false, 400)
    }
    const report = keptFields(raw)
    if (!report) return answer(false, 400)

    const key = `report:${now.toISOString()}:${crypto.randomUUID()}`
    await env.REPORTS.put(key, JSON.stringify({ ...report, received: now.toISOString() }), { expirationTtl: KEEP_SECONDS })
    return answer(true, 200)
  } catch {
    return answer(false, 500)
  }
}
