import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactNode } from 'react'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { json3Kind, transcriptFromTracks } from '@shared/ingest/captions'
import type { IngestRequest, LinkMeta } from '@shared/ingest/args'
import type { LinkClip } from '@shared/ingest/linkClip'
import type { MediaAsset } from '@shared/timeline'
import type { Job } from '@shared/types'
import { PLAIN_LINK_AGE, plainError } from '@shared/errorText'

/*
 * A link's Clip download, followed to its end (fine-tuning Round 6, item 6).
 * Before, the line said "Clipping" for ever after Clip download was pressed:
 * landed, failed, stopped from EXPORT or finished under another project, and
 * the button came back only through Add another clip.
 *
 * The real store with a fake bridge (main's start and collect), driven the way
 * the window drives it: `setJobs` with the job's status as main broadcasts it.
 * The fold-out's words are rendered with the store as a plain selector over
 * the real store's state (as tests/renderer/ingestPanel.test.tsx does), so
 * the lines read are the ones drawn. Its own file, so the store's module-level
 * record of failures already reported starts empty, and job ids never repeat.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})

const { useEditor, linkClipView } = await import('../../src/renderer/src/store')
const { LinkWords, CLIP_RUNNING, CLIP_FAILED, CLIP_STOPPED, CLIP_ELSEWHERE, FILE_CLIPPED } = await import('../../src/renderer/src/components/tools/LinkTranscript')

const URL = 'https://www.youtube.com/watch?v=MadeUpTalk7'
const LINK = parseLink(URL)!
const LINK_KEY = linkCacheKey(LINK)
const KEYS = ['en', 'en-orig']
const FPS = 30

function json3(): unknown {
  const line = (tStartMs: number, words: string[]): unknown => ({
    tStartMs,
    dDurationMs: 3000,
    wWinId: 1,
    segs: words.map((w, k) => (k === 0 ? { utf8: w, acAsrConf: 0 } : { utf8: ` ${w}`, tOffsetMs: k * 400, acAsrConf: 0 }))
  })
  return {
    wireMagic: 'pb3',
    events: [{ tStartMs: 0, dDurationMs: 60_000, id: 1 }, line(10_000, ['alpha', 'bravo', 'charlie.']), line(20_000, ['lima', 'mike', 'november.'])]
  }
}

const meta: LinkMeta = {
  id: 'MadeUpTalk7',
  title: 'A made-up talk',
  duration: 60,
  language: 'en',
  chapters: [],
  heatmap: null,
  channel: 'Made-up channel',
  uploader: 'Made-up uploader',
  webpage_url: LINK.url
}

let started: { id: string; request: IngestRequest; clip: LinkClip | null }[] = []
/** Never reset: a job id is never used twice in this file. */
let serial = 0

function asset(id: string): MediaAsset {
  return { id, path: `/downloads/${id}.mp4`, name: 'A made-up talk', kind: 'video', durationFrames: 30, width: 1920, height: 1080, fps: FPS, hasVideo: true, hasAudio: true, size: 1 }
}

beforeEach(() => {
  started = []
  vi.stubGlobal('window', {
    forge: {
      ingestMeta: async () => meta,
      ingestCaptions: async (_url: string, language: string) => {
        const read = KEYS.map((key) => ({ key, kind: json3Kind(json3())!, json: json3() }))
        return {
          linkKey: LINK_KEY,
          keys: KEYS,
          tracks: read.map(({ key, kind }) => ({ key, kind, path: `/userData/url/${LINK_KEY}/${LINK_KEY}.captions.${key}.json3` })),
          transcript: transcriptFromTracks(read, `url:${LINK_KEY}`, language)
        }
      },
      startIngest: async (request: IngestRequest, clip?: LinkClip | null) => {
        const id = `job-${++serial}`
        started.push({ id, request, clip: clip ?? null })
        return { id, presetId: 'ingest', status: 'queued' }
      },
      collectIngest: async (jobId: string) => {
        const job = started.find((s) => s.id === jobId)!
        return { path: `/downloads/${jobId}.mp4`, asset: asset(`asset-${jobId}`), cached: false, approximateRange: false, requestedRange: job.request.range ?? null, stems: null, link: job.clip }
      },
      ingestCaptionTrack: async (_linkKey: string, key: string) => ({ key, kind: json3Kind(json3())!, json: json3() })
    }
  })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()
const job = (id: string, status: Job['status'], error?: string): Job => ({ id, presetId: 'ingest', status, ...(error ? { error } : {}) }) as Job
const AGE_RAW = "Error invoking remote method 'ingest:start': YtDlpExitError: Sign in to confirm your age. This video may be inappropriate for some users. Use --cookies-from-browser or --cookies for the authentication."

/* ------------------------------------------------------------ the walk */

interface Host {
  type: string
  props: Record<string, unknown>
}

function hosts(node: ReactNode, out: Host[] = []): Host[] {
  if (Array.isArray(node)) {
    for (const child of node) hosts(child as ReactNode, out)
    return out
  }
  if (!isValidElement(node)) return out
  const props = node.props as Record<string, unknown> & { children?: ReactNode }
  const type = node.type as unknown
  if (typeof type === 'string') {
    out.push({ type, props })
    return hosts(props.children, out)
  }
  if (typeof type === 'function') {
    if ((type as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent) return out
    return hosts((type as (p: unknown) => ReactNode)(props), out)
  }
  const inner = (type as { type?: unknown } | null)?.type
  if (typeof inner === 'function') return hosts((inner as (p: unknown) => ReactNode)(props), out)
  if (typeof type === 'object' && type !== null) return out
  return hosts(props.children, out)
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map((n) => textOf(n as ReactNode)).join('')
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

const panel = (): Host[] => hosts(createElement(LinkWords))
const clipButton = (): Host | undefined => panel().find((h) => h.type === 'button' && textOf(h.props.children as ReactNode).trim() === 'Clip download')
const addAnother = (): Host | undefined => panel().find((h) => h.type === 'button' && textOf(h.props.children as ReactNode).trim() === 'Add another clip')
/** The Clip download's line as drawn: its text, or null when none is. */
const line = (): string | null => {
  const found = panel().filter((h) => h.props['data-link-clip'] !== undefined)
  expect(found.length).toBeLessThanOrEqual(1)
  return found.length ? textOf(found[0].props.children as ReactNode).trim() : null
}
const reason = (): string | null => {
  const found = panel().find((h) => h.props['data-link-clip-reason'] !== undefined)
  return found ? textOf(found.props.children as ReactNode).trim() : null
}

/** Get transcript, rows 4 and 5 picked, Clip download pressed: the job's id. */
async function clipDownload(): Promise<string> {
  state().setIngest({ url: URL })
  await state().getTranscript()
  expect(state().urlSource?.status).toBe('ready')
  state().setUrlRun({ from: 3, to: 4 })
  await state().clipItFromLink()
  return started.at(-1)!.id
}

describe('Clip download’s line follows its job', () => {
  it('running after the press: "Clipping." with no dash, Add another clip, no Clip download', async () => {
    const id = await clipDownload()
    expect(state().urlSource?.clipJob).toEqual({ id, state: 'running' })
    expect(line()).toBe(CLIP_RUNNING)
    expect(CLIP_RUNNING).toBe('Clipping. It lands on the timeline when the download is done.')
    expect(line()).not.toContain('—')
    expect(clipButton()).toBeUndefined()
    expect(addAnother()).toBeTruthy()
  })

  it('landed: the clip’s id kept, "It is on the timeline." while it is there; after an undo, Clip download is back and works', async () => {
    const id = await clipDownload()
    state().setJobs([job(id, 'done')])
    await vi.waitFor(() => expect(state().urlSource?.clipJob?.state).toBe('landed'))
    const placed = state().project.clips.find((c) => c.assetId === `asset-${id}`)
    expect(placed).toBeTruthy()
    expect(state().urlSource?.clipJob?.clipId).toBe(placed!.id)
    expect(linkClipView(state().urlSource!, state().project.clips)).toBe('landed')
    expect(line()).toBe(FILE_CLIPPED)
    expect(clipButton()).toBeUndefined()

    state().undo()
    expect(state().project.clips.some((c) => c.id === placed!.id)).toBe(false)
    expect(linkClipView(state().urlSource!, state().project.clips)).toBe('none')
    expect(line()).toBeNull()
    const again = clipButton()
    expect(again).toBeTruthy()
    ;(again!.props.onClick as () => void)()
    await vi.waitFor(() => expect(state().urlSource?.clipJob?.state).toBe('running'))
    expect(started).toHaveLength(2)
    expect(state().urlSource?.clipJob).toEqual({ id: started[1].id, state: 'running' })
  })

  it('failed: the button back, the reason stored already plain and drawn under the line, the notice said once', async () => {
    const id = await clipDownload()
    state().setJobs([job(id, 'failed', AGE_RAW)])
    const after = state().urlSource
    expect(after?.clipped).toBe(false)
    expect(after?.clipJob).toEqual({ id, state: 'failed', error: plainError(AGE_RAW) })
    expect(after?.clipJob?.error).toBe(PLAIN_LINK_AGE)
    expect(after?.clipJob?.error).not.toMatch(/invok|remote method|Error|--cookies/)
    // setJobs runs many times a second: the same failed job again changes nothing more and says nothing more.
    state().setJobs([job(id, 'failed', AGE_RAW)])
    expect(state().urlSource).toBe(after)
    expect(state().notices.filter((n) => n.text === PLAIN_LINK_AGE)).toHaveLength(1)

    expect(line()).toBe(CLIP_FAILED)
    expect(CLIP_FAILED).toBe('The clip did not download. Press Clip download to try again.')
    expect(reason()).toBe(PLAIN_LINK_AGE)
    const button = clipButton()
    expect(button).toBeTruthy()
    expect(button!.props.disabled).toBe(false)
    expect(addAnother()).toBeUndefined()
  })

  it('stopped from EXPORT: says stopped, not failed, no notice, the button back', async () => {
    const id = await clipDownload()
    state().setJobs([job(id, 'cancelled')])
    expect(state().urlSource?.clipped).toBe(false)
    expect(state().urlSource?.clipJob).toEqual({ id, state: 'stopped' })
    expect(state().notices).toEqual([])
    expect(line()).toBe(CLIP_STOPPED)
    expect(CLIP_STOPPED).toBe('The clip download was stopped. Press Clip download to start it again.')
    expect(reason()).toBeNull()
    expect(clipButton()).toBeTruthy()
  })

  it('finished under another project: its line and Add another clip, nothing placed here', async () => {
    const id = await clipDownload()
    useEditor.setState((s) => ({ pendingIngests: { ...s.pendingIngests, [id]: { ...s.pendingIngests[id], projectId: 'p-elsewhere' } } }))
    await state().collectIngest(id)
    expect(state().project.clips).toEqual([])
    expect(state().urlSource?.clipJob).toEqual({ id, state: 'other-project' })
    expect(line()).toBe(CLIP_ELSEWHERE)
    expect(CLIP_ELSEWHERE).toBe('It finished under another project, so it was not placed here.')
    expect(clipButton()).toBeUndefined()
    expect(addAnother()).toBeTruthy()
  })

  it('a Full download with the words shown is never followed as a Clip download (Round 6, item 7 sends it words too)', async () => {
    state().setIngest({ url: URL })
    await state().getTranscript()
    const id = (await state().startIngest())!
    expect(started[0].clip).not.toBeNull()
    expect(state().urlSource?.clipJob ?? null).toBeNull()
    state().setJobs([job(id, 'failed', AGE_RAW)])
    expect(state().urlSource?.clipJob ?? null).toBeNull()
    expect(line()).toBeNull()
  })

  it('Add another clip clears it, and the old job’s end then changes nothing', async () => {
    const id = await clipDownload()
    state().addAnotherClip()
    expect(state().urlSource?.clipJob ?? null).toBeNull()
    state().setJobs([job(id, 'failed', AGE_RAW)])
    expect(state().urlSource?.clipJob ?? null).toBeNull()
    expect(state().urlSource?.clipped).toBe(false)
    expect(line()).toBeNull()
  })

  it('only the latest Clip download is followed: an earlier one’s late end leaves the new one running', async () => {
    const first = await clipDownload()
    state().setJobs([job(first, 'cancelled')])
    state().setUrlRun({ from: 0, to: 1 })
    await state().clipItFromLink()
    const second = started.at(-1)!.id
    expect(second).not.toBe(first)
    expect(state().urlSource?.clipJob).toEqual({ id: second, state: 'running' })
    state().setJobs([job(first, 'failed', AGE_RAW)])
    expect(state().urlSource?.clipJob).toEqual({ id: second, state: 'running' })
    expect(line()).toBe(CLIP_RUNNING)
  })

  it('landed while Get transcript was reading again: its Stop puts the record back as it now stands, landed, not running', async () => {
    const id = await clipDownload()
    // Get transcript again for the same link, its captions held: the box's record is the fresh one, with no clipJob.
    let answer: (value: unknown) => void = () => undefined
    const forge = (window as unknown as { forge: Record<string, unknown> }).forge
    const realCaptions = forge.ingestCaptions as (url: string, language: string) => Promise<unknown>
    forge.ingestCaptions = (url: string, language: string) => new Promise((done) => (answer = () => done(realCaptions(url, language))))
    const pressed = state().getTranscript()
    await vi.waitFor(() => expect(state().urlSource?.status).toBe('captions'))
    // The Clip download lands meanwhile.
    state().setJobs([job(id, 'done')])
    await vi.waitFor(() => expect(state().project.clips.some((c) => c.assetId === `asset-${id}`)).toBe(true))
    state().stopTranscript()
    expect(state().urlSource?.clipJob?.state).toBe('landed')
    expect(line()).toBe(FILE_CLIPPED)
    answer(undefined)
    await pressed
    expect(state().urlSource?.clipJob?.state).toBe('landed')
  })

  it('an earlier Clip download’s end while Get transcript reads again leaves the record Stop puts back on the latest one, running', async () => {
    const first = await clipDownload()
    state().addAnotherClip()
    state().setUrlRun({ from: 0, to: 1 })
    await state().clipItFromLink()
    const second = started.at(-1)!.id
    expect(second).not.toBe(first)
    expect(state().urlSource?.clipJob).toEqual({ id: second, state: 'running' })
    // Get transcript again, its captions held: the record Stop would put back holds the second job, running.
    let answer: (value: unknown) => void = () => undefined
    const forge = (window as unknown as { forge: Record<string, unknown> }).forge
    const realCaptions = forge.ingestCaptions as (url: string, language: string) => Promise<unknown>
    forge.ingestCaptions = (url: string, language: string) => new Promise((done) => (answer = () => done(realCaptions(url, language))))
    const pressed = state().getTranscript()
    await vi.waitFor(() => expect(state().urlSource?.status).toBe('captions'))
    // The FIRST job fails meanwhile: it is not the record's job.
    state().setJobs([job(first, 'failed', AGE_RAW)])
    state().stopTranscript()
    expect(state().urlSource?.clipJob).toEqual({ id: second, state: 'running' })
    expect(line()).toBe(CLIP_RUNNING)
    answer(undefined)
    await pressed
  })

  it('is not saved: the project file holds no clipJob', async () => {
    const id = await clipDownload()
    state().setJobs([job(id, 'done')])
    await vi.waitFor(() => expect(state().urlSource?.clipJob?.state).toBe('landed'))
    expect(JSON.stringify(state().project)).not.toContain('clipJob')
  })
})
