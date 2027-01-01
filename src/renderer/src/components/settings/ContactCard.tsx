import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Mail } from 'lucide-react'
import { CONTACT_ADDRESS, CONTACT_COPIED, CONTACT_COPY_IT, CONTACT_MAILTO, CONTACT_NOT_COPIED, CONTACT_TITLE, CONTACT_WRITE } from '@shared/contact'
import { caughtError } from '@shared/errorText'
import { small } from '../SettingsPanel'
import { once } from '../tools/shared'

/** How long the button says Copied. */
const MOMENT = 2000

/**
 * The one way to write to 3dit (shared/contact.ts): under the six cards while
 * no page is open, and on About 3dit.
 *
 * Write is a link as every link here is, so the window guard opens it: the one
 * mail link it lets through. Copy is main's, because the page may not write to
 * the clipboard.
 */
export function ContactCard(): ReactNode {
  const [copy, setCopy] = useState<'rest' | 'copied' | 'failed'>('rest')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const press = async (): Promise<void> => {
    clearTimeout(timer.current)
    try {
      await window.forge.copyContact()
      setCopy('copied')
      timer.current = setTimeout(() => setCopy('rest'), MOMENT)
    } catch (err) {
      // For the log: what to do instead is said here.
      caughtError(err, 'contact copy')
      setCopy('failed')
    }
  }

  return (
    <section data-contact="" className="flex items-center gap-3 rounded-xl bg-ink-950 px-4 py-2.5 shadow-raised-sm">
      <Mail size={18} strokeWidth={1.75} className="shrink-0 text-ink-400" />
      <div className="min-w-0 flex-1 leading-tight">
        <h3 className="text-[12px] font-semibold text-ink-100">{CONTACT_TITLE}</h3>
        <p data-contact-address="" className="cursor-text select-text break-words text-[11.5px] text-ink-300">
          {CONTACT_ADDRESS}
        </p>
        {copy === 'failed' && (
          <p data-contact-failed="" role="alert" className="text-[10.5px] text-red-800">
            {CONTACT_NOT_COPIED}
          </p>
        )}
      </div>
      <a data-contact-write="" href={CONTACT_MAILTO} target="_blank" rel="noreferrer" onClick={once(() => undefined)} className={`shrink-0 ${small}`}>
        {CONTACT_WRITE}
      </a>
      {/* As wide as its longer word, so nothing beside it moves. */}
      <button type="button" data-contact-copy="" onClick={once(() => void press())} className={`min-w-[52px] shrink-0 ${small}`}>
        {copy === 'copied' ? CONTACT_COPIED : CONTACT_COPY_IT}
      </button>
    </section>
  )
}
