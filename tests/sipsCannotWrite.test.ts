import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { whenSipsCannotWrite } from './integration/sipsCannotWrite'

/*
 * The real HEIC test must not pass CI by skipping (Round 6 item 2, follow-up):
 * a sips that cannot write is a failure on CI's Mac, a skip anywhere else.
 */
describe('a sips that cannot write', () => {
  it('fails the test on CI’s Mac', () => {
    expect(whenSipsCannotWrite({ GITHUB_ACTIONS: 'true' }, 'darwin')).toBe('fail')
  })

  it('skips it on a Mac outside CI (the agent sandbox), and on Windows and Linux even on CI', () => {
    expect(whenSipsCannotWrite({}, 'darwin')).toBe('skip')
    expect(whenSipsCannotWrite({ GITHUB_ACTIONS: 'true' }, 'win32')).toBe('skip')
    expect(whenSipsCannotWrite({ GITHUB_ACTIONS: 'true' }, 'linux')).toBe('skip')
  })

  it('the HEIC test asks it at its one place, with the process’s own env and platform, and both sips steps go through it', () => {
    const source = readFileSync(join(__dirname, 'integration/importHeic.int.test.ts'), 'utf8').replace(/\r\n/g, '\n')
    expect([...source.matchAll(/whenSipsCannotWrite\(process\.env, process\.platform\) === 'fail'/g)]).toHaveLength(1)
    expect([...source.matchAll(/return cannotWrite\(`sips could not write/g)]).toHaveLength(2)
    expect([...source.matchAll(/ctx\.skip\(\)/g)]).toHaveLength(1)
  })
})
