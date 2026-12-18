import { useEffect, useState } from 'react'
import { DOMAIN } from './agent.ts'
import { findWallets, signIn, type Wallet } from './wallet.ts'

// Where the Valid server answers. Empty until it is online, and then this page says so.
const SERVER: string = import.meta.env.VITE_VALID_SERVER ?? ''
const MAIL_DOMAIN: string = import.meta.env.VITE_VALID_DOMAIN ?? DOMAIN
const KEPT = 'valid.account'

type Agent = { name: string; address: string; agentId: string | null; activeDay: number; emails: number; logins: number; notes: number; stopped: boolean }
// holding is only sent once the $VALID token exists. short is set while the wallet has more agents than it may use.
type Account = { wallet: string; agents: Agent[]; allowance: number; holding?: { agents: number; domain: boolean } | null; short: { stopsAt: number } | null }
type Session = { token: string; until: number }

// The same words the server checks. Signing them proves the wallet and opens nothing.
const message = (wallet: string, issuedAt: number) =>
  `Sign in to Valid with ${wallet}\n\nThis shows your agents on ${MAIL_DOMAIN}. It opens no email or logins, and moves no money.\nTime: ${issuedAt}`

const short = (wallet: string) => `${wallet.slice(0, 6)}…${wallet.slice(-4)}`
const today = () => Math.floor(Date.now() / 86_400_000)
const lastUsed = (day: number) => (!day ? 'Not used yet' : day === today() ? 'Used today' : day === today() - 1 ? 'Used yesterday' : `Used ${today() - day} days ago`)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// While a wallet has more agents than it may use: first a day of warning, then the newest extra agents stop.
function ShortWarning({ account, stopsAt }: { account: Account; stopsAt: number }) {
  const fix = account.holding !== undefined ? 'Add $VALID or buy a pack on your computer' : 'Buy a pack on your computer'
  return (
    <p className="warn" role="alert">{account.agents.some((a) => a.stopped)
      ? `Some agents are stopped: this wallet has more agents than it may use. Email still arrives, logins and memory are kept. ${fix}, and they are back on.`
      : `This wallet has more agents than it may use. On ${new Date(stopsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, the newest extra agents stop. ${fix} before then, and they stay on.`}</p>
  )
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const answer = await fetch(`${SERVER}${path}`, init)
  const body = await answer.json().catch(() => ({}))
  if (!answer.ok) throw Object.assign(new Error(body.error ?? 'Valid didn’t answer. Try again in a minute.'), { status: answer.status })
  return body
}

const kept = (): Session | null => {
  try { const s = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null'); return s && s.until > Date.now() ? s : null } catch { return null }
}

export default function Account() {
  const [wallets, setWallets] = useState<Wallet[] | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')

  useEffect(() => { if (SERVER) { setSession(kept()); return findWallets(setWallets) } }, [])
  useEffect(() => {
    if (!session) return
    setBusy('Opening your account.')
    call<Account>('/account', { headers: { authorization: `Bearer ${session.token}` } })
      .then(setAccount)
      .catch((e) => { if (e.status === 401) leave(); setProblem(e.message) })
      .finally(() => setBusy(''))
  }, [session])

  const leave = () => { sessionStorage.removeItem(KEPT); setSession(null); setAccount(null) }
  const start = async (wallet: Wallet) => {
    setProblem('')
    setBusy(`Sign the message in ${wallet.name}. It moves no money.`)
    try {
      const issuedAt = Date.now()
      const { address, signature } = await signIn(wallet, (a) => message(a, issuedAt))
      const now = await call<Session>('/account/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet: address, issuedAt, signature }) })
      sessionStorage.setItem(KEPT, JSON.stringify(now))
      setSession(now)
    } catch (e) {
      setProblem((e as { code?: number }).code === 4001 ? 'You said no in the wallet. Nothing happened.' : (e as Error).message)
    } finally { setBusy('') }
  }

  if (!SERVER) return (
    <section className="first account"><div className="wrap narrow">
      <h2>Valid isn’t open yet.</h2>
      <p>Signing in with your wallet works once the Valid server is online. Until then, the <a href="/dashboard/">sample dashboard</a> shows what your agent’s page looks like.</p>
    </div></section>
  )

  if (!session) return (
    <section className="first account"><div className="wrap narrow">
      <h2>Pick your wallet.</h2>
      <p>You sign one message to prove the wallet is yours. It opens no email or logins, and moves no money.</p>
      {wallets === null ? <p className="note" role="status">Looking for wallets in this browser.</p>
        : wallets.length ? <div className="wallets">{wallets.map((w) => (
          <button key={w.id} className="btn quiet" disabled={!!busy} onClick={() => start(w)}>
            {w.icon && <img src={w.icon} alt="" width={22} height={22} />}Sign in with {w.name}
          </button>))}</div>
          : <p className="note">No wallet found in this browser. Open this page in the browser that has your wallet, for example MetaMask or Rabby.</p>}
      <p className="note" role="status" aria-live="polite">{busy || problem}</p>
    </div></section>
  )

  return (
    <section className="first account"><div className="wrap narrow">
      <div className="who">
        <h2>Your agents</h2>
        <p>{account ? `${account.agents.length} of ${account.allowance} agents, owned by ${short(account.wallet)}` : ' '}</p>
        <button className="btn quiet" onClick={leave}>Sign out</button>
      </div>
      {busy && <p className="note" role="status">{busy}</p>}
      {problem && !busy && <p className="note" role="alert">{problem}</p>}
      {account?.short && <ShortWarning account={account} stopsAt={account.short.stopsAt} />}
      {account?.holding && <p className="held">Your $VALID gives {plural(account.holding.agents, 'agent')}{account.holding.domain ? ' and replies from your own domain' : ''}.</p>}
      {account && (account.agents.length ? (
        <ul className="agents">{account.agents.map((a) => (
          <li key={a.name}>
            <h3>{a.name}{a.stopped && <span className="stopped">Stopped</span>}</h3>
            <p className="mail">{a.address}</p>
            <p>{a.agentId ? `Robinhood Chain ID #${a.agentId}` : 'No Robinhood Chain ID yet'} · {lastUsed(a.activeDay)}</p>
            <p>{plural(a.emails, 'email')} · {plural(a.logins, 'login')} · {plural(a.notes, 'note')}</p>
          </li>))}</ul>
      ) : <p>No agents on this wallet yet.</p>)}
      {account && (
        <div className="add">
          <h3>Read email, logins and memory on your computer.</h3>
          <p>This page only shows names and counts. What is inside opens on your own computer, where the keys are. Run this there to open your Valid page, or to add an agent:</p>
          <pre><code>valid open</code></pre>
          <p><a href="/docs/#connect">How to connect an AI app</a></p>
        </div>
      )}
    </div></section>
  )
}
