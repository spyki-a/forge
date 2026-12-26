import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import {
  CLEARING,
  CLEAR_ALL_IN_USE,
  CLEAR_FAILED,
  CLEAR_FILES,
  CLEAR_NOTHING,
  CLEAR_THEM,
  CLEAR_WAITS_EXPORT,
  CLEAR_WAITS_PREVIEW,
  FILES_MEASURING,
  FILES_NOT_MEASURED,
  FILES_TITLE,
  HELPER_ON_ITS_PAGE,
  KEEP_THEM,
  KEPT_ROWS,
  KEPT_WORDS,
  WORKING_WORDS,
  clearQuestion,
  type AppFilesSizes,
  type ClearAnswer
} from '@shared/appFiles'
import type { Job, JobStatus } from '@shared/types'
import { cardPage } from './cardPage'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * Files 3dit made (components/settings/FilesSection.tsx) over the real store:
 * the sizes, and the Clear that only a person's two presses can make. What it
 * takes is main's: tests/appFiles.test.ts.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
const { useEditor } = await import('../../src/renderer/src/store')
const { FilesSection } = await import('../../src/renderer/src/components/settings/FilesSection')

const MB = 1024 * 1024
const GB = 1024 * MB
const sizes = (bytes = 1.2 * GB, free = bytes): AppFilesSizes => ({
  working: { bytes, free },
  kept: {
    downloads: { bytes: 4.8 * GB, folder: '/Users/a/Library/Application Support/3dit/downloads' },
    split: { bytes: 310 * MB, folder: 'C:\\Users\\a\\AppData\\Roaming\\3dit\\stems' },
    recordings: { bytes: 0, folder: null },
    pictures: { bytes: 96 * MB, folder: null }
  }
})

let answer: AppFilesSizes
let cleared: () => Promise<ClearAnswer>
let page = cardPage()
const forge = {
  measureFiles: vi.fn(async (..._none: unknown[]) => answer),
  clearFiles: vi.fn((..._none: unknown[]) => cleared()),
  revealPath: vi.fn(async (_path: string) => undefined)
}

beforeEach(() => {
  answer = sizes()
  cleared = async () => ({ kind: 'cleared', freed: 1.2 * GB, sizes: sizes(0) })
  for (const spy of Object.values(forge)) spy.mockClear()
  page = cardPage()
  vi.stubGlobal('window', { ...page.window, forge })
  vi.stubGlobal('navigator', { platform: 'MacIntel' })
  useEditor.setState(useEditor.getInitialState())
})
afterEach(() => vi.unstubAllGlobals())

const settle = async (m: Mounted): Promise<void> => {
  await new Promise((done) => setTimeout(done, 0))
  m.render()
}
const open = async (): Promise<Mounted> => {
  const m = mountTree(createElement(FilesSection))
  await settle(m)
  return m
}
const words = (m: Mounted): string => {
  m.render()
  return m.all().filter((el) => ['h3', 'p'].includes(String(el.type)) || 'data-files-row' in el.props).map((el) => wordsOf(el)).join('\n')
}
const button = (m: Mounted, says: string): El | undefined => {
  m.render()
  return m.all().find((el) => el.type === 'button' && wordsOf(el) === says)
}
/** A press as the browser makes it: a greyed button takes none, and the second click of a double may be dropped before it lands. */
const press = async (m: Mounted, says: string, detail = 1): Promise<boolean> => {
  const at = button(m, says)
  if (!at) throw new Error(`no "${says}" on the page`)
  if (at.props.disabled || !page.press(detail)) return false
  fire(m, at, 'onClick', { detail })
  await settle(m)
  return true
}
const row = (m: Mounted, id: string): string => {
  m.render()
  const found = m.all().filter((el) => el.props['data-files-row'] === id)
  expect(found, id).toHaveLength(1)
  return wordsOf(found[0])
}
const asking = (m: Mounted): boolean => {
  m.render()
  return m.all().some((el) => 'data-files-ask' in el.props)
}
const job = (presetId: string, status: JobStatus): Job => ({ id: `${presetId}-${status}`, presetId, input: '', inputName: '', output: '', params: {}, status, progress: 0, speed: null, error: null, startedAt: null, finishedAt: null })

describe('the sizes', () => {
  it('says it is measuring, then each size, once: the working files, the four kept rows and what each is for', async () => {
    const m = mountTree(createElement(FilesSection))
    for (const id of ['working', ...KEPT_ROWS]) expect(row(m, id)).toContain(FILES_MEASURING)
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(true)
    await settle(m)
    expect(words(m)).toBe(
      [
        FILES_TITLE,
        'Working files · 1.2 GBClear',
        WORKING_WORDS,
        'Downloads from links · 4.8 GBShow in Finder',
        'Split vocals and music · 310 MBShow in Finder',
        'Voice recordings · none yet',
        'Pictures for your projects · 96 MB',
        KEPT_WORDS,
        HELPER_ON_ITS_PAGE
      ].join('\n')
    )
    expect(forge.measureFiles.mock.calls).toEqual([[]])
    expect(forge.clearFiles).not.toHaveBeenCalled()
  })

  it('shows a row’s own folder where the system keeps it, in the system’s words, and only of a row with one', async () => {
    vi.stubGlobal('navigator', { platform: 'Win32' })
    const m = await open()
    const shows = m.all().filter((el) => 'data-files-show' in el.props)
    expect(shows.map((el) => [el.props['data-files-show'], wordsOf(el)])).toEqual([['downloads', 'Show in Explorer'], ['split', 'Show in Explorer']])
    fire(m, shows[1], 'onClick', { detail: 1 })
    expect(forge.revealPath.mock.calls).toEqual([[answer.kept.split.folder]])
  })

  it('sizes that cannot be read say so, and leave nothing to press but the way to the AI helper', async () => {
    forge.measureFiles.mockImplementationOnce(() => {
      throw new Error('The app bridge did not load')
    })
    const m = await open()
    expect(words(m)).toBe([FILES_TITLE, FILES_NOT_MEASURED, HELPER_ON_ITS_PAGE].join('\n'))
    expect(m.all().filter((el) => el.type === 'button').map((el) => wordsOf(el))).toEqual(['Open AI helper'])
  })

  it('goes to the AI helper’s page for the AI helper’s files', async () => {
    const m = await open()
    useEditor.getState().openSettingsAt('security')
    await press(m, 'Open AI helper')
    expect(useEditor.getState().settingsPage).toBe('helper')
    // That page has Remove where this press stood.
    expect(page.press(2)).toBe(false)
  })
})

describe('Clear', () => {
  it('asks first, with what would go now and not when the page opened; Keep them asks main for nothing', async () => {
    const m = await open()
    answer = sizes(900 * MB, 800 * MB)
    await press(m, CLEAR_FILES)
    expect(words(m)).toContain(clearQuestion(800 * MB))
    // The one that asked stands greyed over its question.
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(true)
    await press(m, KEEP_THEM)
    expect(asking(m)).toBe(false)
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(false)
    expect(forge.clearFiles).not.toHaveBeenCalled()
  })

  it('the question is brought into view: at the foot of a long page it opened below what is seen', async () => {
    const m = await open()
    await press(m, CLEAR_FILES)
    const box = m.all().filter((el) => 'data-files-ask' in el.props)
    expect(box).toHaveLength(1)
    const scrollIntoView = vi.fn()
    ;(box[0].props.ref as (el: unknown) => void)({ scrollIntoView })
    expect(scrollIntoView.mock.calls).toEqual([[{ block: 'nearest' }]])
  })

  it('Clear them clears once, with nothing of the page’s, says what went and what stays, and shows the new size', async () => {
    let done = (_: ClearAnswer): void => undefined
    cleared = () => new Promise((resolve) => (done = resolve))
    const m = await open()
    await press(m, CLEAR_FILES)
    await press(m, CLEAR_THEM)
    expect(forge.clearFiles.mock.calls).toEqual([[]])
    // Nothing else to press while it goes.
    expect([button(m, CLEARING), button(m, KEEP_THEM), button(m, CLEAR_FILES)].map((el) => el?.props.disabled)).toEqual([true, true, true])
    done({ kind: 'cleared', freed: 1.1 * GB, sizes: sizes(40 * MB, 0) })
    await settle(m)
    expect(asking(m)).toBe(false)
    expect(words(m)).toContain('Cleared 1.1 GB. 40 MB is in use and stays.')
    expect(row(m, 'working')).toBe('Working files · 40 MBClear')
  })

  it('after all of it: what went, and nothing more to clear', async () => {
    const m = await open()
    await press(m, CLEAR_FILES)
    await press(m, CLEAR_THEM)
    expect(words(m)).toContain('Cleared 1.2 GB.')
    expect(words(m)).not.toContain(CLEAR_NOTHING)
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(true)
  })

  it('is greyed with no working files, and says there are none', async () => {
    answer = sizes(0)
    const m = await open()
    expect(words(m)).toContain(CLEAR_NOTHING)
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(true)
  })

  it('with all of them used just now there is no question, and it says why', async () => {
    answer = sizes(40 * MB, 0)
    const m = await open()
    await press(m, CLEAR_FILES)
    expect(asking(m)).toBe(false)
    expect(words(m)).toContain(CLEAR_ALL_IN_USE)
    // A little later they are not.
    answer = sizes(40 * MB)
    await press(m, CLEAR_FILES)
    expect(asking(m)).toBe(true)
    expect(words(m)).not.toContain(CLEAR_ALL_IN_USE)
  })

  it.each([['preview', CLEAR_WAITS_PREVIEW], ['export', CLEAR_WAITS_EXPORT]] as const)('main’s no for %s is said, and Clear is there to press again', async (what, says) => {
    cleared = async () => ({ kind: 'busy', with: what })
    const m = await open()
    await press(m, CLEAR_FILES)
    await press(m, CLEAR_THEM)
    expect(words(m)).toContain(says)
    expect(row(m, 'working')).toBe('Working files · 1.2 GBClear')
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(false)
  })

  it('a Clear that fails says so in plain words, never its own', async () => {
    cleared = () => Promise.reject(new Error("Error invoking remote method 'files:clear': EACCES, unlink '/Users/a/x'"))
    const m = await open()
    await press(m, CLEAR_FILES)
    await press(m, CLEAR_THEM)
    expect(words(m)).toContain(CLEAR_FAILED)
    expect(words(m)).not.toMatch(/EACCES|\/Users/)
  })

  it('a double-click asks and no more: its second click does not land on Clear them, or on what the question uncovers', async () => {
    const m = await open()
    await press(m, CLEAR_FILES)
    expect(await press(m, CLEAR_THEM, 2)).toBe(false)
    expect(forge.clearFiles).not.toHaveBeenCalled()
    await press(m, KEEP_THEM)
    expect(page.press(2)).toBe(false)
    await press(m, CLEAR_FILES)
    await press(m, CLEAR_THEM)
    expect(page.press(2)).toBe(false)
    expect(forge.clearFiles).toHaveBeenCalledTimes(1)
  })
})

describe('an export', () => {
  const preparing = { id: '0123456789ab', name: 'Bride.mp4', stage: 'cards' as const, done: 3, total: 12 }
  const EXPORTS: [string, () => void][] = [
    ['being prepared', () => useEditor.setState({ exportPreparing: preparing })],
    ['waiting', () => useEditor.setState({ jobs: [job('render', 'done'), job('render', 'queued')] })],
    ['running', () => useEditor.setState({ jobs: [job('render', 'running')] })]
  ]

  it.each(EXPORTS)('%s: Clear is greyed and says why, and comes back when it ends', async (_how, begin) => {
    const m = await open()
    begin()
    expect(words(m)).toContain(CLEAR_WAITS_EXPORT)
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(true)
    // Its size still stands.
    expect(row(m, 'working')).toContain('1.2 GB')
    useEditor.setState({ exportPreparing: null, jobs: [job('render', 'done')] })
    expect(words(m)).not.toContain(CLEAR_WAITS_EXPORT)
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(false)
  })

  it.each(EXPORTS)('%s after the question was asked: it goes, and does not come back by itself', async (_how, begin) => {
    const m = await open()
    await press(m, CLEAR_FILES)
    expect(asking(m)).toBe(true)
    begin()
    expect(asking(m)).toBe(false)
    useEditor.setState({ exportPreparing: null, jobs: [] })
    expect(asking(m)).toBe(false)
  })

  it.each(EXPORTS)('%s between the question and its press, or while it is measured: nothing is asked of main', async (_how, begin) => {
    const m = await open()
    await press(m, CLEAR_FILES)
    const them = button(m, CLEAR_THEM)!
    begin()
    // The press was on its way when the export began: the page has not been drawn again.
    ;(them.props.onClick as (e: unknown) => void)({ detail: 1 })
    await settle(m)
    expect(forge.clearFiles).not.toHaveBeenCalled()

    useEditor.setState({ exportPreparing: null, jobs: [] })
    m.render()
    forge.measureFiles.mockImplementationOnce(async () => {
      begin()
      return answer
    })
    await press(m, CLEAR_FILES)
    expect(asking(m)).toBe(false)
    useEditor.setState({ exportPreparing: null, jobs: [] })
    expect(asking(m)).toBe(false)
  })

  it('a download, an analysis and the AI helper’s install hold nothing', async () => {
    useEditor.setState({ jobs: [job('ingest', 'running'), job('reframe', 'queued'), job('helper', 'running'), job('render', 'failed'), job('render', 'cancelled')] })
    const m = await open()
    expect(button(m, CLEAR_FILES)?.props.disabled).toBe(false)
    expect(words(m)).not.toContain(CLEAR_WAITS_EXPORT)
  })
})
