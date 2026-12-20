// Moving between the signed-in pages without loading a new one. main.tsx listens for this and shows the page for the
// new address.
import type { Keys } from './vault.ts'
import type { Wallet } from './wallet.ts'

export const NAVIGATE = 'valid:navigate'
export function goTo(address: string) {
  history.pushState(null, '', address)
  dispatchEvent(new Event(NAVIGATE))
  scrollTo(0, 0)
}

// The agents opened in this tab stay open until the tab closes or the owner signs out, so a reload or a new page
// doesn't ask for the Valid code again. They are kept in this tab's sessionStorage, which no other tab and no
// server can read, and which the browser empties when the tab closes.
const OPENED = 'valid.opened'
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const bytes = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (h) => parseInt(h, 16))
type Stored = Omit<Keys, 'boxSecret' | 'authSecret' | 'vaultSecret'> & { boxSecret: string; authSecret: string; vaultSecret: string }

function read(): Record<string, Stored> {
  try { return JSON.parse(sessionStorage.getItem(OPENED) ?? '{}') } catch { return {} }
}
export const opened = {
  get(name: string): Keys | undefined {
    const k = read()[name]
    return k && { ...k, boxSecret: bytes(k.boxSecret), authSecret: bytes(k.authSecret), vaultSecret: bytes(k.vaultSecret) }
  },
  set(name: string, k: Keys) {
    sessionStorage.setItem(OPENED, JSON.stringify({ ...read(), [name]: { ...k, boxSecret: hex(k.boxSecret), authSecret: hex(k.authSecret), vaultSecret: hex(k.vaultSecret) } }))
  },
  drop(name: string) {
    const { [name]: _, ...rest } = read()
    sessionStorage.setItem(OPENED, JSON.stringify(rest))
  },
  clear: () => sessionStorage.removeItem(OPENED),
}
export const chosen: { wallet: Wallet | null } = { wallet: null }
