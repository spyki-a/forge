/*
 * The one address a person writes to 3dit at, and the two presses beside it
 * (components/settings/ContactCard.tsx).
 *
 * It imports nothing: main and the page both read it, and it is what the
 * window guard compares a mail link with (shared/windowGuard.ts `linkToOpen`),
 * letter for letter.
 */

export const CONTACT_ADDRESS = 'hello@3dit.meme'

/** The one mail link the app opens: this whole string and no other, so nothing can write a letter's words or add a second reader. */
export const CONTACT_MAILTO = 'mailto:hello@3dit.meme'

/** Main puts the address on the clipboard: the page may not write to it, and hands nothing over, so what is copied is main's. */
export const CONTACT_COPY = 'contact:copy'

export const CONTACT_TITLE = 'Contact'
export const CONTACT_WRITE = 'Write'
export const CONTACT_COPY_IT = 'Copy'
export const CONTACT_COPIED = 'Copied'
/** The address is text that can be selected, so there is still a way. */
export const CONTACT_NOT_COPIED = 'It could not be copied. Select it instead.'
