import type { ReactNode } from 'react'
import type { CardShape, Clip } from '@shared/timeline'
import { cardShape } from '@shared/render/cardShape'
import { useEditor } from '../store'
import { once } from './tools/shared'

/** The six drawings, 16 by 16, each filled, as the card is. */
const SHAPES: { kind: CardShape['kind'] | null; name: string; drawing: ReactNode }[] = [
  { kind: null, name: 'Card', drawing: <rect x="2" y="2" width="12" height="12" rx="1" /> },
  { kind: 'circle', name: 'Circle', drawing: <circle cx="8" cy="8" r="6.5" /> },
  { kind: 'round', name: 'Bar', drawing: <rect x="1" y="5.25" width="14" height="5.5" rx="2.75" /> },
  {
    kind: 'burst',
    name: 'Star',
    drawing: <path d={`M${Array.from({ length: 20 }, (_, i) => [Math.sin((i * Math.PI) / 10), -Math.cos((i * Math.PI) / 10)].map((v) => (8 + v * (i % 2 ? 5 : 7.5)).toFixed(2)).join(' ')).join('L')}Z`} />
  },
  { kind: 'brush', name: 'Brush', drawing: <path d="M1.2 4.4 10 3.8l5 .5-3.2 1 3.8.7-3.6.8 2.8 1-3.4.6 4 1.1-4.4.5 2.4 1.1L.9 12.1l.8-2-.9-1.9.9-1.9Z" /> },
  {
    kind: 'fade',
    name: 'Dots',
    drawing: [0.7, 1.1, 1.5, 1.9].map((r, row) => [3, 8, 13].map((x) => <circle key={`${row} ${x}`} cx={x} cy={2.4 + row * 3.7} r={r} />))
  }
]

/**
 * What a colour card is cut to: six small drawings, and the lit one is what it
 * is. No sliders: each has one good form, and a poster's own is kept while the
 * card is recoloured (store.ts `setCardShape`).
 */
export function CardShapeRow({ clip }: { clip: Clip }): ReactNode {
  const setCardShape = useEditor((s) => s.setCardShape)
  const is = cardShape(clip.solid?.shape)?.kind ?? null
  return (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 text-[10.5px] text-ink-400">Shape</span>
      <div className="flex flex-1 gap-1">
        {SHAPES.map(({ kind, name, drawing }) => (
          <button
            key={name}
            // The Shadow and Layout rows below come and go with it.
            onClick={once(() => setCardShape(clip.id, kind))}
            title={name}
            aria-label={name}
            aria-pressed={is === kind}
            className={`flex min-w-0 flex-1 items-center justify-center rounded py-1 ${
              is === kind ? 'bg-ink-700 text-ink-200' : 'bg-ink-800 text-ink-500 hover:bg-ink-700'
            }`}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true">
              {drawing}
            </svg>
          </button>
        ))}
      </div>
    </div>
  )
}
