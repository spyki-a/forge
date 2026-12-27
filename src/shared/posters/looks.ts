import type { PosterLook } from './types'

/** The three sets of colours that are there to be picked, the look a first list has among them: the posters the owner approved (`colours.jpg`, 2026-12-26). */
export const LOOKS: readonly { id: string; name: string; colours: Required<Pick<PosterLook, 'paper' | 'accent' | 'ink' | 'light'>> }[] = [
  { id: 'print', name: 'Print', colours: { paper: '#f2e6c8', accent: '#e5281e', ink: '#14110f', light: '#faf4e2' } },
  { id: 'cobalt', name: 'Cobalt', colours: { paper: '#ebe7dc', accent: '#2442e6', ink: '#0f1230', light: '#f8f6ef' } },
  { id: 'garden', name: 'Garden', colours: { paper: '#f6cdd2', accent: '#0f6a4a', ink: '#0f1f19', light: '#fdeef0' } }
]

/** Printed dots, medium, and the big word in tall capitals. */
export const FIRST_LOOK: PosterLook = { id: 'dots', ...LOOKS[0].colours, dot: 0.0118, letters: 'capitals' }

/** What a dot may be, as a share of the canvas's shorter side: under it a phone shows only grey, over it a face is no face. */
export const DOT_LEAST = 0.004
export const DOT_MOST = 0.04
