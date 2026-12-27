/**
 * Milliseconds of work this process has done, for a test that says how long a
 * piece of code may take. The clock on the wall also counts the time other
 * programs had: with the machine seven times overbooked, 0.6 s of work read
 * as 13 s and a good build looked broken (2026-12-27).
 */
export function ownTime(): number {
  const { user, system } = process.cpuUsage()
  return (user + system) / 1000
}
