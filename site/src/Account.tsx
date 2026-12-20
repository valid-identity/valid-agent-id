import { useEffect, useMemo, useState, type ReactNode } from 'react'
import AgentView from './AgentView.tsx'
import Card from './Card.tsx'
import CodeAndLetGo from './CodeAndLetGo.tsx'
import { forgetBrowser } from './device.ts'
import { chosen, goTo, opened } from './nav.ts'
import { accountOf, forget, kept, type Account as Owned, type AgentRow, type Session } from './session.ts'
import { SERVER } from './vault.ts'
import { watchWallet, type Wallet } from './wallet.ts'

const short = (wallet: string) => `${wallet.slice(0, 6)}…${wallet.slice(-4)}`
const today = () => Math.floor(Date.now() / 86_400_000)
const lastUsed = (day: number) => (!day ? 'Not used yet' : day === today() ? 'Used today' : day === today() - 1 ? 'Used yesterday' : `Used ${today() - day} days ago`)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

// While a wallet has more agents than it may use: first a day of warning, then the newest extra agents stop.
function ShortWarning({ account, stopsAt }: { account: Owned; stopsAt: number }) {
  const fix = account.holding !== undefined ? 'Add $VALID or buy a pack on your computer' : 'Buy a pack on your computer'
  return (
    <p className="warn" role="alert">{account.agents.some((a) => a.stopped)
      ? `Some agents are stopped: this wallet has more agents than it may use. Email still arrives, logins and memory are kept. ${fix}, and they are back on.`
      : `This wallet has more agents than it may use. On ${new Date(stopsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, the newest extra agents stop. ${fix} before then, and they stay on.`}</p>
  )
}

// The agents this wallet owns. Opening one shows its email, logins and memory here, unlocked in this tab only.
export default function Account() {
  const [session, setSession] = useState<Session | null>(null)
  const [account, setAccount] = useState<Owned | null>(null)
  const [problem, setProblem] = useState('')
  const [open, setOpen] = useState('')
  const [, reopened] = useState(0) // Re-reads the opened keys after an agent opens.
  const [wallet, setWallet] = useState<Wallet | null>(chosen.wallet)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setOpen(decodeURIComponent(location.hash.slice(1)))
    const now = kept()
    if (!now) return goTo('/start/')
    setSession(now)
    accountOf(now).then(setAccount).catch((e) => { if (e.status === 401) { forget(); goTo('/start/') } else setProblem(e.message) })
  }, [])

  // Disconnecting Valid in the wallet signs out here and makes this browser forget the agents, so opening one again
  // needs the wallet and the Valid code.
  useEffect(() => {
    if (!session) return
    return watchWallet(session.wallet, () => { forgetBrowser(); forget(); chosen.wallet = null; goTo('/start/?disconnected') })
  }, [session])
  const show = (name: string) => { history.replaceState(null, '', name ? `#${name}` : location.pathname); setOpen(name) }
  const leave = () => { forget(); chosen.wallet = null; goTo('/start/') }
  const pick = (w: Wallet) => { chosen.wallet = w; setWallet(w) }
  const gone = (name: string) => {
    show('')
    setNotice(`${name} was let go. Everything ${name} held is deleted.`)
    accountOf(session!).then(setAccount).catch((e) => setProblem(e.message))
  }

  if (!SERVER) return (
    <section className="first account"><div className="wrap narrow">
      <h2>Valid isn’t open yet.</h2>
      <p>Signing in with your wallet works once the Valid server is online.</p>
    </div></section>
  )
  if (!session || (!account && !problem)) return <section className="first account"><div className="wrap narrow"><p className="note" role="status">Opening your account.</p></div></section>
  const agents = account?.agents ?? []
  const row = agents.find((a) => a.name === open) ?? agents[0]

  return (
    <section className="first account"><div className="wrap">
      <div className="who">
        <h2>Your agents</h2>
        <p>{account ? `${account.agents.length} of ${account.allowance} agents, owned by ${short(account.wallet)}` : ' '}</p>
        <button className="btn quiet" onClick={leave}>Sign out</button>
        <button type="button" className="text-btn" onClick={() => { forgetBrowser(); leave() }}>Sign out and forget this browser</button>
      </div>
      {problem && <p className="note" role="alert">{problem}</p>}
      {notice && <p className="note" role="status">{notice}</p>}
      {account?.short && <ShortWarning account={account} stopsAt={account.short.stopsAt} />}
      {account?.holding && <p className="held">Your $VALID gives {plural(account.holding.agents, 'agent')}{account.holding.domain ? ' and replies from your own domain' : ''}.</p>}
      {account && (agents.length > 1 || agents.length < account.allowance) && (
        <div className="switch" role="group" aria-label="Your agents">
          {agents.length > 1 && agents.map((a) => <button key={a.name} type="button" aria-pressed={a === row} onClick={() => show(a.name)}>{a.name}</button>)}
          {agents.length < account.allowance && <button type="button" className="add" onClick={() => goTo('/start/?new')}>+ Add an agent</button>}
        </div>
      )}
      {account && !row && <p>No agents on this wallet yet.</p>}
      {row && session && (
        <div className="desk">
          <AgentCard row={row}>
            <CodeAndLetGo key={row.name} row={row} session={session} wallet={wallet} setWallet={pick} onGone={gone} />
          </AgentCard>
          <AgentView key={row.name} row={row} session={session} keys={opened.get(row.name) ?? null} wallet={wallet} setWallet={pick} onKeys={(k) => { opened.set(k.name, k); reopened((n) => n + 1) }} />
        </div>
      )}
    </div></section>
  )
}

// The agent's own Valid card, with what it holds written on it, and the facts under it.
function AgentCard({ row, children }: { row: AgentRow; children: ReactNode }) {
  const agent = useMemo(() => ({ name: row.name, slug: row.name, email: row.address }), [row.name, row.address])
  return (
    <div className="desk-card">
      <Card agent={agent} prints={0} foot={`${plural(row.emails, 'email')}   ${plural(row.logins, 'login')}   ${plural(row.notes, 'note')}`} mark={row.agentId ? `#${row.agentId}` : 'valid'} />
      <dl>
        <div><dt>Email</dt><dd>{row.address}</dd></div>
        <div><dt>Robinhood Chain ID</dt><dd>{row.agentId ? `#${row.agentId}` : 'Not yet'}</dd></div>
        <div><dt>Last used</dt><dd>{lastUsed(row.activeDay)}</dd></div>
        {row.stopped && <div><dt>Status</dt><dd>Stopped</dd></div>}
      </dl>
      {children}
    </div>
  )
}
