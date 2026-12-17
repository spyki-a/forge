import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLeaving, queuesBusy, secondLaunch, stopQueues, waitForSaveReply, type Leaving } from '../src/main/leaving'
import { JobQueue } from '../src/main/queue'
import { CancelledError } from '../src/main/ffmpeg/run'
import type { LeaveAnswer } from '@shared/leaveWords'

/*
 * Leaving the app (the polish audit's round 1: items 4, 5, 7, 8, 9 and 15),
 * through src/main/leaving.ts with fake hands. The fake plays Electron's part:
 * closing the window runs the window's 'close' (leaving.onClose) and, when it
 * is let through, 'closed'; app.quit() runs 'before-quit' (onBeforeQuit) and,
 * when that is let through, closes the window and ends the run. On Windows
 * the last window closing quits the app, as window-all-closed does.
 */

type Asked = 'take' | 'busy' | 'save'

class Fake {
  readonly log: string[] = []
  readonly state = { recording: false, dirty: false, projectId: 'p1' as string | null }
  busy = false
  window = true
  quitted = false
  readonly bus = new EventEmitter()
  private readonly waiting = new Map<Asked | 'stopTake' | 'stopWork', (answer: unknown) => void>()
  /** Answer stopWork at once (the default), or hold it until answered. */
  holdStopWork = false
  /** Another window still lives (an export's hidden frame window): window-all-closed does not come on Windows. */
  otherWindow = false
  readonly leaving: Leaving

  constructor(readonly platform: NodeJS.Platform) {
    const ask =
      <T,>(name: Asked | 'stopTake' | 'stopWork') =>
      (): Promise<T> => {
        this.log.push(name === 'stopTake' || name === 'stopWork' ? name : `ask ${name}`)
        return new Promise<T>((resolve) => this.waiting.set(name, resolve as (answer: unknown) => void))
      }
    this.leaving = createLeaving({
      platform,
      hasWindow: () => this.window,
      closeWindow: () => this.close(),
      state: () => ({ ...this.state }),
      busy: () => this.busy,
      askTake: ask<boolean>('take'),
      stopTake: ask<boolean>('stopTake'),
      askBusy: ask<boolean>('busy'),
      askSave: ask<LeaveAnswer>('save'),
      requestSave: () => waitForSaveReply(this.bus, () => this.log.push('send save')),
      discardAutosave: async (id) => void this.log.push(`discard ${id}`),
      stopWork: () => {
        this.log.push('stopWork')
        return this.holdStopWork ? new Promise<void>((resolve) => this.waiting.set('stopWork', () => resolve())) : Promise.resolve()
      },
      quit: () => this.quit()
    })
  }

  /** The window's close button (or Cmd+W, or the guard closing it again). */
  close(): void {
    if (!this.window) return
    const ok = this.leaving.onClose()
    this.log.push(ok ? 'closed' : 'held')
    if (!ok) return
    this.window = false
    this.leaving.windowClosed()
    if (this.platform !== 'darwin' && !this.otherWindow) this.quit()
  }

  /** app.quit(): Cmd+Q, File > Quit, the Dock's Quit, or main's own. */
  quit(): void {
    const ok = this.leaving.onBeforeQuit()
    this.log.push(ok ? 'quit goes on' : 'quit held')
    if (!ok) return
    if (this.window) {
      if (!this.leaving.onClose()) return
      this.window = false
      this.leaving.windowClosed()
    }
    this.quitted = true
  }

  reopen(): void {
    this.leaving.windowCreated()
    this.window = true
  }

  answer(name: Asked | 'stopTake' | 'stopWork', value: unknown): void {
    const resolve = this.waiting.get(name)
    if (!resolve) throw new Error(`nothing is waiting on ${name}; log: ${this.log.join(', ')}`)
    this.waiting.delete(name)
    resolve(value)
  }

  pageSaved(ok: boolean): void {
    this.bus.emit('project:saved', {}, ok)
  }

  asked(name: Asked): number {
    return this.log.filter((line) => line === `ask ${name}`).length
  }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

afterEach(() => {
  vi.useRealTimers()
})

describe('closing the window', () => {
  for (const platform of ['darwin', 'win32'] as const) {
    it(`${platform}: with nothing to lose it closes and asks nothing`, () => {
      const f = new Fake(platform)
      f.close()
      expect(f.log[0]).toBe('closed')
      expect(f.log.filter((l) => l.startsWith('ask'))).toEqual([])
    })
  }

  it('Save waits for the page as long as its Save dialog is open (no timer), then closes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const f = new Fake('win32')
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'save')
    await settle()
    expect(f.log).toContain('send save')
    // Today's 20 s timer would have given up here and left the window open with nothing said.
    vi.advanceTimersByTime(60_000)
    await settle()
    expect(f.window).toBe(true)
    f.pageSaved(true)
    await settle()
    expect(f.window).toBe(false)
    expect(f.bus.listenerCount('project:saved')).toBe(0)
  })

  it('a Save not made (the dialog cancelled, the write failed) keeps the window, and the work', async () => {
    const f = new Fake('win32')
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'save')
    await settle()
    f.pageSaved(false)
    await settle()
    expect(f.window).toBe(true)
    expect(f.log).not.toContain('discard p1')
    // And the next press asks again.
    f.close()
    await settle()
    expect(f.asked('save')).toBe(2)
  })

  it("Don't Save deletes the project's autosave copy, then closes", async () => {
    const f = new Fake('darwin')
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.log).toEqual(['ask save', 'held', 'discard p1', 'closed'])
  })

  it("Don't Save deletes nothing for a project with no id", async () => {
    const f = new Fake('darwin')
    f.state.dirty = true
    f.state.projectId = null
    f.close()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
    expect(f.log.filter((l) => l.startsWith('discard'))).toEqual([])
  })

  it('Cancel keeps everything: no save, no delete, the window open', async () => {
    const f = new Fake('win32')
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'cancel')
    await settle()
    expect(f.window).toBe(true)
    expect(f.log).toEqual(['ask save', 'held'])
  })

  it('a second press while a question is on screen asks nothing more', async () => {
    const f = new Fake('win32')
    f.state.dirty = true
    f.close()
    f.close()
    await settle()
    expect(f.asked('save')).toBe(1)
    expect(f.log.filter((l) => l === 'held')).toHaveLength(2)
  })

  it('a second press while the page has not answered Save stops waiting and asks again; the late answer changes nothing', async () => {
    const f = new Fake('win32')
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'save')
    await settle()
    f.close()
    await settle()
    expect(f.asked('save')).toBe(2)
    expect(f.bus.listenerCount('project:saved')).toBe(0)
    // The first wait's answer comes late: nothing is listening, nothing closes.
    f.pageSaved(true)
    await settle()
    expect(f.window).toBe(true)
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
  })

  it('a page that is gone cannot answer Save: the window stays, and the next press closes once nothing is owed', async () => {
    const f = new Fake('win32')
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'save')
    await settle()
    // render-process-gone empties the menu state and disarms the wait.
    f.state.dirty = false
    f.leaving.pageGone()
    await settle()
    expect(f.window).toBe(true)
    expect(f.bus.listenerCount('project:saved')).toBe(0)
    f.close()
    expect(f.window).toBe(false)
  })

  it('a take is asked about first, stopped, and then the save question covers it', async () => {
    const f = new Fake('win32')
    f.state.recording = true
    f.close()
    await settle()
    f.answer('take', true)
    await settle()
    expect(f.log).toContain('stopTake')
    f.state.recording = false
    f.state.dirty = true
    f.answer('stopTake', true)
    await settle()
    expect(f.asked('save')).toBe(1)
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
  })

  it('a take: Cancel keeps the window and asks nothing else', async () => {
    const f = new Fake('win32')
    f.state.recording = true
    f.close()
    await settle()
    f.answer('take', false)
    await settle()
    expect(f.window).toBe(true)
    expect(f.log).toEqual(['ask take', 'held'])
  })
})

describe('an export or a download running', () => {
  it('a Mac window closed on its own asks nothing about it, and stops nothing', async () => {
    const f = new Fake('darwin')
    f.busy = true
    f.close()
    expect(f.window).toBe(false)
    expect(f.log).toEqual(['closed'])
  })

  it('a Mac window closed with changes asks only the save question', async () => {
    const f = new Fake('darwin')
    f.busy = true
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
    expect(f.asked('busy')).toBe(0)
    expect(f.log).not.toContain('stopWork')
    expect(f.quitted).toBe(false)
  })

  it('Windows: closing the window asks; Cancel keeps it running', async () => {
    const f = new Fake('win32')
    f.busy = true
    f.close()
    await settle()
    expect(f.asked('busy')).toBe(1)
    f.answer('busy', false)
    await settle()
    expect(f.window).toBe(true)
    expect(f.log).not.toContain('stopWork')
  })

  it('Windows: Quit stops the work and waits for its clean-up before the window closes; the quit that follows asks nothing', async () => {
    const f = new Fake('win32')
    f.busy = true
    f.holdStopWork = true
    f.close()
    await settle()
    f.answer('busy', true)
    await settle()
    expect(f.log).toContain('stopWork')
    expect(f.window).toBe(true)
    f.answer('stopWork', undefined)
    await settle()
    // The clean-up ran past its cap: a job still counts as running, and no second question comes.
    expect(f.window).toBe(false)
    expect(f.quitted).toBe(true)
    expect(f.asked('busy')).toBe(1)
  })

  it('Mac Cmd+Q asks, stops the work, closes and really quits, with one question', async () => {
    const f = new Fake('darwin')
    f.busy = true
    f.quit()
    await settle()
    expect(f.asked('busy')).toBe(1)
    f.answer('busy', true)
    await settle()
    expect(f.log.indexOf('stopWork')).toBeLessThan(f.log.indexOf('closed'))
    expect(f.quitted).toBe(true)
    expect(f.asked('busy')).toBe(1)
  })

  it('busy before the save question: Cancel there has saved and deleted nothing', async () => {
    const f = new Fake('win32')
    f.busy = true
    f.state.dirty = true
    f.close()
    await settle()
    expect(f.asked('busy')).toBe(1)
    expect(f.asked('save')).toBe(0)
    f.answer('busy', false)
    await settle()
    expect(f.log.filter((l) => l.startsWith('discard') || l === 'send save')).toEqual([])
    expect(f.window).toBe(true)
  })

  it("Cmd+Q over a Mac window's save question still asks about the work, and its Cancel keeps the autosave copy", async () => {
    const f = new Fake('darwin')
    f.busy = true
    f.state.dirty = true
    f.close()
    await settle()
    expect(f.asked('busy')).toBe(0)
    f.quit()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.asked('busy')).toBe(1)
    f.answer('busy', false)
    await settle()
    expect(f.log).not.toContain('discard p1')
    expect(f.window).toBe(true)
    expect(f.quitted).toBe(false)
  })

  it('a Mac with no window: the quit asks alone; Cancel stays, Quit stops the work and quits', async () => {
    const f = new Fake('darwin')
    f.busy = true
    f.close()
    expect(f.window).toBe(false)
    f.quit()
    f.quit()
    await settle()
    expect(f.asked('busy')).toBe(1)
    f.answer('busy', false)
    await settle()
    expect(f.quitted).toBe(false)
    f.quit()
    await settle()
    f.answer('busy', true)
    await settle()
    expect(f.log.indexOf('stopWork')).toBeGreaterThan(-1)
    expect(f.quitted).toBe(true)
    expect(f.asked('busy')).toBe(2)
  })
})

describe('a Mac quit with unsaved work (item 8)', () => {
  for (const answer of ['save', 'discard'] as const) {
    it(`${answer}: the window closes and the app really quits`, async () => {
      const f = new Fake('darwin')
      f.state.dirty = true
      f.quit()
      await settle()
      f.answer('save', answer)
      await settle()
      if (answer === 'save') {
        f.pageSaved(true)
        await settle()
      }
      expect(f.window).toBe(false)
      expect(f.quitted).toBe(true)
      expect(f.asked('save')).toBe(1)
    })
  }

  it('Cancel: the window and the app stay, and a later plain close does not quit', async () => {
    const f = new Fake('darwin')
    f.state.dirty = true
    f.quit()
    await settle()
    f.answer('save', 'cancel')
    await settle()
    expect(f.window).toBe(true)
    expect(f.quitted).toBe(false)
    f.close()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
    expect(f.quitted).toBe(false)
  })

  it('with nothing to lose, the quit goes straight on', () => {
    const f = new Fake('darwin')
    f.quit()
    expect(f.quitted).toBe(true)
    expect(f.log.filter((l) => l.startsWith('ask'))).toEqual([])
  })
})

describe('an approved quit really quits on every platform', () => {
  it("Windows: with an export's hidden window still alive, Quit closes the window and quits", async () => {
    const f = new Fake('win32')
    f.otherWindow = true
    f.busy = true
    f.close()
    await settle()
    f.answer('busy', true)
    await settle()
    expect(f.window).toBe(false)
    expect(f.quitted).toBe(true)
  })

  it('Windows: a close with unsaved work answered Discard quits though another window lives', async () => {
    const f = new Fake('win32')
    f.otherWindow = true
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
    expect(f.quitted).toBe(true)
  })

  it('Windows: Cancel neither closes nor quits', async () => {
    const f = new Fake('win32')
    f.otherWindow = true
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'cancel')
    await settle()
    expect(f.window).toBe(true)
    expect(f.quitted).toBe(false)
  })

  it('Mac: Cmd+Q with unsaved work answered Discard quits even when closing the window alone would not', async () => {
    const f = new Fake('darwin')
    f.otherWindow = true
    f.state.dirty = true
    f.quit()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
    expect(f.quitted).toBe(true)
  })

  it('Mac: Cmd+W with unsaved work answered Discard closes the window and does not quit', async () => {
    const f = new Fake('darwin')
    f.otherWindow = true
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
    expect(f.quitted).toBe(false)
    expect(f.log).not.toContain('quit goes on')
  })
})

describe('a window made again (item 9)', () => {
  it('a Mac window closed and opened from the Dock asks again', async () => {
    const f = new Fake('darwin')
    f.state.dirty = true
    f.close()
    await settle()
    f.answer('save', 'discard')
    await settle()
    expect(f.window).toBe(false)
    f.reopen()
    f.close()
    await settle()
    expect(f.window).toBe(true)
    expect(f.asked('save')).toBe(2)
    // And Cmd+Q asks too.
    f.answer('save', 'cancel')
    await settle()
    f.quit()
    await settle()
    expect(f.asked('save')).toBe(3)
  })
})

describe('waitForSaveReply', () => {
  it('answers the first reply, true only for true, and leaves no listener', async () => {
    const bus = new EventEmitter()
    let sent = 0
    const wait = waitForSaveReply(bus, () => sent++)
    expect(sent).toBe(1)
    expect(bus.listenerCount('project:saved')).toBe(1)
    bus.emit('project:saved', {}, 'yes')
    expect(await wait.promise).toBe(false)
    expect(bus.listenerCount('project:saved')).toBe(0)
    const again = waitForSaveReply(bus, () => sent++)
    bus.emit('project:saved', {}, true)
    expect(await again.promise).toBe(true)
    expect(bus.listenerCount('project:saved')).toBe(0)
  })

  it('disarm answers false and removes the listener; a later reply is ignored', async () => {
    const bus = new EventEmitter()
    const wait = waitForSaveReply(bus, () => undefined)
    wait.disarm()
    expect(await wait.promise).toBe(false)
    expect(bus.listenerCount('project:saved')).toBe(0)
  })
})

describe('stopping the exports and downloads', () => {
  /** A queue whose one job runs until cancelled, and is marked cancelled only once `cleanup` is let go. */
  function slowQueue(cleanup: Promise<void> | null): JobQueue {
    return new JobQueue(() => {
      let reject: (err: unknown) => void = () => undefined
      const promise = new Promise<void>((_resolve, r) => {
        reject = r
      })
      return {
        promise,
        cancel: () => {
          if (cleanup) void cleanup.then(() => reject(new CancelledError()))
        }
      }
    }, 1)
  }
  const job = { presetId: 'test', input: '/a.mp4', params: {} } as never

  it('is busy while a job is queued or running', () => {
    const q = slowQueue(null)
    expect(queuesBusy([q])).toBe(false)
    q.add(job)
    expect(queuesBusy([q])).toBe(true)
  })

  it('waits for the clean-up, not just the cancel', async () => {
    let release: () => void = () => undefined
    const cleanup = new Promise<void>((resolve) => {
      release = resolve
    })
    const q = slowQueue(cleanup)
    q.add(job)
    q.add(job)
    let done = false
    const stopping = stopQueues([q], 60_000).then(() => {
      done = true
    })
    await settle()
    expect(done).toBe(false)
    release()
    await stopping
    expect(done).toBe(true)
    expect(q.list().map((j) => j.status)).toEqual(['cancelled', 'cancelled'])
  })

  it('gives up at its cap when a clean-up never ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const q = slowQueue(null)
    q.add(job)
    let done = false
    void stopQueues([q], 5_000).then(() => {
      done = true
    })
    await settle()
    vi.advanceTimersByTime(4_999)
    await settle()
    expect(done).toBe(false)
    vi.advanceTimersByTime(1)
    await settle()
    expect(done).toBe(true)
  })
})

describe('a second launch', () => {
  it('makes a window when there is none, restores a minimised one, and otherwise brings it forward', () => {
    expect(secondLaunch(null)).toBe('create')
    expect(secondLaunch({ minimized: true })).toBe('restore')
    expect(secondLaunch({ minimized: false })).toBe('focus')
  })
})
