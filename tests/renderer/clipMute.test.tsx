import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { deserializeProject, serializeProject } from '@shared/project'
import { sanitizeProject } from '@shared/project/sanitize'

/*
 * Round 4 of the fine-tuning, items 10 and 13 (docs/POLISH.md), against the
 * REAL store:
 *
 *  13. Mute is a flag (Clip.muted) that wins over the fader and a drawn volume
 *      line. One store action, toggleClipMute, one undo step each way; the
 *      fader moved above 0 clears it; the flag travels with a split, a paste,
 *      a detach and a save.
 *  10. A ramped clip plays without its own sound, and the speed panel says so,
 *      only on a ramped clip.
 *
 * The panels are rendered through a store mocked to a plain selector over the
 * real store's state (as tests/renderer/trimLimits.test.tsx does).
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
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { SpeedPanel } = await import('../../src/renderer/src/components/SpeedPanel')
const { Inspector } = await import('../../src/renderer/src/components/Inspector')

const FPS = 30
const state = useEditor.getState
const clipOf = (id: string): Clip | undefined => state().project.clips.find((c) => c.id === id)
const history = (): number => state().past.length

const FILM: MediaAsset = {
  id: 'film', path: '/media/film.mp4', name: 'film', kind: 'video', durationFrames: 600,
  width: 1920, height: 1080, fps: FPS, hasVideo: true, hasAudio: true, size: 1
}
const line = [{ frame: 0, value: 1 }, { frame: 30, value: 0.5 }]
const clip = (id: string, start: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId: 'film', trackId: 'v1', start, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})

function start(clips: Clip[]): void {
  const base = emptyProject('sound')
  const project: Project = { ...base, settings: { ...base.settings, fps: FPS }, assets: [FILM], clips }
  useEditor.setState({
    ...useEditor.getInitialState(),
    project,
    selectedClipId: clips[0]?.id ?? null,
    selectedClipIds: clips[0] ? [clips[0].id] : [],
    playhead: 0,
    past: [],
    future: [],
    notices: []
  })
}

beforeEach(() => start([]))

describe('Mute is a flag that wins (item 13)', () => {
  it('Mute on a clip with a volume line sets the flag, leaves the level and the line, one undo step each way', () => {
    start([clip('a', 0, { volume: 0.8, keyframes: { volume: line } })])
    state().toggleClipMute('a')
    expect(clipOf('a')!.muted).toBe(true)
    expect(clipOf('a')!.volume).toBe(0.8)
    expect(clipOf('a')!.keyframes?.volume).toEqual(line)
    expect(history()).toBe(1)
    state().toggleClipMute('a')
    expect(clipOf('a')!.muted).toBeUndefined()
    expect('muted' in clipOf('a')!).toBe(false)
    expect(clipOf('a')!.volume).toBe(0.8)
    expect(history()).toBe(2)
    state().undo()
    expect(clipOf('a')!.muted).toBe(true)
    state().undo()
    expect(clipOf('a')!.muted).toBeUndefined()
  })

  it('unmuting a clip at volume 0 with no line turns it up to 1, in the same one step', () => {
    start([clip('s', 0, { volume: 0 })])
    state().toggleClipMute('s')
    expect(clipOf('s')!.volume).toBe(1)
    expect(clipOf('s')!.muted).toBeUndefined()
    expect(history()).toBe(1)
  })

  it('a zero fader brought back by a line reads as heard, and Mute then mutes it', () => {
    start([clip('s', 0, { volume: 0, keyframes: { volume: line } })])
    state().toggleClipMute('s')
    expect(clipOf('s')!.muted).toBe(true)
    // Unmuting it keeps its zero fader: the line is what it was heard through.
    state().toggleClipMute('s')
    expect(clipOf('s')!.muted).toBeUndefined()
    expect(clipOf('s')!.volume).toBe(0)
  })

  it('the fader moved above 0 clears the flag; down to 0 keeps it', () => {
    start([clip('a', 0, { muted: true, keyframes: { volume: line } })])
    state().setClipVolume('a', 0)
    expect(clipOf('a')!.muted).toBe(true)
    state().setClipVolume('a', 0.5)
    expect(clipOf('a')!.muted).toBeUndefined()
    expect(clipOf('a')!.volume).toBe(0.5)
  })

  it('the flag survives a split (both halves), a paste and a detach', async () => {
    start([clip('a', 0, { muted: true })])
    state().splitAt(45, 'a')
    const halves = state().project.clips
    expect(halves).toHaveLength(2)
    for (const half of halves) expect(half.muted).toBe(true)

    start([clip('a', 0, { muted: true })])
    state().select('a')
    await state().duplicateSelection()
    const copies = state().project.clips
    expect(copies).toHaveLength(2)
    for (const copy of copies) expect(copy.muted).toBe(true)

    start([clip('a', 0, { muted: true, volume: 0.7 })])
    state().detachAudio('a')
    const sound = state().project.clips.find((c) => c.id !== 'a')!
    expect(sound.trackId).not.toBe('v1')
    expect(sound.muted).toBe(true)
    expect(sound.volume).toBe(0.7)
  })

  it('the flag survives a save and a load, true or absent', () => {
    start([clip('a', 0, { muted: true }), clip('b', 90)])
    const file = JSON.parse(JSON.stringify(serializeProject(state().project, { appVersion: '0.1.0', now: new Date(0) })))
    const back = deserializeProject(file).project
    expect(back.clips.find((c) => c.id === 'a')!.muted).toBe(true)
    expect('muted' in back.clips.find((c) => c.id === 'b')!).toBe(false)
    // Anything but `true` is not a flag.
    const raw = JSON.parse(JSON.stringify(state().project)) as { clips: Record<string, unknown>[] }
    raw.clips[0].muted = 'yes'
    const safe = sanitizeProject(raw) as unknown as Project
    expect('muted' in safe.clips.find((c) => c.id === 'a')!).toBe(false)
  })
})

describe('the Sound row’s button (item 13)', () => {
  const soundRow = (): string => {
    const html = renderToStaticMarkup(createElement(Inspector))
    const buttons = [...html.matchAll(/<button[^>]*title="(Mute this clip|Unmute this clip)"[^>]*>([^<]*)<\/button>/g)]
    expect(buttons, 'one Mute button').toHaveLength(1)
    return `${buttons[0][1]}|${buttons[0][2]}`
  }

  it('reads Muted for the flag even with a line drawn, and Mute for a zero fader brought back by a line', () => {
    start([clip('a', 0, { muted: true, keyframes: { volume: line } })])
    expect(soundRow()).toBe('Unmute this clip|Muted')
    start([clip('a', 0, { volume: 0, keyframes: { volume: line } })])
    expect(soundRow()).toBe('Mute this clip|Mute')
    start([clip('a', 0, { volume: 0 })])
    expect(soundRow()).toBe('Unmute this clip|Muted')
  })
})

describe('a ramped clip says it plays without its own sound (item 10)', () => {
  const SENTENCE = 'This clip has a speed ramp, so it plays without its own sound.'
  const panel = (c: Clip): string => renderToStaticMarkup(createElement(SpeedPanel, { clip: c, asset: FILM }))

  it('only on a clip with a ramp', () => {
    start([clip('a', 0)])
    expect(panel(clip('a', 0, { ramp: { from: 1, to: 0.4 } }))).toContain(SENTENCE)
    expect(panel(clip('a', 0))).not.toContain(SENTENCE)
    expect(panel(clip('a', 0, { speed: 0.5 }))).not.toContain(SENTENCE)
  })
})
