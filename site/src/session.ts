// Signing in on the website: one wallet signature proves the wallet and gives this tab a short session. It opens no
// email or logins: those need the agent's keys, which come from a second signature and the Valid code.
import { MAIL_DOMAIN, SERVER } from './vault.ts'
import { signIn, type Wallet } from './wallet.ts'
import { opened } from './nav.ts'

const KEPT = 'valid.account'

export type AgentRow = { name: string; address: string; agentId: string | null; activeDay: number; emails: number; logins: number; notes: number; stopped: boolean }
// holding is only sent once the $VALID token exists. short is set while the wallet has more agents than it may use.
export type Account = { wallet: string; agents: AgentRow[]; allowance: number; holding?: { agents: number; domain: boolean } | null; short: { stopsAt: number } | null }
export type Session = { token: string; until: number; wallet: string }

// The same words the server checks.
const message = (wallet: string, issuedAt: number) =>
  `Sign in to Valid with ${wallet}\n\nThis shows your agents on ${MAIL_DOMAIN}. It opens no email or logins, and moves no money.\nTime: ${issuedAt}`

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const answer = await fetch(`${SERVER}${path}`, init).catch(() => { throw new Error('Valid didn’t answer. Try again in a minute.') })
  const body = await answer.json().catch(() => ({}))
  if (!answer.ok) throw Object.assign(new Error(body.error ?? 'Valid didn’t answer. Try again in a minute.'), { status: answer.status })
  return body
}

export const kept = (): Session | null => {
  try { const s = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null'); return s?.wallet && s.until > Date.now() ? s : null } catch { return null }
}
// Signing out, or a sign-in that ran out, also closes every agent opened in this tab.
export const forget = () => { sessionStorage.removeItem(KEPT); opened.clear() }

export async function startSession(wallet: Wallet): Promise<Session> {
  const issuedAt = Date.now()
  const { address, signature } = await signIn(wallet, (a) => message(a, issuedAt))
  const now = await call<{ token: string; until: number }>('/account/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet: address, issuedAt, signature }) })
  const session = { ...now, wallet: address }
  sessionStorage.setItem(KEPT, JSON.stringify(session))
  return session
}

// Letting an agent go takes a signature of its own, made right now, for exactly this agent. The same words the server checks.
const letGoText = (name: string, issuedAt: number) =>
  `Let go of ${name}@${MAIL_DOMAIN} for good\n\nThe email, logins and memory of ${name} are deleted and can't come back. Nobody gets the name again. This moves no money.\nTime: ${issuedAt}`

export async function letGo(wallet: Wallet, session: Session, name: string) {
  const issuedAt = Date.now()
  const { address, signature } = await signIn(wallet, () => letGoText(name, issuedAt))
  if (address !== session.wallet) throw new Error('Use the wallet you signed in with.')
  await call('/account/let-go', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, issuedAt, signature }) })
}

export const accountOf = (session: Session) => call<Account>('/account', { headers: { authorization: `Bearer ${session.token}` } })

// What the wallet says when someone says no.
export const said = (e: unknown) => ((e as { code?: number }).code === 4001 ? 'You said no in the wallet. Nothing happened.' : (e as Error).message)
