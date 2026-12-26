import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_COLOR, DEFAULT_TEXT, DEFAULT_TRANSFORM, emptyProject, type Clip, type MediaAsset, type TextSpec } from '@shared/timeline'
import { newWordColour, withWordColour } from '@shared/render/wordColour'
import { deserializeProject, serializeProject } from '@shared/project'

/*
 * A word's colour in the real store: every road by which a card's words, or
 * the card itself, change. The rule of which word a colour goes to is
 * tests/wordColour.test.ts's; here it is that the store asks it, with the
 * words as they were when the typing began, and ends that typing where it
 * should. The clock is a pretend one.
 *
 * A star after a word is its colour, whichever it is.
 */

vi.mock('../../src/renderer/src/textCanvas', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/renderer/src/textCanvas')>()),
  bakeText: async () => '/drawn/text.png',
  bakeTextSequence: async () => null
}))

const { useEditor } = await import('../../src/renderer/src/store')

const card = (id: string, start: number): MediaAsset & { clip: Clip } => ({
  id: `asset-${id}`, path: '/drawn/t.png', name: 'Words', kind: 'image', durationFrames: 90, width: 1080, height: 1920, fps: null, hasVideo: true, hasAudio: false, size: 0,
  clip: { id, assetId: `asset-${id}`, trackId: 'v1', start, duration: 60, inPoint: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }, text: { ...DEFAULT_TEXT, content: '', version: 1 } }
})
const s = useEditor.getState
const clip = (id = 'a'): Clip => s().project.clips.find((c) => c.id === id)!
const text = (id = 'a'): TextSpec => clip(id).text!

/** The card's words as they stand, a star after each coloured one, the picked word's too. */
const shown = (spec: TextSpec): string => {
  const own = new Set([...(spec.wordColors ?? []).map((w) => w.word), ...(spec.highlight ? [spec.highlight.word] : [])])
  let word = -1
  const said = spec.content.replace(/\S+/g, (one) => (own.has(++word) ? `${one}*` : one))
  return [said, ...[...own].filter((n) => n > word).map((n) => `word ${n}*`)].join(' ')
}
/** Two cards on the timeline, the first saying this, with these words coloured by a chip. */
const start = (content: string, ...words: number[]): void => {
  const [a, b] = [card('a', 0), card('b', 100)]
  useEditor.setState({
    ...useEditor.getInitialState(),
    project: { ...emptyProject('words'), assets: [a, b].map(({ clip: _clip, ...asset }) => asset), clips: [a.clip, b.clip] },
    selectedClipId: 'a', selectedClipIds: ['a'], past: [], future: []
  })
  void s().setText('a', { content })
  for (const word of words) chip(word)
  useEditor.setState({ past: [], future: [] })
}
const chip = (word: number, id = 'a'): void => void s().setText(id, withWordColour(text(id), word, newWordColour(text(id))))

const wait = (ms: number): void => void vi.advanceTimersByTime(ms)
/** Letters typed one by one before (or after) a word of the card, 100 ms apart, as the dock's box writes them. */
const type = (letters: string, at: string, after = false, id = 'a'): void => {
  let place = text(id).content.indexOf(at) + (after ? at.length : 0)
  for (const letter of letters) {
    const { content } = text(id)
    void s().setText(id, { content: content.slice(0, place) + letter + content.slice(place) })
    place++
    wait(100)
  }
}
/** A word taken out letter by letter from its end, and others typed there at once. */
const over = (word: string, letters: string, place = text().content.indexOf(word)): void => {
  for (let left = word.length; left > 0; left--) {
    const { content } = text()
    void s().setText('a', { content: content.slice(0, place + left - 1) + content.slice(place + left) })
    wait(100)
  }
  let at = place
  for (const letter of letters) {
    const { content } = text()
    void s().setText('a', { content: content.slice(0, at) + letter + content.slice(at) })
    at++
    wait(100)
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.stubGlobal('window', { forge: {} })
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('typed in the dock', () => {
  it('VERY in front of LONG, letter by letter: LONG keeps its colour and VERY has none', () => {
    start('WE TURN LONG VIDEOS', 2)
    type('VERY ', 'LONG')
    expect(shown(text())).toBe('WE TURN VERY LONG* VIDEOS')
  })

  it('LONG taken out and typed again has its colour again', () => {
    start('WE TURN LONG VIDEOS', 2)
    over('LONG', 'LONG')
    expect(shown(text())).toBe('WE TURN LONG* VIDEOS')
  })

  it('the four sessions a run without an end got wrong, with their pauses', () => {
    start('WE TURN LONG VIDEOS', 2)
    over('LONG', 'SHORT')
    wait(3000)
    over('VIDEOS', 'CLIPS')
    wait(3000)
    type(' FAST', 'CLIPS', true)
    expect(shown(text())).toBe('WE TURN SHORT* CLIPS FAST')

    start('WE TURN LONG VIDEOS', 2)
    over('LONG', 'SHORT')
    wait(3000)
    type('VERY ', 'SHORT')
    expect(shown(text())).toBe('WE TURN VERY SHORT* VIDEOS')

    start('HELLO', 0)
    over('HELLO', 'HEY')
    wait(3000)
    type(' THERE YOU', 'HEY', true)
    expect(shown(text())).toBe('HEY* THERE YOU')

    start('MAKE VIDOES TODAY', 1)
    over('OES', 'EOS')
    wait(3000)
    over('TODAY', 'NOW')
    wait(3000)
    type('GOOD ', 'VIDEOS')
    expect(shown(text())).toBe('MAKE GOOD VIDEOS* NOW')
  })

  it('and without a pause where the next key is in other words: those are a run of their own', () => {
    start('WE TURN LONG VIDEOS', 2)
    over('LONG', 'SHORT')
    over('VIDEOS', 'CLIPS')
    type(' FAST', 'CLIPS', true)
    expect(shown(text())).toBe('WE TURN SHORT* CLIPS FAST')
  })

  it('a word that stands twice, and the coloured one of the two is retyped: it keeps its colour, and the other has none', () => {
    start('NO NO EXCUSES', 1)
    over('NO', 'MORE', 3)
    expect(shown(text())).toBe('NO MORE* EXCUSES')

    start('MORE MORE VIDEOS', 0)
    over('MORE', 'MANY')
    expect(shown(text())).toBe('MANY* MORE VIDEOS')

    start('NO NO NO', 1)
    over('NO', 'YES', 3)
    expect(shown(text())).toBe('NO YES* NO')
  })

  it('its like typed in front of it, or taken out beside it, letter by letter: where the keys fell says which of the two is which', () => {
    start('WE GO NOW', 1)
    type('GO ', 'GO')
    expect(shown(text())).toBe('WE GO GO* NOW')

    start('NO NO YES', 1)
    over(' NO', '', 2)
    expect(shown(text())).toBe('NO YES')
  })

  it('a chip pressed between two letters is kept, and the typing after it starts from there', () => {
    start('WE TURN LONG VIDEOS', 2)
    type(' IN', 'VIDEOS', true)
    chip(0)
    type('TO', 'IN', true)
    expect(shown(text())).toBe('WE* TURN LONG* VIDEOS INTO')
    // Its colour is the last one in use on the card.
    expect(new Set(text().wordColors!.map((w) => w.color)).size).toBe(1)
  })

  it('what is typed on one card is not compared with another’s', () => {
    start('WE TURN LONG VIDEOS', 2)
    void s().setText('b', { content: 'LONG ONES' })
    chip(0, 'b')
    type('VERY ', 'LONG')
    type('SO ', 'LONG', false, 'b')
    expect([shown(text()), shown(text('b'))]).toEqual(['WE TURN VERY LONG* VIDEOS', 'SO LONG* ONES'])
  })

  it('a letter and its colour are one undo step; undo and redo bring back each word with its own', () => {
    start('WE TURN LONG VIDEOS', 2)
    const before = text()
    type('VERY ', 'LONG')
    expect(s().past).toHaveLength(1)
    s().undo()
    expect(text()).toBe(before)
    // Typed on from the words undo brought back, and not from what was undone.
    type('NOT ', 'WE')
    expect(shown(text())).toBe('NOT WE TURN LONG* VIDEOS')
    s().undo()
    s().redo()
    expect(shown(text())).toBe('NOT WE TURN LONG* VIDEOS')
  })
})

describe('whole words at once', () => {
  it('the box on the picture writes all its words on leaving it: the colour is on the same word', () => {
    start('WE TURN LONG VIDEOS', 2)
    void s().setText('a', { content: 'NOW WE TURN YOUR LONG VIDEOS INTO CLIPS' })
    expect(shown(text())).toBe('NOW WE TURN YOUR LONG* VIDEOS INTO CLIPS')
  })

  it('of two equal words the one that changed there, and with one of them gone, which of them nobody can tell, the colour is kept', () => {
    start('NO NO EXCUSES', 1)
    void s().setText('a', { content: 'NO MORE EXCUSES' })
    expect(shown(text())).toBe('NO MORE* EXCUSES')
    wait(3000)
    start('NO NO EXCUSES', 1)
    void s().setText('a', { content: 'NO EXCUSES' })
    expect(shown(text())).toBe('NO* EXCUSES')
  })

  it('a colour put on in the same write is not moved', () => {
    start('WE TURN LONG VIDEOS', 2)
    void s().setText('a', { content: 'NEW WORDS', wordColors: [{ word: 1, color: '#0000ff' }] })
    expect(text().wordColors).toEqual([{ word: 1, color: '#0000ff' }])
  })
})

describe('the Director’s picked word', () => {
  it('moves with its word, and goes when it goes', () => {
    start('WE TURN LONG VIDEOS')
    useEditor.setState((now) => ({ project: { ...now.project, clips: now.project.clips.map((c) => (c.id === 'a' ? { ...c, text: { ...c.text!, highlight: { word: 2, color: '#FFD400', scale: 1.15 } } } : c)) } }))
    type('VERY ', 'LONG')
    expect(text().highlight).toEqual({ word: 3, color: '#FFD400', scale: 1.15 })
    expect('wordColors' in text()).toBe(false)
    wait(3000)
    void s().setText('a', { content: 'WE TURN VIDEOS' })
    expect(text().highlight).toBeUndefined()
  })
})

describe('the card itself', () => {
  it('split, duplicated, copied and pasted, every one of them has its colours, and keeps them apart', async () => {
    start('WE TURN LONG VIDEOS', 2)
    void s().setText('a', { glow: 0.5, glowColor: '#0000ff' })
    const own = { wordColors: text().wordColors, glow: 0.5, glowColor: '#0000ff' }
    s().splitAt(30, 'a')
    await s().duplicateSelection()
    s().copySelection()
    s().setPlayhead(400)
    await s().pasteClipboard()
    const cards = s().project.clips.filter((c) => c.text?.content === 'WE TURN LONG VIDEOS')
    expect(cards).toHaveLength(4)
    for (const c of cards) expect(c.text).toMatchObject(own)
    // Typing in one leaves the others as they are.
    type('VERY ', 'LONG', false, cards[3].id)
    expect(cards.map((c) => shown(text(c.id)))).toEqual(['WE TURN LONG* VIDEOS', 'WE TURN LONG* VIDEOS', 'WE TURN LONG* VIDEOS', 'WE TURN VERY LONG* VIDEOS'])
  })

  it('saved and opened again, it is the same; a card that never had a colour has no trace of the fields', () => {
    start('WE TURN LONG VIDEOS', 2)
    void s().setText('a', { glow: 0, glowColor: '#0000ff' })
    chip(0, 'b')
    void s().setText('b', withWordColour(text('b'), 0, null))
    void s().setText('b', { styleId: 'gold', glow: undefined, glowColor: undefined })
    const opened = deserializeProject(JSON.parse(JSON.stringify(serializeProject(s().project)))).project.clips
    expect(opened[0].text).toEqual(text())
    for (const field of ['wordColors', 'glow', 'glowColor', 'highlight']) expect(Object.keys(opened[1].text!)).not.toContain(field)
  })
})
