import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { BUILT_IN_MANIFEST, PACK_RELEASE_ADDRESS } from '@shared/assets/pack'
import type { LlmStatus, PublicDirectorConfig } from '@shared/director/provider'
import { releaseUrl } from '@shared/ingest/release'
import { REPORT_ADDRESS } from '@shared/report'
import { helperLaunch } from '@shared/sidecar/helperPython'
import { HELPER_PACK } from '@shared/sidecar/packManifest'
import { DOWNLOAD_PAGE, UPDATE_FILE_ADDRESS, UPDATE_LAUNCH_DELAY_MS } from '@shared/update'
import { LEAVES_TOP, whatLeaves, type LeavesRow } from '@shared/whatLeaves'

/*
 * Settings > Security, updates, logs: the list behind Privacy is whole.
 *
 * The list promises that nothing else goes out, so it is held to the source:
 * every place that can reach the network (main, the page, the AI helper), every
 * program main starts and every address written anywhere belongs to a row of
 * the list, or stands here with why nothing leaves through it. A NEW ONE FAILS
 * THIS FILE. The answer is a true sentence in src/shared/whatLeaves.ts first,
 * and then its line here; never the line alone.
 *
 * What it cannot see is what a library does by itself. Those that reported on
 * their own have been found by running them, and have their switch below; the
 * spell checker's is tests/spellChecker.test.ts and scripts/spell-proof.cjs.
 */

const root = resolve(__dirname, '..')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const files = (dir: string, kind: RegExp): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`
    return entry.isDirectory() ? files(path, kind) : kind.test(entry.name) ? [path] : []
  })
/** The app's code. The harness is a page of the tests' own, in no build (electron.vite.config.ts names the two that are). */
const SOURCE = files('src', /\.tsx?$/).filter((path) => !path.startsWith('src/renderer/src/harness/')).sort()
const parsed = new Map(SOURCE.map((path) => [path, ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)]))

function each(path: string, look: (node: ts.Node) => void): void {
  const visit = (node: ts.Node): void => {
    look(node)
    ts.forEachChild(node, visit)
  }
  visit(parsed.get(path)!)
}

const base = (over: Partial<PublicDirectorConfig> = {}): PublicDirectorConfig => ({
  provider: 'auto',
  ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'gemma4:e2b' },
  openai: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'g', hasKey: false, keyGoes: false },
  ...over
})
/** As the app is where a phone can be connected, which has every row. */
const row = (id: LeavesRow['id'], config = base()): string => {
  const rows = whatLeaves(config, null, true).filter((r) => r.id === id)
  expect(rows, id).toHaveLength(1)
  return `${rows[0].lead}. ${rows[0].words}`
}
const hostOf = (address: string): string => new URL(address).host
const hostsNamed = (words: string): string[] => [...new Set(words.match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\b/gi) ?? [])].sort()

/** The rows an entry below may name. */
type Row = LeavesRow['id']
const ROWS: Row[] = ['updates', 'downloads', 'links', 'phone', 'ai', 'report']
/** Where a thing belongs: the rows that say it, or in words why nothing of the person's leaves through it. */
type Belongs = Row[] | string

describe('every request main can make belongs to a row', () => {
  /** What asks the network when it is called; `fetch` counts wherever it is used, since it is also handed on. */
  const ASKS = new Set(['openExternal', 'loadURL', 'downloadURL', 'sendBeacon', 'setFeedURL', 'createConnection'])
  const BUILDS = new Set(['WebSocket', 'EventSource', 'XMLHttpRequest', 'WebTransport', 'RTCPeerConnection'])

  /** Each file with one of those, how many, and where it belongs. */
  const REQUESTS: Record<string, [count: number, Belongs]> = {
    'src/main/assets/packs.ts': [2, ['downloads']],
    'src/main/director.ts': [1, ['ai']],
    'src/main/ingest/binary.ts': [1, ['links']],
    'src/main/ipc.ts': [2, ['updates', 'report']],
    'src/main/net/fetchFile.ts': [2, ['downloads', 'links']],
    'src/main/phone/telegram.ts': [1, ['phone']],
    'src/main/report.ts': [1, ['report']],
    'src/main/sidecar/install.ts': [1, ['downloads']],
    'src/main/sidecar/installDeps.ts': [4, ['downloads']],
    'src/main/sidecar/service.ts': [1, ['downloads']],
    'src/main/update.ts': [1, ['updates']],
    'src/main/voice.ts': [1, 'the hosted voice, which no screen can ask for yet: see its own test below'],
    'src/main/index.ts': [2, 'a link the person pressed, opened in their browser, and the app\'s own page while it is developed'],
    'src/main/windowGuard.ts': [1, 'a link the person pressed, opened in their browser'],
    'src/main/graphics/frameServer.ts': [1, 'the app\'s own page while it is developed'],
    'src/renderer/src/grade.ts': [1, 'a file on this computer, through forge-media:'],
    'src/renderer/src/graphicCanvas.ts': [2, 'a file on this computer, through forge-media:'],
    'src/renderer/src/momentCanvas.ts': [1, 'a file on this computer, through forge-media:']
  }

  /** A `fetch` that is a name of the file's own (shared/sidecar/row.ts calls a download's size that). */
  const itsOwn = (node: ts.Node): boolean => {
    const named = (d: ts.ParameterDeclaration | ts.VariableDeclaration): boolean => d.name.getText() === 'fetch'
    for (let at = node.parent; at; at = at.parent) {
      if (ts.isFunctionLike(at) && at.parameters.some(named)) return true
      if (ts.isBlock(at) && at.statements.some((s) => ts.isVariableStatement(s) && s.declarationList.declarations.some(named))) return true
    }
    return false
  }
  const asks = (node: ts.Node): boolean => {
    if (ts.isIdentifier(node) && node.text === 'fetch') {
      const { parent } = node
      if (ts.isPropertyAccessExpression(parent)) return parent.name === node
      return ts.isExpression(parent) || (ts.isPropertyAssignment(parent) && parent.initializer === node) || ts.isShorthandPropertyAssignment(parent) || ts.isVariableDeclaration(parent) ? !itsOwn(node) : false
    }
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return false
    const callee = node.expression
    const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : ''
    return ts.isNewExpression(node) ? BUILDS.has(name) : ASKS.has(name) || /^(net|https?|http2)\.request$/.test(callee.getText())
  }
  const found = (): Record<string, number> => {
    const out: Record<string, number> = {}
    for (const path of SOURCE) each(path, (node) => { if (asks(node)) out[path] = (out[path] ?? 0) + 1 })
    return out
  }

  it('no file asks anything that is not here, and none here has stopped asking', () => {
    expect(found()).toEqual(Object.fromEntries(Object.entries(REQUESTS).map(([path, [count]]) => [path, count])))
    for (const [path, [, belongs]] of Object.entries(REQUESTS)) if (Array.isArray(belongs)) for (const id of belongs) expect(ROWS, path).toContain(id)
  })

  it('no file has a second way out: Node\'s own network modules, or a package that is one', () => {
    const doors: string[] = []
    for (const path of SOURCE) {
      each(path, (node) => {
        if (!ts.isStringLiteral(node)) return
        const from = ts.isImportDeclaration(node.parent) || ts.isExternalModuleReference(node.parent) || (ts.isCallExpression(node.parent) && /^(import|require)$/.test(node.parent.expression.getText()))
        if (from && /^(node:)?(https?|http2|net|tls|dgram|dns)(\/promises)?$|^(undici|ws|axios|got|electron-updater)$/.test(node.text)) doors.push(`${path}: ${node.parent.getText()}`)
      })
    }
    // It reads whether a host is a number, and connects to nothing.
    expect(doors).toEqual(["src/main/net/fetchFile.ts: import { isIP } from 'node:net'"])
  })

  it('the page reads files through forge-media alone, and its own policy refuses it any other address', () => {
    for (const path of ['src/renderer/src/grade.ts', 'src/renderer/src/graphicCanvas.ts', 'src/renderer/src/momentCanvas.ts']) {
      each(path, (node) => {
        if (ts.isCallExpression(node) && node.expression.getText() === 'fetch') expect(node.arguments[0].getText(), path).toMatch(/^mediaUrl\(/)
      })
    }
    expect(read('src/renderer/index.html')).toMatch(/default-src 'self';.*connect-src 'self' forge-media:"/)
  })

  it('the hosted voice is asked by no screen: with the first one, it needs a row of its own', () => {
    for (const path of SOURCE.filter((p) => p.startsWith('src/renderer/'))) expect(read(path), path).not.toMatch(/\bforge\.(speak|voices)\b/)
  })
})

describe('every program main starts belongs to a row, or is given files of this computer', () => {
  const PROGRAMS: Record<string, Belongs> = {
    'src/main/ingest/binary.ts': ['links'],
    'src/main/ingest/download.ts': ['links'],
    'src/main/ingest/meta.ts': ['links'],
    'src/main/sidecar/client.ts': ['downloads'],
    'src/main/sidecar/service.ts': ['downloads'],
    'src/main/ffmpeg/probe.ts': 'ffprobe, on a file',
    'src/main/ffmpeg/run.ts': 'ffmpeg, on files',
    'src/main/graphics/compositor.ts': 'ffmpeg, on files',
    'src/main/imports.ts': 'sips, on a photo',
    'src/main/ipc.ts': 'ffmpeg, on a file',
    'src/main/levels.ts': 'ffmpeg, on a file',
    'src/main/render/encoders.ts': 'ffmpeg, on nothing',
    'src/main/render/keyScale.ts': 'ffmpeg, on a file',
    'src/main/render/momentFrames.ts': 'ffmpeg, on a file',
    'src/main/render/shortPath.ts': 'cmd, on a folder',
    'src/main/render/steady.ts': 'ffmpeg, on a file',
    'src/main/stems.ts': 'ffmpeg, on a file',
    'src/main/transitions/maskTags.ts': 'ffprobe, on a file',
    'src/main/waveform.ts': 'ffmpeg, on a file'
  }

  it('no file starts one that is not here', () => {
    const starts = SOURCE.filter((path) => parsed.get(path)!.statements.some((s) => ts.isImportDeclaration(s) && (s.moduleSpecifier as ts.StringLiteral).text === 'node:child_process' && /\{[^}]*(?<!type )\b(spawn|execFile|exec|fork)\b(?! as)/.test(s.getText()) && !s.importClause?.isTypeOnly))
    expect(starts.sort()).toEqual(Object.keys(PROGRAMS).sort())
  })
})

describe('every address in the app belongs to a row', () => {
  const HOSTS: Record<string, Belongs> = {
    'downloads.3dit.meme': ['updates', 'downloads'],
    'github.com': ['downloads', 'links'],
    'files.pythonhosted.org': ['downloads'],
    'api.telegram.org': ['phone'],
    'youtu.be': 'a time in a message on the phone, opened there when it is tapped',
    '3dit.meme': ['report'],
    'aka.ms': 'a link in a sentence, opened in the browser when it is pressed',
    'web.telegram.org': 'a link in a sentence, opened in the browser when it is pressed',
    'www.youtube.com': 'the start of a link the person pasted, put right',
    'www.w3.org': 'the name of a picture format, never asked for',
    'api.example.com': 'what an empty box shows as an example',
    '127.0.0.1:1234': 'this computer',
    '127.0.0.1:11434': 'this computer',
    '127.0.0.1:9': 'this computer'
  }

  it('none is written that is not here, and each row named says it', () => {
    const written = new Map<string, string>()
    for (const path of SOURCE) {
      each(path, (node) => {
        if (!ts.isStringLiteralLike(node) && !ts.isTemplateHead(node) && !ts.isTemplateMiddle(node) && !ts.isTemplateTail(node) && !ts.isJsxText(node)) return
        for (const [, host] of node.text.matchAll(/\b(?:https?|wss?):\/\/([a-z0-9.:-]*[a-z0-9])/gi)) written.set(host, path)
      })
    }
    expect([...written].filter(([host]) => !(host in HOSTS))).toEqual([])
    for (const [host, belongs] of Object.entries(HOSTS)) {
      expect(written.has(host), host).toBe(true)
      if (Array.isArray(belongs)) for (const id of belongs) expect(row(id), `${id} says ${host}`).toContain(host)
    }
  })
})

describe('the AI helper', () => {
  /** Its code with the comments and the texts between triple quotes taken out. */
  const python = new Map(files('sidecar/forge_sidecar', /\.py$/).map((path) => [path, read(path).replace(/("""|''')[\s\S]*?\1/g, '').replace(/(^|\s)#.*$/gm, '')]))

  it('asks the network in two places, both its model downloads', () => {
    const asks: Record<string, string[]> = {}
    for (const [path, code] of python) {
      const calls = [...code.matchAll(/(?<!def )\b(urlopen|urlretrieve|hf_hub_download|snapshot_download|from_pretrained|HTTPS?Connection|create_connection|socket|download_model|requests\.\w+|httpx\.\w+)\(/g)].map((m) => m[1])
      if (calls.length > 0) asks[path] = calls
    }
    expect(asks).toEqual({ 'sidecar/forge_sidecar/media.py': ['hf_hub_download', 'urlopen'] })
    // The transcriber's own library downloads by itself unless told not to.
    expect([...python.get('sidecar/forge_sidecar/capabilities/asr.py')!.matchAll(/WhisperModel\([\s\S]*?\n {12}\)/g)].map((m) => m[0].includes('local_files_only=True'))).toEqual([true])
  })

  /** Where each model comes from, as the helper's code names it. */
  const modelHosts = (): string[] => {
    const hosts = new Set<string>()
    for (const [, code] of python) {
      for (const [, host] of code.matchAll(/\bhttps?:\/\/([a-z0-9.-]+)/gi)) hosts.add(host)
      for (const [, host] of code.matchAll(/^\s*(?:\w+_)?HOST = "([^"]+)"/gm)) hosts.add(host)
      if (/^(?:\w+_)?REPO = "/m.test(code)) hosts.add('huggingface.co')
    }
    return [...hosts].sort()
  }

  it('"Downloads you press" names every host the helper, its models and the Library come from, and no other', () => {
    const pack = Object.values(HELPER_PACK.platforms).flatMap((p) => [p.interpreter.url, ...p.wheels.map((w) => w.url)]).map(hostOf)
    const library = [...BUILT_IN_MANIFEST.packs.map((p) => p.url), PACK_RELEASE_ADDRESS].map(hostOf)
    expect(modelHosts()).toEqual(['downloads.3dit.meme', 'huggingface.co', 'storage.googleapis.com'])
    expect(hostsNamed(row('downloads'))).toEqual([...new Set([...pack, ...modelHosts(), ...library])].sort())
  })

  it('and says of the two that come without a press of their own that they do, and how large the one nobody was told about is', () => {
    expect(read('src/renderer/src/posters.ts')).toMatch(/async function finderFor\([\s\S]{0,600}?void get\(\)\.getPersonFinder\(\)/)
    const bytes = Number(/^MODEL_BYTES = ([\d_]+)$/m.exec(read('sidecar/forge_sidecar/capabilities/people.py'))![1].replace(/_/g, ''))
    expect(row('downloads')).toContain(`Two things come by themselves: what the first depth move on a photo needs, and the person finder (${Math.round(bytes / 1e4) * 10} KB) with the first video in a poster.`)
  })

  it('has its libraries\' own reports switched off, and no library that downloads by itself', () => {
    const started = helperLaunch({ kind: 'pack', python: 'python3', pack: 2, root: 'pack' } as never, { packaged: true, platform: 'darwin', base: {}, modelsDir: 'm', cacheDir: 'c' })
    expect(started?.env).toMatchObject({ HF_HUB_DISABLE_TELEMETRY: '1', HF_HUB_DISABLE_XET: '1', ORT_DISABLE_TELEMETRY: '1' })
    for (const lock of ['darwin-arm64', 'win32-x64']) expect(read(`sidecar/pack/lock-${lock}.txt`)).not.toMatch(/^(demucs|kokoro|torch|transformers)\b/m)
    // MediaPipe's own library reports with no switch: the face finder runs without it.
    for (const [path, code] of python) expect(code, path).not.toMatch(/^\s*(import|from) mediapipe\b/m)
  })
})

describe('the rows, as the app is', () => {
  it('Updates: the file, the host, the wait, and the switch that is above it on the page', () => {
    expect(row('updates')).toContain(hostOf(UPDATE_FILE_ADDRESS))
    expect(row('updates')).toContain(`About ${UPDATE_LAUNCH_DELAY_MS / 1000} seconds after it starts`)
    // Nobody presses for it.
    expect(row('updates')).toContain('without a press. You can turn this off above.')
    const page = read('src/renderer/src/components/SettingsWindow.tsx')
    expect([page.split('<UpdatesSection />').length, page.split('<WhatLeaves />').length]).toEqual([2, 2])
    expect(page.indexOf('<UpdatesSection />')).toBeLessThan(page.indexOf('<WhatLeaves />'))
  })

  it('Links and Report name where they go', () => {
    expect(hostsNamed(row('links'))).toEqual([hostOf(releaseUrl('yt-dlp'))])
    expect(row('links')).toContain('its own site')
    expect(hostsNamed(row('report'))).toEqual([hostOf(REPORT_ADDRESS)])
    for (const part of ['what you wrote', 'your email if you give it', 'the version', 'your system', 'the last lines of the log']) expect(row('report')).toContain(part)
    expect(hostOf(DOWNLOAD_PAGE)).toBe('3dit.meme')
  })

  it('the phone: its host, from which press to which, what goes there, and who can read it', () => {
    expect(hostsNamed(row('phone'))).toEqual(['api.telegram.org'])
    for (const part of ['From Connect until Disconnect', 'for your messages with the key you gave it', "the answers there: the video's title, key points, times and words", 'Telegram keeps both and can read them']) expect(row('phone')).toContain(part)
    expect(row('links')).toMatch(/^Links you paste or send from your phone\./)
    // A download with nobody at the computer: the one this app makes without a press, and only when a link has come.
    expect(row('links')).toMatch(/yt-dlp, comes from github\.com, and a newer one when a link needs it\. With a link from your phone, all of it happens without a press here\.$/)
  })

  it('an app that can connect no phone names none, and is otherwise the same list', () => {
    for (const config of [null, base(), base({ openai: { baseUrl: 'https://api.example.com/v1', model: 'm', hasKey: true, keyGoes: true } })]) {
      const [without, withOne] = [whatLeaves(config, null, false), whatLeaves(config, null, true)]
      expect(JSON.stringify(without)).not.toMatch(/phone|telegram/i)
      expect(without.map((r) => r.id)).toEqual(withOne.map((r) => r.id).filter((id) => id !== 'phone'))
      expect(withOne.map((r) => r.id).slice(0, 4)).toEqual(['updates', 'downloads', 'links', 'phone'])
      // What was there is still said, word for word: the phone only adds.
      for (const [i, r] of without.filter((r) => r.id !== 'links').entries()) {
        const other = withOne.filter((r) => r.id !== 'links' && r.id !== 'phone')[i]
        expect(other.words.replace(/ (?:For your phone|On Auto it gets nothing)[^.]*\./, '')).toBe(r.words)
      }
    }
  })

  it('the top line keeps nothing back that a row under it sends: a hosted AI is sent copies of photos', () => {
    const [stays] = LEAVES_TOP.split(' stay on this computer.')
    expect(stays).toBe('No account, no tracking. Your projects and videos')
    // Nor "notes": the AI is sent "your notes on them", a file's.
    expect(stays).not.toMatch(/photo|picture|file|\bnotes?\b/i)
    expect(LEAVES_TOP).toMatch(/Only these go out, and each place sees your internet address:$/)
  })
})

describe('the AI\'s lines', () => {
  const HERE = '3dit sends this only to the AI program on this computer'
  const NOT_ASKED = "Some Ollama models run on Ollama's own servers. AI models says so when yours does."
  const answered = (over: Partial<LlmStatus> = {}): LlmStatus[] => [{ id: 'ollama', label: 'x', kind: 'local', ready: true, reason: null, models: ['gemma4:e2b'], ...over }]
  const GETS = ['your brief', 'your lines in Narration', 'the words spoken in your clips', 'the names of your files', 'your notes on them', 'small copies of your photos']
  const hosted = { baseUrl: 'https://api.example.com/v1/some-path', model: 'm', hasKey: true, keyGoes: true }
  const ai = (config: PublicDirectorConfig | null, status: LlmStatus[] | null = answered(), phone = false): LeavesRow[] => whatLeaves(config, status, phone).filter((r) => r.id === 'ai')

  it('photos are among what it gets for as long as any ask carries one', () => {
    // The Director's looks at the photos (director/eyes.ts) send them; if none ever does again, the words may go.
    const sends = SOURCE.filter((path) => /\bimages: \[/.test(read(path)))
    expect(sends.length).toBeGreaterThan(0)
    for (const config of [null, base(), base({ openai: hosted }), base({ ollama: { baseUrl: 'http://192.168.1.50:11434', model: 'x' } })]) {
      for (const r of ai(config)) for (const part of GETS) expect(r.words, part).toContain(part)
    }
  })

  it('and it names every press that asks an AI: nobody thinks of their photos beside Match photos when only Direct is said', () => {
    for (const config of [null, base(), base({ openai: hosted })]) {
      for (const r of ai(config)) for (const press of ['Direct', 'Best clips', 'Find graphics', 'Divide it', 'Match photos']) expect(r.words, press).toContain(press)
    }
  })

  /** Under "Only these things go out", a line that began with the person's photos read as if they did. */
  it('both on this computer: one line, which says so before it says what, and only what 3dit itself knows', () => {
    const [only, ...more] = ai(base())
    expect(more).toEqual([])
    expect(only.words.startsWith(HERE)).toBe(true)
    expect(only.words.endsWith('small copies of your photos.')).toBe(true)
    expect(only.words).not.toMatch(/\bit gets\b/)
    // Either name of this computer; and an empty Ollama box is Ollama's own address, which is here.
    for (const at of ['http://localhost:11434', '', '127.0.0.1']) expect(ai(base({ ollama: { baseUrl: at, model: 'x' } }))).toHaveLength(1)
  })

  it('a hosted server: its host and never its path, and "with your key" only where the key goes', () => {
    const [only, ...more] = ai(base({ openai: hosted }))
    expect(more).toEqual([])
    expect(only.lead).toBe('Your AI at api.example.com')
    expect(only.words).toContain('3dit asks it which models it has, with your key.')
    expect(JSON.stringify(only)).not.toContain('some-path')
    // The key does not go there, so nothing does (main asks it nothing at all): no line for it.
    expect(ai(base({ openai: { ...hosted, keyGoes: false } })).map((r) => r.lead)).toEqual(['Your AI'])
    // Kept beside the one in use: not asked, so not said.
    expect(ai(base({ other: { side: 'hosted', baseUrl: 'https://api.example.com/v1', model: 'm' } })).map((r) => r.lead)).toEqual(['Your AI'])
  })

  it('an Ollama at another address has its own line, with no word of a key', () => {
    const rows = ai(base({ ollama: { baseUrl: 'http://192.168.1.50:11434', model: 'x' }, openai: hosted }))
    expect(rows.map((r) => r.lead)).toEqual(['Your AI at 192.168.1.50', 'Your AI at api.example.com'])
    expect(rows[0].words).not.toContain('key')
    expect(JSON.stringify(rows)).not.toContain(HERE)
  })

  it('a cloud model is not called local, by its name or by what Ollama says of it (N23)', () => {
    const elsewhere: LlmStatus = { id: 'ollama', label: 'x', kind: 'hosted', ready: true, reason: null, elsewhere: [{ model: 'big', host: 'ollama.com' }] }
    for (const [model, status] of [['gpt-oss:120b-cloud', null], ['glm-4.6:cloud', null], ['big', [elsewhere]]] as const) {
      const [only, ...more] = ai(base({ ollama: { baseUrl: 'http://127.0.0.1:11434', model } }), status ? [...status] : null)
      expect(more).toEqual([])
      expect(only.lead).toBe(`Your AI, ${model}`)
      expect(only.words).toContain("This model runs on Ollama's own servers, so what it is asked goes there.")
      expect(only.words).not.toContain(HERE)
    }
  })

  /** A copy of a cloud model under a name of the person's own is known by Ollama's list alone, and this page asks no AI. */
  it('an Ollama that has not answered: a model with a plain name may still be one that runs elsewhere, and it says where to see', () => {
    const own = base({ ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'my-editor' } })
    const off = answered({ ready: false, models: undefined })
    for (const status of [null, [], off]) {
      const [only, ...more] = ai(own, status)
      expect(more).toEqual([])
      expect([only.words.startsWith(HERE), only.words.endsWith(NOT_ASKED)]).toEqual([true, true])
    }
    // Beside a server elsewhere, in a line of its own.
    expect(ai({ ...own, openai: hosted }, null).map((r) => [r.lead, r.words.includes(NOT_ASKED)])).toEqual([['Your AI at api.example.com', false], ['Your AI, my-editor', true]])
    // It has answered, no model is chosen, or it is never asked for work: nothing to add.
    for (const [config, status] of [[own, answered()], [base({ ollama: { baseUrl: '', model: ' ' } }), null], [{ ...own, provider: 'openai' as const }, null]] as const) {
      expect(JSON.stringify(ai(config, status)), JSON.stringify(config)).not.toContain('Some Ollama models')
    }
  })

  /*
   * A phone's ask goes where the saved choice says, and nobody is at the
   * computer to see it: a server elsewhere is asked only when it was chosen by
   * its name, and on Auto the ask goes to this computer or to no AI at all.
   */
  it('the words of a phone\'s video: said wherever they may go, and that they do not on Auto', () => {
    // The video's words go for its key points, before anybody has asked anything (main/phone/reader.ts `points`).
    const PHONE = 'For your phone: the title and words of each video you send, again with each question, and what you ask.'
    const NOT = 'On Auto it gets nothing from your phone.'
    const said = (config: PublicDirectorConfig | null, status: LlmStatus[] | null = answered()): [string, boolean, boolean][] => ai(config, status, true).map((r) => [r.lead, r.words.includes(PHONE), r.words.includes(NOT)])
    const far = { baseUrl: 'http://192.168.1.50:11434', model: 'x' }
    const cloud = { baseUrl: 'http://127.0.0.1:11434', model: 'gpt-oss:120b-cloud' }
    expect(said(null)).toEqual([['Your AI', true, false]])
    expect(said(base())).toEqual([['Your AI', true, false]])
    expect(said(base({ openai: hosted }))).toEqual([['Your AI at api.example.com', false, true]])
    expect(said(base({ provider: 'openai', openai: hosted }))).toEqual([['Your AI at api.example.com', true, false]])
    expect(said(base({ provider: 'ollama', ollama: far, openai: hosted }))).toEqual([['Your AI at 192.168.1.50', true, false], ['Your AI at api.example.com', false, false]])
    expect(said(base({ ollama: far }))).toEqual([['Your AI at 192.168.1.50', false, true]])
    expect(said(base({ provider: 'ollama', ollama: cloud }))).toEqual([['Your AI, gpt-oss:120b-cloud', true, false]])
    expect(said(base({ ollama: cloud }))).toEqual([['Your AI, gpt-oss:120b-cloud', false, true]])
  })

  /** The owner's rule of 2027-01-01 for every page; here it must not cost a row what it has to say. */
  it('every row is short: four sentences at the most, and none about how a thing works', () => {
    for (const config of [null, base(), base({ openai: hosted })]) {
      for (const r of whatLeaves(config, answered(), false)) {
        expect(r.words.split(/(?<=[.:]) /).length, r.words).toBeLessThanOrEqual(4)
        expect(r.words.length, r.words).toBeLessThanOrEqual(330)
      }
    }
  })

  it('no sentence anywhere says that nothing goes out for an AI', () => {
    const claims: string[] = []
    for (const path of SOURCE) {
      each(path, (node) => {
        if ((ts.isStringLiteralLike(node) || ts.isJsxText(node)) && /\bnothing (goes|is sent|leaves|is uploaded)\b|\bnever leaves\b/i.test(node.text)) claims.push(`${path}: ${node.text.trim().replace(/\s+/g, ' ')}`)
      })
    }
    // The Report card, before its Send, and My video, under the press for the speech model: a talk is heard and looked at by two models on this computer, and which of its lines get
    // something is a rule in the code. Asking an AI model about it, one day, takes that sentence away.
    expect(claims).toEqual([
      'src/renderer/src/components/tools/MyVideo.tsx: Your video never leaves this computer.',
      'src/shared/report.ts: This is what will be sent. Nothing is sent until you press Send.'
    ])
  })
})
