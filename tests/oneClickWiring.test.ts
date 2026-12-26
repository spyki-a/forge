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
 * Since UI round 1 (2026-12-23) all five have cards to choose from and mount
 * CardPanel (shelf/CardPanel.tsx), which has the one Add button; OneClick, the
 * button alone, is gone. What CardPanel does with what it is given is run in
 * tests/renderer/cardPanel.test.tsx, and the tiles' own cards in
 * tests/renderer/textCardAdd.test.ts, colourCardsPanel.test.tsx,
 * newspaperPanel.test.tsx, cardRingPanel.test.tsx and looksPanel.test.tsx.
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
  { tool: 'grade', panel: 'GradePanel', label: '+ Look', action: 'addAdjustmentLayer' },
  { tool: 'newspaper', panel: 'NewspaperPanel', label: '+ Newspaper clippings', action: 'addPaperClip' },
  { tool: 'card-ring', panel: 'CardRingPanel', label: '+ Card ring', action: 'addCarouselClip' }
] as const

/**
 * The tiles that have cards: what each hands CardPanel, and how its cards reach
 * its action. `add` is the whole of the module-level function, so a card that
 * passes another's id, or none, or another action, is a difference here.
 * `before` is what stands before the panel's one return, where there is anything.
 */
const CARDS = [
  {
    panel: 'TextPanel',
    props: { id: '"text"', icon: '{Type}', button: '"+ Text"', label: '"Text styles"', groups: '{TEXT_CARDS}', add: '{addText}' },
    add: '(card, trackId, startFrame) => useEditor.getState().addTextClip(trackId, startFrame, card === PLAIN_TEXT_CARD ? undefined : card)'
  },
  {
    panel: 'ColourCardsPanel',
    props: { id: '"colour-cards"', icon: '{Palette}', button: '"+ Colour"', label: '"Colours, mixed shades and glows"', groups: '{COLOUR_CARDS}', add: '{addColour}' },
    add: '(card, trackId, startFrame) => useEditor.getState().addSolidClip(trackId, startFrame, cardColourById(card))'
  },
  {
    // Its cards are the looks main has a file for, so they are made in the panel; and the file is main's own, never the card's.
    panel: 'GradePanel',
    before: ['const looks = useCatalog((s) => s.looks)', 'const answered = useCatalog((s) => s.looksAnswered)', 'const groups = useMemo(() => lookCards(looks), [looks])'],
    props: {
      id: '"grade"', icon: '{Contrast}', button: '"+ Look"', label: '"Colour looks"', groups: '{groups}', add: '{addLook}',
      note: "{!answered || groups[0].cards.length > 1 ? undefined : 'The looks could not be made on this computer. Close the app, open it again and try once more.'}"
    },
    add:
      '(card, trackId, startFrame) => { const look = lookFile(useCatalog.getState().looks, card) const { addAdjustmentLayer } = useEditor.getState() ' +
      'return look ? addAdjustmentLayer(trackId, startFrame, { file: look.file, name: look.name }) : addAdjustmentLayer(trackId, startFrame) }'
  },
  {
    // The word is left alone (third); the chosen paper is the fourth argument.
    panel: 'NewspaperPanel',
    props: { id: '"newspaper"', icon: '{Newspaper}', button: '"+ Newspaper clippings"', label: '"Papers"', groups: '{NEWSPAPER_CARDS}', add: '{addPaper}' },
    add: '(card, trackId, startFrame) => useEditor.getState().addPaperClip(trackId, startFrame, undefined, card)'
  },
  {
    // One design, so its card says nothing; and the only tile with something over its button.
    panel: 'CardRingPanel',
    props: { id: '"card-ring"', icon: '{Orbit}', button: '"+ Card ring"', label: '"Ring designs"', groups: '{RING_CARDS}', add: '{addRing}', top: '{<SourceLine tool="card-ring" />}' },
    add: '(_card, trackId, startFrame) => useEditor.getState().addCarouselClip(trackId, startFrame)'
  }
] as const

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

  it('gives each tile ITS OWN cards, label and action, through the one CardPanel', () => {
    const cardPanels = mounts(panels, 'CardPanel')
    expect(cardPanels.map((m) => functionOf(m)?.name?.text).sort()).toEqual(ONE_CLICK.map((o) => o.panel).sort())
    expect(CARDS.map((c) => c.panel).sort()).toEqual(ONE_CLICK.map((o) => o.panel).sort())
    // And no button of the file's own beside it.
    expect(mounts(panels, 'BigButton')).toEqual([])
    for (const { panel, props, add, ...rest } of CARDS) {
      const row = ONE_CLICK.find((o) => o.panel === panel)!
      const mine = cardPanels.filter((m) => functionOf(m)?.name?.text === panel)
      expect(mine, panel).toHaveLength(1)
      // Exactly these, and the words under the cards: no spread that could stand in for one, and a `top` only where the row has it.
      const given = opening(mine[0]).attributes.properties.map((p) => p.name?.getText(panels) ?? p.getText(panels))
      expect(given.sort(), panel).toEqual([...Object.keys(props), 'foot'].sort())
      for (const [name, value] of Object.entries(props)) expect(attr(mine[0], name, panels), `${panel}: ${name}`).toBe(value)
      // The tile's id is the registry's, and the button's words are the row's.
      expect(props.id, panel).toBe(`"${row.tool}"`)
      expect(props.button, panel).toBe(`"${row.label}"`)
      // The panel is that and nothing else.
      const body = functionOf(mine[0])!.body!
      const returned = body.statements[body.statements.length - 1]
      expect(body.statements.slice(0, -1).map((s) => s.getText(panels)), panel).toEqual('before' in rest ? rest.before : [])
      expect(ts.isReturnStatement(returned) && ts.isParenthesizedExpression(returned.expression!) && returned.expression.expression === mine[0], panel).toBe(true)

      // The function its cards are added with, and the store action in it.
      const adders = declarations(panels).filter((d) => `{${d.name}}` === props.add)
      expect(adders, `${panel}: add`).toHaveLength(1)
      expect(adders[0].init?.getText(panels).replace(/\s+/g, ' '), `${panel}: add`).toBe(add)
      expect(add, panel).toContain('useEditor.getState()')
      expect(add, panel).toContain(`${row.action}(trackId, startFrame`)
      // No other tile's.
      for (const other of ONE_CLICK) if (other !== row) expect(add, panel).not.toContain(other.action)
    }
  })

  it('has no button-only panel left beside CardPanel: OneClick is gone from panels.tsx', () => {
    // As code, not as a word in a comment: a tile given one back would have no cards to choose from.
    const names = new Set<string>()
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node)) names.add(node.text)
      ts.forEachChild(node, visit)
    }
    visit(panels)
    expect(names).toContain('CardPanel')
    for (const gone of ['OneClick', 'useTopVideoTrack', 'BigButton']) expect(names, gone).not.toContain(gone)
    expect(source(PANELS)).not.toContain('OneClick')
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

  it('opens the Colour tile on every flat colour, then every mixed shade and every glow, each under its own id, name and picture', () => {
    const lists = declarations(panels).filter((d) => d.name === 'COLOUR_CARDS')
    expect(lists).toHaveLength(1)
    // The three lists whole, unfiltered and in their own order: Black first is cardColours.test.ts's, what each card adds colourCardsPanel.test.tsx's.
    expect(lists[0].init?.getText(panels).replace(/\s+/g, ' ')).toBe(
      "[ { heading: 'Colours', shape: 'swatch', cards: FLAT_COLOURS.map(({ id, name, color }) => ({ id, name, face: <ColourFace color={color} /> })) }, " +
        "{ heading: 'Mixed shades', shape: 'picture', cards: MIXED_COLOURS.map(({ id, name, color, gradient }) => ({ id, name, face: <ColourFace color={color} gradient={gradient} /> })) }, " +
        "{ heading: 'Glows', shape: 'picture', cards: GLOW_COLOURS.map(({ id, name, color, gradient }) => ({ id, name, face: <ColourFace color={color} gradient={gradient} /> })) } ]"
    )
  })

  it('opens the Newspaper tile on every paper there is, each under the dock’s name and its own picture', () => {
    const lists = declarations(panels).filter((d) => d.name === 'NEWSPAPER_CARDS')
    expect(lists).toHaveLength(1)
    // The whole list, unfiltered and in its order: what the cards then are is run in newspaperPanel.test.tsx.
    expect(lists[0].init?.getText(panels).replace(/\s+/g, ' ')).toBe(
      "[ { shape: 'picture', cards: PAPER_LOOKS.map(({ id, label }) => ({ id, name: label, face: <PaperFace look={id} /> })) } ]"
    )
  })

  it('opens the Card ring tile on its one design, with its own picture', () => {
    const lists = declarations(panels).filter((d) => d.name === 'RING_CARDS')
    expect(lists).toHaveLength(1)
    expect(lists[0].init?.getText(panels).replace(/\s+/g, ' ')).toBe(
      "[ { shape: 'picture', cards: [{ id: 'ring', name: 'Card ring', face: <RingFace /> }] } ]"
    )
  })

  it('opens the Looks tile on No look, then on every look main has a file for, each under its own name and picture', () => {
    const lists = declarations(panels).filter((d) => d.name === 'lookCards')
    expect(lists).toHaveLength(1)
    // What the cards then are, with a file missing too, is run in looksPanel.test.tsx.
    expect(lists[0].init?.getText(panels).replace(/\s+/g, ' ')).toBe(
      "(looks: readonly BuiltInLook[]): readonly CardGroup[] => [ { shape: 'picture', cards: [ " +
        "{ id: NO_LOOK, name: 'No look', hint: 'An empty layer, for your own colour or .cube file', face: <LookFace look={NO_LOOK} /> }, " +
        '...LOOKS.filter(({ id }) => lookFile(looks, id)).map(({ id, name, description }) => ({ id, name, hint: description, face: <LookFace look={id} /> })) ] } ]'
    )
  })

  it('names only the store’s own actions, each one it really has', () => {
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
