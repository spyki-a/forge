import { useEditor } from './store'

/**
 * The phone's state (Settings > Telegram) into the store, for as long as the
 * window is open: told at each change, and asked for once, since what main said
 * before this window listened was missed. An answer that comes after a change
 * is the older of the two. From App.tsx and not from the page: the six cards
 * show it too.
 */
export function followPhone(): () => void {
  const { setPhoneStatus } = useEditor.getState()
  let told = false
  const stop = window.forge.onPhoneChanged((status) => {
    told = true
    setPhoneStatus(status)
  })
  window.forge
    .phoneStatus()
    .then((status) => {
      if (!told) setPhoneStatus(status)
    })
    .catch(() => undefined)
  return stop
}
