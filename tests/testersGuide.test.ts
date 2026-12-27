import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error -- js-yaml ships no types; packaging.test.ts reads the config the same way
import { load } from 'js-yaml'
import { APP_NAME } from '@shared/appName'
import { BUILT_IN_MANIFEST, formatBytes, HELD_PACK_IDS, PACK_COMING_SOON_LABEL } from '@shared/assets/pack'
import { SPEECH_MODELS, speechModelLabel } from '@shared/asr/speechModel'
import { HELPER_PACK } from '@shared/sidecar/packManifest'
import { SETTINGS_PAGES } from '@shared/settingsPages'
import { SETUP_TITLE } from '@shared/setup'
import { subjectModelLabel } from '@shared/subjectModel'
import { DOWNLOAD_PAGE, UPDATE_FILE_ADDRESS, UPDATE_IS_OUT } from '@shared/update'
import { REPORT_LOG_LINES } from '@shared/report'

/*
 * docs/TESTERS.md, the tester guide and the GitHub release's text (the
 * release job's --notes-file, .github/workflows/ci.yml): docs/BETA.md R10.
 *
 * It must say what the app says. So every **bold** span is either a size
 * press worked out here from the same constants the app formats, or text
 * found as written in src/ (whitespace folded, JSX's &apos; read), or one of
 * the few words of macOS, Windows or LM Studio listed below. A reworded
 * on-screen sentence, a changed size (the library's when BUILT_IN_MANIFEST
 * moves to pack v2) or a renamed menu item fails here until the guide
 * follows. And it is pasted on GitHub: every link absolute https, no
 * placeholder, never "sidecar".
 */

const ROOT = join(__dirname, '..')
const GUIDE = readFileSync(join(ROOT, 'docs', 'TESTERS.md'), 'utf8')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }
const BUILDER = load(readFileSync(join(ROOT, 'electron-builder.yml'), 'utf8')) as {
  productName: string
  extraMetadata: { productName: string }
  win: { artifactName: string }
  mac: { artifactName: string; extendInfo: { NSMicrophoneUsageDescription: string } }
}

/** Whitespace folded, JSX's &apos; read, and markdown's escaped star (\\*) read as the star it shows. */
const fold = (text: string): string => text.replace(/&apos;|&#39;/g, "'").replace(/\\\*/g, '*').replace(/\s+/g, ' ')

/**
 * A file's code without its comments, so a sentence that lives only in a
 * comment is not taken for one on screen: every block comment (JSX's too),
 * then a line comment at a line's start or after a space (never the slashes
 * of an address). No string in src/ holds a block comment's opener (checked
 * when this was written); a mistake here can only drop text, never add it.
 */
const withoutComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

/** Every .ts and .tsx under src/, without comments and not the harness's stand-ins: what the app itself can show. */
function sourceText(): string {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) {
        if (name !== 'harness') walk(path)
      } else if (/\.tsx?$/.test(name)) out.push(withoutComments(readFileSync(path, 'utf8')))
    }
  }
  walk(join(ROOT, 'src'))
  return fold(out.join('\n'))
}
const SOURCE = sourceText()

/** The words the guide quotes that are not the app's: the systems' and LM Studio's own. */
const OUTSIDE_WORDS = new Set([
  'Mac',
  'Windows',
  'On a Mac',
  'On Windows',
  'Applications',
  'Done',
  'System Settings',
  'Privacy & Security',
  'Open Anyway',
  'Windows protected your PC',
  'More info',
  'Run anyway',
  'Apps',
  // Windows' own Settings, said as such in its sentence.
  'Settings > Apps',
  'Uninstall',
  'Go',
  'Go to Folder…',
  'OK',
  'Open',
  'Keep',
  'Show more',
  'Keep anyway',
  // electron-builder's assisted NSIS installer, perMachine: false (templates/nsis/assistedMessages.yml onlyForMe)
  'Only for me',
  'Developer',
  'google/gemma-4-e2b'
])

/**
 * Where 0.1.0-beta.1, the version this guide is for, has things and the source
 * has not any more: UI Round 2 made Settings six pages (Model servers is AI
 * models, Updates is in Security, updates, logs, AI helper lost its "(Python)"),
 * an install's sentence says that EXPORT is under the window, LM Studio and
 * Hosted are two presses with a heading each, and the helper's foot line and
 * the model presses' line are in plainer words.
 * Good for that version alone, so the first version after it fails here until
 * the guide follows (docs/PACKAGING.md, release day).
 */
const PUBLISHED_WORDS = new Set(PKG.version === '0.1.0-beta.1' ? ['Used by depth moves on photos. Getting it now shortens the wait at the first one.', 'Model servers', 'Settings > Model servers', 'Settings > Updates', 'Settings > AI helper (Python)', 'Its bar and its X are in EXPORT.', 'LM Studio / Hosted', 'OpenAI-shaped server — LM Studio, llama.cpp, or a hosted API', "transcription, beat finding, depth, stem splitting, the local voice and the Director's look at your photos. The editor works without it.", 'Each model downloads on its own press, from huggingface.co and *.hf.co, or storage.googleapis.com for the face finder. Those presses need a direct connection, or a proxy set in HTTPS_PROXY.'] : [])

const helperDownload = (platform: keyof typeof HELPER_PACK.platforms): number => {
  const p = HELPER_PACK.platforms[platform]
  return p.interpreter.bytes + p.wheels.reduce((sum, w) => sum + w.bytes, 0)
}
const SUBJECT_BYTES = Number(
  /^MODEL_BYTES = ([\d_]+)$/m.exec(readFileSync(join(ROOT, 'sidecar', 'forge_sidecar', 'capabilities', 'salient.py'), 'utf8'))![1].replace(/_/g, '')
)
const library = BUILT_IN_MANIFEST.packs.find((p) => p.id === 'library')!

/** The presses and lines whose words carry a number: built here as the app builds them. */
const WORKED_OUT = new Set<string>([
  `Install the AI helper · ${formatBytes(helperDownload('darwin-arm64'))}`,
  `Install the AI helper · ${formatBytes(helperDownload('win32-x64'))}`,
  ...SPEECH_MODELS.map((m) => `${m.label} · ${formatBytes(m.bytes)} · ${m.hint}`),
  speechModelLabel({ bytes: SPEECH_MODELS[0].bytes }),
  subjectModelLabel({ bytes: SUBJECT_BYTES }),
  `Get · ${formatBytes(library.bytes)}`,
  `${APP_NAME} 0.1.0-beta.2 ${UPDATE_IS_OUT}`,
  SETUP_TITLE,
  // macOS's microphone prompt: electron-builder.yml's sentence, not src's.
  BUILDER.mac.extendInfo.NSMicrophoneUsageDescription,
  // main/director.ts's reason with LM Studio's default address (DEFAULT_OPENAI), asserted below.
  'No server answering at 127.0.0.1:1234 — in LM Studio, start the server from the Developer tab'
])

/** The bold spans, folded. */
const bold = (text: string): string[] => [...text.matchAll(/\*\*([\s\S]+?)\*\*/g)].map((m) => fold(m[1]).trim())

const MENU = readFileSync(join(ROOT, 'src', 'main', 'menu.ts'), 'utf8')
const MENU_LABELS = new Set([...MENU.matchAll(/label: '([^']+)'/g)].map((m) => m[1]))

/** In src/ as whole words: not the head of a longer word ("Show Log" is not "Show Logs"). */
const inSource = (text: string): boolean =>
  new RegExp(`(?<![\\p{L}\\p{N}])${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(SOURCE)

/** Why a bold span is not the app's, an outside word or worked out; null when it is. */
function unknownSpan(span: string): string | null {
  // Help's items are the menu's own labels, exactly.
  if (span.startsWith('Help > ')) return MENU_LABELS.has(span.slice('Help > '.length)) ? null : span
  if (WORKED_OUT.has(span) || OUTSIDE_WORDS.has(span) || PUBLISHED_WORDS.has(span)) return null
  // A place in Settings is one of its pages.
  if (span.startsWith('Settings > ')) return SETTINGS_PAGES.some((page) => page.name === span.slice('Settings > '.length)) ? null : span
  if (inSource(span)) return null
  // A settings or system path: each step on its own.
  if (span.includes(' > ')) {
    const steps = span.split(' > ')
    const bad = steps.filter((step) => !OUTSIDE_WORDS.has(step) && !inSource(step))
    return bad.length === 0 ? null : `${span} (${bad.join(', ')})`
  }
  return span
}

describe('docs/TESTERS.md, the tester guide (BETA.md R10)', () => {
  it('opens with the app’s name and version, and names both installers as electron-builder names them', () => {
    expect(GUIDE.split('\n')[0]).toBe(`# ${APP_NAME} ${PKG.version}`)
    const name = (pattern: string, arch: string, ext: string): string =>
      pattern
        .replace('${productName}', BUILDER.productName)
        .replace('${version}', PKG.version)
        .replace('${arch}', arch)
        .replace('${ext}', ext)
    const mac = name(BUILDER.mac.artifactName, 'arm64', 'dmg')
    const win = name(BUILDER.win.artifactName, 'x64', 'exe')
    expect(mac).toBe('3dit-0.1.0-beta.1-mac-arm64.dmg')
    expect(GUIDE).toContain(`\`${mac}\``)
    expect(GUIDE).toContain(`\`${win}\``)
  })

  it('names the data folder by the installed app’s name, on both systems', () => {
    const folder = BUILDER.extraMetadata.productName
    expect(GUIDE).toContain(`\`~/Library/Application Support/${folder}\``)
    expect(GUIDE).toContain(`\`%APPDATA%\\${folder}\``)
  })

  it('every bold span is the app’s own words, a size worked out from its constants, or an outside word', () => {
    const spans = bold(GUIDE)
    expect(spans.length).toBeGreaterThan(60)
    expect(spans.map(unknownSpan).filter((s) => s !== null)).toEqual([])
  })

  it('has no published word left over that the guide no longer says', () => {
    const spans = new Set(bold(GUIDE))
    for (const word of PUBLISHED_WORDS) expect(spans.has(word), word).toBe(true)
  })

  it('carries every sized press it means to, from the same constants', () => {
    const spans = new Set(bold(GUIDE))
    for (const label of WORKED_OUT) expect(spans.has(label), label).toBe(true)
    // main's own template and its label, which the worked-out reason copies.
    const director = readFileSync(join(ROOT, 'src', 'main', 'director.ts'), 'utf8')
    expect(director).toContain('`No server answering at ${hostOf(config.baseUrl)} — in LM Studio, start the server from the Developer tab`')
    expect(SOURCE).toContain("'Local server (LM Studio, llama.cpp)'")
    // The microphone's sentence is macOS's prompt, from electron-builder.yml.
    expect(spans.has(BUILDER.mac.extendInfo.NSMicrophoneUsageDescription)).toBe(true)
    // The plain-text sizes beside them, from the same constants: the helper on disk, the speech models' range, the library.
    const guide = fold(GUIDE)
    const disk = (platform: keyof typeof HELPER_PACK.platforms): string => formatBytes(HELPER_PACK.platforms[platform].bytesOnDisk)
    expect(guide).toContain(`about ${disk('darwin-arm64')} on a Mac (${disk('win32-x64')} on Windows)`)
    expect(guide).toContain(`a speech model ${formatBytes(SPEECH_MODELS[0].bytes)} to ${formatBytes(SPEECH_MODELS[SPEECH_MODELS.length - 1].bytes)}`)
    expect(guide).toContain(`the asset library ${formatBytes(library.bytes)}`)
    // The report's log lines, as many as the card offers.
    expect(GUIDE).toContain(`up to ${REPORT_LOG_LINES} lines`)
  })

  it('names Help’s three items by the menu’s own labels', () => {
    for (const label of ['Set Up…', 'Show Logs', 'Report a Problem…']) {
      expect(MENU.split(`label: '${label}'`).length - 1, label).toBe(1)
      expect(fold(GUIDE)).toContain(`Help > ${label}`)
    }
  })

  it('links only to absolute https addresses, the download page among them, and to no GitHub page of the owner’s', () => {
    const links = [...GUIDE.matchAll(/\]\(([^)]*)\)/g)].map((m) => m[1])
    for (const link of links) expect(link).toMatch(/^https:\/\//)
    // The one http address is what LM Studio's Server box reads, on this computer.
    for (const url of GUIDE.matchAll(/\b[a-z]+:\/\/[^\s)]+/gi)) expect(url[0]).toMatch(/^(https:\/\/|http:\/\/127\.0\.0\.1:1234\/v1\.?$)/)
    // The download page and the update file's host, from the app's own constants (the owner's site, never GitHub's releases).
    expect(GUIDE).toContain(DOWNLOAD_PAGE)
    expect(GUIDE).toContain(new URL(UPDATE_FILE_ADDRESS).host)
    expect(GUIDE).not.toContain('github.com/spyki-a/forge/releases')
    expect(GUIDE).not.toMatch(/looks once on GitHub/)
    // The issues page went with the Report card's line (the repository goes private): the guide names no page of the owner's on GitHub.
    expect(GUIDE).not.toMatch(/github\.com\/spyki-a/)
  })

  it('says the held packs are Coming soon, in the library’s section, while this build holds any', () => {
    // The owner, 2026-12-16: the sticker packs and the meme sounds are listed but cannot be downloaded yet.
    const section = fold(GUIDE.split('\n## The library\n')[1].split('\n## ')[0])
    if (HELD_PACK_IDS.size > 0) {
      expect(section).toContain(`**${PACK_COMING_SOON_LABEL}**: they cannot be downloaded yet.`)
      expect(section).not.toContain('each its own download')
    } else {
      expect(section).not.toContain(`**${PACK_COMING_SOON_LABEL}**`)
    }
  })

  it('names the host every pack downloads from, in the library’s section, from the manifest itself', () => {
    // One host for all twelve packs (the owner's storage since 2026-12-08), read from BUILT_IN_MANIFEST.
    const hosts = [...new Set(BUILT_IN_MANIFEST.packs.map((p) => new URL(p.url).host))]
    expect(hosts).toHaveLength(1)
    const section = fold(GUIDE.split('\n## The library\n')[1].split('\n## ')[0])
    expect(section).toContain(`download from ${hosts[0]}, which a work or school network must allow`)
  })

  it('shows no stray star on GitHub: every * is bold’s ** or escaped as \\*', () => {
    // A bare *.hf.co opens an italic in GitHub's markdown and eats the bold around it.
    const prose = GUIDE.split('\n')
      .filter((line) => !/^ {4}/.test(line))
      .join('\n')
      .replace(/`[^`]*`/g, '')
    expect(prose.replace(/\*\*/g, '').replace(/\\\*/g, '')).not.toContain('*')
  })

  it('leaves nothing unfilled and uses none of the code’s names', () => {
    expect(GUIDE).not.toMatch(/sidecar/i)
    expect(GUIDE).not.toMatch(/\bForge\b/)
    expect(GUIDE).not.toMatch(/FORGE_/)
    expect(GUIDE).not.toMatch(/[{}]/)
    expect(GUIDE).not.toMatch(/\b(TODO|TBD|XXX)\b|placeholder/i)
  })

  it('names no tool that is hidden: Strip flashes is not on screen in 0.1 (docs/PRODUCT.md 6.3)', () => {
    // Read from the registry's source (it imports the renderer's panels, which a
    // node test cannot load): every id in HIDDEN_TOOLS, and that entry's label.
    const tools = readFileSync(join(ROOT, 'src', 'renderer', 'src', 'components', 'shelf', 'tools.ts'), 'utf8')
    const hidden = /export const HIDDEN_TOOLS[^=]*=\s*\[([^\]]*)\]/.exec(tools)
    expect(hidden, 'HIDDEN_TOOLS in shelf/tools.ts').not.toBeNull()
    const ids = [...hidden![1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    const guide = fold(GUIDE).toLowerCase()
    for (const id of ids) {
      const entries = [...tools.matchAll(new RegExp(`id: '${id}',\\s*label: '([^']+)'`, 'g'))]
      expect(entries, id).toHaveLength(1)
      const label = entries[0][1].toLowerCase().replace(/\s+/g, ' ')
      expect(guide, `${id}: ${label}`).not.toContain(label)
    }
  })

  it('claims no titles among what works with nothing installed: the 50 title templates come with the asset library', () => {
    // The guide's own Asset library line says the library adds titles, and the
    // setup card no longer says titles are built in (src/shared/setup.ts).
    expect(fold(GUIDE)).toMatch(/\*\*Asset library\*\* adds [^.]*\btitles\b/)
    const start = GUIDE.indexOf('## What works with nothing installed')
    expect(start).toBeGreaterThan(-1)
    const end = GUIDE.indexOf('\n## ', start + 1)
    const section = fold(GUIDE.slice(start, end === -1 ? undefined : end))
    expect(section).toContain('all work with no downloads')
    expect(section.toLowerCase()).not.toMatch(/\btitles\b/)
  })

  it('is short enough to read once', () => {
    const words = GUIDE.split(/\s+/).filter(Boolean).length
    expect(words).toBeGreaterThanOrEqual(1500)
    expect(words).toBeLessThanOrEqual(2200)
  })
})
