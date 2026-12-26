import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { keyOriginOf } from '@shared/director/keyBinding'
import { DEFAULT_DIRECTOR, type DirectorConfig } from '@shared/director/provider'
import { PHONE_CONNECT, PHONE_DISCONNECT, PHONE_STATUS, type PhoneStatus } from '@shared/phone'
import * as words from '@shared/phoneWords'
import { bestParts } from '@shared/talkAsk'
import { createLinkTool, type LinkTool } from '../../src/main/ingest/fresh'
import { madeUpTalk } from '../fixtures/madeUpTalk'
import { Computer, removeComputers, useClock, type Copy } from '../fixtures/phoneComputer'
import { KEY, PretendTelegram, type Person } from '../fixtures/pretendTelegram'

/*
 * The whole way, from a press on Settings > Telegram to the words on the phone:
 * the channels, the connection, the desk, the reader, the link tool, the AI's
 * clients and the disk are the app's own. Pretended are Telegram, yt-dlp (a
 * program that is really started) and the AI's server, which answers from the
 * lines it is shown. Each piece alone is held by the tests of its own.
 */

const electron = vi.hoisted(() => ({ userData: '', handlers: new Map<string, (event: unknown, given?: unknown) => unknown>() }))
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => electron.userData, getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)), getVersion: () => '0.1.0', addRecentDocument: () => undefined },
  ipcMain: { handle: (channel: string, handler: (event: unknown, given?: unknown) => unknown) => electron.handlers.set(channel, handler), on: () => undefined, removeHandler: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {},
  shell: {},
  systemPreferences: {},
  clipboard: {}
}))
const press = async (channel: string, given?: unknown): Promise<unknown> => electron.handlers.get(channel)!({}, given)

/* ------------------------------------------------------- a pretend yt-dlp */

const FAKE = resolve(__dirname, '../fixtures/fake-yt-dlp.mjs')
const BAKER = 'dQw4w9WgXcQ'
const PLAIN = 'other_vid_2'
const PRIVATE = 'private_vid'
const link = (id: string): string => `https://youtu.be/${id}?si=made_up`

const TALK = madeUpTalk()
const DETAILS = { duration: TALK.length, language: 'en', live_status: 'not_live', availability: 'public', channel: TALK.channel }
/** The captions of the made-up talk, as YouTube's automatic track has them, with ten laughs about the fire. */
const track = {
  wireMagic: 'pb3',
  events: [
    { tStartMs: 0, dDurationMs: TALK.length * 1000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 },
    ...TALK.lines.flatMap((line) => [
      { tStartMs: line.start * 1000, dDurationMs: 19_000, wWinId: 1, segs: line.text.split(' ').map((w, k) => (k === 0 ? { utf8: w, acAsrConf: 0 } : { utf8: ` ${w}`, tOffsetMs: k * 300, acAsrConf: 0 })) },
      { tStartMs: line.start * 1000 + 18_900, dDurationMs: 100, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] }
    ]),
    ...Array.from({ length: 10 }, (_, i) => ({ tStartMs: 330_000 + i * 4000, dDurationMs: 500, wWinId: 1, segs: [{ utf8: '[laughter]', acAsrConf: 0 }] }))
  ].sort((a, b) => a.tStartMs - b.tStartMs)
}

let scratch = ''
/** One copy of it, which knows three videos. `broken`: too old for YouTube. */
function ytDlp(broken = false): { command: string; prefixArgs: string[] } {
  const videos: Record<string, Record<string, string>> = {
    [BAKER]: {
      FAKE_JSON3: join(scratch, 'track.json3'),
      FAKE_META: JSON.stringify({ ...DETAILS, title: TALK.title, chapters: TALK.chapters.map((c) => ({ start_time: c.start, end_time: c.end, title: c.name })), heatmap: [{ start_time: 0, end_time: 6, value: 1 }, { start_time: 366, end_time: 372, value: 0.9 }, { start_time: 540, end_time: 546, value: 0.3 }] })
    },
    [PLAIN]: { FAKE_JSON3: join(scratch, 'track.json3'), FAKE_META: JSON.stringify({ ...DETAILS, title: 'The same with no chapters', chapters: null }) },
    [PRIVATE]: { FAKE_META: JSON.stringify({ duration: null, language: null, chapters: null }), FAKE_SUBS: '', FAKE_WARN: `WARNING: [youtube] ${PRIVATE}: Private video. Sign in if you've been granted access to this video` }
  }
  const env = broken ? '{ FAKE_FAIL: "1", FAKE_ERROR: "ERROR: [youtube] x: Unable to extract initial player response" }' : `${JSON.stringify(videos)}[process.argv.find((a) => a.includes('watch?v=')).slice(-11)]`
  return { command: process.execPath, prefixArgs: ['--input-type=module', '-e', `Object.assign(process.env, ${env}); await import(${JSON.stringify(pathToFileURL(FAKE).href)});`, '--'] }
}
/** The app's own link tool over it. `fetched`: how often a newer one was; null `newer`: there is no internet for one. */
function linkTool({ broken = false, days = 1, newer = false }: { broken?: boolean; days?: number; newer?: boolean } = {}): LinkTool & { fetched: () => number } {
  let fetched = 0
  let there = { tool: ytDlp(broken), source: 'managed' as const, version: 'old' }
  let at = Date.now() - days * 86_400_000
  const tool = createLinkTool({
    find: async () => there,
    refresh: async () => {
      if (!newer) throw new Error('GitHub answered 503')
      fetched++
      at = Date.now()
      return (there = { ...there, tool: ytDlp(), version: 'new' })
    },
    manifest: async () => ({ version: there.version, fetchedAt: new Date(at).toISOString() }),
    now: Date.now
  })
  return Object.assign(tool, { fetched: () => fetched })
}

/* ----------------------------------------------------- a pretend AI server */

const HOSTED = 'https://api.example.com/v1'
/** What it writes beside the lines of an answer. The phone never gets it. */
const ITS_OWN = 'Nila seems rather proud of her kitchen, if you ask me'
/** The word of the talk that answers each question it knows. */
const KNOWS: [asked: RegExp, said: string][] = [[/buy first/, 'thermometer'], [/insurance/, 'insurance']]
/** Found only when it thinks first. */
const KNOWS_LATER: [asked: RegExp, said: string][] = [[/weather/, 'weather']]
/** What it calls a message; the one about the weather it chats about, any other is a question. */
const CALLS: [message: RegExp, word: string][] = [[/tram/, 'POINTS'], [/aunt/, 'OTHER'], [/weather/, 'What a lovely message!']]

type Kind = 'wish' | 'point' | 'whole' | 'again' | 'subject'
const ai = {
  /** The hosts that answer. */
  up: new Set<string>(),
  asked: [] as { kind: Kind; host: string; signal: AbortSignal }[],
  /** Asks of this kind hang until they are stopped. */
  hangs: null as Kind | null,
  /** Closed after this many. */
  answersLeft: Infinity
}
function answerOf(kind: Kind, user: string): string {
  const lines = [...user.matchAll(/^\[(\d+)\] (.*)$/gm)].map((m) => ({ n: Number(m[1]), text: m[2] }))
  const question = /A person asks: (.*)/.exec(user)?.[1] ?? ''
  const held = (kind === 'again' ? KNOWS_LATER : KNOWS).filter(([asks]) => asks.test(question)).flatMap(([, said]) => lines.filter((l) => l.text.includes(said)).map((l) => l.n)).slice(0, 2)
  switch (kind) {
    case 'wish':
      return CALLS.find(([message]) => message.test(user.split('\n')[0]))?.[1] ?? 'QUESTION'
    case 'point': {
      const name = /This part is called: (.*)/.exec(user)?.[1] ?? ''
      return `KIND: ${name === 'Dry Shelf' ? 'ADVERT' : name === 'Intro' ? 'HELLO' : 'TALK'}\nPOINT: ${lines[0].text.split(' ').slice(0, 12).join(' ')}\nLINES: ${lines[0].n}`
    }
    case 'whole':
      return JSON.stringify(held.length > 0 ? { answer: ITS_OWN, lines: held } : { answer: 'NOT IN THE VIDEO', lines: [] })
    case 'again':
      return held.length > 0 ? `ANSWER: ${ITS_OWN}\nLINES: ${held.join(', ')}` : 'NOT IN THE VIDEO'
    case 'subject':
      return held.length > 0 ? `HOLDS: MUCH\nSAY: -\nLINES: ${held.join(', ')}` : 'HOLDS: NOTHING\nSAY: -\nLINES: -'
  }
}
async function serve(url: string, init: RequestInit = {}): Promise<Response> {
  const { host, pathname } = new URL(url)
  if (!ai.up.has(host)) throw new TypeError('fetch failed')
  if (pathname.endsWith('/v0/models')) return Response.json({ data: [{ id: 'gemma', loaded_context_length: 131_072 }] })
  if (pathname.endsWith('/models')) return Response.json({ data: [{ id: 'gemma' }] })
  const body = JSON.parse(String(init.body)) as { messages: { content: string }[]; response_format?: unknown; reasoning_effort?: string }
  const user = body.messages[1].content
  const kind: Kind = user.startsWith('The person wrote: ') ? 'wish' : body.response_format ? 'whole' : body.reasoning_effort === undefined ? 'again' : user.includes('HOLDS:') ? 'subject' : 'point'
  ai.asked.push({ kind, host, signal: init.signal! })
  if (ai.hangs === kind) await new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError')), { once: true }))
  if (ai.answersLeft-- <= 0) throw new TypeError('fetch failed')
  return Response.json({ choices: [{ message: { content: answerOf(kind, user) }, finish_reason: 'stop' }], usage: { prompt_tokens: null } })
}

/* ------------------------------------------------------------- the chain */

const { registerIpc } = await import('../../src/main/ipc')
const { createReader } = await import('../../src/main/phone/reader')
const { setSettings } = await import('../../src/main/store')

const wait = globalThis.setTimeout
/** Until it is so. The clock runs five times as fast as this computer's: yt-dlp's stand-in is a real program and needs some of the real one. */
async function until(so: () => boolean, step = 100): Promise<void> {
  for (let i = 0; !so(); i++) {
    if (i > 5000) throw new Error(`never so: ${so.toString()}`)
    await vi.advanceTimersByTimeAsync(step)
    await new Promise((done) => wait(done, 20))
  }
}

const settings = (director: Partial<DirectorConfig> = {}): void => void setSettings({ director: { ...DEFAULT_DIRECTOR, ...director } })
const hosted = { baseUrl: HOSTED, model: 'gemma', apiKey: 'sk-proj-made-up-0123456789', keyOrigin: keyOriginOf(HOSTED) }

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), 'forge-phone-chain-'))
  electron.userData = scratch
  writeFileSync(join(scratch, 'track.json3'), JSON.stringify(track))
})
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

const METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const
beforeEach(() => {
  useClock()
  vi.stubGlobal('fetch', serve)
  Object.assign(ai, { up: new Set(['127.0.0.1:1234']), asked: [], hangs: null, answersLeft: Infinity })
  settings()
  for (const method of METHODS) vi.spyOn(console, method).mockImplementation(() => undefined)
})
afterEach(() => {
  for (const method of METHODS) expect(console[method]).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  removeComputers()
})

interface Chain {
  pc: Computer
  app: Copy
  priya: Person
  /** What she heard, whole, the marks that keep words from becoming links taken out. */
  heard: () => string[]
  /** Sends it, and what came for it: every message since, once nothing waits. */
  ask: (text: string) => Promise<string[]>
  idle: () => boolean
  open: (tool?: LinkTool) => Copy
}
function chain(tool: LinkTool = linkTool()): Chain {
  const pc = new Computer(new PretendTelegram())
  const priya = pc.telegram.person(501, 'Priya')
  const open = (its = tool): Copy => {
    const copy = pc.open({ reader: createReader({ linkTool: its, folder: pc.dir }), bestParts })
    registerIpc(() => null, { phone: copy.phone })
    return copy
  }
  const heard = (): string[] => priya.heard.map((m) => m.text.replaceAll('\u2060', ''))
  const idle = (): boolean => pc.telegram.waiting() === 0 && pc.file()?.waiting.length === 0
  return {
    pc,
    app: open(),
    priya,
    heard,
    idle,
    open,
    ask: async (text) => {
      const before = priya.heard.length
      priya.send(text)
      await until(idle)
      return heard().slice(before)
    }
  }
}
const said = TALK.lines.map((line) => line.text).join(' ')
/** The words in quotes of a message. */
const quotes = (message: string): string[] => [...message.matchAll(/“([^”]+)”/g)].map((m) => m[1])
const onlyTheTalk = (message: string): void => {
  const all = quotes(message).filter((q) => q !== TALK.title)
  expect(all.length).toBeGreaterThan(0)
  for (const quote of all) expect(said).toContain(quote.replace(/…$/, ''))
}
const files = (pc: Computer): string[] => pc.files().sort()

describe('from the page to the phone and back', () => {
  it('Connect, six digits, a link, points, questions, "stop", Disconnect', async () => {
    const { pc, app, priya, heard, ask, idle } = chain()
    const status = async (): Promise<PhoneStatus> => (await press(PHONE_STATUS)) as PhoneStatus

    void press(PHONE_CONNECT, `Done! Use this token to access the HTTP API: ${KEY} Keep your token secure`)
    await until(() => app.status().is === 'digits')
    expect(await status()).toMatchObject({ is: 'digits', digits: '482913' })
    priya.send('482 913')
    await until(idle)
    expect(heard()).toEqual([words.HELLO])
    expect(await status()).toMatchObject({ is: 'on', phone: 'Priya', line: 'listening', ai: { label: 'LM Studio on this computer', here: true } })

    // A link: one message from "Got it" to the points, the advert and the greeting left out, what people like under them.
    const [points, ...more] = await ask(link(BAKER))
    expect(more).toEqual([])
    expect(priya.heard[1].was.map((t) => t.split('\n')[0].replaceAll('\u2060', ''))).toEqual([words.GOT_IT, 'The baker of the valley · 10 min. Looking for the key points…', 'The baker of the valley · Slow Mornings · 10 min'])
    expect([...points.matchAll(/^(\d+:\d\d) (?!“)(.*)$/gm)].map((m) => [m[1], m[2]])).toEqual([['1:20', 'How the bakery began'], ['2:40', 'Will bread get cheaper?'], ['5:00', 'The fire of 2019'], ['7:40', 'What she tells beginners']])
    expect(points).toMatch(/\n\nMost replayed\n6:00 “We opened again[^]*\n\nWhere people laugh most\n5:20 “The night the oven burned[^]*\n\nAsk me about this video\.$/)
    onlyTheTalk(points)

    // Found: the talk's words, and nothing the AI wrote.
    const [found] = await ask('What should I buy first?')
    expect(found).toMatch(/^In “The baker of the valley”:\n\n9:00 “I lie awake because of yeast\. Buy a thermometer/)
    onlyTheTalk(found)

    // Found only at the second look, which it says; and not found by either.
    await ask('Who can be trusted about the weather?')
    expect(priya.heard.at(-1)!.was).toHaveLength(2)
    expect(priya.heard.at(-1)!.was[0]).toBe(words.LOOKING_AGAIN)
    expect(heard().at(-1)).toMatch(/\n\n3:00 “I would love to say yes\./)
    await ask('Who flew the zeppelin over Berlin?')
    expect(priya.heard.at(-1)!.was).toEqual([words.LOOKING_AGAIN, words.NOT_FOUND])
    // Not by the AI, but its words are there.
    expect((await ask('flour on a truck from the coast?'))[0]).toMatch(/^I did not find this in the video\. The closest I found:\n\n4:26 “The flour comes on a truck from the coast\./)

    // Four points, so none was left out; and the best part. Neither asks an AI.
    ai.asked = []
    expect(await ask('show me more')).toEqual(['In “The baker of the valley”:\n\nThose were all the points I found.'])
    expect((await ask('which part is most funny one ?'))[0]).toMatch(/^In “The baker of the valley”:\n\nMost replayed\n6:00 [^]*\n\nWhere people laugh most\n5:20 /)
    expect(ai.asked).toEqual([])
    // In words no pattern knows: one short ask says that it is the points again, or a remark.
    expect(await ask('boil it down, my tram is here')).toEqual([points])
    expect(await ask('my aunt would love her')).toEqual([words.CHATTER])
    expect(ai.asked.map((a) => a.kind)).toEqual(['wish', 'wish'])

    // The owner's own message, word for word: the points as they were, then a subject nobody spoke of. And one that somebody did.
    const both = await ask('what are the final take aways ? or did they anything out politics?')
    expect(both).toEqual([points, words.NOT_FOUND])
    expect(priya.heard.at(-1)!.was[0]).toBe(words.LOOKING_THROUGH)
    const [subject] = await ask('did they say anything about the insurance?')
    expect(subject).toMatch(/^In “The baker of the valley”:\n\n6:00 The fire of 2019\n“We opened again after nineteen days\./)

    // "Stop" ends the AI's work itself.
    ai.hangs = 'point'
    priya.send(link(PLAIN))
    await until(() => ai.asked.at(-1)?.kind === 'point')
    expect(await status()).toMatchObject({ is: 'on', reading: true })
    expect(await ask('stop')).toEqual([words.STOPPED])
    expect(ai.asked.at(-1)!.signal.aborted).toBe(true)
    expect(await status()).toMatchObject({ is: 'on', reading: false, waiting: 0 })

    // What is kept: the file, the lock and the words of the two videos; no captions file, and nothing of the AI's own.
    expect(files(pc)).toEqual(['phone/.lock', 'phone/phone.json', `phone/talks/${BAKER}.json`, `phone/talks/${PLAIN}.json`].sort())
    const everything = JSON.stringify([priya.heard, app.told, app.log, files(pc).map((f) => readFileSync(join(pc.home, f), 'utf8'))])
    expect(everything).not.toContain(ITS_OWN)
    expect(app.log).toEqual([])

    await press(PHONE_DISCONNECT)
    expect(await status()).toEqual({ is: 'off' })
    expect(files(pc)).toEqual([])
    await until(() => heard().at(-1) === words.GOODBYE)
  })

  it('3dit closed in the middle, in good order and then dead: the next start finishes, in the same message', async () => {
    const { pc, app, priya, heard, idle, open } = chain()
    await pc.connected(app, priya)
    ai.hangs = 'point'
    priya.send(link(BAKER))
    await until(() => ai.asked.length > 0)
    pc.close(app)
    expect(heard().at(-1)).toMatch(/Looking for the key points…$/)

    ai.asked = []
    const second = open()
    second.phone.start()
    await until(() => ai.asked.length > 0)
    second.kill()

    ai.hangs = null
    const third = open()
    third.phone.start()
    await until(idle)
    expect(priya.heard).toHaveLength(2)
    expect(heard()[1]).toMatch(/^The baker of the valley · Slow Mornings · 10 min\n\n1:20 How the bakery began\n[^]*Ask me about this video\.$/)
    // And it goes on as if nothing had been: a question means that video.
    priya.send('What should I buy first?')
    await until(idle)
    expect(heard().at(-1)).toMatch(/^In “The baker of the valley”:[^]*Buy a thermometer/)
    // Beside a link it means the link's: its points first, then the answer.
    priya.send(`${link(PLAIN)} What should I buy first?`)
    await until(idle)
    expect(heard()).toHaveLength(5)
    expect(heard()[3]).toMatch(/^The same with no chapters · Slow Mornings · 10 min\n\n0:40 [^]*Ask me about this video\.$/)
    expect(heard()[4]).toMatch(/^In “The same with no chapters”:[^]*Buy a thermometer/)
    third.phone.stop()
  })
})

describe('what can go wrong on the way', () => {
  it('no AI answers: the chapters, then only the words asked for; closed half way, the chapters again', async () => {
    const { pc, app, priya, ask } = chain()
    ai.up.clear()
    await pc.connected(app, priya)
    expect(app.status()).toMatchObject({ ai: null })
    const [chapters] = await ask(link(BAKER))
    expect(chapters).toMatch(/\n0:00 Intro\n“[^]*\n7:00 Dry Shelf\n“[^]*\n\nThe AI on your computer is not answering, so these are the video's own chapters\. Open LM Studio or Ollama there and send the link again\.$/)
    onlyTheTalk(chapters)
    expect((await ask('was the insurance paid in the third year?'))[0]).toMatch(/^The AI on your computer is not answering, so I only looked for your words\.\n\n6:00 “We opened/)
    expect(await ask('who flew the zeppelin?')).toEqual(['The AI on your computer is not answering, so I only looked for your words. I did not find them.'])
    // With no chapters either there are only the parts people like, and what to do.
    expect((await ask(link(PLAIN)))[0]).toMatch(/I have the words of this video, but the AI on your computer is not answering, so I have no key points\. Open LM Studio or Ollama there and send the link again\./)

    ai.up.add('127.0.0.1:1234')
    ai.answersLeft = 2
    expect((await ask(link(BAKER)))[0]).toMatch(/\n0:00 Intro\n[^]*The AI on your computer gave no key points this time, so these are the video's own chapters\.$/)
    expect(await ask('What should I buy first?')).toEqual(['The AI on your computer could not answer this time. Ask me again.'])
    expect(app.log).toEqual(['no key points: none', 'no key points: none', 'no key points: failed', 'an answer failed'])
  })

  it('a model that hangs at what the message wants: half a minute, once, and its questions are answered', async () => {
    const { pc, app, priya, heard, ask, idle } = chain()
    await pc.connected(app, priya)
    await ask(link(BAKER))
    Object.assign(ai, { asked: [], hangs: 'wish' })
    const [before, began] = [heard().length, Date.now()]
    priya.send('What should I buy first? Who paid the insurance?')
    await until(idle, 1000)
    expect(ai.asked.map((a) => a.kind)).toEqual(['wish', 'whole', 'whole'])
    expect(heard().slice(before)).toEqual([expect.stringContaining('Buy a thermometer'), expect.stringContaining('insurance')])
    expect(Date.now() - began).toBeLessThan(90_000)
  })

  it('a paid server gets no word by itself; chosen by name it is asked, and when it does not answer it is the one named', async () => {
    const { pc, app, priya, ask } = chain()
    ai.up = new Set(['api.example.com'])
    settings({ openai: hosted })
    await pc.connected(app, priya)
    expect((await ask(link(BAKER)))[0]).toMatch(/The AI on your computer is not answering, so these are the video's own chapters\. Open LM Studio or Ollama there and send the link again\.$/)
    expect(ai.asked).toEqual([])

    settings({ provider: 'openai', openai: hosted })
    ai.up.clear()
    expect((await ask(link(BAKER)))[0]).toMatch(/Your AI at api\.example\.com is not answering, so these are the video's own chapters\. Look at Settings > AI models on your computer and send the link again\.$/)
    expect((await ask('was the insurance paid in the third year?'))[0]).toMatch(/^Your AI at api\.example\.com is not answering, so I only looked for your words\.\n\n6:00 “We opened/)
    expect((await ask(link(PLAIN)))[0]).toMatch(/but your AI at api\.example\.com is not answering, so I have no key points\. Look at Settings > AI models on your computer and send the link again\./)

    ai.up.add('api.example.com')
    expect((await ask(link(BAKER)))[0]).toMatch(/Ask me about this video\.$/)
    expect(new Set(ai.asked.map((a) => a.host))).toEqual(new Set(['api.example.com']))
    await until(() => app.told.at(-1)?.is === 'on' && (app.told.at(-1) as { ai: unknown }).ai !== null)
    expect(app.status()).toMatchObject({ ai: { label: 'api.example.com', here: false } })
  })

  it('a private video is not one without captions; a yt-dlp too old is made new for a link from the phone, or that is said', async () => {
    const old = linkTool({ broken: true, days: 20, newer: true })
    const { pc, app, priya, ask, open } = chain(old)
    await pc.connected(app, priya)
    expect((await ask(link(BAKER)))[0]).toMatch(/Ask me about this video\.$/)
    expect(await ask(link(PRIVATE))).toEqual(['I could not open this video. It may be private or removed.'])
    expect(old.fetched()).toBe(1)
    pc.close(app)

    const offline = open(linkTool({ broken: true, days: 20 }))
    offline.phone.start()
    expect(await ask(link(PLAIN))).toEqual(['3dit could not get the newest copy of the program that reads links. Check the internet on your computer, then send the link again.'])
    expect(offline.log).toEqual(['video not read: tool'])
    offline.phone.stop()
  })
})
