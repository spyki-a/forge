import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { ChevronRight, Check } from 'lucide-react'

/**
 * The app's right-click menu, as pieces: the shell that sits at the pointer
 * and closes itself, an item, a submenu and a divider. The clip's menu
 * (ClipMenu.tsx) was the only one and these were its own; the Upload panel's
 * tile menu (PoolMenu in MediaPool.tsx) is the second, so they live here and both use them.
 */

/** A menu's width; a submenu's, opened to its right. */
export const MENU_WIDTH = 196
export const SUBMENU_WIDTH = 210

/**
 * A menu's height from what is in it, for the room it asks (`menuPosition`),
 * by the page's own rules: a row is a line of 12 px text at 1.5 and 6 px above
 * and below it, a line of a row's `note` is 10 px at 1.25, a divider is 1 px
 * and 4 on each side, and the shell adds 4 px of padding and a border at each
 * end.
 */
export function menuHeight({ rows, notes = 0, dividers }: { rows: number; notes?: number; dividers: number }): number {
  return rows * 30 + notes * 12.5 + dividers * 9 + 10
}

export function MenuItem({
  label,
  note,
  keys,
  onClick,
  danger,
  ticked,
  disabled,
  title,
  data
}: {
  label: string
  /** A small second line, for what the press costs or needs: beside the label it would wrap at this width. */
  note?: string
  keys?: string
  onClick: (event: ReactMouseEvent) => void
  danger?: boolean
  ticked?: boolean
  /** Greyed, with `title` saying why. */
  disabled?: boolean
  title?: string
  /** A `data-*` attribute for the harness to find the item by (name without the `data-` prefix, and its value). */
  data?: [string, string]
}): ReactNode {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      {...(data ? { [`data-${data[0]}`]: data[1] } : {})}
      className={`flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left text-[12px] transition-colors hover:bg-ink-700 disabled:opacity-40 disabled:hover:bg-transparent ${
        danger ? 'text-red-800 hover:text-red-900' : 'text-ink-200'
      }`}
    >
      <span className="flex items-center gap-1.5">
        {ticked !== undefined && (
          <Check size={11} className={ticked ? 'text-accent-400' : 'opacity-0'} />
        )}
        {note === undefined ? (
          label
        ) : (
          <span>
            <span className="block">{label}</span>
            <span className="block text-[10px] leading-tight text-ink-500">{note}</span>
          </span>
        )}
      </span>
      {keys && <span className="text-[10px] tabular-nums text-ink-500">{keys}</span>}
    </button>
  )
}

export function MenuDivider(): ReactNode {
  return <div className="my-1 h-px bg-ink-700" />
}

/** The tallest a submenu's list grows before it scrolls. */
export const SUBMENU_MAX_HEIGHT = 320
/** Below its row, a list needs at least this much room before it opens upward instead. */
export const SUBMENU_MIN_BELOW = 160

/**
 * Where a submenu's list opens, from its row's top and bottom and the
 * window's height: downward from the row when there is room enough below
 * (or no more above), else upward from the row's bottom; and never taller
 * than the room on its side, so it scrolls rather than leaving the window.
 * The menu itself keeps room only for its own face (`menuPosition`): a
 * list as long as the user's folders cannot be known when it opens.
 */
export function submenuPlacement(
  rowTop: number,
  rowBottom: number,
  viewHeight: number
): { side: 'down' | 'up'; maxHeight: number } {
  // The list sits 4 px past the row's edge (-top-1 / -bottom-1) and keeps 8 px from the window's.
  const below = viewHeight - (rowTop - 4) - 8
  const above = rowBottom + 4 - 8
  const side = below >= SUBMENU_MIN_BELOW || below >= above ? 'down' : 'up'
  return { side, maxHeight: Math.max(0, Math.min(SUBMENU_MAX_HEIGHT, side === 'down' ? below : above)) }
}

/**
 * A submenu that opens on hover and stays open while the pointer is inside it.
 *
 * Opened on hover rather than on click because these are lists to browse —
 * speeds, voices, looks — and clicking to open a list you are about to click
 * again is one press too many for something used this often. Where it opens
 * is measured from its row when it opens (`submenuPlacement`).
 */
export function Submenu({
  label,
  detail,
  data,
  children
}: {
  label: string
  detail?: string
  /** A `data-*` attribute on its button, for the harness (name without the prefix, and its value). */
  data?: [string, string]
  children: ReactNode
}): ReactNode {
  const [open, setOpen] = useState<{ side: 'down' | 'up'; maxHeight: number } | null>(null)
  return (
    <div
      className="relative"
      onPointerEnter={(e) => {
        const row = e.currentTarget.getBoundingClientRect()
        setOpen(submenuPlacement(row.top, row.bottom, window.innerHeight))
      }}
      onPointerLeave={() => setOpen(null)}
    >
      <button
        {...(data ? { [`data-${data[0]}`]: data[1] } : {})}
        className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[12px] text-ink-200 transition-colors hover:bg-ink-700"
      >
        <span>{label}</span>
        <span className="flex items-center gap-1 text-[10px] text-ink-500">
          {detail}
          <ChevronRight size={12} />
        </span>
      </button>
      {open && (
        <div
          style={{ width: SUBMENU_WIDTH, maxHeight: open.maxHeight }}
          className={`absolute ${open.side === 'down' ? '-top-1' : '-bottom-1'} left-full z-10 overflow-y-auto rounded-md border border-ink-700 bg-ink-800 py-1 shadow-xl shadow-black/40`}
        >
          {children}
        </div>
      )}
    </div>
  )
}

/**
 * Where a menu opened at (x, y) goes so that `room` of it stays inside the
 * window: flipped back from the right and bottom edges, never past the top or
 * the left. `room` is what the menu may need — its width plus a submenu's,
 * and its tallest face — rather than what it measures, so a submenu opened
 * later is not pushed off the window either.
 */
export function menuPosition(
  x: number,
  y: number,
  room: { width: number; height: number },
  view: { width: number; height: number }
): { left: number; top: number } {
  return {
    left: Math.max(8, Math.min(x, view.width - room.width - 12)),
    top: Math.min(y, Math.max(8, view.height - room.height))
  }
}

/**
 * A menu closes on Escape or on a pointerdown anywhere outside it. On
 * `pointerdown` rather than `click` so the menu is gone before the thing
 * underneath reacts. Called by the menu itself, before anything it returns
 * early on, so a menu whose subject has gone still closes.
 */
export function useMenuDismiss(onClose: () => void): void {
  useEffect(() => {
    const away = (): void => onClose()
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        // Handled: closing the menu must not also leave full screen.
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', key)
    }
  }, [onClose])
}

/** How long after a menu's item is pressed the second press of a double-click is still swallowed. */
export const SECOND_CLICK_MS = 1000

/**
 * A double-click on a menu item must stop at the item. Its first click runs
 * the item and the menu closes (or turns into a question) at once, so the
 * second press lands on whatever is now under the pointer: a pool tile, whose
 * double-click adds a clip, or the question's own "Remove it and its N
 * clips". Chromium counts that press as the double-click's second (its click
 * carries `detail` 2, then a `dblclick` follows), so for a moment after an
 * item is pressed, a window listener in the CAPTURE phase stops exactly those
 * two before any element sees them. A fresh single click (`detail` 1) passes.
 */
export function swallowSecondClick(ms = SECOND_CLICK_MS): void {
  const stop = (e: Event): void => {
    if (e.type !== 'dblclick' && ((e as MouseEvent).detail ?? 0) < 2) return
    e.preventDefault()
    e.stopImmediatePropagation()
    e.stopPropagation()
    if (e.type === 'dblclick') done()
  }
  const done = (): void => {
    clearTimeout(timer)
    window.removeEventListener('click', stop, true)
    window.removeEventListener('dblclick', stop, true)
  }
  const timer = setTimeout(done, ms)
  window.addEventListener('click', stop, true)
  window.addEventListener('dblclick', stop, true)
}

/** A second press this soon after the first, and this near it, is the rest of a double-click. */
export const SECOND_PRESS_MS = 500
export const SECOND_PRESS_PX = 5

/**
 * `swallowSecondClick` for a menu over the timeline, where the second press
 * does its harm on the way DOWN: a point on the volume line under the pointer,
 * another clip selected. A `pointerdown` carries no count of clicks, so the
 * next one is dropped by when and where it comes. `at` is the item's own press.
 */
export function swallowSecondPress(at: { clientX: number; clientY: number }): void {
  swallowSecondClick()
  const stop = (e: PointerEvent): void => {
    done()
    if (Math.hypot(e.clientX - at.clientX, e.clientY - at.clientY) > SECOND_PRESS_PX) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const done = (): void => {
    clearTimeout(timer)
    window.removeEventListener('pointerdown', stop, true)
  }
  const timer = setTimeout(done, SECOND_PRESS_MS)
  window.addEventListener('pointerdown', stop, true)
}

/**
 * The shell: fixed at the pointer and inside the window. Its own pointerdown
 * stops there, so `useMenuDismiss` does not close it under its own items.
 */
export function MenuShell({
  x,
  y,
  room,
  width = MENU_WIDTH,
  data,
  children
}: {
  x: number
  y: number
  room: { width: number; height: number }
  width?: number
  /** A `data-*` attribute for the harness (name without the prefix, and its value). */
  data?: [string, string]
  children: ReactNode
}): ReactNode {
  const { left, top } = menuPosition(x, y, room, { width: window.innerWidth, height: window.innerHeight })
  return (
    <div
      style={{ left, top, width }}
      {...(data ? { [`data-${data[0]}`]: data[1] } : {})}
      // Its own pointerdown must not reach `useMenuDismiss`'s window listener,
      // or the menu would close before any item could be chosen.
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed z-50 rounded-md border border-ink-700 bg-ink-800 py-1 shadow-xl shadow-black/40"
    >
      {children}
    </div>
  )
}
