import { describe, expect, it, vi } from 'vitest'
import { ciNote } from './integration/output'

/*
 * ciNote (tests/integration/output.ts): one annotation line on GitHub
 * Actions, so a passing test on the Windows runner can say what it measured;
 * nothing anywhere else.
 */
describe('ciNote', () => {
  it('prints one notice line on GitHub Actions, its title and text made safe', () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      const line = ciNote('Export Held:File', 'rename gave\nEPERM at 100%', { GITHUB_ACTIONS: 'true' })
      expect(line).toBe('::notice title=export-held-file::rename gave EPERM at 100')
      expect(said).toHaveBeenCalledTimes(1)
      expect(said.mock.calls[0][0]).toBe(line)
      expect(ciNote('t', 'x'.repeat(400), { GITHUB_ACTIONS: 'true' })).toHaveLength('::notice title=t::'.length + 300)
    } finally {
      said.mockRestore()
    }
  })

  it('does nothing off GitHub Actions', () => {
    const said = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    try {
      expect(ciNote('t', 'x', {})).toBeNull()
      expect(said).not.toHaveBeenCalled()
    } finally {
      said.mockRestore()
    }
  })
})
