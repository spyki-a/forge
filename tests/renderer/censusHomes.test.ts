import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { HIDDEN_TOOLS, SHELF_REGISTRY, SHELF_TOOLS } from '../../src/renderer/src/components/shelf/tools'
import { FOLDOUT_NOTHING_YET, HOMES, LINK_ONLY, SHELF_FOLDED, SHELF_GRID, TOOL_HOMES, fileIsSource, shelfIsFolded, toolHomeOf } from '../../src/renderer/src/harness/census'

/**
 * The UI census's Shelf homes (src/renderer/src/harness/census.ts, docs/WINDOW.md
 * §6 Step 9): one per tool, each opening the tool it is named for.
 *
 * Why this exists: the table from home to tool was hand-written, and a
 * verifier swapped two of its pairs — director with beat-sync, text with
 * grade — with every test passing. Each home was still there; it only opened
 * the wrong tool, so its rows would be looked for in another panel. The eight
 * automation tiles all opened the same panel until step 10, so between them
 * not even the harness census would have noticed then. The table is now
 * derived from the registry; this holds it to the rule.
 *
 * Membership over the registry, never a list of the nineteen: a tool added
 * correctly must not fail this.
 */

describe('the census’s Shelf homes', () => {
  it('gives every tool a home of its own, and that home opens that tool', () => {
    expect(Object.keys(TOOL_HOMES)).toHaveLength(SHELF_TOOLS.length)
    for (const tool of SHELF_TOOLS) {
      expect(TOOL_HOMES[toolHomeOf(tool.id)], tool.id).toBe(tool.id)
    }
  })

  it('has no home and no row for a hidden tool: the census counts only what a person can reach', () => {
    // Strip flashes is hidden for 0.1 (the owner, 2026-12-09; docs/PRODUCT.md 6.3): its panel is never on screen.
    expect(HIDDEN_TOOLS).toContain('strip-flashes')
    // Depth / Parallax and 3D props since 2026-12-23: Place props' rows are the Library's (tests/uiCensus.test.ts).
    expect(HIDDEN_TOOLS).toEqual(expect.arrayContaining(['depth-parallax', 'props-3d']))
    const rows = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/ui-census.json'), 'utf8')) as { label: string; home: string }[]
    for (const id of HIDDEN_TOOLS) {
      expect(Object.values(TOOL_HOMES), id).not.toContain(id)
      expect(HOMES, id).not.toContain(toolHomeOf(id))
      expect(rows.filter((row) => row.home === toolHomeOf(id)).map((row) => row.label), id).toEqual([])
      // Nor its tile's name or tooltip on the Shelf.
      const tool = SHELF_REGISTRY.find((t) => t.id === id)!
      expect(rows.filter((row) => row.home === 'shelf' && (row.label === tool.label || row.label === tool.hint)).map((row) => row.label), id).toEqual([])
    }
  })

  it('names each home after its tool: the id’s words run together, less any that starts with a digit', () => {
    for (const [home, id] of Object.entries(TOOL_HOMES)) {
      // Spelled independently of census.ts's own rule.
      expect(home, id).toBe(id.replace(/-\d[a-z\d]*/g, '').replace(/-/g, ''))
      // The fixture's rule for a home (tests/uiCensus.test.ts).
      expect(home, id).toMatch(/^[a-z]+$/)
    }
    // The two the fixture's rows depend on. Letters only would give "propsd".
    expect(toolHomeOf('beat-sync')).toBe('beatsync')
    expect(toolHomeOf('props-3d')).toBe('props')
  })

  it('has every home a fixture row names, and no tool home the other homes also use', () => {
    const rows = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/ui-census.json'), 'utf8')) as { label: string; home: string }[]
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.filter((row) => !HOMES.includes(row.home)).map((row) => `${row.label} [${row.home}]`)).toEqual([])
    // Each tool home once in the whole list: a tool named after a strip or an
    // overlay would have its rows counted in that strip.
    for (const home of Object.keys(TOOL_HOMES)) {
      expect(HOMES.filter((h) => h === home), home).toHaveLength(1)
    }
  })
})

/*
 * The reframe's rows (docs/CLIPS.md §4.8), each counted on screen by a recipe
 * in harness/census.ts: the canvas bar's offer, the dock's Follow the subject
 * section, and the analysis's row in EXPORT. Membership: each label in its own
 * home — never the whole list, so a row added correctly later does not fail.
 *
 * And two labels the plan once listed that must NOT be rows: the analysis
 * never calls the salient finder (decided 2026-10-13, §16.35), so there is no
 * "Get the subject model" and no "Find subjects without faces" to find.
 */
describe('the census’s reframe rows', () => {
  const rows = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/ui-census.json'), 'utf8')) as {
    label: string
    home: string
    needs: string
  }[]
  const homesOf = (label: string): string[] => rows.filter((row) => row.label === label).map((row) => row.home)

  it('counts each of §4.8’s labels in its own home', () => {
    const expected: [string, string][] = [
      ['Landscape video on a 9:16 canvas', 'canvasbar'],
      ['Reframe to 9:16', 'canvasbar'],
      ['Follow the subject', 'dock'],
      ['Unfollow', 'dock'],
      ['Stop finding the subject', 'dock'],
      ['Stack two people', 'dock'],
      ['Finding the subject', 'export'],
      ['needs the AI helper', 'canvasbar'],
      ['needs the AI helper', 'dock']
    ]
    for (const [label, home] of expected) expect(homesOf(label), label).toContain(home)
    // Every home they name is one the census can open.
    for (const [, home] of expected) expect(HOMES).toContain(home)
  })

  it('has no row for the salient finder’s controls (§16.35)', () => {
    expect(homesOf('Get the subject model')).toEqual([])
    expect(homesOf('Find subjects without faces')).toEqual([])
  })

  it('has no row for the greyed Follow: field, which is no longer drawn (Round 7, item 17)', () => {
    expect(homesOf('Follow:')).toEqual([])
    expect(homesOf('following something named is not built yet')).toEqual([])
  })
})

/*
 * The fold-out panel's lines for nothing yet are left out of a fold-out
 * home's empty-project count (census.ts FOLDOUT_NOTHING_YET): a state with
 * words or cards replaces them, so what they say is not there to add to.
 * Found on the page, 2026-11-27: the Transcript tab's line ends "press Get
 * transcript", and the speech model's press ("Get", a part) was read absent.
 * The page's census is what proves the count; this holds the two marks it
 * leans on to the components that draw them, and the subtraction to the loop.
 */
describe('the census’s empty-project count of a fold-out home', () => {
  const src = (...parts: string[]): string => readFileSync(resolve(__dirname, '..', '..', 'src', 'renderer', 'src', ...parts), 'utf8')

  it('names the two lines for nothing yet, each drawn once by its component', () => {
    expect(FOLDOUT_NOTHING_YET.split(', ').sort()).toEqual(['[data-best-empty]', '[data-foldout-empty]'])
    expect([...src('components', 'Foldout.tsx').matchAll(/<div[^>]*\sdata-foldout-empty=""/g)]).toHaveLength(1)
    expect([...src('components', 'tools', 'BestClips.tsx').matchAll(/<p data-best-empty=""/g)]).toHaveLength(1)
  })

  it('takes them out of both counts, for the fold-out homes only', () => {
    const census = src('harness', 'census.ts')
    const gone = [...census.matchAll(/const gone = home in FOLDOUT_FACES \? screen\(homeRoots\(home\)\.flatMap\(\(root\) => \[\.\.\.root\.querySelectorAll\(FOLDOUT_NOTHING_YET\)\]\)\) : null/g)]
    expect(gone).toHaveLength(1)
    // Through `replaced`, which adds the two kinds of thing a state takes away (the other is LINK_ONLY, below).
    expect([...census.matchAll(/\(gone \? gone\(row, part\)\.shown : 0\) \+ /g)]).toHaveLength(1)
    expect([...census.matchAll(/count\(row, Boolean\(row\.part\)\)\.shown - replaced\(Boolean\(row\.part\)\)/g)]).toHaveLength(1)
    expect([...census.matchAll(/count\(row, !row\.part\)\.shown - replaced\(!row\.part\)/g)]).toHaveLength(1)
  })
})

/*
 * The URL tile's controls that only a LINK draws are left out of the
 * empty-project count for the rows of a file's recipe (census.ts LINK_ONLY,
 * fileIsSource): with the person's own video as the source they are not
 * drawn, so what they say is not there to add to. Found on the page,
 * 2026-11-29: "Get transcript" before, "Get the speech model · 464 MB" after,
 * and the press's row ("Get", a part) was read absent. The page's census
 * proves the count; tests/renderer/tileFilePanel.test.tsx holds the marks to
 * the tile (none of them drawn for a file); this holds the subtraction to the
 * loop and the rule for which rows it is for.
 */
describe('the census’s empty-project count for a file as the URL tile’s source', () => {
  const src = (...parts: string[]): string => readFileSync(resolve(__dirname, '..', '..', 'src', 'renderer', 'src', ...parts), 'utf8')
  const rows = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/ui-census.json'), 'utf8')) as { label: string; home: string; needs: string }[]

  it('is for a file’s recipes only: the row it was found on, and no link’s', () => {
    expect(LINK_ONLY).toBe('[data-link-only]')
    expect(fileIsSource('file-speech-press')).toBe(true)
    expect(fileIsSource('link-best-count-custom-wide')).toBe(false)
    expect(fileIsSource('none')).toBe(false)
    expect(fileIsSource('profile-file-x')).toBe(false)
    // The row that was read absent is one of a file's.
    const press = rows.filter((row) => row.label === 'Get' && row.home === 'url')
    expect(press.length).toBeGreaterThan(0)
    expect(press.every((row) => fileIsSource(row.needs))).toBe(true)
  })

  it('every recipe named as a file’s chooses a file first, directly or through another of them', () => {
    const census = src('harness', 'census.ts')
    const recipes = [...census.matchAll(/^ {2}'(file-[a-z-]+)': async \((?:env)?\) =>(?: \{\n([\s\S]*?)\n {2}\}| ([^\n]+)),$/gm)]
    expect(recipes.length).toBeGreaterThanOrEqual(16)
    const body = new Map(recipes.map((m) => [m[1], m[2] ?? m[3]]))
    // Each `fileRecipe-like` helper the bodies start from, read from the source rather than listed here.
    const helpers = [...census.matchAll(/^(?:async )?function (\w+)\([^)]*\)[^{]*\{\n([\s\S]*?)\n\}/gm)]
    const choosing = new Set(['fileChosen'])
    for (let grew = true; grew; ) {
      grew = false
      for (const [, name, text] of helpers) {
        if (!choosing.has(name) && [...choosing].some((c) => text.includes(`${c}(`))) {
          choosing.add(name)
          grew = true
        }
      }
    }
    const chooses = (name: string, seen: string[] = []): boolean => {
      const text = body.get(name)
      if (text === undefined || seen.includes(name)) return false
      if ([...choosing].some((c) => text.includes(`${c}(`))) return true
      const through = /RECIPES\['(file-[a-z-]+)'\]/.exec(text)
      return through !== null && chooses(through[1], [...seen, name])
    }
    expect([...body.keys()].filter((name) => !chooses(name))).toEqual([])
  })

  it('takes a link’s own controls out of both counts, for those rows only', () => {
    const census = src('harness', 'census.ts')
    expect([...census.matchAll(/const linkOnly = screen\(homeRoots\(home\)\.flatMap\(\(root\) => \[\.\.\.root\.querySelectorAll\(LINK_ONLY\)\]\)\)/g)]).toHaveLength(1)
    expect([...census.matchAll(/ \+ \(fileIsSource\(row\.needs\) \? linkOnly\(row, part\)\.shown : 0\)/g)]).toHaveLength(1)
  })
})

/*
 * The Shelf's home grid is left out of the empty-project count for the rows
 * of a recipe that opens a tool (census.ts SHELF_GRID, shelfIsFolded): with a
 * tool open the strip is drawn in the grid's place, so what the grid's tiles
 * say is not there to add to. Found on the page, 2026-12-09: the strip's
 * Narration tile took the home tile's own tooltip ("Coming soon: …") that
 * day, and its row was read absent with the tooltip on screen: one on the
 * grid before, one on the strip after. The page's census proves the count;
 * this holds the mark to the component, the rule to the recipes that fold the
 * Shelf, and the subtraction to the loop.
 */
describe('the census’s empty-project count for a folded Shelf', () => {
  const src = (...parts: string[]): string => readFileSync(resolve(__dirname, '..', '..', 'src', 'renderer', 'src', ...parts), 'utf8')
  const rows = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/ui-census.json'), 'utf8')) as { label: string; match: string; home: string; needs: string }[]

  it('names the home grid by the mark its component draws once, and the strip is not inside it', () => {
    expect(SHELF_GRID).toBe('[data-shelf-tool="home"]')
    const shelf = src('components', 'shelf', 'Shelf.tsx')
    expect([...shelf.matchAll(/<div data-shelf-tool="home"/g)]).toHaveLength(1)
    // The strip is drawn by the open tool's face (`data-shelf-tool={tool.id}`), never under the grid's mark.
    const home = shelf.slice(shelf.indexOf('function ShelfHome('), shelf.indexOf('function ShelfTile('))
    expect(home).toContain('data-shelf-tool="home"')
    expect(home).not.toContain('ShelfStrip')
  })

  it('is for the recipes that open a tool, each read from the source, and for no other', () => {
    const census = src('harness', 'census.ts')
    // Every recipe whose `show` opens a tool on the Shelf, by its body.
    // (a recipe's text runs from its own header line to the next recipe's).
    const heads = [...census.matchAll(/^ {2}'([a-z0-9-]+)': async \(/gm)]
    expect(heads.length).toBeGreaterThan(100)
    const folding = heads
      .filter((m, i) => /show: async \(\) => shelfShows\('[a-z0-9-]+'\)/.test(census.slice(m.index, heads[i + 1]?.index ?? m.index + 2000)))
      .map((m) => m[1])
    expect(folding.length).toBeGreaterThanOrEqual(2)
    expect([...SHELF_FOLDED].sort()).toEqual([...folding].sort())
    for (const need of SHELF_FOLDED) expect(shelfIsFolded(need), need).toBe(true)
    for (const need of ['none', 'reel-building', 'transcribing', 'ingest-running']) expect(shelfIsFolded(need), need).toBe(false)
    // The row it was found on: the strip's tooltip for the one tile whose grid tooltip is the same words.
    const strip = rows.filter((row) => row.home === 'shelf' && row.needs === 'shelf-tool-open' && row.label.startsWith('Coming soon: '))
    expect(strip).toHaveLength(1)
    const grid = rows.filter((row) => row.home === 'shelf' && row.needs === 'none' && row.label === strip[0].label && row.match === strip[0].match)
    expect(grid).toHaveLength(1)
  })

  it('takes the grid out of both counts, for those rows only', () => {
    const census = src('harness', 'census.ts')
    expect(
      [...census.matchAll(/const grid = home === SHELF_HOME \? screen\(homeRoots\(home\)\.flatMap\(\(root\) => \(root\.matches\(SHELF_GRID\) \? \[root\] : \[\.\.\.root\.querySelectorAll\(SHELF_GRID\)\]\)\)\) : null/g)]
    ).toHaveLength(1)
    expect([...census.matchAll(/ \+ \(grid && shelfIsFolded\(row\.needs\) \? grid\(row, part\)\.shown : 0\)\n/g)]).toHaveLength(1)
  })
})
