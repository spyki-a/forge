import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SETTINGS_PAGES } from '@shared/settingsPages'
import { HIDDEN_TOOLS, SHELF_TOOLS } from '../../src/renderer/src/components/shelf/tools'
import { CENSUS_STATES, HOMES, toolHomeOf } from '../../src/renderer/src/harness/census'
import { BY_DESIGN, CONTROL, OVERHANG_BY_DESIGN, OVERLAP_STATES, installOverlapCheck } from '../../src/renderer/src/harness/overlapCheck'

/*
 * The overlap check (harness/overlapCheck.ts, the clip maker's layout, piece
 * 4): where it runs, and what it stands up.
 *
 * It rides on the harness page only, as the census and the layout checks it
 * sits beside do: harness/main.tsx installs it, the app's own main.tsx never
 * names it, and the product build has no harness entry. Its states are the
 * census's own recipes and homes, so a recipe renamed or a home gone fails
 * here rather than as a "skipped" on the page. And it covers what the design
 * asked for by name — membership, not the list: a state added must not fail
 * this.
 */

const root = join(__dirname, '..', '..')
const read = (...parts: string[]): string => readFileSync(join(root, ...parts), 'utf8')

describe('where the overlap check runs', () => {
  it('is installed by the harness page, once, and named nowhere in the app’s own entry', () => {
    const harness = read('src', 'renderer', 'src', 'harness', 'main.tsx')
    expect([...harness.matchAll(/import \{ installOverlapCheck \} from '\.\/overlapCheck'/g)]).toHaveLength(1)
    expect([...harness.matchAll(/^installOverlapCheck\(\)$/gm)]).toHaveLength(1)
    expect(read('src', 'renderer', 'src', 'main.tsx')).not.toMatch(/overlapCheck/)
  })

  it('is not in the product build: the renderer’s inputs are the app’s pages, and no harness page', () => {
    const config = read('electron.vite.config.ts')
    const renderer = config.slice(config.indexOf('renderer: {'))
    const inputs = [...renderer.matchAll(/resolve\(__dirname, '([^']+)'\)/g)].map((m) => m[1]).filter((p) => p.endsWith('.html'))
    expect(inputs).toContain('src/renderer/index.html')
    for (const input of inputs) expect(input).not.toMatch(/harness/)
  })
})

describe('what it stands up', () => {
  it('leaves no census recipe that nothing uses: not a row, not a state here, not another recipe', () => {
    const census = read('src', 'renderer', 'src', 'harness', 'census.ts')
    const rows = JSON.parse(read('tests', 'fixtures', 'ui-census.json')) as { needs: string }[]
    const used = new Set([...rows.map((row) => row.needs), ...OVERLAP_STATES.map((s) => s.needs)])
    expect(CENSUS_STATES.length).toBeGreaterThan(300)
    expect(CENSUS_STATES.filter((n) => !used.has(n) && !census.includes(`RECIPES['${n}'](`) && !census.includes(`RECIPES.${n}(`))).toEqual([])
  })

  it('uses only the census’s recipes and homes, and no overlay', () => {
    const overlays = ['clipmenu', 'poolmenu', 'newproject', 'shortcuts', 'settings', 'report', 'setup', 'reminder']
    for (const s of OVERLAP_STATES) {
      expect(CENSUS_STATES, s.state).toContain(s.needs)
      for (const home of s.homes) {
        expect(HOMES, `${s.state} → ${home}`).toContain(home)
        expect(overlays).not.toContain(home)
      }
    }
    expect(new Set(OVERLAP_STATES.map((s) => s.state)).size).toBe(OVERLAP_STATES.length)
  })

  it('reads the pack list of a new install on the page: brought into view after its order is read, or the recipe throws', () => {
    // Under the app's own props the list is far below the fold, and a control the scroller cuts away is not compared with anything.
    const census = read('src', 'renderer', 'src', 'harness', 'census.ts')
    const from = census.indexOf('function libraryProps(')
    expect(from).toBeGreaterThan(-1)
    const recipe = census.slice(from, census.indexOf('\n}\n', from))
    const steps = [
      'if (!fresh) return',
      'the pack list is not under the props',
      "list.scrollIntoView({ block: 'nearest' })",
      'await frames()',
      'list.getBoundingClientRect()',
      // The comparison that decides the throw, not only its message.
      'box.top < around.top',
      'box.bottom > around.bottom',
      'the pack list is not in view'
    ].map((step) => {
      expect(recipe.split(step), step).toHaveLength(2)
      return recipe.indexOf(step)
    })
    expect(steps).toEqual([...steps].sort((a, b) => a - b))
  })

  it('covers the Shelf home, every tool, the dock alone and under nine tiles, the panel’s three faces and both strips', () => {
    const has = (needs: string | null, homes: string[]): boolean =>
      OVERLAP_STATES.some((s) => (needs === null || s.needs === needs) && homes.every((h) => s.homes.includes(h)))
    expect(has(null, ['shelf'])).toBe(true)
    for (const tool of SHELF_TOOLS) expect(has('none', [toolHomeOf(tool.id)]), tool.id).toBe(true)
    // And no state for a hidden tool, whose panel is never on screen (Strip flashes, hidden for 0.1: docs/PRODUCT.md 6.3).
    expect(HIDDEN_TOOLS).toContain('strip-flashes')
    // Nor for Depth / Parallax and 3D props, hidden since 2026-12-23.
    expect(HIDDEN_TOOLS).toEqual(expect.arrayContaining(['depth-parallax', 'props-3d']))
    for (const id of HIDDEN_TOOLS) {
      expect(OVERLAP_STATES.filter((s) => s.state === `tool-${id}` || s.homes.includes(toolHomeOf(id))).map((s) => s.state), id).toEqual([])
    }
    // A clip selected: the dock is on screen in every one of these.
    for (const homes of [['shelf'], ['url'], ['transcript'], ['library'], ['director'], ['text'], ['colourcards'], ['newspaper'], ['grade'], ['cardring']]) expect(has('video-clip', homes), homes[0]).toBe(true)
    // UI round 1, build 2: a mixed colour card's block in the dock; and a glow's, the tallest a colour card's gets.
    for (const needs of ['colour-clip-mixed', 'colour-clip-round']) expect(has(needs, ['colourcards']), needs).toBe(true)
    // Narration's page of lines: each of its faces, and its rows with a poster's dock under them.
    for (const face of ['empty', 'lines', 'open', 'look', 'long', 'gone', 'cutting', 'match', 'matching', 'matched', 'no-finder', 'no-helper', 'building', 'built', 'built-open', 'changed', 'waits', 'timing', 'song', 'no-song', 'song-muted', 'song-reading', 'song-unread', 'no-beat', 'song-no-helper', 'voice', 'no-voice', 'voice-unsaid', 'voice-unheard', 'voice-no-model', 'voice-no-helper', 'voice-listening', 'song-gone', 'song-unnamed', 'voice-unnamed', 'voice-wordless', 'voice-turned', 'said', 'together', 'films', 'film-open', 'film-short', 'film-finder', 'film-getting']) expect(has(`narration-${face}`, ['narration']), face).toBe(true)
    // Its page of a video: every state it can be in, and each kind of open row.
    for (const face of ['no-video', 'pick', 'several', 'missing', 'no-sound', 'no-helper', 'starting', 'no-model', 'unheard', 'unheard-off', 'hearing', 'wordless', 'lines', 'lines-off', 'lines-finder', 'lines-getting', 'lines-nobody', 'finding', 'look', 'poster', 'label', 'nothing', 'names', 'long', 'building', 'built', 'problem', 'waits']) expect(has(`talk-${face}`, ['narration']), face).toBe(true)
    expect(OVERLAP_STATES.some((s) => s.needs === 'narration-dock' && s.dock === true && s.homes.includes('narration'))).toBe(true)
    // The words of a text card as chips, more of them than their box shows.
    expect(has('text-long', ['text'])).toBe(true)
    // Build 3: the Looks tile with no look's file, the only state that draws its line.
    expect(has('looks-missing', ['grade'])).toBe(true)
    // Build 4: the Library's Props drawer with Place props in it, at rest, with a dozen placed, waiting for a build, and with no prop.
    // Build 5: and on a new install, the app's own props over the pack list.
    for (const needs of ['library-props', 'library-props-fresh', 'library-props-placed', 'library-props-waits', 'library-empty-props']) expect(has(needs, ['library']), needs).toBe(true)
    // And with the dock under it; the makers that wait on their own tiles keep their state.
    expect(has('library-props-dock', ['library'])).toBe(true)
    expect(has('reel-building', ['onephoto', 'gridsplit', 'filmstrip', 'director'])).toBe(true)
    // Round 4's new lines in the dock: several clips selected (item 12), a ramped clip's speed panel (item 10).
    for (const needs of ['two-clips-selected', 'video-ramped']) {
      expect(OVERLAP_STATES.some((s) => s.needs === needs && s.dock === true && s.homes.includes('shelf')), needs).toBe(true)
    }
    expect(has('link-best-clips', ['foldclips'])).toBe(true)
    expect(OVERLAP_STATES.some((s) => s.needs.startsWith('link-') && s.homes.includes('foldtranscript'))).toBe(true)
    expect(has('transcript-graphics-asr', ['transcript', 'foldtranscript'])).toBe(true)
    // The whole-lane review's journeys: a card's question and steps, the link's words after Clip download, the
    // short blocks the URL tile keeps, Edit's words and Find's drops, a graphic selected with its words open.
    for (const [needs, homes] of [
      ['link-best-clips-question', ['foldclips']],
      ['link-best-clips-clipped', ['foldclips']],
      ['link-clipped', ['foldtranscript']],
      ['link-no-captions', ['url']],
      ['link-no-language', ['url']],
      ['transcript-editing', ['foldtranscript']],
      ['transcript-graphics-drops', ['foldtranscript']],
      ['graphic-lower-third', ['transcript', 'foldtranscript']],
      // Lane 2's faces: each unfolded list of Best clips' row, the Custom box holding and refusing a count, the question in a size's words.
      ['link-best-counts', ['url']],
      ['link-best-count-custom', ['url']],
      ['link-best-count-refused', ['url']],
      ['link-best-sizes', ['url']],
      ['link-best-clips-question-square', ['foldclips']],
      // Lane 3's faces: the captions list unfolded, Custom's three controls, the captions steps in the choice's words.
      ['link-best-captions', ['url']],
      ['link-best-captions-custom', ['url']],
      ['link-best-captions-smart2', ['url']],
      ['link-best-captions-custom-running', ['url']],
      ['link-best-clips-clipped-looks', ['foldclips']],
      ['link-best-clips-clipped-looks-smart', ['foldclips']],
      // Beta day one (docs/BETA.md R1, R3): Direct's no-beats note, and the copy rules' notes open.
      ['director-no-beats', ['director']],
      // The whole-group review: the no-beats line when the song was never read, helper failing and not installed.
      ['director-beats-unread', ['director']],
      ['director-beats-need-helper', ['director']],
      ['director-copy-notes', ['director']],
      // Beta day one, piece 2 (R2 item 3): the Director's pictures with their switches, and one left out.
      ['photo-clip', ['director']],
      ['director-left-out', ['director']],
      ['director-all-left-out', ['director']],
      // Beta day one, piece 3 (R2 item 5): a failure's plain line where the raw one stood, for a link's words and for Whisper's.
      ['link-failed', ['url']],
      ['link-listen-failed', ['url']],
      // Beta piece 4 (docs/CLIPS.md §16.131): the caption note with its sentence for a face libass cannot find.
      ['captions-drawn-face', ['output']]
    ] as const) expect(has(needs, [...homes]), needs).toBe(true)
    // The left column at its limit, with the URL tile and with the dock: only window size was varied before.
    const wide = OVERLAP_STATES.filter((s) => s.left === 'widest')
    expect(wide.some((s) => s.homes.includes('url')), 'wide with the URL tile').toBe(true)
    expect(wide.some((s) => s.dock === true), 'wide with the dock').toBe(true)
    expect(wide.some((s) => s.homes.includes('text')), 'wide with the Text tile’s cards').toBe(true)
    expect(has('none', ['output'])).toBe(true)
    expect(has('none', ['export'])).toBe(true)
    // Help > Report a Problem…'s card, read on its own (OverlapState.card): empty, with the log shown, after a failure.
    for (const needs of ['report-open', 'report-filled', 'report-failed', 'report-tallest']) {
      const state = OVERLAP_STATES.find((s) => s.needs === needs)
      expect(state?.card, needs).toBe('[data-report-card]')
      expect(state?.homes, needs).toEqual([])
    }
    const report = read('src', 'renderer', 'src', 'components', 'ReportProblem.tsx')
    expect(report).toMatch(/data-report-card=\{status\}/)
    // The update notice: the bar alone and under the recovery bar, read with the Mac's window buttons' corner kept clear;
    // Settings' Updates row with a newer version and after a failed check, read as a card.
    for (const [needs, bars] of [
      ['update-offered', ['update']],
      ['update-and-recovery-offered', ['recovery', 'update']]
    ] as const) {
      const state = OVERLAP_STATES.find((s) => s.needs === needs)
      expect(state?.bars, needs).toEqual(bars)
      expect(state?.homes, needs).toEqual([])
    }
    for (const needs of ['settings-updates-newer', 'settings-updates-failed']) {
      expect(OVERLAP_STATES.find((s) => s.needs === needs)?.card, needs).toBe('[data-settings-card]')
    }
    // The settings window, read on its own: its six cards, and every page as it first opens.
    for (const needs of ['settings-cards', ...SETTINGS_PAGES.map((page) => `settings-${page.id}`)]) {
      const state = OVERLAP_STATES.find((s) => s.needs === needs)
      expect(state?.card, needs).toBe('[data-settings-card]')
      expect(state?.homes, needs).toEqual([])
    }
    // Telegram's other faces: a phone connected at its longest, a press that asks, a key that is none, the digits, and an installed app's.
    for (const needs of ['longest', 'on', 'no-ai', 'disconnect', 'left-behind', 'not-a-key', 'digits-wrong', 'closed'].map((name) => `settings-telegram-${name}`)) {
      const state = OVERLAP_STATES.find((s) => s.needs === needs)
      expect([state?.card, state?.homes], needs).toEqual(['[data-settings-card]', []])
    }
    expect([...read('src', 'renderer', 'src', 'components', 'SettingsWindow.tsx').matchAll(/data-settings-card=""/g)]).toHaveLength(1)
    // The first-run setup card, read on its own (OverlapState.card): first open, the helper ready, a machine it is not
    // built for, each download running, a failed press (its failure line above the foot), and its tallest face.
    for (const needs of ['setup-first-open', 'setup-helper-ready', 'setup-helper-unsupported', 'setup-pack-installing', 'setup-subject-fetching', 'setup-subject-failed', 'setup-tallest']) {
      const state = OVERLAP_STATES.find((s) => s.needs === needs)
      expect(state?.card, needs).toBe('[data-setup-card]')
      expect(state?.homes, needs).toEqual([])
    }
    expect([...read('src', 'renderer', 'src', 'components', 'SetupScreen.tsx').matchAll(/data-setup-card=""/g)]).toHaveLength(1)
    for (const bar of ['data-update-bar=""', 'data-recovery-bar']) {
      expect(read('src', 'renderer', 'src', 'components', bar.startsWith('data-update') ? 'UpdateBar.tsx' : '../App.tsx'), bar).toContain(bar)
    }
    // A bars state is read with the buttons' corner, where the page says it is a Mac's.
    const check = read('src', 'renderer', 'src', 'harness', 'overlapCheck.ts')
    expect(check).toContain('const keep = windowButtonsBox(navigator.platform, false)')
    expect(check).toContain('states.push(readPage(s.state, windowRegions(), null, keep ? boxFrom(keep) : null))')
  })

  it('reads a dock state only with the dock on screen, and a panel state only on its face', () => {
    // A selected clip puts the dock on screen, so a state whose recipe selects one says so (and is skipped, not
    // counted clean, if the dock fails to appear). The panel's clip states and the graphic's are among them.
    for (const name of ['dock', 'dock-url', 'dock-transcript', 'dock-library', 'dock-library-props', 'dock-director', 'dock-text', 'dock-colour-cards', 'dock-newspaper', 'dock-grade', 'dock-card-ring', 'dock-colour-mixed', 'dock-colour-round', 'panel-clip-words', 'panel-both-words', 'panel-clip-editing', 'panel-clip-drops', 'dock-graphic', 'wide-left-dock']) {
      expect(OVERLAP_STATES.find((s) => s.state === name)?.dock, name).toBe(true)
    }
    for (const s of OVERLAP_STATES.filter((s) => s.homes.includes('foldclips'))) expect(s.foldout, s.state).toBe('clips')
    for (const s of OVERLAP_STATES.filter((s) => s.homes.includes('foldtranscript'))) expect(s.foldout, s.state).toBe('transcript')
  })

  it('leaves out only what it names, each with its reason, and counts the controls the design lists', () => {
    // Every entry names something a component still draws: a selector for a thing gone excuses nothing, silently.
    const components = join(root, 'src', 'renderer', 'src', 'components')
    const sources = (readdirSync(components, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => readFileSync(join(components, f), 'utf8'))
      .join('\n')
    for (const entry of [...BY_DESIGN, ...OVERHANG_BY_DESIGN]) {
      expect(entry.why.length, entry.selector).toBeGreaterThan(20)
      for (const [, attr] of entry.selector.matchAll(/\[(data-[a-z-]+)/g)) expect(sources, `${entry.selector}: ${attr}`).toContain(attr)
    }
    for (const part of ['button', 'input', 'select', 'textarea', 'summary', '[role="tab"]', '[role="switch"]', '[role="slider"]', '[role="button"]']) {
      expect(CONTROL.split(', '), part).toContain(part)
    }
  })
})

describe('a state named for a transcript is read on that transcript', () => {
  /*
   * Found on the page, 2026-11-27: after a run kept on a link's words, the
   * states named for the selected clip's transcript (Find graphics among
   * them — the user's own complaint) stood up with the tab open on the LINK's
   * rows, met their precondition (tab open on Transcript) and were read
   * clean. Each such state now says whose words it needs, and is skipped
   * with the reason when those are not what is drawn.
   */
  it('every panel-clip-* state and the graphic’s needs the clip’s words; every panel-link-* state the link’s', () => {
    const clip = OVERLAP_STATES.filter((s) => s.state.startsWith('panel-clip-') || s.state === 'dock-graphic')
    const link = OVERLAP_STATES.filter((s) => s.state.startsWith('panel-link-'))
    expect(clip.length).toBeGreaterThanOrEqual(4)
    expect(link.length).toBeGreaterThanOrEqual(2)
    for (const s of clip) expect([s.state, s.foldout, s.words]).toEqual([s.state, 'transcript', 'clip'])
    for (const s of link) expect([s.state, s.foldout, s.words]).toEqual([s.state, 'transcript', 'link'])
  })

  it('asks the page whose words are drawn, by the mark Foldout.tsx puts on them, and refuses the line for nothing yet', () => {
    const check = read('src', 'renderer', 'src', 'harness', 'overlapCheck.ts')
    const unmet = check.slice(check.indexOf('function unmet('), check.indexOf('export async function runOverlapCheck('))
    expect(unmet).toContain("document.querySelector('[data-foldout] [data-foldout-words]')")
    expect(unmet).toContain("if (whose !== s.words) return")
    expect(unmet).toContain("drawn?.hasAttribute('data-foldout-empty')")
    const foldout = read('src', 'renderer', 'src', 'components', 'Foldout.tsx')
    expect([...foldout.matchAll(/data-foldout-words="(link|clip)"/g)].map((m) => m[1]).sort()).toEqual(['clip', 'link'])
    expect([...foldout.matchAll(/data-foldout-words=\{words\} data-foldout-empty=""/g)]).toHaveLength(1)
  })
})

describe('one run at a time', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('refuses a second call while a run is going, and leaves that run’s progress alone', async () => {
    const running = { running: true, done: 3, of: 36, state: 'dock-url' }
    const page: Record<string, unknown> = { __forgeOverlapLast: running }
    vi.stubGlobal('window', page)
    installOverlapCheck()
    const call = page.__forgeOverlapCheck as (o?: unknown) => Promise<unknown>
    await expect(call()).rejects.toThrow(/already running \(state 4 of 36, dock-url\)/)
    await expect(call({ plant: true })).rejects.toThrow(/already running/)
    expect(page.__forgeOverlapLast).toBe(running)
    expect(running).toEqual({ running: true, done: 3, of: 36, state: 'dock-url' })
  })
})
