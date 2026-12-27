import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { DEFAULT_DIRECTOR } from '@shared/director/provider'
import { complete } from '../../src/main/director'
import { setSettings } from '../../src/main/store'
import { byModel, byOrder, coinToss, lookAt, NOTHING, ordersOf, plus, scoreOf, suits, verdictOf, type Ask, type Score } from './matchEval'
import { drawPhotos, IN_WORDS, PROJECTS, type MatchProject } from './matchSet'

/**
 * Match photos on a real model: how many lines get a photo that suits, against
 * the order the photos were dropped in (what the lines have without a press)
 * and a toss of a coin. Run by a person, from a terminal, with LM Studio or
 * Ollama running; skipped everywhere else.
 *
 *   FORGE_MATCH=1 npx vitest run tests/eval/match.eval.test.ts
 *
 *   FORGE_MATCH_SERVER   the model's address: http://127.0.0.1:1234/v1 when not
 *                        given; one that does not end in /v1 is taken for Ollama
 *   FORGE_MATCH_MODEL    google/gemma-4-e2b when not given
 *   FORGE_MATCH_SET      a folder of somebody's own photos with a set.json in
 *                        it: [{ name, photos: ["a.jpg"], lines: [{ line,
 *                        right: ["a.jpg"], ok: ["none"] }] }]. Mark the lines
 *                        before you run it. Such a set stays out of the
 *                        repository
 *
 * It prints, and writes the same to tests/output/eval/match/last.txt, with the
 * photos it asked about beside it.
 */
const SERVER = process.env.FORGE_MATCH_SERVER ?? DEFAULT_DIRECTOR.openai.baseUrl
const MODEL = process.env.FORGE_MATCH_MODEL ?? 'google/gemma-4-e2b'
const SET = process.env.FORGE_MATCH_SET
const OUT = resolve(__dirname, '..', 'output', 'eval', 'match')

const whole = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1))
const row = (who: string, score: Score, of: number): string => `${who.padEnd(46)}${whole(suits(score)).padStart(6)} of ${of}   ${whole(score.right).padStart(5)}${whole(score.fine).padStart(7)}${whole(score.bare).padStart(10)}${whole(score.wrong).padStart(8)}`

it.skipIf(!process.env.FORGE_MATCH)('prints how many lines get a photo that suits', { timeout: 60 * 60_000 }, async () => {
  process.env.FORGE_TEST_USERDATA = mkdtempSync(join(tmpdir(), 'forge-match-eval-'))
  const openai = /\/v1\/?$/.test(SERVER)
  setSettings({
    director: { ...DEFAULT_DIRECTOR, provider: openai ? 'openai' : 'ollama', ...(openai ? { openai: { baseUrl: SERVER, model: MODEL, apiKey: '' } } : { ollama: { baseUrl: SERVER, model: MODEL } }) }
  })
  mkdirSync(OUT, { recursive: true })
  const said: string[] = []
  const say = (text: string): void => {
    said.push(text)
    process.stdout.write(`${text}\n`)
    writeFileSync(join(OUT, 'last.txt'), said.join('\n'))
  }

  const projects = SET ? (JSON.parse(readFileSync(join(SET, 'set.json'), 'utf8')) as MatchProject[]) : PROJECTS
  const files = SET ? Object.fromEntries(projects.flatMap((p) => p.photos.map((name) => [name, join(SET, name)]))) : await drawPhotos(join(OUT, 'photos'))
  const took = { looks: [] as number[], choices: [] as number[] }
  const ask: Ask = async (request) => {
    const began = Date.now()
    try {
      return await complete(request)
    } finally {
      took[request.images ? 'looks' : 'choices'].push(Date.now() - began)
    }
  }

  let [model, person, dropped, orders, coin, of, unread, blind, better, worse] = [NOTHING, NOTHING, NOTHING, NOTHING, NOTHING, 0, 0, 0, 0, 0]
  for (const project of projects) {
    say(`\n################ ${project.name}`)
    const words: Record<string, string | null> = {}
    for (const name of project.photos) {
      words[name] = await lookAt(files[name], ask)
      if (!words[name]) blind++
      say(`  ${name.padEnd(12)} the model wrote: ${words[name] ?? '(nothing that could be read)'}`)
    }
    const got = await byModel(project, words, ask)
    const today = byOrder(project)
    const every = ordersOf(project.photos).map((order) => scoreOf(project, byOrder(project, order)))
    model = plus(model, scoreOf(project, got.photos))
    if (!SET) person = plus(person, scoreOf(project, (await byModel(project, IN_WORDS, ask)).photos))
    dropped = plus(dropped, scoreOf(project, today))
    for (const one of every) orders = plus(orders, { right: one.right / every.length, fine: one.fine / every.length, bare: one.bare / every.length, wrong: one.wrong / every.length })
    coin = plus(coin, coinToss(project))
    of += project.lines.length
    unread += got.unread
    for (const [i, marked] of project.lines.entries()) {
      const [now, before] = [verdictOf(marked, got.photos[i]), verdictOf(marked, today[i])]
      const suited = (verdict: keyof Score): boolean => verdict === 'right' || verdict === 'fine'
      if (suited(now) && !suited(before)) better++
      if (!suited(now) && suited(before)) worse++
      say(`  ${`${got.photos[i] ?? 'no photo'}: ${now}`.padEnd(24)} was ${`${today[i] ?? 'no photo'}: ${before}`.padEnd(24)} "${marked.line}"  [${[...marked.right, ...(marked.ok ?? []).map((name) => `(${name})`)].join(' ')}]`)
    }
  }

  const mean = (all: number[]): string => (all.length > 0 ? `${(all.reduce((a, b) => a + b, 0) / all.length / 1000).toFixed(1)} s each` : 'none')
  say(`\n################ ${of} lines, ${MODEL} at ${SERVER}`)
  say(`${''.padEnd(46)}   suits       ${'right'.padStart(6)}${'fine'.padStart(7)}${'no photo'.padStart(10)}${'wrong'.padStart(8)}`)
  say(row('1. MATCH PHOTOS, the model with its own words', model, of))
  say(row('2. THE ORDER DROPPED, what there is today', dropped, of))
  say(row('3. A COIN TOSS, on average', coin, of))
  say(row('   today, over every order they could be in', orders, of))
  if (!SET) say(row('   the model with a person\'s words', person, of))
  say(`\nBeside today: ${better} lines better, ${worse} worse. ${blind} photos with no words, ${unread} lines with no answer.`)
  say(`${took.looks.length} looks, ${mean(took.looks)}; ${took.choices.length} choices, ${mean(took.choices)}.`)
  say(
    [
      '\nHow to read it. "Suits" is right or fine. The button is worth having when line 1 is far over line 2 and over 3:',
      'more lines better than worse by ten or so in 33 is no luck, by five it may be. If the row with a person\'s words is good',
      'and line 1 is not, the model does not see well enough: read what it wrote of each photo. If both are poor, it cannot choose.'
    ].join('\n')
  )
  expect(of).toBeGreaterThan(0)
})
