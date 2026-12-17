import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Job } from '@shared/types'
import { PLAIN_EXPORT_FAILED } from '@shared/errorText'
import { ExportStrip } from '../../src/renderer/src/components/ExportStrip'
import { OutputStrip } from '../../src/renderer/src/components/OutputStrip'

/*
 * OUTPUT and EXPORT, rendered closed and open (docs/WINDOW.md §3.16, §3.17).
 *
 * The source half is tests/windowStrips.test.ts: App mounts both strips
 * unconditionally and EXPORT holds the File › Export listener. This is what
 * a closed strip actually draws: its whole body is still there, hidden by a
 * class, so nothing in it is unmounted by closing — and the header keeps what
 * has to stay in reach (EXPORT's button and running job, OUTPUT's one line).
 *
 * Rendered to static markup, so effects do not run (no encoder probe, no
 * listener firing) and no bridge is needed. The store is a plain selector
 * over a copy of its real initial state, because on the server zustand
 * answers every selector from the initial state and could never show a strip
 * open (as in tests/renderer/settingsPanelRender.test.ts). The canvas bakers
 * are stubbed: drawing is not what is under test.
 */

const fake = vi.hoisted(() => ({
  initial: {} as Record<string, unknown>,
  state: {} as Record<string, unknown>
}))

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  fake.initial = { ...(real.useEditor.getState() as unknown as Record<string, unknown>) }
  const useEditor = Object.assign((select: (s: Record<string, unknown>) => unknown) => select(fake.state), {
    getState: () => fake.state
  })
  return { ...real, useEditor }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const render = (component: () => ReactNode): string => renderToStaticMarkup(createElement(component))

/** A job as the queue reports it; an export's presetId is 'render' (main/ipc.ts). */
function job(status: Job['status'], progress: number, over: Partial<Job> = {}): Job {
  const ended = status === 'done' || status === 'failed' || status === 'cancelled'
  return {
    id: `job-${status}`,
    presetId: 'render',
    input: '',
    inputName: `render ${status}`,
    output: status === 'done' ? `/out/render-${status}.mp4` : '',
    params: {},
    status,
    progress,
    speed: null,
    error: null,
    startedAt: 0,
    finishedAt: ended ? 1000 : null,
    ...over
  }
}

beforeEach(() => {
  fake.state = { ...fake.initial, outputOpen: false, exportOpen: false, jobs: [] }
})

/**
 * The strip's markup split at its body: the header before, the body after.
 * Sound only because the body is the section's LAST child — which is checked:
 * the markup must end by closing the body and then the section.
 */
function parts(html: string, id: string): { header: string; bodyTag: string; body: string } {
  expect(html.startsWith(`<section data-strip="${id}"`), html.slice(0, 80)).toBe(true)
  expect(html.endsWith('</div></section>')).toBe(true)
  const at = html.indexOf('<div id="strip-')
  expect(at, 'the body').toBeGreaterThan(-1)
  expect([...html.matchAll(/data-strip-body/g)]).toHaveLength(1)
  const tagEnd = html.indexOf('>', at) + 1
  return { header: html.slice(0, at), bodyTag: html.slice(at, tagEnd), body: html.slice(tagEnd) }
}

describe('EXPORT, rendered', () => {
  it('closed: the whole body is there, hidden by a class, and the button is in the header', () => {
    const html = render(ExportStrip)
    expect(html).toContain('data-open="false"')
    const { header, bodyTag, body } = parts(html, 'export')
    expect(bodyTag).toMatch(/class="hidden"/)
    // The body's controls are mounted, not dropped: closing hides them.
    for (const inBody of ['Codec', 'Quality', 'Saved settings', '+ Save current', 'Reel / TikTok (9:16)']) {
      expect(body, inBody).toContain(inBody)
      expect(header, inBody).not.toContain(inBody)
    }
    // The Export button is in the header, so it is there with the strip shut.
    expect(header).toMatch(/<button[^>]*>(?:(?!<\/button>)[^])*<span>Export<\/span><\/button>/)
    expect(body).not.toContain('<span>Export</span>')
    expect(header).toContain('aria-expanded="false"')
    expect(header).toContain('title="Show the export settings and the exports"')
    expect(header).toContain('>EXPORT<')
  })

  it('open: the same body, shown', () => {
    fake.state.exportOpen = true
    const html = render(ExportStrip)
    expect(html).toContain('data-open="true"')
    const { header, bodyTag, body } = parts(html, 'export')
    expect(bodyTag).not.toMatch(/\bhidden\b/)
    expect(body).toContain('+ Save current')
    expect(header).toContain('<span>Export</span>')
    expect(header).toContain('aria-expanded="true"')
    expect(header).toContain('title="Hide the export settings"')
  })

  it('carries the running job’s bar in the header, and the list in the body', () => {
    fake.state.jobs = [job('done', 1), job('running', 0.42)]
    const html = render(ExportStrip)
    const { header, body } = parts(html, 'export')
    expect(header).toContain('role="progressbar"')
    expect(header).toContain('aria-valuenow="42"')
    expect(header).toContain('title="Running: render running — 42%"')
    expect(header).toContain('style="width:42%"')
    // The list itself is the body's, both jobs in it.
    expect(header).not.toContain('Exports')
    expect(body).toContain('Exports')
    expect(body).toContain('render done')
    expect(body).toContain('render running')
  })

  it('draws no bar when nothing is running', () => {
    fake.state.jobs = [job('done', 1)]
    expect(parts(render(ExportStrip), 'export').header).not.toContain('progressbar')
  })

  /*
   * How the last export ended, in the header (shared/render/exportHeadline.ts).
   * Both strips start closed and the Exports list is in the hidden body, so
   * before this a finished or failed export showed nowhere until the strip
   * was opened — and "Show in folder" was only in there.
   */
  it('closed, after an export: says Done, and Show in folder is one click', () => {
    fake.state.jobs = [job('done', 1)]
    const { header, bodyTag } = parts(render(ExportStrip), 'export')
    expect(bodyTag).toMatch(/class="hidden"/)
    expect(header).toMatch(/<button[^>]*title="Done: render done — Show in folder"[^>]*>(?:(?!<\/button>)[^])*Done<\/button>/)
    expect(header).not.toContain('progressbar')
  })

  it('closed, after a failed export: says Failed, with why, and opens the list', () => {
    // What main stores for an export that failed with no cause it can name (Round 2 items 5 and 10, shared/errorText.ts exportFailure).
    fake.state.jobs = [job('failed', 0.3, { error: PLAIN_EXPORT_FAILED })]
    const { header } = parts(render(ExportStrip), 'export')
    // Why, in plain words, as stored, and the sentence's own full stop is not doubled; the pointer promises only the list, which shows the same sentence.
    expect(header).toMatch(/<button[^>]*title="Failed: render failed — The video engine could not finish this export\. Try again\. If it fails again, send a report with Help &gt; Report a Problem\. Open EXPORT to see the list\."[^>]*>(?:(?!<\/button>)[^])*Failed<\/button>/)
    // ffmpeg's own raw text, from before main stored the plain sentence, is still never shown.
    fake.state.jobs = [job('failed', 0.3, { error: 'ffmpeg exited with code 1' })]
    const raw = parts(render(ExportStrip), 'export').header
    expect(raw).toContain('title="Failed: render failed — The video engine could not finish this. Check that the files it uses are still in place, then try again. Open EXPORT')
    expect(raw).not.toContain('exited with code')
    // A main sentence that is already plain is kept as written.
    fake.state.jobs = [job('failed', 0.3, { error: 'That clip’s audio could not be read' })]
    expect(parts(render(ExportStrip), 'export').header).toContain('title="Failed: render failed — That clip’s audio could not be read. Open EXPORT')
    expect(header).not.toContain('Done')
  })

  it('closed, with a job waiting its turn: the waiting one’s bar', () => {
    fake.state.jobs = [job('done', 1), job('queued', 0)]
    const { header } = parts(render(ExportStrip), 'export')
    expect(header).toContain('role="progressbar"')
    expect(header).toContain('title="Waiting: render queued — it starts when the one before it ends"')
    // Something under way says that, not how an older one ended.
    expect(header).not.toMatch(/>Done</)
  })

  /*
   * Round 2, item 8: an export waiting behind the one rendering has its X
   * (ExportStrip.tsx `cancellable`); main cancels a queued job before it runs.
   */
  it('gives a waiting export its X, as a running one has', () => {
    fake.state.exportOpen = true
    const cancels = (): number => [...parts(render(ExportStrip), 'export').body.matchAll(/title="Cancel"/g)].length
    fake.state.jobs = [job('running', 0.4), { ...job('queued', 0), id: 'job-queued' }]
    expect(cancels()).toBe(2)
    fake.state.jobs = [job('done', 1), job('queued', 0)]
    expect(cancels()).toBe(1)
    // A waiting download keeps none (presetId 'ingest'): only exports changed.
    fake.state.jobs = [job('done', 1), job('queued', 0, { presetId: 'ingest' })]
    expect(cancels()).toBe(0)
  })

  /*
   * Round 2, item 9: the export being prepared (its cards and captions drawn
   * before it is queued) is the list's first row, from the store, with its X;
   * with the strip closed, the header's bar shows it when nothing runs.
   */
  const preparing = { id: '0123456789ab', name: 'Wedding-9x16.mp4', stage: 'cards', done: 3, total: 12 }

  it('shows the export being prepared as the list’s first row: its name, its X, its bar and how far it is', () => {
    fake.state.exportOpen = true
    fake.state.exportPreparing = preparing
    fake.state.jobs = [job('done', 1)]
    const { body } = parts(render(ExportStrip), 'export')
    expect(body).toContain('Exports')
    const row = body.slice(body.indexOf('Wedding-9x16.mp4'), body.indexOf('render done'))
    expect(body.indexOf('Wedding-9x16.mp4')).toBeGreaterThan(-1)
    expect(body.indexOf('Wedding-9x16.mp4'), 'before the jobs').toBeLessThan(body.indexOf('render done'))
    expect([...row.matchAll(/title="Cancel"/g)]).toHaveLength(1)
    expect(row).toContain('style="width:25%"')
    expect(row).toContain('>Preparing<')
    expect(row).toContain('drawing the cards · 3 of 12')
  })

  it('shows the list for a preparation alone, before any job', () => {
    fake.state.exportOpen = true
    fake.state.exportPreparing = { ...preparing, stage: 'ready', done: 0, total: 0 }
    const { body } = parts(render(ExportStrip), 'export')
    expect(body).toContain('Exports')
    expect(body).toContain('>Preparing<')
    expect(body).toContain('getting ready')
    expect([...body.matchAll(/title="Cancel"/g)]).toHaveLength(1)
  })

  it('closed, while an export is prepared and nothing runs: the header’s bar says so', () => {
    fake.state.exportPreparing = { ...preparing, stage: 'captions', done: 40, total: 160 }
    const { header } = parts(render(ExportStrip), 'export')
    expect(header).toContain('role="progressbar"')
    expect(header).toContain('title="Preparing: Wedding-9x16.mp4 · drawing the captions · 40 of 160"')
    expect(header).toContain('style="width:25%"')
    // Its X is in the list, not the header.
    expect(header).not.toContain('title="Cancel"')
    // A running job keeps the bar.
    fake.state.jobs = [job('running', 0.42)]
    expect(parts(render(ExportStrip), 'export').header).toContain('title="Running: render running — 42%"')
  })

  /*
   * Round 2, item 11: with the strip shut, "Only between the marks" is out of
   * sight, so the header says the export is only the marked part, when it is.
   */
  const withMarks = (rangeIn: number | null, rangeOut: number | null): void => {
    const project = fake.initial.project as { clips: unknown[] }
    fake.state.project = { ...project, clips: [{ id: 'c1', assetId: 'a1', trackId: 'v1', start: 0, duration: 150, inPoint: 0 }] }
    fake.state.rangeIn = rangeIn
    fake.state.rangeOut = rangeOut
  }

  it('closed, with marks that cut the export: the header says marks only', () => {
    withMarks(0, 30)
    const { header, body } = parts(render(ExportStrip), 'export')
    expect([...header.matchAll(/>marks only</g)]).toHaveLength(1)
    expect(body).not.toContain('marks only')
    // Open, the box itself says it: not the header.
    fake.state.exportOpen = true
    expect(parts(render(ExportStrip), 'export').header).not.toContain('marks only')
  })

  it('leaves the words out while the header’s bar is shown: the bar takes their room in the column', () => {
    withMarks(0, 30)
    expect(parts(render(ExportStrip), 'export').header).toContain('>marks only<')
    // An export under way.
    fake.state.jobs = [job('running', 0.42)]
    const running = parts(render(ExportStrip), 'export').header
    expect(running).toContain('role="progressbar"')
    expect(running).not.toContain('marks only')
    // One waiting behind another kind of job shows the bar too.
    fake.state.jobs = [job('queued', 0)]
    expect(parts(render(ExportStrip), 'export').header).not.toContain('marks only')
    // One being prepared.
    fake.state.jobs = []
    fake.state.exportPreparing = { ...preparing, stage: 'cards', done: 1, total: 4 }
    const prepared = parts(render(ExportStrip), 'export').header
    expect(prepared).toContain('role="progressbar"')
    expect(prepared).not.toContain('marks only')
    // Done: the words are back.
    fake.state.exportPreparing = null
    fake.state.jobs = [job('done', 1)]
    expect(parts(render(ExportStrip), 'export').header).toContain('>marks only<')
  })

  it('says nothing about the marks when they cover the whole edit, or there are none', () => {
    withMarks(0, 150)
    expect(parts(render(ExportStrip), 'export').header).not.toContain('marks only')
    withMarks(null, null)
    expect(parts(render(ExportStrip), 'export').header).not.toContain('marks only')
    // Marks that enclose nothing are refused at the press, not announced.
    withMarks(60, 60)
    expect(parts(render(ExportStrip), 'export').header).not.toContain('marks only')
  })

  /*
   * Round 2, item 13: an export's row says how far it is, never ffmpeg's bare
   * speed; the other kinds of row keep what they put there.
   */
  it('shows an export’s percentage, not its speed, and other rows their own words', () => {
    fake.state.exportOpen = true
    fake.state.jobs = [job('running', 0.4, { speed: '1.23x' })]
    const exported = parts(render(ExportStrip), 'export').body
    expect(exported).toMatch(/>40%/)
    expect(exported).not.toContain('1.23x')
    fake.state.jobs = [job('running', 0.4, { presetId: 'ingest', speed: '2.1 MB/s' })]
    expect(parts(render(ExportStrip), 'export').body).toContain('2.1 MB/s')
  })

  /*
   * Round 2, item 7: '+ Save current' opens a name field in the strip (its
   * own state, so the census clicks it open); none is drawn before the click,
   * and window.prompt, which Electron does not answer, is gone.
   */
  it('draws no name field until + Save current is pressed, and asks through no prompt', () => {
    fake.state.exportOpen = true
    const { body } = parts(render(ExportStrip), 'export')
    expect(body).toContain('+ Save current')
    expect(body).not.toContain('aria-label="Name these settings"')
  })

  it('says nothing about a cancelled last export', () => {
    fake.state.jobs = [job('cancelled', 0.2)]
    const { header } = parts(render(ExportStrip), 'export')
    expect(header).not.toContain('progressbar')
    expect(header).not.toMatch(/>(?:Done|Failed)</)
  })
})

describe('OUTPUT, rendered', () => {
  it('closed: says what the file will be, and keeps its body mounted and hidden', () => {
    const html = render(OutputStrip)
    const { header, bodyTag, body } = parts(html, 'output')
    expect(bodyTag).toMatch(/class="hidden"/)
    expect(header).toContain('30 fps · -14 LUFS · captions on')
    expect(header).toContain('>OUTPUT<')
    for (const inBody of ['Frame rate', 'Loudness', 'Captions', 'Reset edits']) {
      expect(body, inBody).toContain(inBody)
    }
  })

  it('open: the line gives way to the settings themselves', () => {
    fake.state.outputOpen = true
    const { header, bodyTag, body } = parts(render(OutputStrip), 'output')
    expect(bodyTag).not.toMatch(/\bhidden\b/)
    expect(header).not.toContain('captions on')
    expect(header).toContain('title="Hide the output settings"')
    expect(body).toContain('Frame rate')
  })
})
