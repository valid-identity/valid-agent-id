// The trial inbox on /try/. This tab makes the key and keeps it until it closes. The server gets the public half, locks
// each email for it, and sends back the locked bytes, which only this tab can open.
import { boxKeyOf, bytesToHex, hexToBytes, open } from '../../app/src/crypto.mjs'
import { call } from './session.ts'
import { readable, SERVER } from './vault.ts'

const KEPT = 'valid.try'
export type Inbox = { name: string; address: string; until: number; secret: string }
export type Row = { id: string; received_at: number; size: number }
export type Opened = { stored: Uint8Array; from: string; subject: string; text: string }

export const keptInbox = (): Inbox | null => {
  try { const inbox = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null'); return inbox?.until > Date.now() ? inbox : null } catch { return null }
}
export const forgetInbox = () => sessionStorage.removeItem(KEPT)

export async function newInbox(): Promise<Inbox> {
  const secret = crypto.getRandomValues(new Uint8Array(32))
  const made = await call<Omit<Inbox, 'secret'>>('/try', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ boxKey: boxKeyOf(secret) }) })
  const inbox = { ...made, secret: bytesToHex(secret) }
  sessionStorage.setItem(KEPT, JSON.stringify(inbox))
  return inbox
}

export const listInbox = (inbox: Inbox) => call<{ emails: Row[] }>(`/try/${inbox.name}`).then(({ emails }) => emails)
export const sendSample = (inbox: Inbox) => call(`/try/${inbox.name}/sample`, { method: 'POST' })

export async function openEmail(inbox: Inbox, id: string): Promise<Opened> {
  const answer = await fetch(`${SERVER}/try/${inbox.name}/${id}`)
  if (!answer.ok) throw new Error('This email is gone.')
  const stored = new Uint8Array(await answer.arrayBuffer())
  return { stored, ...(await readable(open(stored, hexToBytes(inbox.secret), `${id}/raw`))) }
}
