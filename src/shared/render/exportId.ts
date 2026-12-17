/**
 * One export's id, and the names its preparation writes under (Round 2, items
 * 2 and 16).
 *
 * Every press of Export draws its own cards and caption pictures before the
 * render is queued. They used to share one name per clip (`<clip>-export`)
 * and one caption folder, so a second export prepared while the first was
 * rendering rewrote the files the first one's ffmpeg was reading. Now each
 * press makes an id, the page writes the export's cards as `e-<id>-<n>` in
 * the title cache and its caption pictures in `caption-bake/<id>/`, and main
 * removes exactly those when the export ends, however it ends
 * (main/render/exportPrep.ts).
 *
 * The id reaches file names, so main checks it against `EXPORT_ID` at every
 * place it does (SECURITY.md §13 rule 3), and never joins it unchecked.
 */

/** 12 lowercase hex characters: what `newExportId` makes, and all main accepts. */
export const EXPORT_ID = /^[0-9a-f]{12}$/

export function isExportId(value: unknown): value is string {
  return typeof value === 'string' && EXPORT_ID.test(value)
}

/** A fresh id, made by the page at the press. */
export function newExportId(): string {
  const bytes = new Uint8Array(6)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The key an export's copy of a card is written under: `e-<id>-<n>`, where
 * `n` is the clip's place in the export's own walk of the clips
 * (`bakeForExport`). Unique within one export, short, and of the title
 * cache's key shape (project/sanitize.ts `isClipKey`).
 */
export const exportKey = (exportId: string, index: number): string => `e-${exportId}-${index}`

/** A name in the title cache that one export's preparation wrote: its id in group 1. */
export const EXPORT_CARD_NAME = /^e-([0-9a-f]{12})-(\d+)\.(png|seq)$/

/**
 * What the page hands the preparation's two loops (the cards', `bakeForExport`,
 * and the captions', `bakeCaptions`), so the Exports list can show how far
 * they are and its X can stop them (Round 2, item 9).
 *
 * `stopped` is asked between one card or picture and the next: one already
 * being drawn is finished first, so a stop is not instant.
 */
export interface PrepControl {
  stopped?: () => boolean
  progress?: (done: number, total: number) => void
}

/** Thrown by `bakeForExport` when the person stopped the preparation: never shown, the flow just ends. */
export class ExportStopped extends Error {
  constructor() {
    super('The export was stopped while it was being prepared')
    this.name = 'ExportStopped'
  }
}
