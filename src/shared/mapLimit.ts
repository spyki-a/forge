/**
 * `Promise.allSettled(items.map(fn))` with at most `limit` running at once,
 * the results in the items' own order (POLISH.md Round 6 item 5). A drop of
 * 300 files used to start 300 ffprobes together; the import's probes run 8 at
 * a time now, and its still conversions (sharp, sips) 4, for libvips' memory.
 * A rejection stays in its own slot and stops nothing else. Pure.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i], i) }
      } catch (reason) {
        results[i] = { status: 'rejected', reason }
      }
    }
  }
  const workers = Math.max(1, Math.min(Math.floor(limit) || 1, items.length))
  await Promise.all(Array.from({ length: items.length === 0 ? 0 : workers }, worker))
  return results
}
