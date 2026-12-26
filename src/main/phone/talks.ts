import { readdirSync, statSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import type { Talk, TalkPoint } from '@shared/talk'
import { DISK, type PhoneDisk } from './store'

/**
 * The words of the videos read for the phone, one file each in
 * `userData/phone/talks/`: the last 20 asked about, and none that was not asked
 * about for 30 days. Each file's own time is when it was last asked about.
 */

export const TALKS_MAX = 20
const DAYS_30 = 30 * 86_400_000

export interface KeptTalk {
  talk: Talk
  /** The key points, the small ones among them; null until an AI has given some. */
  points: TalkPoint[] | null
}

/**
 * How the points of a file were made, written beside them. Those of another way
 * are made anew, the words are kept. The first way, one point for five minutes
 * or a chapter, wrote nothing.
 */
const POINTS_WAY = 2

export interface Talks {
  get: (id: string) => KeptTalk | null
  put: (kept: KeptTalk) => void
  sweep: () => void
  /** Nothing is written after this. */
  close: () => void
}

/*
 * A FILE THAT IS DAMAGED ANYWHERE IS NOT THERE: its link is read again. Taken for
 * a talk it would fail at every message about it, or worse: with one time that
 * is missing, or is 1e999, it is cut into parts for ever. Where even a list is
 * missing, the look at it throws, which is a no as well.
 */
const isText = (value: unknown): boolean => typeof value === 'string'
/** Seconds into a video, which are never a million. */
const isTime = (value: unknown): boolean => typeof value === 'number' && Math.abs(value) < 1e6
const timed = (stretch: { start: number; end: number }): boolean => isTime(stretch.start) && isTime(stretch.end)
const isWhole = ({ talk, points }: KeptTalk): boolean =>
  [talk.title, talk.channel].every(isText) &&
  isTime(talk.length) &&
  talk.lines.length > 0 &&
  talk.lines.every((line) => timed(line) && isText(line.text)) &&
  talk.chapters.every((chapter) => timed(chapter) && isText(chapter.name)) &&
  talk.replays.every((part) => timed(part) && Number.isFinite(part.value)) &&
  talk.laughs.every(isTime) &&
  talk.claps.every(isTime) &&
  (points === null || points.every((point) => timed(point) && isText(point.words) && [point.name, point.say].every((words) => words === null || isText(words))))

const ID = /^[A-Za-z0-9_-]{11}$/
const isTalk = (name: string): boolean => name.endsWith('.json') && ID.test(name.slice(0, -5))

export function createTalks(dir: string, disk: PhoneDisk = DISK): Talks {
  let closed = false
  /** The one in use: a question reads no file, and is answered though the disk is full. */
  let held: KeptTalk | null = null
  const at = (id: string): string => join(dir, `${id}.json`)

  const touch = (id: string): void => utimesSync(at(id), new Date(), new Date())
  const quietly = (run: () => void): void => {
    try {
      run()
    } catch {
      // A talk is read again from its link; nothing here is worth a stop.
    }
  }

  function sweep(): void {
    if (closed) return
    quietly(() => {
      const kept: { name: string; asked: number }[] = []
      for (const name of readdirSync(dir)) {
        if (isTalk(name)) kept.push({ name, asked: statSync(join(dir, name)).mtimeMs })
        else disk.remove(join(dir, name))
      }
      kept.sort((a, b) => b.asked - a.asked)
      for (const [i, one] of kept.entries()) if (i >= TALKS_MAX || Date.now() - one.asked > DAYS_30) disk.remove(join(dir, one.name))
    })
  }

  return {
    get: (id) => {
      if (closed || !ID.test(id)) return null
      if (held?.talk.id !== id) {
        held = null
        quietly(() => {
          const raw = JSON.parse(disk.read(at(id))) as KeptTalk & { way?: number }
          // The id as well: "abcDEF12345" and "ABCdef12345" are two videos and, on both systems' disks, one file.
          if (raw.talk.v === 1 && raw.talk.id === id && isWhole(raw)) held = { talk: raw.talk, points: raw.way === POINTS_WAY ? raw.points : null }
        })
      }
      if (held) quietly(() => touch(id))
      return held
    },
    put: (kept) => {
      if (closed || !ID.test(kept.talk.id)) return
      held = kept
      quietly(() => {
        disk.makeDir(dir)
        const temp = `${at(kept.talk.id)}.tmp`
        disk.write(temp, JSON.stringify({ ...kept, way: POINTS_WAY }))
        disk.rename(temp, at(kept.talk.id))
        touch(kept.talk.id)
      })
      sweep()
    },
    sweep,
    close: () => {
      closed = true
      held = null
    }
  }
}
