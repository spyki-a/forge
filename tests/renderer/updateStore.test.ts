import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DOWNLOAD_PAGE, DOWNLOAD_PAGE_PREFIX, UPDATE_NOT_CHECKED, type UpdateCheck } from '@shared/update'
import { PLAIN_TOO_SLOW } from '@shared/errorText'

/*
 * The store's side of the update notice (src/renderer/src/store.ts): what
 * main hands the page is read as a stranger's before the bar or the row
 * shows it (readUpdateFound), Later hides the bar and tells main, and Check
 * now asks main once and shows its answer, or a failure in plain words.
 */

const bridge = vi.hoisted(() => ({
  answer: { kind: 'newest' } as UpdateCheck | Error,
  checks: 0,
  laters: [] as unknown[][],
  notices: [] as unknown[]
}))

vi.stubGlobal('window', {
  forge: {
    checkUpdate: async () => {
      bridge.checks++
      if (bridge.answer instanceof Error) throw bridge.answer
      return bridge.answer
    },
    updateLater: async (...args: unknown[]) => {
      bridge.laters.push(args)
    },
    // Main's saved switch: the last one handed over, on until then.
    updateState: async () => ({ version: '0.1.0-beta.2', notice: bridge.notices.length ? bridge.notices[bridge.notices.length - 1] : true }),
    setUpdateNotice: async (on: boolean) => {
      bridge.notices.push(on)
      return on
    }
  }
})

const { useEditor } = await import('../../src/renderer/src/store')
const PAGE = `${DOWNLOAD_PAGE_PREFIX}download/mac`

beforeEach(() => {
  bridge.answer = { kind: 'newest' }
  bridge.checks = 0
  bridge.laters = []
  bridge.notices = []
  useEditor.setState({ updateOffer: null, updateCheck: { kind: 'idle' }, updateInfo: null })
})

describe('the bar’s notice', () => {
  it('is read as a stranger’s: a page not the owner’s own becomes the fixed download page, a bad version shows nothing', () => {
    useEditor.getState().offerUpdate({ version: '0.1.0-beta.3', page: PAGE })
    expect(useEditor.getState().updateOffer).toEqual({ version: '0.1.0-beta.3', page: PAGE })
    useEditor.getState().offerUpdate({ version: '0.1.0-beta.3', page: 'https://evil.example/' })
    expect(useEditor.getState().updateOffer).toEqual({ version: '0.1.0-beta.3', page: DOWNLOAD_PAGE })
    useEditor.getState().offerUpdate({ version: 'soon', page: PAGE })
    expect(useEditor.getState().updateOffer).toBeNull()
  })

  it('Later hides the bar and tells main, naming no version', async () => {
    useEditor.getState().offerUpdate({ version: '0.1.0-beta.3', page: PAGE })
    await useEditor.getState().updateLater()
    expect(useEditor.getState().updateOffer).toBeNull()
    expect(bridge.laters).toEqual([[]])
  })
})

describe('Check now', () => {
  it('asks main once, and shows the newest or a newer version', async () => {
    await useEditor.getState().checkForUpdate()
    expect(useEditor.getState().updateCheck).toEqual({ kind: 'newest' })
    bridge.answer = { kind: 'newer', version: '0.1.0-beta.3', page: PAGE }
    await useEditor.getState().checkForUpdate()
    expect(useEditor.getState().updateCheck).toEqual({ kind: 'newer', found: { version: '0.1.0-beta.3', page: PAGE } })
    expect(bridge.checks).toBe(2)
  })

  it('a second press while a check runs asks nothing more', async () => {
    const first = useEditor.getState().checkForUpdate()
    await useEditor.getState().checkForUpdate()
    await first
    expect(bridge.checks).toBe(1)
  })

  it('an answer naming a page not the owner’s own gets the fixed download page; one with no version is a failure', async () => {
    bridge.answer = { kind: 'newer', version: '0.1.0-beta.3', page: 'https://evil.example/' }
    await useEditor.getState().checkForUpdate()
    expect(useEditor.getState().updateCheck).toEqual({ kind: 'newer', found: { version: '0.1.0-beta.3', page: DOWNLOAD_PAGE } })
    bridge.answer = { kind: 'newer', version: '<b>', page: PAGE } as UpdateCheck
    await useEditor.getState().checkForUpdate()
    expect(useEditor.getState().updateCheck).toEqual({ kind: 'failed', message: UPDATE_NOT_CHECKED })
  })

  it('a failure is a plain sentence, main’s own as it came through the channel', async () => {
    bridge.answer = new Error(`Error invoking remote method 'update:check': Error: ${PLAIN_TOO_SLOW}`)
    await useEditor.getState().checkForUpdate()
    expect(useEditor.getState().updateCheck).toEqual({ kind: 'failed', message: PLAIN_TOO_SLOW })
    bridge.answer = new Error("Error invoking remote method 'update:check': TypeError: fetch failed https://api.github.com/x 403")
    await useEditor.getState().checkForUpdate()
    const shown = useEditor.getState().updateCheck as { message: string }
    expect(shown.message).not.toMatch(/github|403|fetch/i)
  })

  it('the switch goes to main as on or off', async () => {
    await useEditor.getState().refreshUpdateInfo()
    await useEditor.getState().setUpdateNotice(false)
    expect(bridge.notices).toEqual([false])
    expect(useEditor.getState().updateInfo).toEqual({ version: '0.1.0-beta.2', notice: false })
  })

  it('pressed before main’s first answer, the switch then shows what main holds', async () => {
    expect(useEditor.getState().updateInfo).toBeNull()
    await useEditor.getState().setUpdateNotice(false)
    expect(bridge.notices).toEqual([false])
    expect(useEditor.getState().updateInfo).toEqual({ version: '0.1.0-beta.2', notice: false })
  })
})
