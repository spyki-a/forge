import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * Every link action reaches yt-dlp through the ONE link tool (src/main/ipc.ts,
 * src/main/ingest/fresh.ts; docs/PRODUCT.md §7, item 1): that is what makes
 * "a stale copy is fetched again first, and a failure in yt-dlp itself fetches
 * a newer one" true of all four — the download job, a link's details, its
 * captions, and "Transcribe with Whisper". The tool's own tests build it
 * themselves, so they cannot see ipc.ts handing an action something else
 * (a plain `ensureYtDlp`, say) and the action silently no longer refreshing.
 * This reads ipc.ts. Every anchor is counted, over every site.
 */

const ipc = readFileSync(join(__dirname, '..', 'src', 'main', 'ipc.ts'), 'utf8')

/** The text of `const linkTool = createLinkTool({ … })`, to its closing line. */
function linkToolBlock(): string {
  const opens = [...ipc.matchAll(/const linkTool = createLinkTool\(\{/g)]
  expect(opens).toHaveLength(1)
  const at = opens[0].index!
  const end = ipc.indexOf('\n})\n', at)
  expect(end).toBeGreaterThan(at)
  return ipc.slice(at, end)
}

describe('every link action runs yt-dlp through the one link tool', () => {
  it('ensureYtDlp is called only inside the link tool: once to find, once to refresh', () => {
    const block = linkToolBlock()
    const all = [...ipc.matchAll(/ensureYtDlp\(/g)]
    const inside = [...block.matchAll(/ensureYtDlp\(/g)]
    expect(all).toHaveLength(2)
    expect(inside).toHaveLength(2)
    expect(block).toMatch(/find: async \(onMessage, signal\) => choiceOf\(await ensureYtDlp\(onMessage, \{ signal \}\)\)/)
    expect(block).toMatch(/ensureYtDlp\(onMessage, \{ refresh: true, signal, \.\.\.\(why === 'stale' \? \{ retry: STALE_REFRESH_RETRY \} : \{\}\) \}\)/)
  })

  it('the download job runs its work through linkTool.use', () => {
    const uses = [...ipc.matchAll(/linkTool\.use\(/g)]
    expect(uses).toHaveLength(1)
    expect(ipc).toMatch(/downloaded = await linkTool\.use\(/)
  })

  it('a link’s details and its captions are handed the link tool, at every site', () => {
    for (const name of ['metaHandler', 'captionsHandler']) {
      const calls = [...ipc.matchAll(new RegExp(`${name}\\(([^)]*)\\)`, 'g'))]
      expect(calls.length, name).toBeGreaterThan(0)
      for (const call of calls) expect(call[1], name).toBe('linkRuns, linkTool')
    }
  })

  it('Transcribe with Whisper is handed the link tool, at every site', () => {
    const calls = [...ipc.matchAll(/listenHandler\(/g)]
    const handed = [...ipc.matchAll(/listenHandler\(linkRuns, \{\s*findTool: linkTool,/g)]
    expect(calls.length).toBeGreaterThan(0)
    expect(handed).toHaveLength(calls.length)
  })
})
