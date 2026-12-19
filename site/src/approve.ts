// The phone side of a question from an agent. The key came from the QR code on the owner's computer and stays in
// this browser. The words to sign are the same as in app/src/approvals.mjs, and a test keeps the two equal.
export const approvalMessage = ({ name, id, answer, hash }: { name: string; id: string; answer: 'allow' | 'deny'; hash: string }) =>
  `Valid: ${answer === 'allow' ? 'Allow' : 'Deny'} what ${name} asked\n\nRequest: ${id}\nFingerprint: ${hash}\n\nThis answers one question of your agent. It opens nothing and moves no money.`

const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16))
const toHex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

export async function openWith(keyHex: string, sealedHex: string) {
  const key = await crypto.subtle.importKey('raw', fromHex(keyHex), 'AES-GCM', false, ['decrypt'])
  const bytes = fromHex(sealedHex)
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)))
}
export const hashOf = async (text: string) => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))

// Keys per agent name, in this browser only.
const KEPT = 'valid.phone'
export const keys = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEPT) ?? '{}') } catch { return {} } }
export const keepKey = (name: string, key: string) => localStorage.setItem(KEPT, JSON.stringify({ ...keys(), [name]: key }))
