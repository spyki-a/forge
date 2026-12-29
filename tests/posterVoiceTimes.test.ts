import { describe, expect, it } from 'vitest'
import { bigWord, partsOf } from '@shared/posters/words'
import { linesHeard, saidElsewhere, wordsHeard, type HeardWord } from '@shared/posters/heard'
import { voiceTimes } from '@shared/posters/voiceTimes'
import type { TimedLine } from '@shared/posters/times'
import { segmentIntoSentences, type Transcript, type Word } from '@shared/transcript'
import { splitClip, type Clip, type Project } from '@shared/timeline'
import { withClipSpeed } from '@shared/render/speed'
import { clip, project } from './fixtures/posters/laid'

/*
 * Posters that change when each line is said (heard.ts, voiceTimes.ts), over
 * made-up recordings. A recording is written as it is spoken: a word every
 * 0.3 s, "|" for a second's pause, "/" for a short one.
 */
const FPS = 30
const WORD_MS = 300
const spoken = (script: string, from = 0): Word[] => {
  let at = from
  const words: Word[] = []
  for (const text of script.split(/\s+/).filter(Boolean)) {
    if (text === '|') at += 1000
    else if (text === '/') at += 400
    else {
      words.push({ index: words.length, text, startMs: at, endMs: at + WORD_MS - 20, confidence: 0.9 })
      at += WORD_MS
    }
  }
  return words
}
const recorded = (script: string, from = 0): Transcript => {
  const words = spoken(script, from)
  return { assetId: 'take', language: 'en', model: 'made up', durationMs: 60_000, words, segments: segmentIntoSentences(words) }
}
const take = (more: Partial<Clip> = {}): Clip => clip('take-1', 'a1', 0, 1800, { assetId: 'take', ...more })
const heard = (script: string): HeardWord[] => wordsHeard([take()], { take: recorded(script) }, FPS)

/** Each line with the words it begins and ends with, and its big one, as they were heard: "The … perfect, light". */
const said = (lines: string[], script: string): (string | null)[] => {
  const words = heard(script)
  // The nth time that word is said, so that a line said twice can be told.
  const name = (at: number): string => `${words[at].text}${words.slice(0, at).filter((w) => w.text === words[at].text).length > 0 ? `(${words.slice(0, at + 1).filter((w) => w.text === words[at].text).length})` : ''}`
  return linesHeard(lines, lines.map(bigWord), words, FPS).map((l) => l && `${name(l.from)} … ${name(l.to)}, ${name(l.big)}`)
}

describe('where a line is said', () => {
  const LINES = ['The light was perfect', 'We opened our cafe in March', 'She said yes']

  it('as it was typed: its first word, its last and its big one', () => {
    expect(said(LINES, 'The light was perfect. | We opened our cafe in March. | She said yes.')).toEqual(['The … perfect., perfect.', 'We … March., March.', 'She … yes., yes.'])
  })

  it('with two lines run together, and with talk before, between and after them', () => {
    expect(said(LINES, 'the light was perfect we opened our cafe in march she said yes')).toEqual(['the … perfect, perfect', 'we … march, march', 'she … yes, yes'])
    expect(said(LINES, 'okay is this on | the thing is / the light was perfect. | um so what was the next one | we opened our cafe in March. | she said yes. | and that is all of it'))
      .toEqual(['the(3) … perfect., perfect.', 'we … March., March.', 'she … yes., yes.'].map((l) => l.replace('the(3)', 'the(2)')))
  })

  it('in another way: from where that sentence begins, with the big word where it is said, or as far into it as it stands in the line', () => {
    expect(said(['Our tree is finally up'], 'Look at this. | The tree is up, finally.')).toEqual(['The … finally., finally.'])
    expect(said(['We opened our cafe in March'], 'So | in March we opened that cafe of ours')).toEqual(['in … cafe, March'])
    expect(said(['The garden was a quiet one'], 'the garden was so peaceful that nobody left')).toEqual(['the … was, so'])
    // In the sentence the line before it ends in, no more words are taken than were typed.
    expect(said(['She said yes', 'Then everybody cried'], 'she said yes to him right there and the whole room cried everybody did')).toEqual(['she … yes, yes', 'whole … cried, cried'])
  })

  it('said twice it is the first time, and begun, broken off and said again from where it was begun, with its big word where that is said', () => {
    expect(said(LINES, 'The light was perfect. | The light was perfect. | We opened our cafe in March. | She said yes.')[0]).toBe('The … perfect., perfect.')
    expect(said(['The light was perfect', 'We shot forty weddings last year'], 'The light was perfect. | We shot four, / sorry, / we shot forty weddings last year.')).toEqual(['The … perfect., perfect.', 'We … year., forty'])
    // The big word was in the beginning that was broken off.
    expect(said(['We shot forty weddings last year'], 'We shot forty wed / we shot forty weddings last year')).toEqual(['We … year, forty'])
    // "We" alone is no beginning of the line, and nor is one from long ago.
    expect(said(['We shot forty weddings'], 'we are here again | we shot forty weddings')).toEqual(['we(2) … weddings, forty'])
    expect(said(['We shot forty weddings'], 'we shot | | | | | | | | | we shot forty weddings')).toEqual(['we(2) … weddings, forty'])
  })

  it('left out it is not heard, though its small words are, and its neighbours are', () => {
    expect(said(['The light was perfect', 'The cake was a day late', 'She said yes'], 'The light was perfect and it was the best of days and she said yes')).toEqual(['The … perfect, perfect', null, 'she … yes, yes'])
    // A line of nothing but small words is heard when half of it is.
    expect(said(['And there we are', 'She said yes'], 'and there we are | she said yes')[0]).toBe('and … are, are')
    expect(said(['And there we are', 'She said yes'], 'and then | she said yes')[0]).toBeNull()
    // Under a third of the words that say something: one of four.
    expect(said(['Good coffee needs patient people'], 'I like people')).toEqual([null])
  })

  it('a number is the same one said as a word, and written as one', () => {
    expect(said(['We shot 40 weddings', '50% off till Sunday', 'It cost $2,500'], 'we shot forty weddings | fifty percent off till sunday | it cost two thousand five hundred dollars')).toEqual(['we … weddings, forty', 'fifty … sunday, fifty', 'it … dollars, two'])
    expect(said(['Forty-two people came', 'We left at 2am'], '42 people came. | We left at 2 a.m.')).toEqual(['42 … came., people', 'We … a.m., 2'])
  })

  it('spelled otherwise, in one word or two, and in another form', () => {
    expect(said(['They met in a bookshop café', 'He was opening presents'], 'they met in a book shop cafe | he opened the present')).toEqual(['they … cafe, book', 'he … present, present'])
  })

  it('in Hindi and in Telugu', () => {
    // One sign for the nasal or the other: both are written, and here nothing else tells the line.
    expect(said(['हाँ'], 'अच्छा | हां')).toEqual(['हां … हां, हां'])
    // "am" says nothing of the line, whichever way it is written.
    expect(said(['मैं खुश हूँ'], 'थकी हूं')).toEqual([null])
    expect(said(['हमारी शादी की रोशनी', 'उसने हाँ कहा', 'बारिश पूरे दिन हुई'], 'हमारी शादी की रोशनी। | उसने हां कहा। | बारिश तो पूरे दिन हुई')).toEqual(['हमारी … रोशनी।, रोशनी।', 'उसने … कहा।, कहा।', 'बारिश … हुई, हुई'].map((l, i) => (i === 1 ? expect.stringMatching(/^उसने … कहा।, /) : i === 2 ? expect.stringMatching(/^बारिश … हुई, /) : l)))
    expect(said(['మా పెళ్లి వెలుగు', 'ఆమె అవును అంది', 'రోజంతా వాన పడింది'], 'మా పెళ్లి వెలుగు | ఆమె అవును అన్నది | రోజంతా వాన పడుతోంది')).toEqual([expect.stringMatching(/^మా … వెలుగు, /), expect.stringMatching(/^ఆమె … /), expect.stringMatching(/^రోజంతా … /)])
  })

  it('a long digression in the middle of a line does not end it, and a word of it that comes a minute later is not its', () => {
    expect(said(['We opened our cafe in March'], 'we opened our cafe which by the way took three years and more paper than you would believe in march')).toEqual(['we … march, march'])
    const talk = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ')
    expect(said(['The light was perfect', 'She said yes'], `the light was ${talk} perfect she said yes`)[0]).toMatch(/^the … was/)
  })

  it('takes no longer than a moment for thirty lines in a talk of three hours, or in one that was made to be slow', () => {
    const file = { asset: 'take', index: 0, fromMs: 0, toMs: 0 }
    const many = Array.from({ length: 30 }, (_, i) => `The ${i} light was perfect in our cafe in March again and again`)
    const words = Array.from({ length: 200_000 }, (_, i): HeardWord => ({ text: i % 3 ? 'the' : `a${i}`, at: i, to: i + 1, ...file }))
    const from = Date.now()
    linesHeard(many, many.map(bigWord), words, FPS)
    linesHeard(['a '.repeat(20_000)], [null], words, FPS)
    linesHeard(many, many.map(bigWord), [{ text: '1,'.repeat(200_000), at: 0, to: 1, ...file }, { text: '-'.repeat(200_000), at: 1, to: 2, ...file }], FPS)
    saidElsewhere(many, many.map(() => null), words)
    // 1.7 s alone on a Mac, and 10 s there with the whole suite three times at once. Without the two limits on what is compared it is 47 s alone.
    expect(Date.now() - from).toBeLessThan(30_000)
  })

  it('a line typed in another place than it was said is told from one that nobody said', () => {
    const elsewhere = (lines: string[], script: string): boolean[] => {
      const words = heard(script)
      return saidElsewhere(lines, linesHeard(lines, lines.map(bigWord), words, FPS), words)
    }
    const script = 'The light was perfect. | We opened our cafe in March. | She said yes. | It rained all day.'
    expect(elsewhere([LINES[1], 'It rained all day', LINES[0]], script)).toEqual([false, false, true])
    expect(elsewhere(LINES, script)).toEqual([false, false, false])
    // One word of it is, or all of them here and there, or only as what another line is.
    expect(elsewhere(['The light was perfect', 'Our cafe has a garden', 'She said yes'], script)).toEqual([false, false, false])
    expect(elsewhere(['It rained all day', 'Perfect weather in the garden'], script)).toEqual([false, false])
    expect(elsewhere(['She said yes', 'She said yes'], script)).toEqual([false, false])
  })
})

/* ------------------------------------------------------------------------- times */

const timed = (line: string): TimedLine => {
  const big = bigWord(line)
  return { line, big, lead: big ? partsOf(line, big).lead : '', alone: false }
}
/** One clip of the recording that goes on long after its last word. */
const takes = (start: number, end = start + 1800): { start: number; end: number }[] => [{ start, end }]
const LINES = ['The light was perfect', 'We opened our cafe in March', 'She said yes']
const SCRIPT = 'The light was perfect. | We opened our cafe in March. | She said yes.'
/** The frame a word of the script is said on. */
const at = (script: string, nth: number, from = 0): number => Math.ceil((spoken(script, from)[nth].startMs * FPS) / 1000 - 1e-9)

describe('when its poster is there', () => {
  it('from a tenth of a second before its first word until the next one’s, the last a second after its last word, and each big word whole as it is heard', () => {
    const { spans, heard: are } = voiceTimes(LINES.map(timed), heard(SCRIPT), takes(0), FPS)!
    expect(are).toEqual([true, true, true])
    expect(spans.map((s) => s.start)).toEqual([0, at(SCRIPT, 4) - 3, at(SCRIPT, 10) - 3])
    for (let i = 1; i < 3; i++) expect(spans[i].start).toBe(spans[i - 1].start + spans[i - 1].duration)
    const ends = spoken(SCRIPT).at(-1)!.endMs / 1000
    expect(spans[2].start + spans[2].duration).toBe(Math.ceil(ends * FPS) + 30)
    // "perfect" is the fourth word and "March" the tenth; five frames before each its zoom begins.
    expect(spans.map((s) => s.start + s.bigAt! + 5)).toEqual([at(SCRIPT, 3), at(SCRIPT, 9), at(SCRIPT, 12)])
  })

  it('somebody who thinks in the middle of a long sentence cuts nothing, and nothing is left standing over the next one', () => {
    const story = [
      'Last winter I / / / / / / rented a small boat on the green lake.',
      'The water was flat at first / / / and later / / the wind turned us round.',
      'Both oars broke / / so / / / we paddled with our hands and slept in a boathouse till morning.',
      'My brother still laughs about those gloves.'
    ]
    const script = story.join(' / / ')
    const typed = story.map((s) => s.replace(/ \//g, ''))
    expect(typed.map((s) => s.split(' ').length)).toEqual([11, 13, 16, 7])
    const firsts = typed.map((_, i) => typed.slice(0, i).join(' ').split(' ').filter(Boolean).length)
    // A small speech model gives a word all the time until the next one, so that no pause shows but between two sentences.
    const joined = spoken(script).map((w, i, all) => ({ ...w, endMs: /\.$/.test(w.text) || i === all.length - 1 ? w.endMs : all[i + 1].startMs }))
    for (const words of [spoken(script), joined]) {
      const { spans, heard: are } = voiceTimes(typed.map(timed), wordsHeard([take()], { take: { ...recorded(script), words } }, FPS), takes(0), FPS)!
      expect(are).toEqual([true, true, true, true])
      expect(spans.map((s) => s.start)).toEqual([0, ...firsts.slice(1).map((nth) => at(script, nth) - 3)])
      for (let i = 1; i < 4; i++) expect(spans[i].start).toBe(spans[i - 1].start + spans[i - 1].duration)
    }
  })

  it('the first from the beginning of the recording, when that is less than two seconds before its first word', () => {
    const later = (ms: number): number => voiceTimes(LINES.map(timed), wordsHeard([take({ start: 100 })], { take: recorded(SCRIPT, ms) }, FPS), takes(100), FPS)!.spans[0].start
    expect(later(1900)).toBe(100)
    expect(later(2600)).toBe(100 + 78 - 3)
    // And never before the film.
    expect(voiceTimes(LINES.map(timed), heard(SCRIPT), takes(0), FPS)!.spans[0].start).toBe(0)
  })

  it('the last to the end of the recording, when that is less than two seconds after it', () => {
    const said = heard('she said yes')
    const ends = (end: number): number => {
      const [{ start, duration }] = voiceTimes([timed('She said yes')], said, takes(0, end), FPS)!.spans
      return start + duration
    }
    // Its last word ends at 27, and its second at 57.
    expect([40, 80, 116, 117, 400].map(ends)).toEqual([57, 80, 116, 57, 57])
  })

  it('a big word that is said last is there for half a second all the same', () => {
    const quick = 'she said yes and we cried'
    const [first] = voiceTimes(['She said yes', 'And we cried'].map(timed), heard(quick), takes(0), FPS)!.spans
    expect(first.duration - first.bigAt!).toBe(15)
  })

  it('a poster of nothing but its big word is never empty, and comes with it', () => {
    const [span] = voiceTimes([{ ...timed('Yes'), alone: true }], heard('yes'), takes(0), FPS)!.spans
    expect(span.bigAt).toBeUndefined()
  })

  it('a line that is not in the recording has its place between its neighbours, by length; the one before it is said to its end', () => {
    const missing = ['The light was perfect', 'The cake was a whole day late', 'She said yes']
    const { spans, heard: are } = voiceTimes(missing.map(timed), heard('The light was perfect. | | | She said yes.'), takes(0), FPS)!
    expect(are).toEqual([true, false, true])
    expect(spans[1].start).toBeGreaterThanOrEqual(at('The light was perfect. | x', 3) + 8)
    expect(spans[1].duration).toBeGreaterThan(24)
    expect(spans[2].start).toBe(at('The light was perfect. | | | She said yes.', 4) - 3)
    // No pause between them: the first gives it some of its own.
    const close = voiceTimes(missing.map(timed), heard('the light was perfect she said yes'), takes(0), FPS)!.spans
    expect(close[1].duration).toBeGreaterThanOrEqual(15)
    expect(close[2].start).toBe(33)
    // Before the first that is heard, and after the last.
    const round = voiceTimes(['One more thing nobody expected', 'She said yes', 'Come and see the garden'].map(timed), wordsHeard([take({ start: 60 })], { take: recorded('she said yes', 5000) }, FPS), takes(60), FPS)!
    expect(round.heard).toEqual([false, true, false])
    expect(round.spans[0].start).toBeGreaterThanOrEqual(60)
    expect(round.spans[1].start).toBe(60 + 150 - 3)
    expect(round.spans[2].duration).toBeGreaterThan(60)
  })

  it('a line that is said is there as it is said, however many that nobody said come after it', () => {
    const lines = ['The light was perfect', 'The cake was a day late', 'Nobody minded', 'It rained until noon', 'Everybody danced', 'She said yes']
    // Its poster is there from the recording's beginning, a second and more before its first word.
    const words = wordsHeard([take()], { take: recorded('the light was perfect | she said yes', 1200) }, FPS)
    const { spans, heard: are } = voiceTimes(lines.map(timed), words, takes(0), FPS)!
    expect(are).toEqual([true, false, false, false, false, true])
    expect(spans[0].start).toBe(0)
    expect(spans[1].start).toBeGreaterThan(words[0].at + 6)
    expect(spans[5].start).toBe(words[4].at - 3)
  })

  it('no line is dropped and none is without a frame, however they are said', () => {
    const lines = [...LINES, 'Nobody says this one', 'Nor this other sentence', 'Stop']
    const { spans } = voiceTimes(lines.map(timed), heard('perfect cafe yes stop'), takes(0), FPS)!
    expect(spans).toHaveLength(6)
    spans.forEach((s, i) => {
      expect(s.duration).toBeGreaterThan(0)
      if (i > 0) expect(s.start).toBe(spans[i - 1].start + spans[i - 1].duration)
    })
  })

  it('a recording in which not one line is said gives no times', () => {
    expect(voiceTimes(LINES.map(timed), heard('somebody else talks of other matters'), takes(0), FPS)).toBeNull()
    expect(voiceTimes(LINES.map(timed), [], [], FPS)).toBeNull()
  })
})

describe('a take on the timeline', () => {
  const base = (): Project => {
    const p = project(LINES.join('\n'), { clips: [take({ start: 90 })] })
    return { ...p, assets: [...p.assets, { id: 'take', path: '/take.wav', name: 'take.wav', kind: 'audio', durationFrames: 1800, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 9 }], transcripts: { take: recorded(SCRIPT, 1000) } }
  }
  const takes = (p: Project): Clip[] => p.clips.filter((c) => c.assetId === 'take').sort((a, b) => a.start - b.start)
  const wordsOf = (p: Project): HeardWord[] => wordsHeard(takes(p), p.transcripts, FPS)
  const split = (p: Project, frame: number): Project => ({ ...p, clips: p.clips.flatMap((c) => (c.id === 'take-1' ? splitClip(c, frame)!.map((half, i) => ({ ...half, id: `take-${i + 1}` })) : [c])) })
  const texts = (words: HeardWord[]): string => words.map((w) => w.text).join(' ')

  it('is heard where it stands', () => {
    expect(wordsOf(base())[0]).toMatchObject({ text: 'The', at: 120, to: 129 })
  })

  it('cut in the middle of a word it has that word once, and every other one', () => {
    const whole = wordsOf(base())
    // Inside "opened", whichever side its middle is on.
    for (const frame of [whole[5].at + 1, whole[5].at + 7]) {
      const cut = wordsOf(split(base(), frame))
      expect(texts(cut)).toBe(texts(whole))
      cut.forEach((w, i) => expect(Math.abs(w.at - whole[i].at)).toBeLessThanOrEqual(i === 5 ? 7 : 0))
    }
  })

  it('with a pause taken out of it, each piece is heard where it was put', () => {
    const whole = wordsOf(base())
    const cut = split(base(), whole[4].at - 6)
    const moved = { ...cut, clips: cut.clips.map((c) => (c.id === 'take-2' ? { ...c, start: c.start - 20 } : c)) }
    expect(wordsOf(moved).map((w) => w.at)).toEqual(whole.map((w, i) => (i < 4 ? w.at : w.at - 20)))
  })

  it('faster, slower and begun in the middle', () => {
    const whole = wordsOf(base())
    for (const speed of [2, 0.5, 1.5]) {
      const got = wordsOf(withClipSpeed(base(), 'take-1', speed))
      got.forEach((w, i) => expect(Math.abs(w.at - 90 - (whole[i].at - 90) / speed), `${w.text} at ${speed}`).toBeLessThanOrEqual(1))
    }
    const from = whole[4].at - 90
    const late = wordsHeard([take({ start: 10, inPoint: from, duration: 600 })], base().transcripts, FPS)
    expect(late[0]).toMatchObject({ text: 'We', at: 10 })
    expect(voiceTimes(LINES.map(timed), late, [{ start: 10, end: 610 }], FPS)!.heard).toEqual([false, true, true])
  })

  it('begun a breath before its first word it has that word, though the transcript lets it begin in the silence before', () => {
    // "The" is written from 0 to 1.2 s and said from .9 on.
    const words = spoken(SCRIPT, 1200).map((w, i) => (i === 0 ? { ...w, startMs: 0, endMs: 1200 } : { ...w }))
    const from = (inPoint: number): HeardWord => wordsHeard([take({ inPoint })], { take: { ...recorded(SCRIPT), words } }, FPS)[0]
    expect(from(21)).toMatchObject({ text: 'The', at: 0, to: 15 })
    // So little of it is no word.
    expect(from(34).text).toBe('light')
  })

  it('ended where a long pause was cut out it has the word before that, though the transcript lets it last to the next one', () => {
    // "The" is said until .3 s and written until 2 s, where "light" begins.
    const words = spoken(SCRIPT, 2000).map((w, i) => (i === 0 ? { ...w, startMs: 0, endMs: 2000 } : { ...w }))
    const PAUSES = [{ asset: 'take', from: 466, to: 1900 }]
    const texts = (pieces: Clip[], all = words, pauses = PAUSES): string[] => wordsHeard(pieces, { take: { ...recorded(SCRIPT), words: all } }, FPS, pauses).slice(0, 3).map((w) => w.text)
    const [before, after] = [take({ duration: 14 }), take({ id: 'b', start: 14, inPoint: 57 })]
    expect(texts([before, after])).toEqual(['The', 'light', 'was'])
    expect(wordsHeard([before], { take: { ...recorded(SCRIPT), words } }, FPS, PAUSES)[0]).toMatchObject({ at: 0, to: 14 })
    // Cut there by hand it is a word that was cut, as it always was: nobody knows whether anything was said.
    expect(texts([before, after], words, [])).toEqual(['light', 'was', 'perfect.'])
    expect(texts([before, after], words, [{ ...PAUSES[0], asset: 'another' }])).toEqual(['light', 'was', 'perfect.'])
    // Its middle was cut out by hand, and then a pause out of what is left behind that: it is said there once.
    const [front, back] = [take({ duration: 6 }), take({ id: 'b', start: 6, inPoint: 34 })]
    const parts = [front, { ...back, duration: 5 }, take({ id: 'c', start: 11, inPoint: 48 })]
    for (const [pieces, pauses] of [[[front, back], []], [parts, [{ asset: 'take', from: 1300, to: 1600 }]]] as const) expect(texts([...pieces], words, [...pauses])).toEqual(['The', 'light', 'was'])
    // However long that word usually is: of a price that ended in a pause neither piece had it.
    const price = words.map((w, i) => (i === 0 ? { ...w, text: '$90', endMs: 950 } : w))
    expect(texts([before, take({ id: 'b', start: 14, inPoint: 23 })], price, [{ asset: 'take', from: 466, to: 767 }])).toEqual(['$90', 'light', 'was'])
    // And it is still said once where both of its ends play.
    expect(texts([before, take({ id: 'b', start: 14, inPoint: 50 })])).toEqual(['The', 'light', 'was'])
    expect(texts([take({ duration: 6 }), take({ id: 'b', start: 6, inPoint: 9, duration: 8 }), take({ id: 'c', start: 14, inPoint: 57 })])).toEqual(['The', 'light', 'was'])
  })

  it('held on one frame it says nothing', () => {
    expect(wordsHeard([take({ hold: true })], base().transcripts, FPS)).toEqual([])
  })
})
