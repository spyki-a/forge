import { describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DEFAULT_DIRECTOR } from '@shared/director/provider'
import { captionKeys, parseMeta } from '@shared/ingest/args'
import { json3Kind, transcriptFromTracks } from '@shared/ingest/captions'
import type { AnswerResult, Talk, TalkLine, TalkPlace, TalkPoint } from '@shared/talk'
import { asksIn, bestParts } from '@shared/talkAsk'
import { talkLines } from '@shared/talkText'
import { createReader } from '../../src/main/phone/reader'
import { talkOf } from '../../src/main/phone/video'
import { setSettings } from '../../src/main/store'

/**
 * The phone's reader against a real model, on real talks: the app's own code
 * from the captions to the places a phone would get. Run by a person, from a
 * terminal; skipped wherever FORGE_TALKS is not set.
 *
 *   FORGE_TALKS=<folder> npx vitest run tests/eval/talk.eval.test.ts
 *
 *   FORGE_TALK_SERVER   the model's address: http://127.0.0.1:1234/v1 when not
 *                       given; one that does not end in /v1 is taken for Ollama
 *   FORGE_TALK_MODEL    google/gemma-4-e2b when not given
 *   FORGE_TALK_ASKS     which questions go to which talk:
 *                       "<video id>=q-one.txt,q-two.txt;<video id>=q-three.txt"
 *                       (a file is looked for from the folder). When not given,
 *                       q-<word>.txt goes to the talk with that word in its title
 *   FORGE_TALK_ONLY     points, or questions
 *
 * The folder holds, for each video, <id>.meta.json (yt-dlp's details),
 * <id>.<language key>.json3 (its captions) and, when it was fetched apart,
 * <id>.heat.json; or <id>.<key>.jsonl, rows of { start, end, text } and no
 * more. A question file has one a line, and after a bar where the answer is
 * ("| 1:55-2:35, 21:15-22:25") or "| none"; "#" opens a comment.
 *
 * The talks and the questions are the owner's and stay out of the repository.
 */

const FOLDER = process.env.FORGE_TALKS ?? ''
const SERVER = process.env.FORGE_TALK_SERVER ?? DEFAULT_DIRECTOR.openai.baseUrl
const MODEL = process.env.FORGE_TALK_MODEL ?? 'google/gemma-4-e2b'
const ONLY = process.env.FORGE_TALK_ONLY

const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))
const clock = (s: number): string =>
  `${s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const seconds = (text: string): number => text.trim().split(':').reduce((sum, part) => sum * 60 + Number(part), 0)

async function talksIn(folder: string): Promise<Talk[]> {
  const names = readdirSync(folder)
  const withDetails = names.filter((n) => n.endsWith('.meta.json')).map((n) => n.slice(0, -'.meta.json'.length))
  const talks = await Promise.all(
    withDetails.map(async (id) => {
      const details = json(join(folder, `${id}.meta.json`)) as Record<string, unknown>
      const heat = join(folder, `${id}.heat.json`)
      const meta = parseMeta(JSON.stringify(existsSync(heat) ? { ...details, heatmap: json(heat) } : details))
      const keys = captionKeys(meta.language) ?? []
      const tracks = keys
        .map((key) => ({ key, path: join(folder, `${id}.${key}.json3`) }))
        .filter(({ path }) => existsSync(path))
        .flatMap((track) => {
          const kind = json3Kind(json(track.path))
          return kind ? [{ ...track, kind }] : []
        })
      const transcript = transcriptFromTracks(tracks.map((t) => ({ ...t, json: json(t.path) })), id, keys[0] ?? 'und')
      return talkOf(id, meta, { linkKey: id, keys, tracks, transcript })
    })
  )
  const bare = names.filter((n) => n.endsWith('.jsonl') && !withDetails.includes(n.split('.')[0]))
  return [
    ...talks,
    ...bare.map((name): Talk => {
      const rows = readFileSync(join(folder, name), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as TalkLine)
      const id = name.split('.')[0]
      return { v: 1, id, title: id, channel: '', length: rows.at(-1)?.end ?? 0, language: 'und', lines: talkLines(rows), chapters: [], replays: [], laughs: [], claps: [], readAt: 0 }
    })
  ]
}

/** Which question files belong to each talk, and those that belong to none. */
function asksOf(talks: Talk[]): { of: Map<string, string[]>; none: string[] } {
  const of = new Map<string, string[]>()
  if (process.env.FORGE_TALK_ASKS) {
    for (const entry of process.env.FORGE_TALK_ASKS.split(';').filter(Boolean)) {
      const [id, files] = entry.split('=')
      of.set(id.trim(), files.split(',').map((f) => resolve(FOLDER, f.trim())))
    }
    return { of, none: [] }
  }
  const none: string[] = []
  for (const name of readdirSync(FOLDER).filter((n) => /^q-.*\.txt$/.test(n))) {
    const word = name.slice(2, -'.txt'.length).toLowerCase()
    const talk = talks.find((t) => t.title.toLowerCase().includes(word))
    if (talk) of.set(talk.id, [...(of.get(talk.id) ?? []), join(FOLDER, name)])
    else none.push(name)
  }
  return { of, none }
}

type Verdict = 'right place' | 'wrong place' | 'not found' | 'rightly not found' | 'invented' | 'failed' | 'not scored'

/** `where`: the places the answer is at, none when it is not in the talk, null when nobody said. */
function verdictOf(failed: boolean, places: TalkPlace[], where: { from: number; to: number }[] | null): Verdict {
  if (failed) return 'failed'
  if (!where) return 'not scored'
  if (where.length === 0) return places.length > 0 ? 'invented' : 'rightly not found'
  if (places.length === 0) return 'not found'
  return places.some((p) => where.some((w) => p.end >= w.from - 5 && p.start <= w.to + 5)) ? 'right place' : 'wrong place'
}

describe.skipIf(!FOLDER)('the reader on real talks, with a real model', () => {
  it('prints what the phone would get, and counts', { timeout: 60 * 60_000 }, async () => {
    process.env.FORGE_TEST_USERDATA = mkdtempSync(join(tmpdir(), 'forge-talk-eval-'))
    const lmStudio = /\/v1\/?$/.test(SERVER)
    setSettings({
      director: {
        ...DEFAULT_DIRECTOR,
        provider: lmStudio ? 'openai' : 'ollama',
        ...(lmStudio ? { openai: { baseUrl: SERVER, model: MODEL, apiKey: '' } } : { ollama: { baseUrl: SERVER, model: MODEL } })
      }
    })
    const say = (text: string): void => void process.stdout.write(`${text}\n`)
    // The talks are files here: no link is read.
    const reader = createReader({ linkTool: { use: () => Promise.reject(new Error('the eval reads no link')) } })
    const talks = await talksIn(FOLDER)
    const { of, none } = asksOf(talks)
    if (none.length > 0) say(`No talk has these words in its title, so FORGE_TALK_ASKS must say where they go: ${none.join(', ')}`)

    const all: Record<string, number> = {}
    let unfaithful = 0
    for (const talk of talks) {
      const files = of.get(talk.id) ?? []
      if (process.env.FORGE_TALK_ASKS && files.length === 0) continue
      const whole = talk.lines.map((l) => l.text).join(' ')
      const show = (place: TalkPlace | TalkPoint): string => {
        if (!whole.includes(place.words.replace(/…$/, ''))) unfaithful++
        const head = 'say' in place ? [place.name, place.say].filter(Boolean).join(': ') : ''
        return `  ${clock(place.start)}${head ? `  ${head}` : ''}\n      "${place.words}"`
      }
      const count: Record<string, number> = {}
      const tally = (verdict: string): void => {
        count[verdict] = (count[verdict] ?? 0) + 1
        all[verdict] = (all[verdict] ?? 0) + 1
      }
      const job = await reader.startJob()
      expect(job.who, `nobody answers at ${SERVER} with ${MODEL}`).not.toBeNull()
      say(`\n################ ${talk.title} · ${talk.channel} · ${clock(talk.length)} · ${talk.lines.length} lines · ${job.who?.label}`)

      if (ONLY !== 'questions') {
        const began = Date.now()
        const points = await job.points(talk)
        const list = points.ok ? points.points : points.chapters
        say(`\n=== KEY POINTS (${((Date.now() - began) / 1000).toFixed(1)} s) ${points.ok ? `${list.length}, ${list.filter((p) => !p.say).length} with their sentence taken away` : `FAILED: ${points.why}`}`)
        for (const point of list) say(show(point))
        const best = bestParts(talk)
        if (best.replayed.length > 0) say(`Most replayed\n${best.replayed.map(show).join('\n')}`)
        if (best.laughed.length > 0) say(`Where people laugh most\n${best.laughed.map(show).join('\n')}`)
        if (!points.ok) tally('points failed')
      }
      if (ONLY === 'points') continue

      for (const line of files.flatMap((file) => readFileSync(file, 'utf8').split('\n'))) {
        if (!line.trim() || line.startsWith('#')) continue
        const [message, at] = line.split('|').map((part) => part.trim())
        const where = !at ? null : at === 'none' ? [] : at.split(',').map((range) => ({ from: seconds(range.split('-')[0]), to: seconds(range.split('-')[1]) }))
        for (const { kind, text } of asksIn(message)) {
          const began = Date.now()
          if (kind === 'points') {
            say(`\n--- ${text}\n  sorted: the key points again`)
            tally('sorted as points')
            continue
          }
          let looks = ''
          const result: AnswerResult =
            kind === 'best'
              ? { is: 'found', places: Object.values(bestParts(talk)).flat() }
              : kind === 'subject'
                ? await job.subject(talk, text)
                : await job.answer(talk, text, { onSecondLook: () => (looks = ', second look') })
          const places = 'places' in result ? result.places : []
          // "The closest I found" is offered as such, and is not an answer.
          const answers = result.is === 'found' || result.is === 'subject' ? places : []
          const verdict = verdictOf(result.is === 'failed', answers, where)
          tally(verdict)
          say(`\n--- ${text}\n  ${verdict.toUpperCase()} (${kind}, ${result.is}${looks}, ${((Date.now() - began) / 1000).toFixed(1)} s)${places.map((p) => `\n${show(p)}`).join('')}`)
        }
      }
      say(`\n=== ${talk.title}: ${JSON.stringify(count)}`)
    }
    say(`\n=== ALL TALKS: ${JSON.stringify(all)}`)
    // The one thing no model may change: every word shown was said.
    expect(unfaithful, 'quotes that are not in the captions word for word').toBe(0)
  })
})
