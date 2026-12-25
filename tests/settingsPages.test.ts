import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@shared/appName'
import { SETTINGS_PAGES } from '@shared/settingsPages'

/*
 * Settings' six pages (src/shared/settingsPages.ts): the names and few words
 * the owner approved on 2026-12-25, and every sentence in the app that sends a
 * person to one of them. "Settings > Model servers" stood in nine sentences
 * for a place no card is called; a card renamed without its sentences would do
 * that again. docs/TESTERS.md and the website keep the published app's names
 * until the release of 0.1.0-beta.2 (N15), so they are not read here yet.
 */

const root = resolve(__dirname, '..')
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return walk(path)
    return /\.(tsx?|html)$/.test(entry.name) ? [path] : []
  })

describe('the six pages', () => {
  it('are the approved ones, in the approved order, with the approved words', () => {
    expect(SETTINGS_PAGES.map((page) => [page.id, page.name, page.words])).toEqual([
      ['ai', 'AI models', 'Which AI writes and picks'],
      ['voice', 'Voice models', 'Turns speech into words'],
      ['helper', 'AI helper', 'Install, repair, remove'],
      ['telegram', 'Telegram', 'Connect your phone'],
      ['security', 'Security, updates, logs', 'Privacy, versions, reports'],
      ['about', `About ${APP_NAME}`, 'Version and credits']
    ])
  })

  it('stand in a file that imports nothing: the store, the window and main’s sentences all meet there', () => {
    const source = readFileSync(resolve(root, 'src/shared/settingsPages.ts'), 'utf8')
    expect(source).not.toMatch(/^\s*(?:import|export)\b[^\n]*\bfrom\b/m)
    expect(source).not.toMatch(/^\s*import\b|\b(?:import|require)\s*\(/m)
  })
})

describe('every "Settings > X" in the source', () => {
  // A Mac's System Settings is not ours.
  const places = walk(resolve(root, 'src')).flatMap((path) =>
    [...readFileSync(path, 'utf8').matchAll(/(?<!System )Settings (?:>|&gt;|›|→) ?([^\n]*)/g)].map((m) => ({ at: relative(root, path).split(sep).join('/'), rest: m[1] }))
  )
  const named = (rest: string): boolean => SETTINGS_PAGES.some((page) => rest.startsWith(page.name) && !/^[\w]/.test(rest.slice(page.name.length)))

  it('names a page there is', () => {
    expect(places.filter((place) => !named(place.rest)).map((place) => `${place.at}: Settings > ${place.rest.slice(0, 60)}`)).toEqual([])
  })

  it('was found where the sentences are: main’s, the plain errors’, Whisper’s titles, the Narration tile', () => {
    const count = (file: string, page: string): number => places.filter((place) => place.at === file && place.rest.startsWith(page)).length
    expect(count('src/main/director.ts', 'AI models')).toBeGreaterThanOrEqual(6)
    expect(count('src/shared/errorText.ts', 'AI models')).toBeGreaterThanOrEqual(3)
    expect(count('src/renderer/src/components/tools/LinkTranscript.tsx', 'Voice models')).toBeGreaterThanOrEqual(5)
  })

  it('sends the Narration tile’s keys where each will be: the hosted voice’s to Voice models, Pexels’ to AI models (N19)', () => {
    const window = readFileSync(resolve(root, 'src/renderer/src/components/SettingsWindow.tsx'), 'utf8')
    const page = (name: string): string => window.slice(window.indexOf(`function ${name}(`), window.indexOf('\n}\n', window.indexOf(`function ${name}(`)))
    expect([page('VoiceModels').includes('Hosted voice'), page('AiModels').includes('(Pexels)')]).toEqual([true, true])
    const tile = readFileSync(resolve(root, 'src/renderer/src/components/shelf/panels.tsx'), 'utf8')
    expect([...tile.matchAll(/export const NARRATION_SOON =\s*'([^']*)'/g)].map((m) => m[1])).toEqual([
      'Topic and length in, narration and a cut out. The keys it will use, for a hosted voice and for Pexels, will be in Settings > Voice models and Settings > AI models.'
    ])
  })
})
