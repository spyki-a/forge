import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * Round 4 of the fine-tuning (docs/POLISH.md Round 4), its last three items,
 * against the REAL store:
 *
 * 14. Play at the end (or at or past the out mark) starts again from the in
 *     mark or 0, where it used to stop on its first tick: one store action,
 *     togglePlay, for Space and the Transport's button; setPlaying stays the
 *     plain switch for the recorder (whose take starts where the playhead is),
 *     the Preview's stop and the harness.
 * 12. Several clips selected: the dock says its controls change only the one
 *     in its header, and the Transport's bin removes the whole selection, as
 *     Delete does, its title by count.
 * 17. A project still at the default name takes its file's name when saved:
 *     main writes it into the file, markSaved shows it, no undo step; undo
 *     and redo keep it, returning the very snapshot when the names agree.
 *
 * The components are rendered through a store mocked to a plain selector over
 * the real store's state, as tests/renderer/trimLimits.test.tsx does.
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
const { TrimmerDock } = await import('../../src/renderer/src/components/TrimmerDock')
const { Transport } = await import('../../src/renderer/src/components/Transport')

const root = resolve(__dirname, '..', '..')
const read = (path: string): string => readFileSync(resolve(root, path), 'utf8')
const state = useEditor.getState

const photo = (id: string, name: string): MediaAsset => ({
  id, path: `/media/${name}`, name, kind: 'image', durationFrames: 150, width: 1080, height: 1920,
  fps: null, hasVideo: true, hasAudio: false, size: 1
})
const clip = (id: string, assetId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId: 'v1', start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

/** Three photos on V1, 0-100, 100-200, 200-300: the project is 300 frames long. */
function start(name = 'Untitled'): void {
  const base = emptyProject(name)
  const project: Project = {
    ...base,
    assets: [photo('a1', 'beach.jpg'), photo('a2', 'rings.jpg'), photo('a3', 'cake.jpg')],
    clips: [clip('c1', 'a1', 0, 100), clip('c2', 'a2', 100, 100), clip('c3', 'a3', 200, 100)]
  }
  useEditor.setState({
    ...useEditor.getInitialState(),
    project,
    projectPath: null,
    selectedClipId: null,
    selectedClipIds: [],
    selectedGap: null,
    playhead: 0,
    playing: false,
    rangeIn: null,
    rangeOut: null,
    past: [],
    future: [],
    dirty: false,
    notices: []
  })
}

beforeEach(() => {
  vi.stubGlobal('window', { forge: {} })
  start()
})

/* ------------------------------------------------------------ item 14 */

describe('item 14: Play at the end', () => {
  it('from the end, starts at the start and plays', () => {
    useEditor.setState({ playhead: 300 })
    state().togglePlay()
    expect(state().playing).toBe(true)
    expect(state().playhead).toBe(0)
  })

  it('at or past the out mark, from the in mark', () => {
    useEditor.setState({ rangeIn: 60, rangeOut: 120, playhead: 120 })
    state().togglePlay()
    expect(state()).toMatchObject({ playing: true, playhead: 60 })
    useEditor.setState({ playing: false, playhead: 150 })
    state().togglePlay()
    expect(state()).toMatchObject({ playing: true, playhead: 60 })
  })

  it('in the middle, or before the in mark, from where the playhead is', () => {
    useEditor.setState({ playhead: 140 })
    state().togglePlay()
    expect(state()).toMatchObject({ playing: true, playhead: 140 })
    useEditor.setState({ playing: false, rangeIn: 60, rangeOut: 120, playhead: 20 })
    state().togglePlay()
    expect(state()).toMatchObject({ playing: true, playhead: 20 })
  })

  it('while playing, stops where it is', () => {
    useEditor.setState({ playhead: 300, playing: true })
    state().togglePlay()
    expect(state()).toMatchObject({ playing: false, playhead: 300 })
  })

  it('an out mark past the last frame is the last frame', () => {
    useEditor.setState({ rangeOut: 900, playhead: 300 })
    state().togglePlay()
    expect(state()).toMatchObject({ playing: true, playhead: 0 })
  })

  it('adds no undo step and changes no project', () => {
    const project = state().project
    useEditor.setState({ playhead: 300 })
    state().togglePlay()
    state().togglePlay()
    expect(state().project).toBe(project)
    expect(state().past).toHaveLength(0)
  })

  it('setPlaying is still the plain switch: no jump from the end (the recorder’s take starts where the playhead is)', () => {
    useEditor.setState({ playhead: 300 })
    state().setPlaying(true)
    expect(state()).toMatchObject({ playing: true, playhead: 300 })
  })

  it('Space and the Transport’s Play button call togglePlay; setPlaying’s other callers are as they were', () => {
    const app = read('src/renderer/src/App.tsx')
    const transport = read('src/renderer/src/components/Transport.tsx')
    expect([...app.matchAll(/togglePlay\(\)/g)]).toHaveLength(1)
    expect(app).toMatch(/Space: \(e\) => \{\s*e\.preventDefault\(\)\s*state\(\)\.togglePlay\(\)\s*\}/)
    expect([...transport.matchAll(/<Button onClick=\{togglePlay\} title="Play \/ pause \(Space\)">/g)]).toHaveLength(1)
    // Neither flips the plain switch any more.
    for (const [name, text] of [['App.tsx', app], ['Transport.tsx', transport]]) {
      expect([...text.matchAll(/setPlaying\b/g)], name).toHaveLength(0)
    }
    // The recorder, the Preview's stop and the harness keep the plain switch, counted.
    const count = (path: string): number => [...read(path).matchAll(/setPlaying\(/g)].length
    expect(count('src/renderer/src/recorder.ts')).toBe(3)
    expect(read('src/renderer/src/recorder.ts')).toContain('useEditor.getState().setPlaying(true)')
    expect(count('src/renderer/src/components/Preview.tsx')).toBe(1)
    expect(count('src/renderer/src/harness/reframeCheck.ts')).toBe(4)
  })
})

/* ------------------------------------------------------------ item 12 */

const dock = (): string => renderToStaticMarkup(createElement(TrimmerDock))
const transport = (): string => renderToStaticMarkup(createElement(Transport))
const bin = (html: string): string => {
  const found = [...html.matchAll(/<button[^>]*title="(Remove the[^"]*|Select a clip to remove it)"[^>]*>/g)]
  expect(found).toHaveLength(1)
  return found[0][0]
}

describe('item 12: several clips selected', () => {
  it('the dock says so, naming the clip in its header, only with two or more', () => {
    state().select('c2')
    expect(dock()).not.toContain('clips selected')

    state().selectMany(['c2', 'c3'])
    const html = dock()
    const line = '2 clips selected. Changes here apply to rings.jpg only.'
    expect([...html.matchAll(/clips selected\./g)]).toHaveLength(1)
    expect(html).toContain(line)
    // The header names the same clip.
    expect(html).toContain('title="rings.jpg — the selected clip"')

    state().selectMany(['c3', 'c1', 'c2'])
    expect(dock()).toContain('3 clips selected. Changes here apply to cake.jpg only.')
  })

  it('the line is the first thing in the scroller: under the header, above the waveform', () => {
    state().selectMany(['c1', 'c2'])
    const html = dock()
    const header = html.indexOf('>Trimmer<')
    const scroller = html.indexOf('overflow-y-auto')
    const line = html.indexOf('2 clips selected.')
    const wave = html.indexOf('has no audio track')
    expect(header).toBeGreaterThan(-1)
    expect(scroller).toBeGreaterThan(header)
    expect(line).toBeGreaterThan(scroller)
    expect(wave).toBeGreaterThan(line)
    // Nothing but the line between the scroller's opening tag and it.
    expect(html.slice(scroller, line)).toMatch(/^overflow-y-auto"><p [^>]*>$/)
  })

  it('a selected id whose clip is gone is not counted', () => {
    state().selectMany(['c1', 'gone'])
    expect(dock()).not.toContain('clips selected')
  })

  it('the bin’s title follows the count', () => {
    expect(bin(transport())).toContain('title="Select a clip to remove it"')
    expect(bin(transport())).toMatch(/\bdisabled=""/)
    state().select('c1')
    expect(bin(transport())).toContain('title="Remove the selected clip (Delete)"')
    expect(bin(transport())).not.toMatch(/\bdisabled=""/)
    state().selectMany(['c1', 'c3'])
    expect(bin(transport())).toContain('title="Remove the 2 selected clips (Delete)"')
    state().selectAll()
    expect(bin(transport())).toContain('title="Remove the 3 selected clips (Delete)"')
  })

  it('the bin removes the whole selection in one undo step, as Delete does', () => {
    const transportSource = read('src/renderer/src/components/Transport.tsx')
    expect([...transportSource.matchAll(/onClick=\{\(\) => deleteSelection\(\)\}/g)]).toHaveLength(1)
    expect([...transportSource.matchAll(/removeClip\b/g)]).toHaveLength(0)

    state().selectMany(['c1', 'c3'])
    const before = state().project
    state().deleteSelection()
    expect(state().project.clips.map((c) => c.id)).toEqual(['c2'])
    expect(state().past).toHaveLength(1)
    expect(state().selectedClipIds).toEqual([])
    state().undo()
    expect(state().project).toBe(before)
  })
})

/* ------------------------------------------------------------ item 17 */

describe('item 17: the name after a save', () => {
  it('markSaved gives an Untitled project its file’s name, with no undo step, saved', () => {
    state().select('c3')
    state().nudgeSelection(1)
    expect(state().past).toHaveLength(1)
    state().markSaved('/p/Priya wedding.forge')
    expect(state().project.name).toBe('Priya wedding')
    expect(state()).toMatchObject({ projectPath: '/p/Priya wedding.forge', dirty: false })
    expect(state().past).toHaveLength(1)
    expect(state().future).toHaveLength(0)
  })

  it('a chosen name is kept, and the project is the very same object', () => {
    start('Beach day')
    const project = state().project
    state().markSaved('C:\\x\\other.forge')
    expect(state().project).toBe(project)
    expect(state().project.name).toBe('Beach day')
    expect(state().projectPath).toBe('C:\\x\\other.forge')
  })

  it('work that landed while the file was written is not saved: the project keeps its changes, with the file’s path and name (Round 10, 10.2)', () => {
    const saved = state().project
    state().select('c3')
    state().nudgeSelection(1)
    state().markSaved('/p/Priya wedding.forge', saved)
    expect(state()).toMatchObject({ projectPath: '/p/Priya wedding.forge', dirty: true })
    expect(state().project.name).toBe('Priya wedding')
    expect(state().project.clips.find((c) => c.id === 'c3')!.start).toBe(201)
    expect(state().past).toHaveLength(1)
    // With a name of its own too, where the project object is left as it is.
    start('Beach day')
    const kept = state().project
    state().select('c3')
    state().nudgeSelection(1)
    state().markSaved('/p/beach.forge', kept)
    expect(state().dirty).toBe(true)
  })

  it('the very project that was written is saved, one that takes the file’s name included', () => {
    for (const name of ['Untitled', 'Beach day']) {
      start(name)
      useEditor.setState({ dirty: true })
      state().markSaved('/p/Priya wedding.forge', state().project)
      expect(state().dirty, name).toBe(false)
    }
  })

  it('an undo after the first save keeps the new name; redo too', () => {
    state().select('c3')
    state().nudgeSelection(1)
    state().markSaved('/p/Priya wedding.forge')
    state().undo()
    expect(state().project.name).toBe('Priya wedding')
    expect(state().project.clips.find((c) => c.id === 'c3')!.start).toBe(200)
    state().redo()
    expect(state().project.name).toBe('Priya wedding')
    expect(state().project.clips.find((c) => c.id === 'c3')!.start).toBe(201)
  })

  it('a redo after a save made between the undo and it keeps the new name', () => {
    state().select('c3')
    state().nudgeSelection(1)
    state().undo()
    state().markSaved('/p/Priya wedding.forge')
    state().redo()
    expect(state().project.name).toBe('Priya wedding')
    expect(state().project.clips.find((c) => c.id === 'c3')!.start).toBe(201)
  })

  it('undo and redo return the very snapshot when the names already agree', () => {
    start('Beach day')
    state().select('c3')
    const first = state().project
    state().nudgeSelection(1)
    const second = state().project
    state().undo()
    expect(state().project).toBe(first)
    state().redo()
    expect(state().project).toBe(second)
  })

  it('main writes the name into the saved file, and not into the autosave’s', () => {
    const ipc = read('src/main/ipc.ts')
    const sites = [...ipc.matchAll(/\bserializeProject\(/g)]
    expect(sites).toHaveLength(2)
    const handler = (channel: string): string => {
      const at = ipc.indexOf(`ipcMain.handle('${channel}'`)
      expect(at, channel).toBeGreaterThan(-1)
      const next = ipc.indexOf('ipcMain.handle(', at + 1)
      return ipc.slice(at, next)
    }
    const save = handler('project:save')
    const autosave = handler('project:autosave')
    expect([...save.matchAll(/\bserializeProject\(/g)]).toHaveLength(1)
    expect(save).toMatch(/serializeProject\(\{ \.\.\.project, name: nameAfterSave\([^)]*project\.name[^)]*, target\) \}/)
    expect([...autosave.matchAll(/serializeProject\(project,/g)]).toHaveLength(1)
    expect(autosave).not.toContain('nameAfterSave')
    expect([...ipc.matchAll(/nameAfterSave\(/g)]).toHaveLength(1)
  })
})
