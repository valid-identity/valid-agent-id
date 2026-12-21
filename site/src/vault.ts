// The owner's agent, opened in this tab: the same keys and the same server calls as the Valid program on a
// computer. The keys are made here from a wallet signature and the Valid code, and live only in this tab until it
// closes or the owner signs out (see nav.ts). The server gets signatures and locked data, never a key or anything readable.
import PostalMime from 'postal-mime'
import { bytesToHex, claimMessage, hexToBytes, keysFromSignature, lock, newRecoveryCode, open, signRequest, unlock, unlockMessage } from '../../app/src/crypto.mjs'
import { DOMAIN } from './agent.ts'

export const SERVER: string = import.meta.env.VITE_VALID_SERVER ?? ''
export const MAIL_DOMAIN: string = import.meta.env.VITE_VALID_DOMAIN ?? DOMAIN
export const UNLOCK = unlockMessage(MAIL_DOMAIN)
export { newRecoveryCode }

export type Keys = { name: string; boxSecret: Uint8Array; authSecret: Uint8Array; vaultSecret: Uint8Array; boxKey: string; authKey: string }
export type Allow = string[]
export type Job = string | { title: string; allow: Allow }

export class Refused extends Error { status = 0 }

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const decode = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes))

export const keysFor = (name: string, signature: string, code: string): Keys => ({ name, ...keysFromSignature(signature, code) })

// One signed request, exactly as the Valid program sends it.
async function call(keys: Keys, path: string, method = 'GET', body?: Uint8Array) {
  const time = Date.now()
  const answer = await fetch(SERVER + path, {
    method,
    body: body as BodyInit | undefined,
    headers: { 'x-mailbox': keys.name, 'x-time': String(time), 'x-signature': signRequest(keys.authSecret, method, path, time, body as Uint8Array<ArrayBuffer> | undefined) },
  }).catch(() => { throw new Refused('The Valid server cannot be reached right now') })
  if (!answer.ok) {
    const { error } = await answer.json().catch(() => ({}))
    throw Object.assign(new Refused(error ?? `The server answered ${answer.status}`), { status: answer.status })
  }
  return answer
}

// Whether these keys open this name: wrong keys are refused before anything else is looked at.
export const opens = (keys: Keys) => call(keys, '/logins').then(() => true, (e) => { if (e.status === 401) return false; throw e })

// ---------- A new agent

// The server takes a name with keys that only this tab knows, once the wallet signs for exactly them.
export const claimText = (keys: Keys, issuedAt: number) => claimMessage({ domain: MAIL_DOMAIN, name: keys.name, boxKey: keys.boxKey, authKey: keys.authKey, issuedAt })

export type Claimed = { address?: string; packs?: unknown; hold?: unknown; error?: string }
export async function claim(keys: Keys, wallet: string, issuedAt: number, signature: string, publicId: boolean): Promise<Claimed> {
  const answer = await fetch(`${SERVER}/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: keys.name, boxKey: keys.boxKey, authKey: keys.authKey, issuedAt, wallet, publicId, signature }) })
    .catch(() => { throw new Refused('The Valid server cannot be reached right now') })
  return answer.json().catch(() => ({ error: 'The server did not answer' }))
}

// ---------- Role and permissions, shared with the owner's computers

const SETTINGS_ID = '00000000-0000-4000-8000-000000000000'
async function openLocked<T>(keys: Keys, kind: string, part: string): Promise<(T & { id: string })[]> {
  const { [kind]: rows } = await (await call(keys, `/${kind}`)).json()
  return rows.flatMap(({ id, sealed }: { id: string; sealed: string }) => {
    try { return [{ id, ...decode(unlock(hexToBytes(sealed), keys.vaultSecret, `${id}/${part}`)) }] } catch { return [] }
  })
}
export async function readRole(keys: Keys): Promise<{ job: Job; at: number } | null> {
  return (await openLocked<{ job: Job; at: number }>(keys, 'settings', 'settings')).find(({ id }) => id === SETTINGS_ID) ?? null
}
export const saveRole = (keys: Keys, job: Job) => call(keys, `/settings/${SETTINGS_ID}`, 'PUT', lock(encode({ job, at: Date.now() }), keys.vaultSecret, `${SETTINGS_ID}/settings`))

// ---------- Reading

export type Email = { id: string; from: string; subject: string; receivedAt: number }
// Removes control and direction marks that could disguise text. Line breaks stay.
export const tidy = (text: string) => text.replace(/(?!\n)[\p{Cc}؜‎‏‪-‮⁦-⁩]/gu, '')
const preview = (keys: Keys, id: string, sealed: string) => decode(open(hexToBytes(sealed), keys.boxSecret, `${id}/preview`))

export async function listEmails(keys: Keys, before?: string): Promise<{ emails: Email[]; next?: string }> {
  const { messages, next } = await (await call(keys, `/messages${before ? `?before=${encodeURIComponent(before)}` : ''}`)).json()
  const emails = messages.flatMap((row: { id: string; preview: string; received_at: number }) => {
    try { const { from, subject } = preview(keys, row.id, row.preview); return [{ id: row.id, from: tidy(from ?? ''), subject: tidy(subject ?? ''), receivedAt: row.received_at }] } catch { return [] }
  })
  return { emails, next }
}

// Shown as text only: an email is written by a stranger, so none of the HTML runs or loads here.
export async function readable(raw: Uint8Array) {
  const mail = await PostalMime.parse(raw as Uint8Array<ArrayBuffer>)
  const html = mail.html ? new DOMParser().parseFromString(mail.html, 'text/html').body.textContent ?? '' : ''
  return {
    from: tidy(mail.from?.address ?? ''),
    subject: tidy(mail.subject ?? ''),
    date: mail.date ?? '',
    text: tidy((mail.text?.trim() || html.trim()).replace(/\r/g, '')).replace(/\n{3,}/g, '\n\n'),
    attachments: mail.attachments.map((a, i) => tidy(a.filename ?? '') || `attachment ${i + 1}`),
  }
}
export async function readEmail(keys: Keys, id: string) {
  const answer = await call(keys, `/messages/${id}`)
  const sealed = new Uint8Array(await answer.arrayBuffer())
  return readable(open(sealed, keys.boxSecret, `${id}/raw`))
}

// Names only. A password, 2FA key or 2FA code never reaches this page.
export async function listLogins(keys: Keys) {
  return (await openLocked<{ site: string; username: string; twoFactorKey?: string }>(keys, 'logins', 'login'))
    .map(({ id, site, username, twoFactorKey }) => ({ id, site, username, has2fa: Boolean(twoFactorKey) }))
}

export async function listNotes(keys: Keys) {
  return (await openLocked<{ text: string; savedBy: string; savedAt: number }>(keys, 'notes', 'note')).sort((a, b) => b.savedAt - a.savedAt)
}

export const keyHex = (bytes: Uint8Array) => bytesToHex(bytes)
