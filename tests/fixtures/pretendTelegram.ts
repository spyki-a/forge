/*
 * A Telegram of the tests' own: what api.telegram.org answers, as a `fetch`.
 * Asked by nobody else, and it asks nobody. Its queue behaves as the published
 * server's does (tdlib/td TQueue.cpp `get`, telegram-bot-api Client.cpp): served
 * from its head when the number asked for is far off, forgotten once a higher
 * one is asked for, a day at most; the newest reader wins and the older one is
 * told 409.
 */

export const KEY = `7123456789:${'AAFmadeUpKeyThatOpensNothing_-00000'}`
export const BOT = 'made_up_3dit_bot'

type Json = Record<string, unknown>

/** What goes wrong with one request. */
export type Fault =
  /** Never leaves the computer. */
  | 'offline'
  /** Lost on the way there: Telegram knows nothing of it. */
  | 'lost'
  /** Telegram does it, and its answer never comes. */
  | 'unanswered'
  /** Somebody else's page, with a good status. */
  | 'page'
  | { code: number; description?: string; retryAfter?: number }
  /** Done, and answered this many milliseconds late. */
  | { late: number }

export interface BotMessage {
  id: number
  text: string
  entities: { type: string; offset: number; length: number; url?: string }[]
  /** Every text it has had, the first one first. */
  was: string[]
  silent: boolean
  at: number
}

export interface Person {
  id: number
  name: string
  /** What the bot said to them, in order; an edited message has its last words. */
  heard: BotMessage[]
  blocked: boolean
  send: (text: string, over?: Json) => number
  /** Anything at all in place of a text. */
  sendRaw: (message: Json) => number
}

const DAY = 86_400_000

export class PretendTelegram {
  readonly calls: { method: string; params: Json; at: number; init: RequestInit; url: string }[] = []
  /** Asked for every request, in turn; the first that answers decides. */
  readonly faults: ((method: string, params: Json) => Fault | null | undefined)[] = []
  webhook = ''
  key = KEY
  /** Hands over what was asked for before as well, as if it had never been told. */
  repeats = false
  /** Telegram's clock beside this computer's, in milliseconds. */
  clockOff = 0

  private queue: { id: number; at: number; update: Json }[] = []
  private tail = 1000
  private nextMessage = 1
  private people = new Map<number, Person>()
  private poll: { wake: () => void; conflict: () => void } | null = null

  person(id: number, name: string): Person {
    const heard: BotMessage[] = []
    const person: Person = {
      id,
      name,
      heard,
      blocked: false,
      send: (text, over = {}) => person.sendRaw({ text, ...over }),
      sendRaw: (message) => {
        const message_id = this.nextMessage++
        this.push({ message: { message_id, date: this.seconds(), chat: { id, type: 'private', first_name: name }, from: { id, is_bot: false, first_name: name }, ...message } })
        return message_id
      }
    }
    this.people.set(id, person)
    return person
  }

  /** An update of any shape. */
  push(update: Json): void {
    this.queue.push({ id: this.tail++, at: Date.now(), update })
    this.poll?.wake()
  }

  /** After a quiet week the next number is random; here lower than any before. */
  startNumbersAgain(from: number): void {
    this.tail = from
  }

  waiting(): number {
    return this.queue.length
  }

  count(method: string): number {
    return this.calls.filter((c) => c.method === method).length
  }

  private seconds(): number {
    return Math.floor((Date.now() + this.clockOff) / 1000)
  }

  readonly fetch: typeof globalThis.fetch = async (input, init = {}) => {
    const url = String(input)
    const params = JSON.parse(String(init.body ?? '{}')) as Json
    const method = url.split('/').at(-1)!
    this.calls.push({ method, params, at: Date.now(), init, url })
    const signal = init.signal ?? new AbortController().signal
    const fail = (message: string): never => {
      // As Chromium's own does not, and Node's does: the address, key and all, in the error.
      throw Object.assign(new Error(message), { cause: new Error(`while asking ${url}`), address: url })
    }
    if (signal.aborted) return fail('aborted')
    const fault = this.faults.map((f) => f(method, params)).find((f) => f) ?? null
    if (fault === 'offline') return fail('net::ERR_INTERNET_DISCONNECTED')
    if (fault === 'lost') return fail('net::ERR_CONNECTION_RESET')
    if (fault === 'page') return new Response('<html>Sign in to this Wi-Fi</html>', { status: 200 })
    if (fault && typeof fault === 'object' && 'code' in fault) return this.refuse(fault.code, fault.description ?? 'made up', fault.retryAfter)
    if (url !== `https://api.telegram.org/bot${this.key}/${method}`) return this.refuse(401, 'Unauthorized')
    const answer = await this.answer(method, params, signal)
    if (fault === 'unanswered') return this.never(signal)
    if (fault && typeof fault === 'object') await this.wait(fault.late, signal)
    if (signal.aborted) return fail('aborted')
    return answer
  }

  private never(signal: AbortSignal): Promise<Response> {
    return new Promise((_, reject) => {
      const end = (): void => reject(new Error('aborted'))
      if (signal.aborted) end()
      signal.addEventListener('abort', end, { once: true })
    })
  }
  private wait(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms)
      if (signal.aborted) resolve()
      signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true })
    })
  }
  private good(result: unknown): Response {
    return new Response(JSON.stringify({ ok: true, result }), { status: 200, headers: { date: new Date(Date.now() + this.clockOff).toUTCString() } })
  }
  private refuse(code: number, description: string, retryAfter?: number): Response {
    return new Response(JSON.stringify({ ok: false, error_code: code, description, ...(retryAfter ? { parameters: { retry_after: retryAfter } } : {}) }), { status: code })
  }

  private async answer(method: string, params: Json, signal: AbortSignal): Promise<Response> {
    switch (method) {
      case 'getMe':
        return this.good({ id: Number(KEY.split(':')[0]), is_bot: true, first_name: '3dit', username: BOT })
      case 'getWebhookInfo':
        return this.good({ url: this.webhook, pending_update_count: this.queue.length })
      case 'getUpdates':
        return this.updates(params, signal)
      case 'sendMessage':
      case 'editMessageText':
        return this.message(method, params)
      default:
        return this.refuse(404, 'Not Found')
    }
  }

  private async updates(params: Json, signal: AbortSignal): Promise<Response> {
    if (this.webhook) return this.refuse(409, "Conflict: can't use getUpdates method while webhook is active")
    this.poll?.conflict()
    const offset = Number(params.offset ?? 0)
    const take = (): { id: number; update: Json }[] => {
      this.queue = this.queue.filter((e) => Date.now() - e.at < DAY)
      const head = this.queue[0]?.id ?? this.tail
      const from = !offset || offset > this.tail + 10 || offset < head - 100_000 ? head : offset
      if (!this.repeats) this.queue = this.queue.filter((e) => e.id >= from)
      return (this.repeats ? this.queue : this.queue.filter((e) => e.id >= from)).slice(0, Number(params.limit ?? 100))
    }
    let got = take()
    let conflict = false
    if (got.length === 0 && Number(params.timeout ?? 0) > 0) {
      await new Promise<void>((resolve) => {
        const end = (): void => {
          clearTimeout(timer)
          if (this.poll === mine) this.poll = null
          resolve()
        }
        const timer = setTimeout(end, Number(params.timeout) * 1000)
        const mine = { wake: end, conflict: () => ((conflict = true), end()) }
        this.poll = mine
        signal.addEventListener('abort', end, { once: true })
      })
      if (conflict) return this.refuse(409, 'Conflict: terminated by other getUpdates request')
      // Nobody is there to have them any more.
      if (signal.aborted) return this.good([])
      got = take()
    }
    return this.good(got.map(({ id, update }) => ({ update_id: id, ...update })))
  }

  private message(method: string, params: Json): Response {
    const person = this.people.get(Number(params.chat_id))
    if (!person) return this.refuse(400, 'Bad Request: chat not found')
    if (person.blocked) return this.refuse(403, 'Forbidden: bot was blocked by the user')
    const text = String(params.text ?? '')
    const entities = (params.entities ?? []) as BotMessage['entities']
    if (text === '' || [...text].length > 4096) return this.refuse(400, 'Bad Request: message is too long')
    if (entities.some((e) => e.offset < 0 || e.length < 1 || e.offset + e.length > text.length)) return this.refuse(400, 'Bad Request: entity beyond the end')
    if (method === 'sendMessage') {
      const made: BotMessage = { id: this.nextMessage++, text, entities, was: [text], silent: params.disable_notification === true, at: Date.now() }
      person.heard.push(made)
      return this.good({ message_id: made.id, chat: { id: person.id }, text })
    }
    const old = person.heard.find((m) => m.id === params.message_id)
    if (!old) return this.refuse(400, 'Bad Request: message to edit not found')
    if (old.text === text && JSON.stringify(old.entities) === JSON.stringify(entities)) return this.refuse(400, 'Bad Request: message is not modified: specified new message content and reply markup are exactly the same')
    old.text = text
    old.entities = entities
    old.was.push(text)
    return this.good({ message_id: old.id, chat: { id: person.id }, text })
  }
}

/** The next `n` requests of a kind go wrong in one way. */
export function nextFail(telegram: PretendTelegram, method: string, fault: Fault, n = 1): void {
  let left = n
  telegram.faults.push((m) => (m === method && left > 0 ? (left--, fault) : null))
}
