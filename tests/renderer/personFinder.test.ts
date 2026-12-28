import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PEOPLE_MODEL_NOT_DOWNLOADED, type PeopleModelProgress } from '@shared/peopleModel'
import { PLAIN_NO_NETWORK } from '@shared/errorText'
import { createPersonFinder, type PersonFinderState } from '../../src/renderer/src/personFinder'

/* The person finder's press in the store: what the page shows of it, and that it is fetched by a press and by nothing else. */
type State = PersonFinderState & { shelfTool: string | null; notify: (message: string, tone?: 'info' | 'error', now?: (s: PersonFinderState) => string | null) => void }
let state: State
let said: string[]
/** What the last message says by now; null: it is over. */
let now: () => string | null
let here: number
/** What the end of each fetch was told as. */
let over: boolean[]
let asked: { download?: boolean }[]
let answer: (request: { download?: boolean }) => Promise<{ present: boolean; bytes: number }>
let tell: (update: PeopleModelProgress) => void
let listening = 0
let stopped = 0

beforeEach(() => {
  ;[said, asked, over, here, listening, stopped] = [[], [], [], 0, 0, 0]
  answer = async ({ download }) => ({ present: download === true, bytes: 249_537 })
  vi.stubGlobal('window', {
    forge: {
      peopleModel: (request: { download?: boolean }) => {
        asked.push(request)
        return answer(request)
      },
      cancelPeopleModel: async () => void stopped++,
      onPeopleModelProgress: (cb: typeof tell) => {
        listening++
        tell = cb
        return () => listening--
      }
    }
  })
  state = { shelfTool: 'narration', notify: (message, _, is) => void (said.push(message), (now = () => is!(state))) } as Partial<State> as State
  Object.assign(state, createPersonFinder({ get: () => state, set: (patch) => Object.assign(state, patch), ended: (is) => (over.push(is), is && here++) }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('asks without fetching, and is unknown while nobody answers', async () => {
  await state.askPersonFinder()
  expect([asked, state.personModel]).toEqual([[{}], { present: false, bytes: 249_537 }])
  answer = async () => Promise.reject(new Error('There is no AI helper'))
  await state.askPersonFinder()
  expect([state.personModel, said]).toEqual([null, []])
})

it('a press fetches it once, shows how far it is, and has what was printed whole looked at again', async () => {
  let done = (): void => undefined
  answer = () => new Promise((go) => (done = () => go({ present: true, bytes: 249_537 })))
  const first = state.getPersonFinder()
  void state.getPersonFinder()
  tell({ progress: 0.4 })
  expect([asked, state.personFetch, here]).toEqual([[{ download: true }], { progress: 0.4 }, 0])
  done()
  await first
  expect([state.personModel?.present, state.personFetch, state.personFailed, here, listening, said]).toEqual([true, null, false, 1, 0, []])
})

it('one that did not come says so on the page, and why; a press after it begins anew', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  answer = async () => Promise.reject(new Error('getaddrinfo ENOTFOUND storage.googleapis.com'))
  await state.getPersonFinder()
  expect([state.personFailed, state.personFetch, here, said, now()]).toEqual([true, null, 0, [PLAIN_NO_NETWORK], PLAIN_NO_NETWORK])
  answer = async () => ({ present: false, bytes: 249_537 })
  await state.getPersonFinder()
  expect([state.personFailed, said.length]).toEqual([true, 1])
  // With the page closed nobody reads its line.
  state.shelfTool = null
  await state.getPersonFinder()
  expect(said[1]).toBe(PEOPLE_MODEL_NOT_DOWNLOADED)
  answer = async () => ({ present: true, bytes: 249_537 })
  expect(now()).toBe(PEOPLE_MODEL_NOT_DOWNLOADED)
  const again = state.getPersonFinder()
  // The message that it did not come goes with the press that fetches it: it stayed, under the finder that was there.
  expect(now()).toBeNull()
  await again
  expect([state.personFailed, here, now()]).toEqual([false, 1, null])
})

it('its X stops it, and says nothing', async () => {
  state.stopPersonFinder()
  expect(stopped).toBe(0)
  let refuse = (_: Error): void => undefined
  answer = () => new Promise((_, no) => (refuse = no))
  const press = state.getPersonFinder()
  state.stopPersonFinder()
  refuse(new Error("Error invoking remote method 'vision:peopleModel': Error: Cancelled"))
  await press
  expect([stopped, state.personFailed, state.personFetch, said, over]).toEqual([1, false, null, [], [false]])
})
