import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * The automation tools' build buttons hold each other back (docs/WINDOW.md
 * §3.10–3.13, §6 Step 10).
 *
 * The reel, One photo, the grid and the strips all write onto lanes anchored
 * at the music, and letting two run at once meant whichever finished second
 * was silently shoved past the other's output. So each build button is
 * disabled while the others that share its lane are running — a guard that
 * only ever lived in the panel's `disabled`. While they were sections of one
 * Automation panel the four guards sat side by side; step 10 put each tool in
 * a file of its own, and a guard dropped in one file is invisible from the
 * others. These are the guards exactly as they stood at 422801b
 * (Automation.tsx:280, 369, 525, 668), each on its own tool's build button.
 *
 * Read with the TypeScript parser, in the style of tests/shelf.test.ts: the
 * guard is the `disabled` attribute OF the button whose click runs the build,
 * not a string somewhere in the file; and every flag in it is the store's —
 * a local `const gridBuilding = false` would keep the text and lose the lock.
 *
 * Since fine-tuning Round 7 (item 2) every maker's button also waits while
 * ANOTHER maker builds (`otherBuild`, the store's `buildRunning` for this
 * tile), with the line `data-build-waits` naming it. So the guards are read
 * as MEMBERSHIP — each flag the guard stood on at 422801b, plus the new
 * operand — not as one snapshot a correct new operand would break.
 */

const root = resolve(__dirname, '..')
const TOOLS = 'src/renderer/src/components/tools'

type Tagged = ts.JsxElement | ts.JsxSelfClosingElement
const isTagged = (node: ts.Node): node is Tagged => ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)
const opening = (node: Tagged): ts.JsxOpeningLikeElement => (ts.isJsxElement(node) ? node.openingElement : node)

function read(name: string): { text: string; file: ts.SourceFile } {
  const path = `${TOOLS}/${name}`
  const text = readFileSync(resolve(root, path), 'utf8')
  return { text, file: ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) }
}

function buttons(file: ts.SourceFile): Tagged[] {
  const out: Tagged[] = []
  const visit = (node: ts.Node): void => {
    if (isTagged(node) && opening(node).tagName.getText(file) === 'button') out.push(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return out
}

/** A JSX attribute's expression, as written (the braces dropped), or undefined. */
function attr(node: Tagged, name: string, file: ts.SourceFile): ts.Expression | undefined {
  const found = opening(node).attributes.properties.find(
    (p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(file) === name
  )
  const init = found?.initializer
  return init && ts.isJsxExpression(init) ? init.expression : undefined
}

/** `a || b || c` as its operands, left to right. */
function operands(expr: ts.Expression, file: ts.SourceFile): string[] {
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    return [...operands(expr.left, file), ...operands(expr.right, file)]
  }
  return [expr.getText(file)]
}

/** `const name = <init>` anywhere in the file, as text. */
function declared(file: ts.SourceFile, name: string): string[] {
  const out: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      out.push(node.initializer?.getText(file) ?? '')
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return out
}

/** The operand every maker's button gained in Round 7 (item 2): another maker is building. */
const WAITS = 'otherBuild !== null'

const GUARDS: {
  tool: string
  /** The build button's click, as written. */
  click: string
  /** Every operand its `disabled` had at 422801b: membership, so Round 7's added operand does not break it. */
  guard: string[]
  /** The run flags in it: the tool's own, then the ones it waits on. */
  flags: string[]
  /** How many `disabled=` the file has in all — the anchor for the count below. */
  disables: number
  /** The tile's own id for `buildRunning` (Round 7, item 2); none: the tile is not one of the makers. */
  self?: string
}[] = [
  {
    tool: 'BeatSync.tsx',
    click: '() => void buildReel()',
    // Its photos and videos are one list since a reel takes videos: greyed while nothing of it is in.
    guard: ['reelBuilding', 'gridBuilding', 'files.on.length === 0', '!musicClip'],
    flags: ['reelBuilding', 'gridBuilding'],
    // and Add music's `disabled={adding}`, and the two groups of choices that a running build has taken with it
    disables: 4,
    self: 'beat-sync'
  },
  {
    tool: 'OnePhoto.tsx',
    // Step 12: the click passes the photo Choose from media set (tools/SourceLine.tsx;
    // tests/sourceLine.test.ts pins that). Only the anchor moved — the guard is 422801b's.
    click: '() => void buildOnePhotoReel(chosen)',
    guard: ['reelBuilding', 'gridBuilding', 'images === 0', '!musicClip'],
    flags: ['reelBuilding', 'gridBuilding'],
    disables: 1,
    self: 'one-photo'
  },
  {
    tool: 'GridSplit.tsx',
    // Step 12, as One photo's: the chosen photo is passed; the guard is unchanged.
    click: '() => void buildGrid(chosen)',
    guard: ['gridBuilding', 'reelBuilding', 'images === 0'],
    flags: ['gridBuilding', 'reelBuilding'],
    disables: 1,
    self: 'grid'
  },
  {
    tool: 'StripFlashes.tsx',
    click: '() => void buildStrips()',
    guard: ['stripsBuilding', 'reelBuilding', 'gridBuilding'],
    flags: ['stripsBuilding', 'reelBuilding', 'gridBuilding'],
    disables: 1,
    // Its tile is hidden for 0.1, and it waits all the same (Round 7 follow-up).
    self: 'strips'
  }
]

/** The build button's `disabled`, found by its click: exactly one such button, its operands left to right. */
function guardOf(tool: string, click: string): string[] {
  const { file } = read(tool)
  const builds = buttons(file).filter((b) => attr(b, 'onClick', file)?.getText(file) === click)
  expect(builds, `${tool}: <button onClick={${click}}>`).toHaveLength(1)
  const disabled = attr(builds[0], 'disabled', file)
  expect(disabled, `${tool}: the build button's disabled`).toBeDefined()
  return operands(disabled!, file).map((o) => o.replace(/\s+/g, ' '))
}

/** The other-build fact and its one line, as each maker's tile must have them (Round 7, item 2). */
function waitsOnOtherBuilds(tool: string, self: string): void {
  const { text, file } = read(tool)
  // The store's own fact for THIS tile: a local `const otherBuild = null`, or another tile's id, would keep the text and lose the wait.
  expect(declared(file, 'otherBuild'), `${tool}: const otherBuild`).toEqual([`useEditor((s) => buildRunning(s, ${self === null ? 'null' : `'${self}'`}))`])
  // The one line under the button, drawn only while another build runs, in the store's words.
  const line = [...text.matchAll(/\{otherBuild !== null && \(\s*<p data-build-waits="" [^>]*>\s*\{buildWaitsLine\(otherBuild\)\}\s*<\/p>\s*\)\}/g)]
  expect(line, `${tool}: the data-build-waits line`).toHaveLength(1)
  expect([...text.matchAll(/data-build-waits/g)], `${tool}: data-build-waits, once`).toHaveLength(1)
}

describe('each automation tool’s build button keeps its interlock', () => {
  for (const { tool, click, guard, flags, disables, self } of GUARDS) {
    describe(tool, () => {
      const { text, file } = read(tool)

      it('has its build button, once, and every operand of its guard on it', () => {
        // Anchors first: the file's `disabled=`s, counted — so the AST read below cannot be reading nothing.
        expect([...text.matchAll(/\bdisabled=\{/g)], `${tool}: disabled= expressions`).toHaveLength(disables)
        const held = guardOf(tool, click)
        for (const operand of guard) expect(held, `${tool} keeps ${operand}`).toContain(operand)
        // Round 7 (item 2): a maker also waits while another maker builds.
        if (self) expect(held, `${tool} waits on another build`).toContain(WAITS)
      })

      if (self) {
        it('waits while another maker builds, with its one line (Round 7, item 2)', () => waitsOnOtherBuilds(tool, self))
      }

      it('waits on every run that shares its lane, each flag by name', () => {
        // Membership, so a dropped flag is named in the failure.
        const [build] = buttons(file).filter((b) => attr(b, 'onClick', file)?.getText(file) === click)
        const held = operands(attr(build, 'disabled', file)!, file)
        for (const flag of flags) expect(held, `${tool} waits on ${flag}`).toContain(flag)
      })

      it('reads each flag from the store, not from something that only looks like it', () => {
        for (const flag of flags) {
          expect(declared(file, flag), `${tool}: const ${flag}`).toEqual([`useEditor((s) => s.${flag})`])
        }
      })
    })
  }

  it('keeps the grid’s reason for waiting on the reel, beside its guard', () => {
    // The comment that says why the guard exists, moved with it (Automation.tsx:522-524 at 422801b).
    const { text } = read('GridSplit.tsx')
    const why = [
      '// Also while the reel is analysing: both rules write onto a video',
      '// lane anchored at the music, and letting them race meant whichever',
      "// finished second was silently shoved past the other's output."
    ]
    const at = [...text.matchAll(/\/\/ Also while the reel is analysing/g)]
    expect(at).toHaveLength(1)
    const lines = text.slice(at[0].index).split('\n').slice(0, why.length + 1).map((line) => line.trim())
    expect(lines.slice(0, why.length)).toEqual(why)
    // Right above the guard it explains, which still holds the reel's flag.
    expect(lines[why.length]).toMatch(/^disabled=\{gridBuilding \|\| reelBuilding \|\| /)
  })
})

/*
 * The two build buttons that were NOT interlocks still have guards, and after
 * the split each sits alone in its file where nothing else reads it: the
 * filmstrip cannot build from no photos, and props cannot be placed until a
 * clip on the timeline is transcribed, while the asset library lists no prop
 * (Round 7, item 21) and while a run is on. Since Round 7 (item 2) both also
 * wait while a maker builds. Membership, as above.
 */
const SOLO_GUARDS: { tool: string; click: string; guard: string[]; self: string | null }[] = [
  { tool: 'FilmStrip.tsx', click: 'buildFilmstrip', guard: ['images === 0'], self: 'film-strip' },
  { tool: 'Props3d.tsx', click: '() => void run()', guard: ['running', '!transcribed', 'noProps'], self: null }
]

describe('the other build buttons keep their own guards', () => {
  for (const { tool, click, guard, self } of SOLO_GUARDS) {
    it(`${tool}: ${guard.join(', ')} and another build on its build button`, () => {
      const held = guardOf(tool, click)
      for (const operand of [...guard, WAITS]) expect(held, `${tool} keeps ${operand}`).toContain(operand)
    })
    it(`${tool}: waits while a maker builds, with its one line (Round 7, item 2)`, () => waitsOnOtherBuilds(tool, self as string))
  }
})

describe('the Director waits while a maker builds (Round 7, item 2)', () => {
  const text = readFileSync(resolve(root, 'src/renderer/src/components/Director.tsx'), 'utf8')
  const file = ts.createSourceFile('Director.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)

  it('greys Direct through canDirect, which holds the other-build fact', () => {
    const [direct] = buttons(file).filter((b) => attr(b, 'onClick', file)?.getText(file) === '() => void direct()')
    expect(attr(direct, 'disabled', file)?.getText(file)).toBe('!canDirect')
    const found = declared(file, 'canDirect')
    expect(found).toHaveLength(1)
    const decl = ts.createSourceFile('c.ts', `const c = ${found[0]}`, ts.ScriptTarget.Latest, true)
    const parts: string[] = []
    const and = (e: ts.Node): void => {
      if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        and(e.left)
        and(e.right)
      } else parts.push(e.getText(decl))
    }
    decl.forEachChild((n) => {
      if (ts.isVariableStatement(n)) and(n.declarationList.declarations[0].initializer!)
    })
    expect(parts).toContain('!directing')
    expect(parts).toContain('otherBuild === null')
  })

  it('reads the fact for its own id, and says it in the one line', () => {
    expect(declared(file, 'otherBuild')).toEqual(["useEditor((s) => buildRunning(s, 'director'))"])
    expect([...text.matchAll(/\{otherBuild !== null && \(\s*<p data-build-waits="" [^>]*>\s*\{buildWaitsLine\(otherBuild\)\}\s*<\/p>\s*\)\}/g)]).toHaveLength(1)
  })
})
