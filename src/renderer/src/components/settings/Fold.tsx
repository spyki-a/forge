import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { once } from '../tools/shared'

/**
 * One word that opens and shuts what is under it: a list a person may want to
 * read, and nobody has to. Closed each time its page opens.
 */
export function Fold({ id, name, children }: { id: string; name: string; children: ReactNode }): ReactNode {
  const [open, setOpen] = useState(false)
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <div className="space-y-1.5">
      <h3>
        <button
          type="button"
          data-settings-fold={id}
          aria-expanded={open}
          // Only while the list is in the page: shut, its id names nothing (as ui/FoldDown.tsx does).
          aria-controls={open ? `settings-fold-${id}` : undefined}
          onClick={once(() => setOpen((now) => !now))}
          className="flex items-center gap-1 text-[11.5px] font-medium text-ink-200 hover:text-accent-400"
        >
          {name}
          <Chevron size={12} className="text-ink-500" />
        </button>
      </h3>
      {open && (
        <div id={`settings-fold-${id}`} className="space-y-1.5">
          {children}
        </div>
      )}
    </div>
  )
}
