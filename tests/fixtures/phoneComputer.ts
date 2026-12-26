import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi } from 'vitest'
import type { PhoneStatus } from '@shared/phone'
import type { BestParts } from '@shared/talk'
import { asksIn } from '@shared/talkAsk'
import { createPhone, type Phone, type PhoneDeps } from '../../src/main/phone'
import type { Power } from '../../src/main/phone/awake'
import { DISK, type PhoneDisk, type PhoneFile } from '../../src/main/phone/store'
import { acquireLock } from '../../src/main/sidecar/lock'
import { fakeReader, type FakeReader } from './phoneTalk'
import { KEY, PretendTelegram, type Person } from './pretendTelegram'

/*
 * One computer with 3dit on it, a folder of its own and a pretend Telegram on
 * the other side: opened, closed, and killed between any two steps.
 *
 * Time is vitest's (`useClock`), the disk is real.
 */

export function useClock(at = new Date(2026, 11, 28, 9, 0, 0)): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'], now: at })
}

/** Locks being taken: the one thing the phone waits for that is the disk's and not the clock's. */
let locking = 0
/** Turns of the real loop, and as many as the disk needs. */
async function turns(n: number): Promise<void> {
  for (let i = 0; i < n || locking > 0; i++) await new Promise((resolve) => setImmediate(resolve))
}

/** `ms` go by. */
export async function pass(ms: number, step = 500): Promise<void> {
  await turns(3)
  for (let left = ms; left > 0; left -= step) {
    await vi.advanceTimersByTimeAsync(Math.min(step, left))
    await turns(1)
  }
}

/** Until it is so, and no longer than `most`. */
export async function until(so: () => boolean, most = 120_000, step = 250): Promise<void> {
  await turns(3)
  for (let gone = 0; !so(); gone += step) {
    if (gone >= most) throw new Error(`not so after ${most / 1000} s: ${so.toString()}`)
    await vi.advanceTimersByTimeAsync(step)
    await turns(2)
  }
}

export interface Battery extends Power {
  battery: boolean
  held: Set<number>
}
export function battery(): Battery {
  let n = 0
  const power: Battery = {
    battery: false,
    held: new Set(),
    onBattery: () => power.battery,
    hold: () => (power.held.add(++n), n),
    letGo: (id) => void power.held.delete(id)
  }
  return power
}

/** A copy of 3dit that is running. */
export interface Copy {
  phone: Phone
  status: () => PhoneStatus
  /** Every status the page was told, and every line of the log. */
  told: PhoneStatus[]
  log: string[]
  /** Ends it between two steps: nothing it still does reaches the disk or Telegram. */
  kill: () => void
  /** The steps it has made. */
  steps: () => number
}

const made: string[] = []
export function removeComputers(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}

export class Computer {
  /** userData; the phone's folder is in it, beside a neighbour's. */
  readonly home = mkdtempSync(join(tmpdir(), 'forge-phone-'))
  readonly dir = join(this.home, 'phone')
  readonly power = battery()
  readonly alive = new Set<number>()
  best: BestParts = { replayed: [], laughed: [] }
  digits = '482913'
  private pid = 100

  constructor(
    readonly telegram = new PretendTelegram(),
    readonly reader: FakeReader = fakeReader()
  ) {
    made.push(this.home)
  }

  /** `dieAt`: the step it is killed at, before that step is done. `asksSystem`: which programs run is the system's to say, not `alive`'s. */
  open({ asksSystem, lock = acquireLock, ...over }: Partial<PhoneDeps> & { asksSystem?: boolean } = {}, dieAt = Infinity): Copy {
    const pid = ++this.pid
    this.alive.add(pid)
    let steps = 0
    let dead = false
    const gone = new AbortController()
    const never = <T>(): Promise<T> => new Promise<T>(() => undefined)
    const kill = (): void => {
      dead = true
      gone.abort()
      this.alive.delete(pid)
    }
    const step = (): void => {
      if (!dead && ++steps >= dieAt) kill()
      if (dead) throw Object.assign(new Error('killed'), { code: 'EIO' })
    }
    // Not waited for until it is on the platter: some thousands of writes, on a Windows runner.
    const base: PhoneDisk = over.disk ?? { ...DISK, write: (path, text) => writeFileSync(path, text) }
    const disk: PhoneDisk = {
      read: (path) => (step(), base.read(path)),
      write: (path, text) => (step(), base.write(path, text), step()),
      rename: (from, to) => (step(), base.rename(from, to), step()),
      exists: (path) => (step(), base.exists(path)),
      makeDir: (path) => (step(), base.makeDir(path)),
      remove: (path) => (step(), base.remove(path), step())
    }
    const alive = async <T>(run: () => Promise<T>): Promise<T> => {
      try {
        step()
      } catch {
        return never<T>()
      }
      const got = await run().then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      )
      try {
        step()
      } catch {
        return never<T>()
      }
      if ('error' in got) throw got.error
      return got.value
    }
    const told: PhoneStatus[] = []
    const log: string[] = []
    const phone = createPhone({
      dir: this.dir,
      open: true,
      fetch: (input, init = {}) => alive(() => this.telegram.fetch(input, { ...init, signal: AbortSignal.any([gone.signal, ...(init.signal ? [init.signal] : [])]) })),
      reader: {
        readTalk: (id, o) => alive(() => this.reader.readTalk(id, o)),
        whoAnswers: () => this.reader.whoAnswers(),
        startJob: async () => {
          const job = await alive(() => this.reader.startJob())
          return {
            who: job.who,
            wish: (t, text, signal) => alive(() => job.wish(t, text, signal)),
            points: (t, signal) => alive(() => job.points(t, signal)),
            answer: (t, q, o) => alive(() => job.answer(t, q, o)),
            subject: (t, q, signal) => alive(() => job.subject(t, q, signal))
          }
        }
      },
      asksIn,
      bestParts: () => this.best,
      power: this.power,
      changed: (status) => void (dead || told.push(status)),
      log: (line) => void (dead || log.push(line)),
      // A test's own lock is waited for like the usual one: it is the disk's too, and slow on a Windows runner.
      lock: async (root, fs, o) => {
        locking++
        try {
          return await lock(root, fs, { ...o, pid, settle: async () => undefined, ...(asksSystem ? {} : { isAlive: (other: number) => this.alive.has(other) }) })
        } finally {
          locking--
        }
      },
      newDigits: () => this.digits,
      ...over,
      disk
    })
    return { phone, status: phone.status, told, log, kill, steps: () => steps }
  }

  /** Closed in good order. */
  close(copy: Copy): void {
    copy.phone.stop()
    copy.kill()
  }

  /** From nothing to a phone that has heard how it works. */
  async connected(copy: Copy, person: Person): Promise<void> {
    void copy.phone.connect(KEY)
    await until(() => copy.status().is === 'digits')
    person.send(this.digits)
    await until(() => person.heard.length > 0)
    await until(() => this.file()?.waiting.length === 0)
  }

  file(): PhoneFile | null {
    const path = join(this.dir, 'phone.json')
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as PhoneFile) : null
  }

  /** Every file under userData. */
  files(at = this.home, under = ''): string[] {
    return readdirSync(at).flatMap((name) => {
      const path = join(at, name)
      return statSync(path).isDirectory() ? this.files(path, `${under}${name}/`) : [`${under}${name}`]
    })
  }
}

/** What a person heard, message by message, by its first line. */
export const firstLines = (person: Person): string[] => person.heard.map((m) => m.text.split('\n')[0].replaceAll('\u2060', ''))
