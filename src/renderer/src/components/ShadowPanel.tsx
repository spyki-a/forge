import { useRef, type ReactNode } from 'react'
import type { Clip } from '@shared/timeline'
import { GLOW, SHADOW, SHADOW_REACH, saneShadow, type ClipShadow } from '@shared/render/shadow'
import { stepStarts, writeInStep } from '../oneStep'
import { useEditor } from '../store'
import { Slider } from './Slider'

const CHOICES = [
  { kind: null, name: 'No shadow', title: 'No shadow and no glow' },
  { kind: 'shadow', name: 'Shadow', title: 'A soft shadow under this clip, so it lifts off what is behind it' },
  { kind: 'glow', name: 'Glow', title: 'A soft light round this clip' }
] as const

/**
 * A shadow under the clip or a glow round it, in the Trimmer dock under Rotate.
 *
 * One of the two at a time, each with the numbers it needs. Going from one to
 * the other and back keeps what was set for as long as the clip stays selected
 * (the dock draws this anew for another clip); the project holds only the one
 * in use.
 */
export function ShadowPanel({ clip }: { clip: Clip }): ReactNode {
  const setShadow = useEditor((s) => s.setShadow)
  const last = useRef<Record<ClipShadow['kind'], ClipShadow>>({ shadow: SHADOW, glow: GLOW })
  const shadow = saneShadow(clip.shadow)
  if (shadow) last.current[shadow.kind] = shadow

  /** Notches of a slider to the whole of the picture: its hundred is SHADOW_REACH of it. */
  const notch = 100 / SHADOW_REACH
  return (
    <>
      <div className="flex gap-1">
        {CHOICES.map(({ kind, name, title }) => {
          const on = (shadow?.kind ?? null) === kind
          return (
            <button
              key={name}
              title={title}
              aria-pressed={on}
              // One press is one choice: a double-click's second click, or a press on the one in use, is no step to undo.
              onClick={(e) => {
                if (e.detail < 2 && !on) setShadow(clip.id, kind ? last.current[kind] : undefined)
              }}
              className={`flex-1 rounded px-1.5 py-0.5 text-[10px] ${
                on ? 'bg-ink-700 text-ink-200' : 'bg-ink-800 text-ink-500 hover:bg-ink-700'
              }`}
            >
              {name}
            </button>
          )
        })}
      </div>
      {shadow && (
        <>
          {shadow.kind === 'glow' && (
            <div className="flex items-center gap-2">
              <span className="w-14 shrink-0 whitespace-nowrap text-[10.5px] text-ink-400">Glow colour</span>
              <input
                type="color"
                aria-label="Glow colour"
                value={shadow.color}
                {...stepStarts}
                onChange={(e) => writeInStep(e, () => setShadow(clip.id, { ...shadow, color: e.target.value }))}
                className="h-6 w-10 cursor-pointer rounded border border-ink-700 bg-ink-800"
              />
              <span className="font-mono text-[10px] text-ink-600">{shadow.color}</span>
            </div>
          )}
          <Slider
            label="Strength"
            value={Math.round(shadow.opacity * 100)}
            min={0}
            max={100}
            suffix="%"
            onChange={(v) => setShadow(clip.id, { ...shadow, opacity: v / 100 })}
          />
          <Slider
            label="Softness"
            value={Math.round(shadow.blur * notch)}
            min={shadow.kind === 'glow' ? 5 : 0}
            max={100}
            suffix=""
            onChange={(v) => setShadow(clip.id, { ...shadow, blur: v / notch })}
          />
          {shadow.kind === 'shadow' && (
            <Slider
              label="Distance"
              value={Math.round(shadow.y * notch)}
              min={0}
              max={100}
              suffix=""
              onChange={(v) => setShadow(clip.id, { ...shadow, y: v / notch })}
            />
          )}
          <p className="text-[9.5px] leading-snug text-ink-600">
            Seen round a clip that is smaller than the frame, or cut to a shape.
          </p>
        </>
      )}
    </>
  )
}
