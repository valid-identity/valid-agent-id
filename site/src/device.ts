// This browser remembers the agents opened in it, the way the Valid program on a computer does: the keys are kept
// here, locked with a key made from the owner's wallet signature. Next time the wallet alone opens them, and the
// Valid code is only needed in a new browser. A signature taken by a fake site opens nothing without this
// browser's copy, and this copy opens nothing without the wallet. "Forget this browser" removes all of it.
// The Valid code is kept in the same locked copy when this browser had it, so the wallet can show it again here.
import type { Keys } from './vault.ts'

const STORE = 'valid.device'
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
const bytes = (text: string) => Uint8Array.from(text.replace(/^0x/, '').match(/../g) ?? [], (h) => parseInt(h, 16))
const spot = (wallet: string, name: string) => `${wallet.toLowerCase()}/${name}`

function read(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') } catch { return {} }
}

// The lock comes from the signature of the unlock message, which a wallet gives the same way every time.
async function lockFor(wallet: string, name: string, signature: string) {
  const base = await crypto.subtle.importKey('raw', bytes(signature), 'HKDF', false, ['deriveKey'])
  const info = new TextEncoder().encode(`valid/device/${spot(wallet, name)}`)
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export const knows = (wallet: string, name: string) => spot(wallet, name) in read()

export async function remember(keys: Keys, wallet: string, signature: string, code: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plain = new TextEncoder().encode(JSON.stringify({ ...keys, boxSecret: hex(keys.boxSecret), authSecret: hex(keys.authSecret), vaultSecret: hex(keys.vaultSecret), code }))
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockFor(wallet, keys.name, signature), plain))
  localStorage.setItem(STORE, JSON.stringify({ ...read(), [spot(wallet, keys.name)]: hex(iv) + hex(sealed) }))
}

// Null when this browser has no copy, or the signature doesn't open it (another wallet, or one that signs differently).
async function openCopy(wallet: string, name: string, signature: string) {
  const stored = read()[spot(wallet, name)]
  if (!stored) return null
  try {
    const all = bytes(stored)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await lockFor(wallet, name, signature), all.slice(12))
    return JSON.parse(new TextDecoder().decode(plain))
  } catch { return null }
}

export async function recall(wallet: string, name: string, signature: string): Promise<Keys | null> {
  const k = await openCopy(wallet, name, signature)
  return k && { name: k.name, boxKey: k.boxKey, authKey: k.authKey, boxSecret: bytes(k.boxSecret), authSecret: bytes(k.authSecret), vaultSecret: bytes(k.vaultSecret) }
}

// The copy opens, but holds no code when this browser opened the agent before it kept codes. Then '' instead of null.
export async function recallCode(wallet: string, name: string, signature: string): Promise<string | null> {
  const k = await openCopy(wallet, name, signature)
  return k && (k.code ?? '')
}

export function forgetAgent(wallet: string, name: string) {
  const { [spot(wallet, name)]: _, ...rest } = read()
  localStorage.setItem(STORE, JSON.stringify(rest))
}

export const forgetBrowser = () => localStorage.removeItem(STORE)
