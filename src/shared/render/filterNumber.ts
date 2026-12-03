/**
 * A number for filter text, and only ever a number.
 *
 * The plan writes values from the project into ffmpeg's filtergraph, and a
 * project can come from anyone. A field that is a number by its TYPE is a
 * string at run time if the file says so, and pasted into the graph a string
 * like `0,metadata=mode=print:file=…` adds filters of its own: the security
 * review (B3) had ffmpeg write a file of an attacker's choosing that way,
 * through `rotate=` and `aresample=`. The loader now makes such a field a
 * number (project/sanitize.ts); this is the second lock, at the place the
 * text is written: whatever arrives, what comes out is a finite JavaScript
 * number, whose text is digits, a sign, a point and an exponent — never a
 * comma, a colon, a bracket or a letter.
 */
export function filterNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return Number.isFinite(fallback) ? fallback : 0
}
