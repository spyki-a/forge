import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type MediaAsset } from '@shared/timeline'
import type { CompletionRequest, CompletionResult } from '@shared/director/provider'

/*
 * The Director's pool through the store and the panel (docs/BETA.md R2
 * items 1, 2 and 3): Direct casts the person's own pictures less any left
 * out, and nothing the Library brought; the switch is one undo step and is
 * saved on the asset; the panel lists every picture with its switch; and the
 * Length box clamps when it is left, never on a key.
 *
 * The store mocked to a plain selector over the REAL store's state, as
 * directorNotes.test.tsx does, so the panel renders what the store holds.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})

const { ALL_LEFT_OUT, useEditor } = await import('../../src/renderer/src/store')
const {
  ALL_LEFT_OUT_LINE,
  Director,
  LEAVE_OUT,
  LEAVE_OUT_TITLE,
  LENGTH_MAX,
  LENGTH_MIN,
  LENGTH_TITLE,
  PUT_BACK,
  PUT_BACK_TITLE,
  adSecondsFrom,
  inTheAdLine,
  leaveOutSwitch,
  lengthBoxHandlers
} = await import('../../src/renderer/src/components/Director')
const { serializeProject, deserializeProject } = await import('@shared/project')

const photo = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1080, height: 1350, fps: null, hasVideo: true, hasAudio: false, size: 10, ...over
})

let spine: CompletionRequest[]
let notices: { message: string; tone?: string }[]

beforeEach(() => {
  spine = []
  notices = []
  vi.stubGlobal('window', {
    forge: {
      fileKeys: async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `k:${p}`])),
      // Every picture its own: the gate leaves none out as a near-copy.
      measurePhotos: async (paths: string[]) => ({
        measures: paths.map((p, i) => ({
          path: p, sharpness: 400, luma: 0.5, lumaStd: 0.2, darkClip: 0, brightClip: 0,
          dhash: ['ff00ff00ff00ff00', '00ff00ff00ff00ff', 'f0f0f0f00f0f0f0f', '0f0f0f0ff0f0f0f0'][i % 4], width: 1080, height: 1350
        })),
        keys: Object.fromEntries(paths.map((p) => [p, `k:${p}`]))
      }),
      directorComplete: async (r: CompletionRequest): Promise<CompletionResult> => {
        if (!r.images) spine.push(r)
        // Prose: the standard cut lands, cast from the menu's pictures.
        return { text: 'prose', provider: 'openai', model: 'fake', promptTokens: 1, outputTokens: 1, durationMs: 1, truncated: false }
      },
      builtInLooks: async () => [],
      renderSolid: async (o: { clipId: string }) => `/drawn/${o.clipId}.png`
    }
  })
  useEditor.setState({
    project: {
      ...emptyProject(),
      assets: [
        photo('a'),
        photo('b'),
        // A Library sticker as main places it: a real size, and the mark.
        photo('sticker', { name: 'heart', path: '/lib/heart.png', library: true }),
        photo('c')
      ]
    },
    directBrief: { ...useEditor.getState().directBrief, product: 'Aura serum', tone: 'premium', seconds: 12 },
    directRecipe: 'auto',
    decisions: [],
    lastDirection: null,
    past: [],
    future: [],
    notify: (message: string, tone?: string) => notices.push({ message, tone })
  } as never)
})

afterEach(() => vi.unstubAllGlobals())

const cast = (): string[] => {
  const shots = useEditor.getState().project.clips.filter((c) => c.generatedBy?.rule === 'director.spine')
  return [...new Set(shots.map((c) => c.assetId))].sort()
}

describe('Direct casts from the pool (R2 items 2 and 3)', () => {
  it('casts the person’s three pictures and never the Library sticker', async () => {
    await useEditor.getState().direct()
    expect(cast()).toEqual(['a', 'b', 'c'])
    expect(spine[0].user).not.toMatch(/heart/)
  })

  it('a picture left out is in neither the model’s menu nor the ad, and stays in the project', async () => {
    useEditor.getState().setAssetLeftOut('b', true)
    await useEditor.getState().direct()
    expect(cast()).toEqual(['a', 'c'])
    expect(spine[0].user).not.toMatch(/\bb\b/)
    expect(useEditor.getState().project.assets.some((x) => x.id === 'b')).toBe(true)
  })

  it('with every picture left out, Direct says so and builds nothing', async () => {
    for (const id of ['a', 'b', 'c']) useEditor.getState().setAssetLeftOut(id, true)
    await useEditor.getState().direct()
    expect(notices.map((n) => n.message)).toContain(ALL_LEFT_OUT)
    expect(useEditor.getState().project.clips).toHaveLength(0)
    expect(spine).toHaveLength(0)
  })
})

describe('the switch, on the asset (R2 item 3)', () => {
  it('is one undo step each way, and undo puts it back', () => {
    const s = (): ReturnType<typeof useEditor.getState> => useEditor.getState()
    s().setAssetLeftOut('b', true)
    expect(s().project.assets.find((x) => x.id === 'b')?.leaveOut).toBe(true)
    expect(s().past).toHaveLength(1)
    s().setAssetLeftOut('b', false)
    // Put back, the field is gone rather than false: the asset is as an older file had it.
    expect('leaveOut' in s().project.assets.find((x) => x.id === 'b')!).toBe(false)
    expect(s().past).toHaveLength(2)
    s().undo()
    expect(s().project.assets.find((x) => x.id === 'b')?.leaveOut).toBe(true)
    s().undo()
    expect(s().project.assets.find((x) => x.id === 'b')?.leaveOut).toBeUndefined()
  })

  it('asking for what already is adds no undo step', () => {
    useEditor.getState().setAssetLeftOut('a', false)
    expect(useEditor.getState().past).toHaveLength(0)
  })

  it('is saved with the project and read back; an older file without it opens with every picture in', () => {
    useEditor.getState().setAssetLeftOut('b', true)
    const file = JSON.parse(JSON.stringify(serializeProject(useEditor.getState().project)))
    expect(deserializeProject(file).project.assets.find((x) => x.id === 'b')?.leaveOut).toBe(true)
    const older = JSON.parse(JSON.stringify(serializeProject({ ...emptyProject(), assets: [photo('a')] })))
    expect(deserializeProject(older).project.assets[0].leaveOut).toBeUndefined()
  })
})

describe('a voice-over take is the person’s own (R2 item 2)', () => {
  it('keeps no Library mark, though main marks all it places', async () => {
    const forge = (window as unknown as { forge: Record<string, unknown> }).forge
    forge.placeAsset = async () => ({ ...photo('take', { kind: 'audio', hasVideo: false, hasAudio: true }), library: true })
    const audio = useEditor.getState().project.tracks.find((t) => t.kind === 'audio')!
    await useEditor.getState().placeVoiceOver(audio.id, '/ud/voiceover/take.webm', 0)
    const take = useEditor.getState().project.assets.find((x) => x.id === 'take')!
    expect(take).toBeTruthy()
    expect(take.library).toBeUndefined()
  })
})

describe('the panel (R2 item 3)', () => {
  const html = (): string => renderToStaticMarkup(createElement(Director))
  const text = (markup: string): string => markup.replace(/<[^>]+>/g, '\n').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
  const lines = (markup: string): string[] => text(markup).split('\n').map((l) => l.trim()).filter(Boolean)
  const count = (markup: string, needle: string): number => markup.split(needle).length - 1

  it('lists each of the person’s pictures with its switch, and not the sticker', () => {
    const markup = html()
    expect(lines(markup).filter((l) => l === LEAVE_OUT)).toHaveLength(3)
    expect(count(markup, `title="${LEAVE_OUT_TITLE}"`)).toBe(3)
    expect(markup).not.toContain('data-director-item="sticker"')
    expect(lines(markup)).toContain(inTheAdLine(3, 3))
  })

  it('a picture left out keeps its row, with Put back, and the header counts the ad', () => {
    useEditor.getState().setAssetLeftOut('b', true)
    const markup = html()
    expect(markup).toContain('data-director-item="b"')
    expect(lines(markup).filter((l) => l === PUT_BACK)).toHaveLength(1)
    expect(lines(markup).filter((l) => l === LEAVE_OUT)).toHaveLength(2)
    expect(count(markup, `title="${PUT_BACK_TITLE}"`)).toBe(1)
    // b's own button is the one that reads Put back.
    expect(markup).toMatch(/data-leave-out="b"[^>]*>Put back</)
    // The label says the state; a pressed state as well would read "Put back, pressed".
    expect(markup).not.toContain('aria-pressed')
    expect(lines(markup)).toContain('2 of 3 in the ad')
    expect(lines(markup)).not.toContain(ALL_LEFT_OUT_LINE)
  })

  it('with everything left out, the list says why Direct is greyed out', () => {
    for (const id of ['a', 'b', 'c']) useEditor.getState().setAssetLeftOut(id, true)
    const markup = html()
    expect(lines(markup).filter((l) => l === ALL_LEFT_OUT_LINE)).toHaveLength(1)
    expect(lines(markup)).toContain('0 of 3 in the ad')
    expect(ALL_LEFT_OUT_LINE).not.toMatch(/\b(slot|grid|fallback|null|undefined)\b/i)
    expect(ALL_LEFT_OUT).not.toMatch(/\bpicture\b/i)
  })

  it('pressing the switch leaves the picture out, and pressing it again puts it back', () => {
    const asset = (): MediaAsset => useEditor.getState().project.assets.find((x) => x.id === 'b')!
    const press = (): void => leaveOutSwitch(asset(), useEditor.getState().setAssetLeftOut).props.onClick()
    expect(leaveOutSwitch(asset(), () => undefined).label).toBe(LEAVE_OUT)
    press()
    expect(asset().leaveOut).toBe(true)
    expect(leaveOutSwitch(asset(), () => undefined)).toMatchObject({ label: PUT_BACK, props: { title: PUT_BACK_TITLE, 'data-leave-out': 'b' } })
    press()
    expect('leaveOut' in asset()).toBe(false)
    expect(leaveOutSwitch(asset(), () => undefined)).toMatchObject({ label: LEAVE_OUT, props: { title: LEAVE_OUT_TITLE } })
  })

  it('the panel’s switch is wired to leaveOutSwitch alone: no click handler of its own', () => {
    const source = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Director.tsx'), 'utf8')
    const buttons = [...source.matchAll(/<button \{\.\.\.toggle\.props\}([^>]*)>\s*\{toggle\.label\}\s*<\/button>/g)]
    expect(buttons).toHaveLength(1)
    expect(buttons[0][1]).not.toMatch(/on[A-Z]\w*=|title=|data-leave-out=/)
    expect([...source.matchAll(/leaveOutSwitch\(asset, setAssetLeftOut\)/g)]).toHaveLength(1)
    // The store's switch is called in one place, leaveOutSwitch's own onClick, with the opposite of the state.
    expect([...source.matchAll(/setAssetLeftOut\(/g)].map((m) => source.slice(m.index, m.index + 31))).toEqual(['setAssetLeftOut(asset.id, !out)'])
  })

  it('the header never says "slot"', () => {
    expect(inTheAdLine(0, 0)).not.toMatch(/slot/i)
    expect(text(html())).not.toMatch(/\bslots?\b/i)
  })

  it('more pictures than an ad holds: "up to 12 of N in the ad"; twelve or fewer as before (Round 7, item 6)', async () => {
    const { MAX_SEGMENTS } = await import('@shared/director/schema')
    expect(MAX_SEGMENTS).toBe(12)
    expect(inTheAdLine(30, 30)).toBe(`up to ${MAX_SEGMENTS} of 30 in the ad`)
    expect(inTheAdLine(28, 30)).toBe(`up to ${MAX_SEGMENTS} of 28 in the ad`)
    expect(inTheAdLine(13, 13)).toBe('up to 12 of 13 in the ad')
    expect(inTheAdLine(12, 12)).toBe('12 in the ad')
    expect(inTheAdLine(12, 30)).toBe('12 of 30 in the ad')
    expect(inTheAdLine(2, 3)).toBe('2 of 3 in the ad')
  })
})

describe('the Length box clamps when left, never on a key (R2 item 1)', () => {
  /** A box as React would hold it: its text, and the brief's seconds; handlers made afresh for each "render". */
  function box(seconds: number | null = null) {
    const state = { text: seconds === null ? '' : String(seconds), seconds, writes: [] as (number | null)[] }
    const handlers = () =>
      lengthBoxHandlers({
        text: state.text,
        setText: (t) => (state.text = t),
        seconds: state.seconds,
        setSeconds: (s) => {
          state.writes.push(s)
          state.seconds = s
        }
      })
    const type = (value: string): void => handlers().onChange({ target: { value } })
    return { state, handlers, type }
  }

  it('typing 3 then 30 shows 3 then 30, writes nothing, and leaving the box gives 30', () => {
    const b = box()
    b.type('3')
    expect(b.handlers().value).toBe('3')
    expect(b.state.writes).toEqual([])
    b.type('30')
    expect(b.handlers().value).toBe('30')
    b.handlers().onBlur()
    expect(b.state.seconds).toBe(30)
    expect(b.state.writes).toEqual([30])
  })

  it('Enter commits as leaving does; another key does not', () => {
    const b = box()
    b.type('15')
    b.handlers().onKeyDown({ key: 'Tab' })
    expect(b.state.writes).toEqual([])
    b.handlers().onKeyDown({ key: 'Enter' })
    expect(b.state.seconds).toBe(15)
  })

  it('left at 3 it holds to the least, at 200 to the most, and shows what it holds', () => {
    const low = box()
    low.type('3')
    low.handlers().onBlur()
    expect([low.state.seconds, low.state.text]).toEqual([LENGTH_MIN, String(LENGTH_MIN)])
    // The brief already at the most, and 200 typed: nothing to write, but the box shows 90, not 200.
    const high = box(LENGTH_MAX)
    high.type('200')
    high.handlers().onBlur()
    expect([high.state.seconds, high.state.text, high.state.writes]).toEqual([LENGTH_MAX, String(LENGTH_MAX), []])
  })

  it('Escape puts back the brief’s length and writes nothing; leaving then writes nothing either', () => {
    const b = box(20)
    b.type('3')
    b.handlers().onKeyDown({ key: 'Escape' })
    expect(b.handlers().value).toBe('20')
    expect(b.state.writes).toEqual([])
    b.handlers().onBlur()
    expect([b.state.seconds, b.state.writes]).toEqual([20, []])
  })

  it('the panel holds the box’s text itself, starts it and re-syncs it from the brief, and only these handlers write the brief’s length', () => {
    const source = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Director.tsx'), 'utf8')
    const calls = [...source.matchAll(/= lengthBoxHandlers\(\{([\s\S]*?)\n {2}\}\)/g)]
    expect(calls).toHaveLength(1)
    const props = calls[0][1].split('\n').map((l) => l.trim()).filter(Boolean)
    // Each key reaches only the box's own text; the brief is written by setSeconds, which the handlers call on leave or Enter.
    expect(props).toEqual([
      'text: lengthText,',
      'setText: setLengthText,',
      'seconds: brief.seconds,',
      'setSeconds: (seconds) => setBrief({ seconds })'
    ])
    expect([...source.matchAll(/setBrief\(\{ seconds/g)]).toHaveLength(1)
    const fromBrief = "brief.seconds === null ? '' : String(brief.seconds)"
    expect(source).toContain(`useState(${fromBrief})`)
    expect(source).toMatch(new RegExp(`useEffect\\(\\(\\) => \\{\\s*setLengthText\\(${fromBrief.replace(/[.?()]/g, '\\$&')}\\)\\s*\\}, \\[brief\\.seconds\\]\\)`))
    // setLengthText is called nowhere else: the declaration, the re-sync and the handlers' setText.
    expect([...source.matchAll(/setLengthText/g)]).toHaveLength(3)
  })

  it('the box’s tooltip gives its bounds', () => {
    expect(LENGTH_TITLE).toBe(`From ${LENGTH_MIN} to ${LENGTH_MAX} seconds`)
    const source = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Director.tsx'), 'utf8')
    const field = [...source.matchAll(/<Field label="Length">([\s\S]*?)<\/Field>/g)][0][1]
    expect([...field.matchAll(/title=\{LENGTH_TITLE\}/g)]).toHaveLength(1)
  })

  it('emptied, it is the recipe’s own length again', () => {
    const b = box(20)
    b.type('')
    b.handlers().onBlur()
    expect(b.state.seconds).toBeNull()
  })

  it('the panel’s Length box is wired to these handlers alone: no change handler of its own', () => {
    const source = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Director.tsx'), 'utf8')
    const fields = [...source.matchAll(/<Field label="Length">([\s\S]*?)<\/Field>/g)]
    expect(fields).toHaveLength(1)
    const field = fields[0][1]
    expect([...field.matchAll(/\{\.\.\.lengthBox\}/g)]).toHaveLength(1)
    expect(field).not.toMatch(/on(Change|Input|Blur|KeyDown)=/)
    expect(field).not.toMatch(/value=/)
  })

  it('adSecondsFrom, worked by hand', () => {
    expect(adSecondsFrom('')).toBeNull()
    expect(adSecondsFrom('  ')).toBeNull()
    expect(adSecondsFrom('abc')).toBeNull()
    expect(adSecondsFrom('3')).toBe(6)
    expect(adSecondsFrom('30')).toBe(30)
    expect(adSecondsFrom('12.6')).toBe(13)
    expect(adSecondsFrom('91')).toBe(90)
    expect(adSecondsFrom('-5')).toBe(6)
  })
})
