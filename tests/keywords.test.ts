import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it, expect } from 'vitest'
import { APP_PROP_FILES } from '@shared/assets/catalog'
import {
  PROP_TAGS,
  inflectionsOf,
  matchTriggers,
  normaliseToken,
  wordMatchesTag,
  tagsForProp,
  type PropTrigger
} from '@shared/automation/keywords'
import { segmentIntoSentences, type Transcript, type Word } from '@shared/transcript'

function words(spec: [string, number][]): Word[] {
  return spec.map(([text, startMs], index) => ({
    index, text, startMs, endMs: startMs + 300, confidence: 0.9
  }))
}

function transcript(spec: [string, number][], durationMs = 60_000): Transcript {
  const w = words(spec)
  return { assetId: 'a1', language: 'en', model: 'test', durationMs, words: w, segments: segmentIntoSentences(w) }
}

const fire: PropTrigger = { assetId: 'fire', file: 'props_3d/fire_3d.png', name: 'fire', tags: tagsForProp('fire') }
const brain: PropTrigger = { assetId: 'brain', file: 'props_3d/brain_3d.png', name: 'brain', tags: tagsForProp('brain') }

/** A prop's display name, as the scan makes it from the file (src/main/assets/scan.ts). */
const displayName = (file: string): string => file.replace(/\.png$/, '').replaceAll('_', ' ')
/** The app's own props, as Place props hands them over. */
const APP_TRIGGERS: PropTrigger[] = APP_PROP_FILES.map((file) => {
  const name = displayName(file)
  return { assetId: name, file, name, tags: tagsForProp(name) }
})
/** The props a spoken word brings, of all the app's own. */
const brings = (...spoken: string[]): string[] =>
  matchTriggers(transcript(spoken.map((text, i) => [text, i * 400])), APP_TRIGGERS).map((hit) => hit.name)

/** Names in other scripts, from their code points: a Telugu word and a Hindi one. */
const TELUGU = String.fromCodePoint(0x0c28, 0x0c3f, 0x0c2a, 0x0c4d, 0x0c2a, 0x0c41)
const HINDI = String.fromCodePoint(0x0906, 0x0917)

describe('token matching', () => {
  it('normalises case and punctuation without stemming', () => {
    expect(normaliseToken('Fire,')).toBe('fire')
    expect(normaliseToken('flames')).toBe('flames')
  })

  it('expands a tag into its inflections rather than stemming the word', () => {
    const forms = inflectionsOf('flame')
    expect(forms).toContain('flame')
    expect(forms).toContain('flames')
    // Silent e dropped before -ing.
    expect(forms).toContain('flaming')
    // "-ed" is excluded on purpose: "fired" is not "on fire".
    expect(forms).not.toContain('flamed')
  })

  it('doubles a final consonant, so "run" reaches "running"', () => {
    expect(inflectionsOf('run')).toContain('running')
  })

  it('matches whole tokens only — this is the false-positive guard', () => {
    expect(wordMatchesTag('fire', 'fire')).toBe(true)
    expect(wordMatchesTag('Fire!', 'fire')).toBe(true)
    expect(wordMatchesTag('flames', 'flame')).toBe(true)
    expect(wordMatchesTag('burning', 'burn')).toBe(true)
    // Substring matching would fire on both of these, which is the bug.
    expect(wordMatchesTag('fired', 'fire')).toBe(false)
    expect(wordMatchesTag('brainstorm', 'brain')).toBe(false)
    expect(wordMatchesTag('firefighter', 'fire')).toBe(false)
  })
})

describe('matchTriggers', () => {
  it('matches a word with its exact timing', () => {
    const hits = matchTriggers(transcript([['this', 0], ['is', 500], ['fire', 1000]]), [fire])
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ assetId: 'fire', wordIndex: 2, startMs: 1000 })
  })

  it('matches a synonym, not just the prop name', () => {
    const hits = matchTriggers(transcript([['pure', 0], ['genius', 400]]), [brain])
    expect(hits[0]?.assetId).toBe('brain')
    expect(hits[0]?.tag).toBe('genius')
  })

  it('records why it matched, so the user can see the reason', () => {
    const hits = matchTriggers(transcript([['flames', 0]]), [fire])
    expect(hits[0].matchedWord).toBe('flames')
    expect(hits[0].tag).toBe('flame')
  })

  it('does not match a word that merely contains a tag', () => {
    expect(matchTriggers(transcript([['he', 0], ['got', 300], ['fired', 600], ['brainstorming', 900]]), [fire, brain])).toEqual([])
  })

  it('gives every match, however close and however many: the spacing is the planner’s', () => {
    // Ten in five seconds of a five-second file: the old limit on the whole file kept one.
    const spec: [string, number][] = Array.from({ length: 10 }, (_, i) => [i % 2 === 0 ? 'fire' : 'brain', i * 500])
    const hits = matchTriggers(transcript(spec, 5000), [fire, brain])
    expect(hits.map((h) => h.startMs)).toEqual(spec.map(([, at]) => at))
  })

  it('looks a word up by the rule wordMatchesTag states, for the first prop that has it', () => {
    const second: PropTrigger = { ...fire, assetId: 'second' }
    const spoken = ['fire', 'Flames!', 'flaming', 'hotting', 'fired', 'burnt', 'litt', '', 'thinking', 'mindes', 'reminder']
    for (const text of spoken) {
      const first = [fire, second, brain].find((t) => t.tags.some((tag) => wordMatchesTag(text, tag)))
      expect(matchTriggers(transcript([[text, 0]]), [fire, second, brain]).map((h) => h.assetId), text).toEqual(first ? [first.assetId] : [])
    }
  })

  it('returns nothing for a transcript with no matches', () => {
    expect(matchTriggers(transcript([['hello', 0], ['there', 400]]), [fire])).toEqual([])
  })

  it('returns nothing when there are no triggers or no words', () => {
    expect(matchTriggers(transcript([['fire', 0]]), [])).toEqual([])
    expect(matchTriggers(transcript([]), [fire])).toEqual([])
  })
})

describe('the words of the app’s own props (UI round 1, decision U28)', () => {
  it('every prop the app ships has words of its own under its own name', () => {
    const without = APP_PROP_FILES.map(displayName).filter((name) => !Object.hasOwn(PROP_TAGS, name) || PROP_TAGS[name].length === 0)
    expect(without).toEqual([])
  })

  it('every word is one a transcript can be asked for', () => {
    const odd = Object.entries(PROP_TAGS).flatMap(([name, tags]) => tags.filter((tag) => tag === '' || normaliseToken(tag) !== tag).map((tag) => `${name}: ${tag}`))
    expect(odd).toEqual([])
  })

  it('no word belongs to two props, in any form that is made of it', () => {
    const forms = Object.entries(PROP_TAGS).map(([name, tags]) => ({ name, forms: new Set(tags.flatMap(inflectionsOf)) }))
    const shared: string[] = []
    forms.forEach((a, i) => {
      for (const b of forms.slice(i + 1)) for (const form of a.forms) if (b.forms.has(form)) shared.push(`${a.name} and ${b.name}: ${form}`)
    })
    expect(shared).toEqual([])
  })

  it('the AI products a person names bring the robot: their logos are not ours to ship', () => {
    for (const spoken of ['ChatGPT', 'OpenAI', 'Claude', 'Anthropic', 'Gemini', 'Copilot']) expect(brings(spoken), spoken).toEqual(['robot'])
  })

  it('a hundred is said in figures too, and a bigger number is not one', () => {
    for (const spoken of ['100', '100%', '$100', 'hundred']) expect(brings(spoken), spoken).toEqual(['hundred'])
    for (const spoken of ['100k', '1,000', '1000']) expect(brings(spoken), spoken).toEqual([])
  })

  it('a form that is another word is not a form: "planes" fly, "bookings" are no book, "caring" is no car', () => {
    for (const [spoken, prop] of [
      ['planes', 'airplane'], ['plane', 'airplane'], ['plans', 'calendar'], ['planning', 'calendar'],
      ['books', 'book'], ['car', 'car'], ['cars', 'car'], ['stars', 'star']
    ]) expect(brings(spoken), spoken).toEqual([prop])
    for (const spoken of ['booking', 'bookings', 'caring', 'cares', 'staring', 'stares']) expect(brings(spoken), spoken).toEqual([])
  })

  it('a word that is here another one brings nothing: to book, to check the venue, a photographer’s gear', () => {
    for (const said of ['nobody would book', 'my clients book me', 'book your date', 'book']) expect(brings(...said.split(' ')), said).not.toContain('book')
    for (const said of ['read the book', 'my book', 'a new book.', 'Books change you']) expect(brings(...said.split(' ')), said).toContain('book')
    expect(brings('check', 'the', 'venue')).toEqual(['map pin'])
    expect(brings('check', 'your', 'battery')).toEqual(['battery'])
    for (const said of ['a quick check', 'check.', 'three checks']) expect(brings(...said.split(' ')), said).toContain('check')
    expect(brings('light', 'matters', 'more', 'than', 'gear')).toEqual([])
  })

  it('the words of a wedding, a shop and a home bring their own picture', () => {
    for (const [spoken, prop] of [
      ['chai', 'tea glass'], ['biryani', 'rice bowl'], ['lehenga', 'dress'], ['varmala', 'garland'], ['Diwali', 'diya'],
      ['delivery', 'package'], ['honeymoon', 'suitcase'], ['memories', 'photo prints'], ['discount', 'price tag'],
      ['song', 'music note'], ['travel', 'airplane'], ['family', 'family'], ['hello', 'waving hand']
    ]) expect(brings(spoken), spoken).toEqual([prop])
  })

  it('the block’s own sentence is true: fire on “flame”, a rocket on “launch”', () => {
    const source = readFileSync(join(process.cwd(), 'src/renderer/src/components/tools/Props3d.tsx'), 'utf8').replace(/\s+/g, ' ')
    expect(source).toContain('fire on “flame”, a rocket on “launch”.')
    expect(brings('flame', 'launch')).toEqual(['fire', 'rocket'])
  })
})

describe('tagsForProp', () => {
  it('expands a prop name into its synonyms', () => {
    expect(tagsForProp('fire')).toContain('flame')
    expect(tagsForProp('rocket')).toContain('launch')
    expect(tagsForProp('coin')).toContain('revenue')
    expect(tagsForProp(' Cash Stack ')).toContain('salary')
  })

  it('a longer name gets the words of a prop named in it whole, the longest such name', () => {
    expect(tagsForProp('gold coin')).toBe(PROP_TAGS.coin)
    expect(tagsForProp('coin (2)')).toBe(PROP_TAGS.coin)
    // "lightbulb" and "star" both stand in it; the longer one is the picture.
    expect(tagsForProp('star lightbulb')).toBe(PROP_TAGS.lightbulb)
  })

  it('a prop named inside a word is not that prop', () => {
    expect(tagsForProp('monkey')).toEqual(['monkey'])
    expect(tagsForProp('starfish')).toEqual(['starfish'])
    expect(tagsForProp('red monkey')).toEqual([])
    // Nor is one with a letter of another script against it.
    expect(tagsForProp(`key${TELUGU}`)).toEqual([])
    expect(tagsForProp(`${TELUGU}key`)).toEqual([])
  })

  it('the pack’s holographic badge has no words, and never the badge’s', () => {
    expect(tagsForProp('holographic badge')).toEqual([])
    expect(tagsForProp('old holographic badge')).toEqual([])
    expect(tagsForProp('gold badge')).toBe(PROP_TAGS.badge)
  })

  it('falls back to the name itself for an unknown prop of one word', () => {
    expect(tagsForProp('unicorn')).toEqual(['unicorn'])
    // The name of something every object has is a name like any other.
    expect(tagsForProp('constructor')).toEqual(['constructor'])
  })

  it('has no words for a name no single word can match, or one a transcript cannot be asked for', () => {
    for (const name of ['flying unicorn', TELUGU, HINDI, `${HINDI} 2`, `caf${String.fromCodePoint(0xe9)}`, '', '  ']) {
      expect(tagsForProp(name), name).toEqual([])
    }
  })

  it('a prop with no words is brought by no word, not even one that normalises to nothing', () => {
    expect(normaliseToken(HINDI)).toBe('')
    const spoken = transcript([['flying', 0], ['unicorn', 400], [HINDI, 800], [TELUGU, 1200], ['...', 1600], ['holographic', 2000], ['badge', 2400]])
    for (const name of ['flying unicorn', TELUGU, HINDI, 'holographic badge']) {
      expect(matchTriggers(spoken, [{ assetId: name, file: 'x.png', name, tags: tagsForProp(name) }]), name).toEqual([])
    }
  })
})
