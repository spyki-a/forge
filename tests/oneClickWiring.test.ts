import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * The Shelf's one-click tiles each add THEIR OWN thing, and Upload uploads
 * (docs/WINDOW.md §3.3, §3.14, §6 Step 11 — step 9's known list).
 *
 * Step 9 moved the five Add buttons from above the media grid into a tile
 * each (shelf/panels.tsx) and merged "Add files" and "+ Import" into one
 * Upload button (MediaPool.tsx). Both were checked only in the harness: a
 * Text tile whose button added a colour card, or an Upload button that opened
 * the file dialog and dropped what was picked, would have drawn exactly the
 * same and passed every test. So each link is pinned here — from the tile to
 * its panel (shelf/tools.ts), from the panel to its store action, from the
 * action to the button's click — and Upload's pick-then-import.
 *
 * Read with the TypeScript parser, in the style of tests/shelf.test.ts: the
 * click is the `onClick` OF the button, the action is the one the panel names,
 * and every name is the store's.
 *
 * Since UI round 1 (2026-12-23) a tile that has cards to choose from mounts
 * CardPanel (shelf/CardPanel.tsx) in place of OneClick: `CARDS` lists those,
 * pinned as firmly, and the rest still mount OneClick. What CardPanel does with
 * what it is given is run in tests/renderer/cardPanel.test.tsx, and the tiles'
 * own cards in tests/renderer/textCardAdd.test.ts and colourCardsPanel.test.tsx.
 */

const root = resolve(__dirname, '..')
const source = (path: string): string => readFileSync(resolve(root, path), 'utf8')
const parse = (path: string): ts.SourceFile =>
  ts.createSourceFile(path, source(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

const PANELS = 'src/renderer/src/components/shelf/panels.tsx'
const TOOLS = 'src/renderer/src/components/shelf/tools.ts'
const POOL = 'src/renderer/src/components/MediaPool.tsx'
const STORE = 'src/renderer/src/store.ts'

type Tagged = ts.JsxElement | ts.JsxSelfClosingElement
const opening = (node: Tagged): ts.JsxOpeningLikeElement => (ts.isJsxElement(node) ? node.openingElement : node)
const isTagged = (node: ts.Node): node is Tagged => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)

function mounts(file: ts.SourceFile, name: string): Tagged[] {
  const out: Tagged[] = []
  const visit = (node: ts.Node): void => {
    if (isTagged(node) && opening(node).tagName.getText(file) === name) out.push(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return out
}

const attr = (node: Tagged, name: string, file: ts.SourceFile): string | undefined =>
  opening(node)
    .attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(file) === name)
    ?.initializer?.getText(file)

function functionOf(node: ts.Node): ts.FunctionDeclaration | null {
  for (let at = node.parent; at; at = at.parent) if (ts.isFunctionDeclaration(at)) return at
  return null
}

/** `const name = <initializer>` in a subtree, with where it is. */
function declarations(node: ts.Node): { name: string; init: ts.Expression | undefined; node: ts.VariableDeclaration }[] {
  const out: { name: string; init: ts.Expression | undefined; node: ts.VariableDeclaration }[] = []
  const visit = (at: ts.Node): void => {
    if (ts.isVariableDeclaration(at) && ts.isIdentifier(at.name)) out.push({ name: at.name.text, init: at.initializer, node: at })
    ts.forEachChild(at, visit)
  }
  visit(node)
  return out
}

/** A JSX element's children as text, whitespace collapsed. */
const childrenText = (node: Tagged, file: ts.SourceFile): string =>
  ts.isJsxElement(node) ? node.children.map((c) => c.getText(file)).join('').replace(/\s+/g, ' ').trim() : ''

/**
 * Each one-click tile: the panel the registry opens for it, the label on its
 * Add button, and the store action that button runs. The labels are the ones
 * the buttons wore above the media grid (LeftPanel.tsx:82-122 at 422801b).
 */
const ONE_CLICK = [
  { tool: 'text', panel: 'TextPanel', label: '+ Text', action: 'addTextClip' },
  { tool: 'colour-cards', panel: 'ColourCardsPanel', label: '+ Colour', action: 'addSolidClip' },
  { tool: 'grade', panel: 'GradePanel', label: '+ Grade', action: 'addAdjustmentLayer' },
  { tool: 'newspaper', panel: 'NewspaperPanel', label: '+ Newspaper clippings', action: 'addPaperClip' },
  { tool: 'card-ring', panel: 'CardRingPanel', label: '+ Card ring', action: 'addCarouselClip' }
] as const

/**
 * The tiles that have cards: what each hands CardPanel, and how its cards reach
 * its action. `add` is the whole of the module-level function, so a card that
 * passes another's id, or none, or another action, is a difference here.
 */
const CARDS = [
  {
    panel: 'TextPanel',
    props: { id: '"text"', icon: '{Type}', button: '"+ Text"', label: '"Text styles"', groups: '{TEXT_CARDS}', add: '{addText}' },
    add: '(card, trackId, startFrame) => useEditor.getState().addTextClip(trackId, startFrame, card === PLAIN_TEXT_CARD ? undefined : card)'
  },
  {
    panel: 'ColourCardsPanel',
    props: { id: '"colour-cards"', icon: '{Palette}', button: '"+ Colour"', label: '"Colours and mixed shades"', groups: '{COLOUR_CARDS}', add: '{addColour}' },
    add: '(card, trackId, startFrame) => useEditor.getState().addSolidClip(trackId, startFrame, cardColourById(card))'
  }
] as const
const ON_CARDS: readonly string[] = CARDS.map((c) => c.panel)
const ON_ONE_CLICK = ONE_CLICK.filter((o) => !ON_CARDS.includes(o.panel))

describe('the one-click tiles each add their own thing', () => {
  const panels = parse(PANELS)

  it('opens each one-click tile on its own panel (shelf/tools.ts)', () => {
    // Every registry entry's id and panel, from the object literals themselves.
    const tools = parse(TOOLS)
    const opened = new Map<string, string[]>()
    const visit = (node: ts.Node): void => {
      if (ts.isObjectLiteralExpression(node)) {
        const prop = (name: string): ts.Expression | undefined =>
          node.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(tools) === name)?.initializer
        const id = prop('id')
        const panel = prop('panel')
        if (id && ts.isStringLiteral(id) && panel) opened.set(id.text, [...(opened.get(id.text) ?? []), panel.getText(tools)])
      }
      ts.forEachChild(node, visit)
    }
    visit(tools)
    for (const { tool, panel } of ONE_CLICK) expect(opened.get(tool), tool).toEqual([panel])
    // And each of those panels is the one panels.tsx exports under that name.
    for (const { panel } of ONE_CLICK) {
      expect([...source(PANELS).matchAll(new RegExp(`^export function ${panel}\\(\\): ReactNode \\{$`, 'gm'))], panel).toHaveLength(1)
    }
  })

  it('gives each panel ITS OWN action and label — pinned pair by pair', () => {
    // Every OneClick in the file, by the function that mounts it: the tiles
    // with no cards, and no other that a swap could hide behind.
    const mounted = mounts(panels, 'OneClick').map((m) => ({
      panel: functionOf(m)?.name?.text,
      add: attr(m, 'add', panels),
      label: attr(m, 'label', panels)
    }))
    expect(mounted.map((m) => m.panel).sort()).toEqual(ON_ONE_CLICK.map((o) => o.panel).sort())
    for (const { panel, action, label } of ON_ONE_CLICK) {
      const mine = mounted.filter((m) => m.panel === panel)
      expect(mine, panel).toHaveLength(1)
      expect(mine[0].add, `${panel}: the action`).toBe(`"${action}"`)
      expect(mine[0].label, `${panel}: the label`).toBe(`"${label}"`)
    }
    // As many different actions as panels: none adds another's thing.
    expect(new Set(mounted.map((m) => m.add)).size).toBe(ON_ONE_CLICK.length)
  })

  it('gives each tile with cards ITS OWN cards, label and action, through the one CardPanel', () => {
    const cardPanels = mounts(panels, 'CardPanel')
    expect(cardPanels.map((m) => functionOf(m)?.name?.text).sort()).toEqual([...ON_CARDS].sort())
    for (const { panel, props, add } of CARDS) {
      const row = ONE_CLICK.find((o) => o.panel === panel)!
      const mine = cardPanels.filter((m) => functionOf(m)?.name?.text === panel)
      expect(mine, panel).toHaveLength(1)
      // Exactly these, and the words under the cards: no spread or `top` that could stand in for one.
      const given = opening(mine[0]).attributes.properties.map((p) => p.name?.getText(panels) ?? p.getText(panels))
      expect(given.sort(), panel).toEqual([...Object.keys(props), 'foot'].sort())
      for (const [name, value] of Object.entries(props)) expect(attr(mine[0], name, panels), `${panel}: ${name}`).toBe(value)
      // The tile's id is the registry's, and the button's words are the row's.
      expect(props.id, panel).toBe(`"${row.tool}"`)
      expect(props.button, panel).toBe(`"${row.label}"`)
      // The panel is that and nothing else.
      const body = functionOf(mine[0])!.body!
      expect(body.statements, panel).toHaveLength(1)
      const returned = body.statements[0]
      expect(ts.isReturnStatement(returned) && ts.isParenthesizedExpression(returned.expression!) && returned.expression.expression === mine[0], panel).toBe(true)

      // The function its cards are added with, and the store action in it.
      const adders = declarations(panels).filter((d) => `{${d.name}}` === props.add)
      expect(adders, `${panel}: add`).toHaveLength(1)
      expect(adders[0].init?.getText(panels).replace(/\s+/g, ' '), `${panel}: add`).toBe(add)
      expect(add, panel).toContain(`useEditor.getState().${row.action}(trackId, startFrame`)
    }
  })

  it('opens the Text tile on Plain, then on every text style there is', () => {
    const lists = declarations(panels).filter((d) => d.name === 'TEXT_CARDS')
    expect(lists).toHaveLength(1)
    const groups = lists[0].init as ts.ArrayLiteralExpression
    expect(ts.isArrayLiteralExpression(groups) && groups.elements.length).toBe(1)
    const cards = (groups.elements[0] as ts.ObjectLiteralExpression).properties.find(
      (p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(panels) === 'cards'
    )!.initializer as ts.ArrayLiteralExpression
    expect(cards.elements).toHaveLength(2)
    expect(cards.elements[0].getText(panels)).toMatch(/^\{ id: PLAIN_TEXT_CARD, /)
    // The whole list, unfiltered: what the cards then are is run in textCardAdd.test.ts.
    expect(cards.elements[1].getText(panels)).toMatch(/^\.\.\.TEXT_STYLES\.map\(\(\{ id, name, description \}\) => \(\{ id, name, hint: description, /)
  })

  it('opens the Colour tile on every flat colour, then every mixed shade, each under its own id, name and picture', () => {
    const lists = declarations(panels).filter((d) => d.name === 'COLOUR_CARDS')
    expect(lists).toHaveLength(1)
    // Both lists whole, unfiltered and in their own order: Black first is cardColours.test.ts's, what each card adds colourCardsPanel.test.tsx's.
    expect(lists[0].init?.getText(panels).replace(/\s+/g, ' ')).toBe(
      "[ { heading: 'Colours', shape: 'swatch', cards: FLAT_COLOURS.map(({ id, name, color }) => ({ id, name, face: <ColourFace color={color} /> })) }, " +
        "{ heading: 'Mixed shades', shape: 'picture', cards: MIXED_COLOURS.map(({ id, name, color, gradient }) => ({ id, name, face: <ColourFace color={color} gradient={gradient} /> })) } ]"
    )
  })

  it('runs the action the panel names, from the Add button, at the playhead on the top video track', () => {
    const fns = panels.statements.filter((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === 'OneClick')
    expect(fns).toHaveLength(1)
    const oneClick = fns[0]
    // The action is read from the store BY the prop — `s[add]` — not a fixed one.
    const adders = declarations(oneClick).filter((d) => d.init && /\buseEditor\(/.test(d.init.getText(panels)))
    expect(adders.map((d) => `${d.name} = ${d.init!.getText(panels)}`).sort()).toEqual([
      'adder = useEditor((s) => s[add])',
      'playhead = useEditor((s) => s.playhead)'
    ])
    expect(declarations(oneClick).find((d) => d.name === 'track')?.init?.getText(panels)).toBe('useTopVideoTrack()')
    // `add` and `label` are the props, by name, unrenamed.
    const [props] = oneClick.parameters
    expect(props.name.getText(panels).replace(/\s+/g, ' ')).toBe('{ icon, add, label, what }')
    // The one button: its click runs the adder there, and it wears the label.
    const button = mounts(panels, 'BigButton').filter((b) => functionOf(b) === oneClick)
    expect(button).toHaveLength(1)
    expect(attr(button[0], 'onClick', panels)).toBe('{() => void adder(track, playhead)}')
    expect(childrenText(button[0], panels)).toBe('{label}')
    expect(mounts(panels, 'BigButton')).toHaveLength(1)
  })

  it('names only the store’s own actions, each one it really has', () => {
    // The union OneClick accepts is exactly the five, and each is a store action
    // with an implementation — a name the store does not have would read undefined.
    const text = source(PANELS)
    const union = /^type Adder = ((?:'[A-Za-z]+'(?: \| )?)+)$/m.exec(text)
    expect(union, 'type Adder').not.toBeNull()
    expect([...union![1].matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]).sort()).toEqual(ONE_CLICK.map((o) => o.action).sort())
    const store = source(STORE)
    for (const { action } of ONE_CLICK) {
      expect([...store.matchAll(new RegExp(`^ {2}${action}: \\(trackId: string, startFrame: number`, 'gm'))], `${action}: declared`).toHaveLength(1)
      expect([...store.matchAll(new RegExp(`^ {2}${action}: async \\(trackId, startFrame`, 'gm'))], `${action}: implemented`).toHaveLength(1)
    }
  })
})

describe('Upload uploads: the file dialog, then importAssets with what was picked', () => {
  const pool = parse(POOL)
  const fn = pool.statements.find((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === 'MediaPool')!

  it('has one Upload button, and its click runs the pick', () => {
    expect(fn, 'function MediaPool').toBeDefined()
    const uploads = mounts(pool, 'BigButton').filter((b) => childrenText(b, pool) === 'Upload')
    expect(uploads).toHaveLength(1)
    expect(functionOf(uploads[0])).toBe(fn)
    expect(attr(uploads[0], 'onClick', pool)).toBe('{() => void pick()}')
  })

  it('picks, then imports exactly the picked paths, through the store’s importAssets', () => {
    const picks = declarations(fn).filter((d) => d.name === 'pick')
    expect(picks).toHaveLength(1)
    const init = picks[0].init!
    // useCallback(async () => { … }, [importAssets])
    expect(ts.isCallExpression(init) && init.expression.getText(pool)).toBe('useCallback')
    const body = (init as ts.CallExpression).arguments[0]
    expect(ts.isArrowFunction(body) && body.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)).toBe(true)
    expect((init as ts.CallExpression).arguments[1]?.getText(pool)).toBe('[importAssets]')

    // Inside it: `const paths = await window.forge.pickMedia()`, then
    // `await importAssets(paths)` — in that order, with that variable.
    const inside = declarations(body)
    const picked = inside.filter((d) => d.init?.getText(pool) === 'await window.forge.pickMedia()')
    expect(picked, 'the dialog').toHaveLength(1)
    const pathsName = picked[0].name
    const calls: ts.CallExpression[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) calls.push(node)
      ts.forEachChild(node, visit)
    }
    visit(body)
    const imports = calls.filter((c) => c.expression.getText(pool) === 'importAssets')
    expect(imports, 'importAssets(…) in the pick').toHaveLength(1)
    expect(imports[0].arguments.map((a) => a.getText(pool))).toEqual([pathsName])
    // Awaited, so the button stays busy until the import is done.
    expect(ts.isAwaitExpression(imports[0].parent)).toBe(true)
    // After the dialog, not before it.
    expect(imports[0].getStart(pool)).toBeGreaterThan(picked[0].node.getStart(pool))

    // And `importAssets` is the store's, read in MediaPool itself.
    const store = declarations(fn).filter((d) => d.name === 'importAssets')
    expect(store.map((d) => d.init?.getText(pool))).toEqual(['useEditor((s) => s.importAssets)'])
    expect([...source(STORE).matchAll(/^ {2}importAssets: async \(paths\) => \{$/gm)]).toHaveLength(1)
  })
})
