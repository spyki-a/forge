/**
 * What tests/integration/importHeic.int.test.ts does when /usr/bin/sips cannot
 * write (fine-tuning Round 6, item 2, follow-up).
 *
 * In the agent sandbox sips cannot write at all (exit 13), so a local run
 * skips with a note. On CI's Mac runner a skip would make a green run say
 * nothing about the sips road, so there it is a failure: a green macos-15 run
 * means the conversion really ran. Windows and Linux have no sips, and skip.
 */
export function whenSipsCannotWrite(env: Record<string, string | undefined>, platform: string): 'fail' | 'skip' {
  return env.GITHUB_ACTIONS === 'true' && platform === 'darwin' ? 'fail' : 'skip'
}
