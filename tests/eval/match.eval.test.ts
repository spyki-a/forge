import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { DEFAULT_DIRECTOR } from '@shared/director/provider'
import { complete } from '../../src/main/director'
import { setSettings } from '../../src/main/store'
import { byLuck, byModel, byOrder, coinToss, lookAt, meanOf, NOTHING, ordersOf, plus, scoreOf, suits, verdictOf, type Ask, type Score } from './matchEval'
import { drawPhotos, IN_WORDS, PROJECTS, type MatchProject } from './matchSet'

/**
 * Match photos on a real model: how many lines get a photo that suits, against
 * the order the photos were dropped in (what the lines have without a press)
 * and a toss of a coin. Run by a person, from a terminal, with LM Studio or
 * Ollama running; skipped everywhere else.
 *
 *   FORGE_MATCH=1 FORGE_MATCH_SERVER=http://127.0.0.1:1235/v1 npx vitest run --cache=false tests/eval/match.eval.test.ts
 *
 *   FORGE_MATCH_SERVER   the model's address: LM Studio's own, port 1234, when
 *                        not given (LM Studio shows its port under Developer);
 *                        one that does not end in /v1 is taken for Ollama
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
const row = (name: string, score: Score, of: number): string => `${name.padEnd(46)}${whole(suits(score)).padStart(5)} of ${String(of).padStart(2)}${whole(score.right).padStart(9)}${whole(score.fine).padStart(7)}${whole(score.bare).padStart(10)}${whole(score.wrong).padStart(8)}`
const HEAD = `${''.padEnd(46)}   suits       ${'right'.padStart(6)}${'fine'.padStart(7)}${'no photo'.padStart(10)}${'wrong'.padStart(8)}`

/** One lot of lines, and what each way gave them. */
interface Table {
  of: number
  model: Score
  person: Score
  dropped: Score
  orders: Score
  coin: Score
  better: number
  worse: number
}
const empty = (): Table => ({ of: 0, model: NOTHING, person: NOTHING, dropped: NOTHING, orders: NOTHING, coin: NOTHING, better: 0, worse: 0 })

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

  // Apart: a line that shows a photo today, and one that has a design of its own, a thing or its words alone.
  const [withPhoto, without] = [empty(), empty()]
  const each: string[] = []
  let [unread, blind] = [0, 0]
  for (const project of projects) {
    say(`\n################ ${project.name}`)
    const words: Record<string, string | null> = {}
    for (const name of project.photos) {
      words[name] = await lookAt(files[name], ask)
      if (!words[name]) blind++
      say(`  ${name.padEnd(12)} the model wrote: ${words[name] ?? '(nothing that could be read)'}`)
    }
    const got = await byModel(project, words, ask)
    const person = SET ? null : await byModel(project, IN_WORDS, ask)
    const today = byOrder(project)
    const orders = ordersOf(project.photos).map((order) => byOrder(project, order))
    unread += got.unread
    for (const [table, of] of [[withPhoto, today.map((photo) => photo !== null)], [without, today.map((photo) => photo === null)]] as const) {
      const suited = (photos: readonly (string | null)[]) => (_: unknown, i: number): boolean => of[i] && ['right', 'fine'].includes(verdictOf(project.lines[i], photos[i]))
      const [now, before] = [project.lines.map(suited(got.photos)), project.lines.map(suited(today))]
      table.of += of.filter(Boolean).length
      table.model = plus(table.model, scoreOf(project, got.photos, of))
      if (person) table.person = plus(table.person, scoreOf(project, person.photos, of))
      table.dropped = plus(table.dropped, scoreOf(project, today, of))
      table.orders = plus(table.orders, meanOf(orders.map((photos) => scoreOf(project, photos, of))))
      table.coin = plus(table.coin, coinToss(project, of))
      table.better += now.filter((yes, i) => yes && !before[i]).length
      table.worse += now.filter((yes, i) => !yes && before[i]).length
      if (table === withPhoto) each.push(`   ${project.name.padEnd(24)}${[scoreOf(project, got.photos, of), scoreOf(project, today, of), coinToss(project, of)].map((score) => whole(suits(score)).padStart(13)).join('')}${String(of.filter(Boolean).length).padStart(13)}`)
    }
    for (const [i, marked] of project.lines.entries()) {
      const [now, before] = [got.photos[i], today[i]]
      say(`  ${`${now ?? 'no photo'}: ${verdictOf(marked, now)}`.padEnd(24)} was ${`${before ?? 'no photo'}: ${verdictOf(marked, before)}`.padEnd(24)} "${marked.line}"  [${[...marked.right, ...(marked.ok ?? []).map((name) => `(${name})`)].join(' ')}]`)
    }
  }

  const mean = (all: number[]): string => (all.length > 0 ? `${(all.reduce((a, b) => a + b, 0) / all.length / 1000).toFixed(1)} s each` : 'none')
  const print = (name: string, table: Table): void => {
    say(`\n${name}`)
    say(HEAD)
    say(row('1. MATCH PHOTOS, the model with its own words', table.model, table.of))
    say(row('2. THE ORDER DROPPED, what there is today', table.dropped, table.of))
    say(row('3. A COIN TOSS, on average', table.coin, table.of))
    say(row('   today, over every order they could be in', table.orders, table.of))
    if (!SET) say(row('   the model with a person\'s words', table.person, table.of))
    say(`   Beside today: ${table.better} lines better, ${table.worse} worse.`)
  }
  say(`\n################ ${withPhoto.of + without.of} lines, ${MODEL} at ${SERVER}`)
  print(`THE LINES THAT SHOW A PHOTO TODAY. The button is judged by these.`, withPhoto)
  say(`   By luck alone it would be as good or better ${(100 * byLuck(withPhoto.better, withPhoto.worse)).toFixed(1)} times in 100.`)
  say(`\n   ${'Each project by itself'.padEnd(24)}${['the model', 'the order', 'a coin', 'of'].map((name) => name.padStart(13)).join('')}`)
  for (const line of each) say(line)
  print('THE OTHERS: a number, a question or an offer with a design of its own, a thing for its words, or words only.', without)
  say(`\n${blind} photos with no words, ${unread} lines with no answer. ${took.looks.length} looks, ${mean(took.looks)}; ${took.choices.length} choices, ${mean(took.choices)}.`)
  say(
    [
      '\nHow to read it. "Suits" is right or fine. Read the first table: the button is worth having when its line 1 is far over',
      'its line 2 and its line 3, luck gives as much less than 5 times in 100, and it does not all come from one project. In the',
      'second table a photo now stands where there was none: that is another film, and by itself no proof of a better match.',
      'If the row with a person\'s words is good and line 1 is not, the model does not see well enough: read what it wrote of each',
      'photo. If both are poor, it cannot choose.'
    ].join('\n')
  )
  expect(withPhoto.of).toBeGreaterThan(0)
})
