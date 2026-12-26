import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { SPELLCHECK, keepSpellCheckerHome } from '../src/main/spellChecker'

/*
 * The spell checker fetches nothing on Windows (src/main/spellChecker.ts). The
 * proof is scripts/spell-proof.cjs, against the built app on a Windows
 * machine: that Electron did what it was told cannot be seen from here. What
 * is held here is that it is told: both halves, before the first window, in
 * every window the app makes; and that the proof itself can fail.
 */

const root = resolve(__dirname, '..')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const mainFiles = (dir = 'src/main'): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? mainFiles(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []))
const nodes = (path: string): ts.Node[] => {
  const out: ts.Node[] = []
  const visit = (n: ts.Node): void => {
    out.push(n)
    ts.forEachChild(n, visit)
  }
  visit(ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true))
  return out
}

describe('on Windows', () => {
  const told = (platform: NodeJS.Platform): unknown[][] => {
    const calls: unknown[][] = []
    keepSpellCheckerHome({ setSpellCheckerDictionaryDownloadURL: (url) => calls.push(['from', url]), setSpellCheckerEnabled: (on) => calls.push(['on', on]) }, platform)
    return calls
  }

  it('its dictionaries are at this computer, where nothing answers, and then it is off; a Mac is left alone', () => {
    expect(told('win32')).toEqual([['from', 'http://127.0.0.1:9/'], ['on', false]])
    expect(told('darwin')).toEqual([])
    expect(SPELLCHECK).toBe(process.platform === 'darwin')
  })

  it('the session is told before the app makes anything that could be a window', () => {
    const index = nodes('src/main/index.ts')
    const calls = index.filter((n): n is ts.CallExpression => ts.isCallExpression(n) && n.expression.getText() === 'keepSpellCheckerHome')
    expect(calls.map((c) => c.getText())).toEqual(['keepSpellCheckerHome(session.defaultSession)'])
    const ready = index.find((n): n is ts.CallExpression => ts.isCallExpression(n) && n.expression.getText() === 'app.whenReady().then')!
    const [start] = ready.arguments
    const steps = [...((start as ts.ArrowFunction).body as ts.Block).statements].map((s) => s.getText())
    const at = steps.indexOf('keepSpellCheckerHome(session.defaultSession)')
    expect(at).toBeGreaterThan(-1)
    // registerIpc is what can start the second window (graphics/frameServer.ts); createWindow the first.
    for (const later of ['registerIpc(', 'createWindow()']) expect(steps.findIndex((s) => s.startsWith(later)), later).toBeGreaterThan(at)
  })

  it('every window says so too, and each is on the session that was told', () => {
    const windows = mainFiles().flatMap((path) => nodes(path).filter((n): n is ts.NewExpression => ts.isNewExpression(n) && /^(BrowserWindow|WebContentsView|BrowserView)$/.test(n.expression.getText())).map((n) => ({ path, text: n.getText() })))
    expect(windows.map((w) => w.path).sort()).toEqual(['src/main/graphics/frameServer.ts', 'src/main/index.ts'])
    for (const { path, text } of windows) {
      expect([...text.matchAll(/\bspellcheck: SPELLCHECK\b/g)], path).toHaveLength(1)
      expect(text, path).not.toMatch(/\b(session|partition):/)
    }
  })
})

/** What the script prints and exits with, and how it reads Chromium's log: the parts that need no Electron. */
interface Proof {
  hostsIn: (log: string) => string[]
  judge: (run: {
    platform: string
    control: { hosts: string[]; dictionaries: string[] }
    app: { hosts: string[]; dictionaries: string[]; far: string[]; typed: boolean }
    trouble: string[]
  }) => { code: number; lines: string[] }
  CONTROL_HOST: string
}

describe('the proof (scripts/spell-proof.cjs)', () => {
  const { hostsIn, judge, CONTROL_HOST } = createRequire(__filename)('../scripts/spell-proof.cjs') as Proof
  const good = {
    platform: 'win32',
    control: { hosts: ['redirector.gvt1.com', CONTROL_HOST], dictionaries: ['cy'] },
    app: { hosts: ['downloads.3dit.meme', CONTROL_HOST], dictionaries: [] as string[], far: [] as string[], typed: true },
    trouble: [] as string[]
  }

  it('passes a run that could see a download and saw none, the update check allowed', () => {
    expect(judge(good).code).toBe(0)
    expect(judge({ ...good, app: { ...good.app, hosts: [CONTROL_HOST] } }).code).toBe(0)
    // One that starts for a language this computer has no checker for goes to this computer's own address: it asks no other.
    expect(judge({ ...good, app: { ...good.app, far: ['cy'] } }).code).toBe(0)
  })

  it.each([
    ['a dictionary starts in the app', { app: { ...good.app, dictionaries: ['en-US'] } }],
    ['the app asks another host at any moment of its run, whatever the control asked', { app: { ...good.app, hosts: ['redirector.gvt1.com', ...good.app.hosts] } }],
    ['the app\'s network log does not show the request made last', { app: { ...good.app, hosts: ['downloads.3dit.meme'] } }],
    ['the network log did not show where the control\'s dictionary came from', { control: { ...good.control, hosts: [CONTROL_HOST] } }],
    ['the words were not typed', { app: { ...good.app, typed: false } }],
    ['the control started no dictionary, on Windows', { control: { ...good.control, dictionaries: [] } }],
    ['the network log shows nothing of the control', { control: { ...good.control, hosts: [] } }],
    ['something went wrong on the way', { trouble: ['the app made no window'] }]
  ])('fails when %s', (_what, over) => {
    expect(judge({ ...good, ...over }).code).toBe(1)
  })

  it('on a Mac says what it saw, and does not ask for a dictionary there', () => {
    const run = judge({ ...good, platform: 'darwin', control: { hosts: [CONTROL_HOST], dictionaries: [] } })
    expect(run.code).toBe(0)
    expect(run.lines.join('\n')).toContain('no dictionary download was expected of the control here')
  })

  /*
   * With the two in one program, what the app's own session asked before it was
   * first looked at was read as the control's, and helped it pass. So each is a
   * program of its own whose log begins on its command line, and the only
   * session the script takes is the program's own.
   */
  it('watches the app from its first moment: two programs, each with a whole log of its own', () => {
    const script = read('scripts/spell-proof.cjs')
    const count = (needle: string): number => script.split(needle).length - 1
    expect([...script.matchAll(/spawn\((.*)\)$/gm)].map((m) => m[1])).toEqual(['process.execPath, [`--log-net-log=${log}`, ...NOTHING_OUT, __filename], { env, stdio: \'ignore\' }'])
    expect(script).toContain("control: await run('control'), app: await run('app')")
    expect([count('fromPartition'), count('netLog'), count('session: ')]).toEqual([0, 0, 0])
    // Told of every session before any can be made, and before the app's own code.
    expect(count("app.on('session-created', listen)")).toBe(1)
    expect(script.indexOf("app.on('session-created', listen)")).toBeLessThan(script.indexOf("require(path.join(repo, 'out/main/index.js'))"))
  })

  const events = [{ params: { url: 'https://redirector.gvt1.com/edgedl/chrome/dict/en-us-10-1.bdic' } }, { params: { host: 'https://a.example' } }, { params: { host: 'b.example:443' } }, { params: { headers: ['x'], source_dependency: { id: 4 } } }, { params: { url: 'http://127.0.0.1:9/en-us.bdic' } }, { params: { url: 'http://localhost:5173/' } }, {}]

  it('reads every host out of a network log, asked or only looked up, and none of this computer\'s', () => {
    expect(hostsIn(JSON.stringify({ constants: { address: 'https://constant.example' }, events }))).toEqual(['a.example', 'b.example', 'redirector.gvt1.com'])
  })

  it('reads the address asked for, and not the name Chromium looks up in its place', () => {
    // As real Electron wrote it on 2026-12-26: with every name kept from resolving, the look-up says ~notfound for each.
    const asked = [{ params: { url: 'https://redirector.gvt1.com/en-us.bdic' } }, { params: { host: 'https://~notfound', dns_query_type: 0 } }, { params: { host: '~NOTFOUND:443' } }]
    expect(hostsIn(JSON.stringify({ events: asked }))).toEqual(['redirector.gvt1.com'])
    expect(read('scripts/spell-proof.cjs')).toContain('`--host-resolver-rules=MAP * ${STAND_IN.toUpperCase()}`')
  })

  it.each(['\n', '\r\n'])('and out of one cut off in the middle, as a program that is ended leaves it', (line) => {
    const cut = `{"constants":{"address":"https://constant.example"},${line}"events": [${line}${events.map((e) => `${JSON.stringify(e)},`).join(line)}${line}{"params":{"url":"https://half.example/a`
    expect(hostsIn(cut)).toEqual(['a.example', 'b.example', 'half.example', 'redirector.gvt1.com'])
    expect(hostsIn(cut.slice(0, cut.indexOf('"events"')))).toEqual([])
  })
})
