import { type ReactNode } from 'react'
import { stepStarts, writeInStep } from '../oneStep'

/**
 * A labelled slider with its value beside it.
 *
 * Lifted out of the Inspector when the mask panel needed the same control:
 * a second copy is how two panels end up with sliders that look almost but not
 * quite alike, which is exactly the sort of thing that makes an app feel
 * assembled rather than designed.
 */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
  display
}: {
  label: string
  value: number
  min: number
  max: number
  /** Defaults to whole numbers, which is what most of these want. */
  step?: number
  suffix: string
  onChange: (value: number) => void
  /**
   * What to show beside the track instead of `value` + `suffix`.
   *
   * For a slider whose position is not the number people read — a level
   * fader moves in a curve and is read in dB. Optional, so every existing
   * slider is unchanged.
   */
  display?: string
}): ReactNode {
  return (
    <div className="flex items-center gap-2">
      {/* Never two rows: "Line spacing" is a hair wider than the column, and stands in the gap. */}
      <span className="w-14 shrink-0 whitespace-nowrap text-[10.5px] text-ink-400">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        /*
         * One gesture, one undo step (../oneStep.ts): a drag, or a held arrow
         * key, writes on every step of the thumb, all into the one step its
         * pointerdown or first keydown began.
         */
        {...stepStarts}
        onChange={(e) => writeInStep(e, () => onChange(Number(e.target.value)))}
        className="min-w-0 flex-1"
      />
      <span className={`${display ? 'w-14' : 'w-11'} shrink-0 text-right font-mono text-[10px] tabular-nums text-ink-500`}>
        {display ?? (
          <>
            {value}
            {suffix}
          </>
        )}
      </span>
    </div>
  )
}
