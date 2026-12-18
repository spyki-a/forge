import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { emptyProject, type Clip, type Project } from '@shared/timeline'
import { TRANSITIONS } from '@shared/transitions/registry'
import {
  SELECT_A_CLIP_FIRST,
  applyBuiltInTransition,
  builtInDragPayload,
  searchBuiltInTransitions
} from '@shared/transitions/builtIn'
import { transitionsByFamily } from '../../src/renderer/src/catalog'
import { dropOnTrack, type TrackDropActions } from '../../src/renderer/src/dropHandlers'
import { useEditor } from '../../src/renderer/src/store'

/*
 * The built-in transitions as tiles of the Transitions drawer (the owner,
 * 2026-12-09; docs/PRODUCT.md 4.9, 6.1), shared/transitions/builtIn.ts: what a
 * click and a drop DO, with the real store. Using one gives exactly the clip
 * the Trimmer's "Transition in" gives for the same choice: the store's
 * setTransition, the transition's own default length, one undo step. The
 * drawer's drawing of them is tests/renderer/libraryBuiltInTransitions.test.tsx.
 */

const root = join(__dirname, '..', '..')
const source = (path: string): string => readFileSync(join(root, path), 'utf8')

const clip = (id: string, start: number): Clip => ({
  id, assetId: id, trackId: 'v1', start, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

const PROJECT: Project = { ...emptyProject('built-ins'), clips: [clip('a', 0), clip('b', 90)] }

function fresh(selected: string | null): void {
  useEditor.setState({ project: PROJECT, past: [], future: [], notices: [], selectedClipId: selected })
}

const state = (): ReturnType<typeof useEditor.getState> => useEditor.getState()

/** A click on a tile, as the Library makes it (Library.tsx): the store's own actions, read at the click. */
function click(id: string): void {
  const transition = TRANSITIONS.find((t) => t.id === id)!
  applyBuiltInTransition(transition, {
    project: state().project,
    selectedClipId: state().selectedClipId,
    setTransition: state().setTransition,
    notify: state().notify
  })
}

beforeEach(() => fresh('b'))

describe('the built-in transitions’ one source', () => {
  it('is the table the Trimmer reads, imported and never copied', () => {
    expect(searchBuiltInTransitions('')).toBe(TRANSITIONS)
    // The Trimmer's catalogue starts as the same table (catalog.ts), before any mask is added.
    expect(source('src/renderer/src/catalog.ts')).toMatch(/^ {2}transitions: TRANSITIONS,$/m)
    const builtIn = source('src/shared/transitions/builtIn.ts')
    expect(builtIn).toMatch(/^import \{ TRANSITIONS, type TransitionDef \} from '\.\/registry'$/m)
    // No name written out a second time: neither here nor in the drawer.
    for (const t of TRANSITIONS) {
      expect(builtIn, t.label).not.toContain(`'${t.label}'`)
      expect(source('src/renderer/src/components/Library.tsx'), t.label).not.toContain(`'${t.label}'`)
    }
  })

  it('is searched by name, as the rest of the drawer is', () => {
    expect(searchBuiltInTransitions('  SLIDE ').map((t) => t.id)).toEqual(
      TRANSITIONS.filter((t) => t.label.toLowerCase().includes('slide')).map((t) => t.id)
    )
    expect(searchBuiltInTransitions('zoom').map((t) => t.label)).toEqual(['Zoom in'])
    expect(searchBuiltInTransitions('no such transition')).toEqual([])
  })
})

describe('a click on a built-in tile', () => {
  it('gives exactly the clip the Trimmer’s family button gives: same action, same default length, one undo step', () => {
    // The Trimmer's family button (Inspector.tsx): setTransition with the family's first member and the clip's
    // own length, which a clip with no transition yet does not have (Round 4 item 11: a family switch keeps it).
    const inspector = source('src/renderer/src/components/Inspector.tsx')
    expect([...inspector.matchAll(/onClick=\{\(\) => setTransition\(clip\.id, members\[0\]\.id, clip\.transitionIn\?\.durationFrames\)\}/g)]).toHaveLength(1)
    const firsts = transitionsByFamily(TRANSITIONS).map((f) => f.members[0].id)
    expect(firsts.length).toBeGreaterThan(1)
    for (const t of TRANSITIONS) {
      fresh('b')
      // The Trimmer's own call, for a first member exactly as its button makes it; for the rest the same action and id.
      state().setTransition('b', t.id)
      const trimmer = state().project
      expect(state().past, t.id).toHaveLength(1)

      fresh('b')
      click(t.id)
      expect(state().project, t.id).toEqual(trimmer)
      expect(state().past, `${t.id}: one undo step`).toHaveLength(1)
      // The transition's own default length, on the selected clip; put on by hand, so the clip before
      // (no file behind it here, so nothing runs out) plays longer and nothing moves (Round 4 item 11).
      expect(state().project.clips.find((c) => c.id === 'b')?.transitionIn, t.id).toEqual({ id: t.id, durationFrames: t.defaultFrames, anchored: true })
      expect(state().project.clips.find((c) => c.id === 'b')?.start, t.id).toBe(90)
      expect(state().notices.at(-1)?.text, t.id).toBe(`${t.label} applied`)
      state().undo()
      expect(state().project, `${t.id}: undone`).toEqual(PROJECT)
    }
  })

  it('with nothing selected, says to select a clip first and changes nothing', () => {
    fresh(null)
    click('dissolve')
    expect(state().project).toBe(PROJECT)
    expect(state().past).toHaveLength(0)
    expect(state().notices.map((n) => n.text)).toEqual([SELECT_A_CLIP_FIRST])
    // A selection that is no clip of the project (just deleted) is nothing selected.
    fresh('gone')
    click('dissolve')
    expect(state().project).toBe(PROJECT)
    expect(state().notices.map((n) => n.text)).toEqual([SELECT_A_CLIP_FIRST])
  })
})

describe('a built-in tile dragged onto a clip', () => {
  it('goes through the drop path a library transition takes, to the same setTransition', async () => {
    for (const t of TRANSITIONS) {
      const log: string[] = []
      const a: TrackDropActions = {
        project: () => PROJECT,
        notify: (text) => void log.push(`notify ${text}`),
        setTransition: (id, transitionId) => void log.push(`transition ${id} ${transitionId}`),
        select: (id) => void log.push(`select ${id}`),
        placePoolAsset: () => void log.push('pool'),
        placeTitle: async () => void log.push('title'),
        placeLibraryGraphic: () => {
          log.push('graphic')
          return null
        },
        placeLibraryAsset: async () => void log.push('asset')
      }
      // Dropped at the cut between a and b.
      await dropOnTrack(builtInDragPayload(t), 'v1', 'video', 92, a)
      expect(log, t.id).toEqual([`transition b ${t.id}`, 'select b', `notify ${t.label} applied`])
    }
  })

  it('carries what a library transition carries: its kind, its name and its id', () => {
    for (const t of TRANSITIONS) expect(builtInDragPayload(t)).toEqual({ kind: 'transition', file: '', name: t.label, transitionId: t.id })
  })
})
