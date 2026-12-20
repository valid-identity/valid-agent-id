import { useEffect, useRef, useState } from 'react'
import { toAgent } from './agent.ts'
import Card from './Card.tsx'
import jobs from './jobs.json'
import { chosen, goTo, opened } from './nav.ts'
import Onboard from './Onboard.tsx'
import { accountOf, forget, kept, said, startSession, type Session } from './session.ts'
import { MAIL_DOMAIN, SERVER, type Keys } from './vault.ts'
import WalletPick from './WalletPick.tsx'
import type { Wallet } from './wallet.ts'

// Sign in. The wallet comes first. A wallet that already owns agents goes on to its account, a new one names its first agent.
// "?new" adds another agent to a wallet that has some.
export default function Setup() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false) // Known once the browser looked at its kept session and the account.
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  const [wallet, setWallet] = useState<Wallet | null>(chosen.wallet)
  const title = useRef<HTMLHeadingElement>(null)
  const adding = () => new URLSearchParams(location.search).has('new')
  const [gone, setGone] = useState(false)
  useEffect(() => setGone(new URLSearchParams(location.search).has('disconnected')), [])
  const pick = (w: Wallet) => { chosen.wallet = w; setWallet(w) }

  // A wallet with agents belongs on its account page, unless it came here to add one.
  async function arrive(now: Session) {
    const account = await accountOf(now)
    if (account.agents.length && !adding()) return goTo('/account/')
    setSession(now)
  }
  useEffect(() => {
    const now = kept()
    if (!now) return setReady(true)
    arrive(now).catch((e) => { if (e.status === 401) forget(); else setProblem(e.message) }).finally(() => setReady(true))
  }, [])

  async function signInWith(w: Wallet) {
    pick(w)
    setProblem('')
    setBusy(`Sign the message in ${w.name}. It proves the wallet is yours and moves no money.`)
    try { await arrive(await startSession(w)) } catch (e) { setProblem(said(e)) } finally { setBusy('') }
  }
  const done = (keys: Keys) => { opened.set(keys.name, keys); goTo('/account/') }

  if (!SERVER) return (
    <div className="setup"><div className="now">
      <h1>Valid isn’t open yet.</h1>
      <p>Signing in with your wallet works once the Valid server is online.</p>
    </div></div>
  )
  if (session) return <Onboard session={session} wallet={wallet} setWallet={pick} onDone={done} onBack={adding() ? () => goTo('/account/') : undefined} />
  return (
    <div className="setup">
      <div className="now">
        <ol aria-label="Steps">{jobs.steps.map((step, i) => <li key={step.title}><span aria-current={i === 0 ? 'step' : undefined}>{step.title}</span></li>)}</ol>
        <h1 ref={title} tabIndex={-1}>Sign in with your wallet.</h1>
        <p>Your wallet owns your agents. You sign one message to prove the wallet is yours. It is free and moves no money.</p>
        {gone && <p className="note" role="status">You disconnected Valid in your wallet, so you are signed out and this browser forgot your agents. Sign in again. Opening an agent then asks for its Valid code once.</p>}
        {ready ? <WalletPick busy={!!busy} onPick={signInWith} /> : <p className="note" role="status">Looking for your session.</p>}
        <p className="note" role="status" aria-live="polite">{busy || problem}</p>
      </div>
      <Card agent={{ ...toAgent(''), email: `nova@${MAIL_DOMAIN}` }} prints={0} foot="not issued yet" />
    </div>
  )
}
