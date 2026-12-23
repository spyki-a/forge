import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Palette } from 'lucide-react'
import { emptyProject, type Clip, type Track } from '@shared/timeline'
import { addButton, cardOf, cardsOf, chosenIn, fire, mountTree, wordsOf, type Mounted } from './cardRunner'

/*
 * The Shelf's card panel (shelf/CardPanel.tsx), UI round 1: the button adds the
 * chosen card, on the top unlocked video track at the playhead, both read at
 * the press. The real store, and the panel run over cardRunner.ts's hooks.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))

const { CardPanel, CARDS_HINT } = await import('../../src/renderer/src/components/shelf/CardPanel')
const { useEditor } = await import('../../src/renderer/src/store')
type CardGroup = import('../../src/renderer/src/components/ui/CardGrid').CardGroup
type CardPanelProps = import('../../src/renderer/src/components/shelf/CardPanel').CardPanelProps

const group = (shape: CardGroup['shape'], ...ids: string[]): CardGroup => ({
  heading: shape,
  shape,
  cards: ids.map((id) => ({ id, name: `Card ${id}`, face: <span /> }))
})
const THREE = [group('swatch', 'one', 'two'), group('picture', 'three')]

type Added = [string, string, number]
let added: Added[] = []
const add: CardPanelProps['add'] = async (...what) => {
  added.push(what)
}
const panel = (over: Partial<CardPanelProps> = {}) => (
  <CardPanel id="colour-cards" icon={Palette} button="+ Thing" label="The things" groups={THREE} add={add} {...over} />
)

const track = (id: string, kind: Track['kind'], locked = false): Track => ({ ...emptyProject().tracks.find((t) => t.kind === kind)!, id, locked })
const setTracks = (...tracks: Track[]): void => useEditor.setState({ project: { ...useEditor.getState().project, tracks } })
/** Let an add's promise come home. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}
const words = (m: Mounted): string[] => m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el))

beforeEach(() => {
  added = []
  useEditor.setState(useEditor.getInitialState())
  setTracks(track('v1', 'video'), track('v2', 'video'), track('v3', 'video', true), track('a1', 'audio'))
  useEditor.setState({ playhead: 40 })
})

describe('the button adds the chosen card', () => {
  it('opened and pressed, it adds the first card, which is the one chosen', () => {
    const m = mountTree(panel())
    expect(chosenIn(m)).toEqual(['one'])
    expect(wordsOf(addButton(m).props.children)).toBe('+ Thing')
    fire(m, addButton(m), 'onClick')
    // v3 is over v2, and locked.
    expect(added).toEqual([['one', 'v2', 40]])
  })

  it('a click only moves the choice; the button then adds that card', () => {
    const m = mountTree(panel())
    fire(m, cardOf(m, 'three'), 'onClick')
    fire(m, cardOf(m, 'two'), 'onClick')
    expect(chosenIn(m)).toEqual(['two'])
    expect(added).toEqual([])
    fire(m, addButton(m), 'onClick')
    expect(added).toEqual([['two', 'v2', 40]])
  })

  it('a double-click adds the card pressed, and so does Enter', async () => {
    const m = mountTree(panel())
    fire(m, cardOf(m, 'three'), 'onDoubleClick')
    await settle()
    fire(m, cardOf(m, 'two'), 'onKeyDown', { key: 'Enter', repeat: false, preventDefault: () => undefined, stopPropagation: () => undefined })
    expect(added).toEqual([['three', 'v2', 40], ['two', 'v2', 40]])
  })

  it('reads the track and the playhead at the press, not when it was drawn', () => {
    const m = mountTree(panel())
    const drawnBefore = addButton(m)
    useEditor.setState({ playhead: 77 })
    setTracks(track('v1', 'video'), track('v2', 'video', true))
    ;(drawnBefore.props.onClick as (e: unknown) => void)({ detail: 1 })
    expect(added).toEqual([['one', 'v1', 77]])
  })

  it('gives the store no track when every video track is locked, so its own notice is shown', () => {
    setTracks(track('v1', 'video', true), track('a1', 'audio'))
    const m = mountTree(panel())
    fire(m, addButton(m), 'onClick')
    expect(added).toEqual([['one', '', 40]])
  })

  it('leaves the project, the history and a selected clip alone when a card is chosen', () => {
    const clip = { id: 'c1', assetId: 'x', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1, solid: { color: '#000000', opacity: 1, version: 1 } } as unknown as Clip
    useEditor.setState({ project: { ...useEditor.getState().project, clips: [clip] }, selectedClipIds: ['c1'] })
    const { project, past } = useEditor.getState()
    const m = mountTree(panel())
    for (const id of ['two', 'three', 'one']) fire(m, cardOf(m, id), 'onClick')
    expect(useEditor.getState().project).toBe(project)
    expect(useEditor.getState().past).toBe(past)
    expect(added).toEqual([])
  })
})

describe('one add at a time', () => {
  it('ignores a press while an add is still running, and takes the next one after it', async () => {
    let finish: () => void = () => undefined
    const gated: CardPanelProps['add'] = (...what) => {
      added.push(what)
      return new Promise<void>((done) => (finish = done))
    }
    const m = mountTree(panel({ add: gated }))
    fire(m, addButton(m), 'onClick')
    fire(m, addButton(m), 'onClick')
    fire(m, cardOf(m, 'two'), 'onDoubleClick')
    await settle()
    expect(added.map(([id]) => id)).toEqual(['one'])
    // Choosing goes on meanwhile.
    fire(m, cardOf(m, 'three'), 'onClick')
    expect(chosenIn(m)).toEqual(['three'])
    finish()
    await settle()
    fire(m, addButton(m), 'onClick')
    expect(added.map(([id]) => id)).toEqual(['one', 'three'])
  })

  it('a double-click on the button is one add, though the first is over before the second click; a later press and the keyboard add again', async () => {
    const m = mountTree(panel())
    fire(m, addButton(m), 'onClick', { detail: 1 })
    await settle()
    fire(m, addButton(m), 'onClick', { detail: 2 })
    await settle()
    fire(m, addButton(m), 'onClick', { detail: 3 })
    await settle()
    expect(added.map(([id]) => id)).toEqual(['one'])
    fire(m, addButton(m), 'onClick', { detail: 1 })
    await settle()
    fire(m, addButton(m), 'onClick', { detail: 0 })
    await settle()
    expect(added.map(([id]) => id)).toEqual(['one', 'one', 'one'])
  })

  it('takes presses again after an add that failed', async () => {
    // The panel does not hide a failed add (nor did the button it replaces): it is caught here so the test can go on.
    const loud: unknown[] = []
    const hear = (err: unknown): void => void loud.push(err)
    process.on('unhandledRejection', hear)
    try {
      const m = mountTree(
        panel({
          add: async (id, ...rest) => {
            added.push([id, ...rest])
            if (added.length === 1) throw new Error('no picture')
          }
        })
      )
      fire(m, addButton(m), 'onClick')
      await new Promise((done) => setTimeout(done, 0))
      fire(m, addButton(m), 'onClick')
      expect(added).toHaveLength(2)
      expect(loud).toHaveLength(1)
    } finally {
      process.off('unhandledRejection', hear)
    }
  })
})

describe('the choice is the panel’s own', () => {
  it('a chosen card that leaves the list gives way to the first', () => {
    const m = mountTree(panel())
    fire(m, cardOf(m, 'three'), 'onClick')
    m.render(panel({ groups: [group('picture', 'five', 'six')] }))
    expect(chosenIn(m)).toEqual(['five'])
    fire(m, addButton(m), 'onClick')
    expect(added.map(([id]) => id)).toEqual(['five'])
  })

  it('is back on the first card when the tile is opened again', () => {
    const m = mountTree(panel())
    fire(m, cardOf(m, 'two'), 'onClick')
    m.unmount()
    m.render()
    expect(chosenIn(m)).toEqual(['one'])
  })
})

describe('what it draws', () => {
  it('says how the cards work, exactly, and only when there is more than one', () => {
    expect(CARDS_HINT).toBe('Click a card to choose it, then press the button. Double-click adds it at once.')
    expect(words(mountTree(panel()))).toContain(CARDS_HINT)
    expect(words(mountTree(panel({ groups: [group('picture', 'only')] })))).toEqual([])
    // One group of two, as Text is.
    expect(words(mountTree(panel({ groups: [group('wide', 'a', 'b')] })))).toEqual([CARDS_HINT])
    // Two groups of one are two cards.
    expect(words(mountTree(panel({ groups: [group('wide', 'a'), group('wide', 'b')] })))).toEqual([CARDS_HINT])
  })

  it('names the chosen card under the button in a tile with swatches, whichever is chosen: the line never comes or goes under a double-click', () => {
    const m = mountTree(panel({ foot: 'The foot.' }))
    expect(words(m)).toEqual(['Card one', CARDS_HINT, 'The foot.'])
    fire(m, cardOf(m, 'two'), 'onClick')
    expect(words(m)).toEqual(['Card two', CARDS_HINT, 'The foot.'])
    fire(m, cardOf(m, 'three'), 'onClick')
    expect(words(m)).toEqual(['Card three', CARDS_HINT, 'The foot.'])
  })

  it('has no such line in a tile whose cards all wear their names', () => {
    const m = mountTree(panel({ groups: [group('wide', 'a', 'b'), group('picture', 'c')] }))
    expect(words(m)).toEqual([CARDS_HINT])
    // Nor for a group of swatches that has none in it.
    expect(words(mountTree(panel({ groups: [group('swatch'), group('wide', 'a', 'b')] })))).toEqual([CARDS_HINT])
  })

  it('keeps the button out of the cards’ scroller', () => {
    const html = renderToStaticMarkup(panel())
    const scroller = html.indexOf('<div data-card-scroll="true"')
    expect(scroller).toBeGreaterThan(-1)
    expect(html.indexOf('<span>+ Thing</span>')).toBeGreaterThan(-1)
    expect(html.indexOf('<span>+ Thing</span>')).toBeLessThan(scroller)
    expect(html.indexOf('data-card="one"')).toBeGreaterThan(scroller)
    expect(html.slice(scroller, html.indexOf('>', scroller))).toMatch(/class="[^"]*\bmin-h-0 flex-1\b[^"]*\boverflow-y-auto px-3\b/)
    expect(html).toMatch(/^<div data-card-panel="colour-cards" class="flex h-full flex-col">/)
    expect(html.slice(0, scroller)).toMatch(/<div class="shrink-0 /)
  })

  it('with something over the button it is a plain block, that first, and the Shelf scrolls it', () => {
    const html = renderToStaticMarkup(panel({ top: <em>The source</em> }))
    expect(html).not.toMatch(/overflow-y-auto|h-full|data-card-scroll/)
    const order = ['<em>The source</em>', '<span>+ Thing</span>', 'data-card="one"'].map((s) => html.indexOf(s))
    expect(order.every((at) => at > -1)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('draws every card of every group, once', () => {
    expect(cardsOf(mountTree(panel())).map((el) => el.props['data-card'])).toEqual(['one', 'two', 'three'])
  })
})

describe('choosing redraws two cards, not all of them', () => {
  /** The cards React would draw again: a prop of theirs is another one. */
  const redrawn = (m: Mounted, act: () => void): number => {
    const before = m.memoed()
    act()
    const after = [...m.memoed()]
    expect(after).toHaveLength(8)
    return after.filter(([key, props]) => Object.keys(props).some((name) => !Object.is(props[name], before.get(key)?.[name]))).length
  }

  it('the card left and the card chosen, and none when nothing changed', () => {
    const m = mountTree(panel({ groups: [group('swatch', '1', '2', '3', '4', '5', '6'), group('picture', '7', '8')] }))
    expect(redrawn(m, () => fire(m, cardOf(m, '3'), 'onClick'))).toBe(2)
    expect(redrawn(m, () => fire(m, cardOf(m, '7'), 'onClick'))).toBe(2)
    expect(redrawn(m, () => fire(m, cardOf(m, '7'), 'onClick'))).toBe(0)
    expect(redrawn(m, () => m.render())).toBe(0)
  })
})

describe('playing does not redraw the cards', () => {
  it('subscribes to nothing in the store: its one reading is getState(), at the press', () => {
    const path = resolve(__dirname, '../../src/renderer/src/components/shelf/CardPanel.tsx')
    const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const calls: string[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && /^use(?:Editor|Store|Shallow)|^useEditor\./.test(node.expression.getText(file))) calls.push(node.getText(file))
      ts.forEachChild(node, visit)
    }
    visit(file)
    expect(calls).toEqual(['useEditor.getState()'])
  })
})
