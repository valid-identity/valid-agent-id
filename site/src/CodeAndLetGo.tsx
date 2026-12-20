import { useState } from 'react'
import { forgetAgent, knows, recallCode } from './device.ts'
import { opened } from './nav.ts'
import { letGo, said, type AgentRow, type Session } from './session.ts'
import { UNLOCK } from './vault.ts'
import WalletPick from './WalletPick.tsx'
import { signIn, type Wallet } from './wallet.ts'

type Props = { row: AgentRow; session: Session; wallet: Wallet | null; setWallet: (w: Wallet) => void }

// The wallet, with one fresh signature, shows the code this browser keeps for the agent (see device.ts). The code
// never leaves this browser. A browser that doesn't keep it can't show it, and Valid can't either.
function ShowCode({ row, session, wallet, setWallet }: Props) {
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [state, setState] = useState('')
  async function show(w: Wallet) {
    setWallet(w)
    try {
      setState(`Sign in ${w.name} to show the Valid code of ${row.name}. It moves no money.`)
      const { address, signature } = await signIn(w, () => UNLOCK)
      if (address !== session.wallet) throw new Error('Use the wallet you signed in with.')
      const kept = await recallCode(address, row.name, signature)
      if (kept === null) throw new Error('That signature doesn’t open the copy in this browser.')
      if (!kept) throw new Error(`This browser opened ${row.name} before it kept codes. Open ${row.name} here once with the code, and it’s kept from then on.`)
      setCode(kept)
      setState('')
    } catch (e) { setState(said(e)) }
  }
  if (!knows(session.wallet, row.name)) return <p className="care-note">This browser doesn’t keep the Valid code of {row.name}. Lost it? Then {row.name} can’t be opened in a new browser, and letting {row.name} go frees the place for a new agent.</p>
  return (
    <div className="care-part">
      {code
        ? <>
            <div className="code-box"><p className="secret">{code}</p><button type="button" className="btn quiet" onClick={() => { navigator.clipboard?.writeText(code).then(() => setCopied(true), () => {}) }}>{copied ? 'Copied' : 'Copy'}</button></div>
            <button type="button" className="text-btn" onClick={() => { setCode(''); setCopied(false) }}>Hide the code</button>
          </>
        : wallet
          ? <button type="button" className="text-btn" onClick={() => show(wallet)}>Show Valid code</button>
          : <WalletPick verb="Show the code with" busy={false} onPick={show} />}
      <p className="note" role="status" aria-live="polite">{state}</p>
    </div>
  )
}

// Deletes everything the agent holds, for good, and frees the place on the wallet. Asked twice: the name typed out,
// then a signature for exactly this agent.
function LetGo({ row, session, wallet, setWallet, onGone }: Props & { onGone: (name: string) => void }) {
  const [asking, setAsking] = useState(false)
  const [typed, setTyped] = useState('')
  const [state, setState] = useState('')
  async function go(w: Wallet) {
    setWallet(w)
    try {
      setState(`Sign in ${w.name} to let ${row.name} go. It moves no money.`)
      await letGo(w, session, row.name)
      forgetAgent(session.wallet, row.name)
      opened.drop(row.name)
      onGone(row.name)
    } catch (e) { setState(said(e)) }
  }
  if (!asking) return <button type="button" className="text-btn" onClick={() => setAsking(true)}>Let go of {row.name}</button>
  const sure = typed.trim().toLowerCase() === row.name
  return (
    <form className="care-part let-go" onSubmit={(e) => { e.preventDefault(); if (sure && wallet) go(wallet) }}>
      <p>This deletes the email, logins and memory of {row.name} for good. Nobody gets {row.address} after you, and your wallet gets the place back for a new agent.{row.agentId ? ` The Robinhood Chain ID #${row.agentId} stays in your wallet.` : ''}</p>
      <label htmlFor="let-go">Type {row.name} to confirm</label>
      <input id="let-go" autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="row">
        {wallet ? <button className="btn danger" disabled={!sure}>Let go of {row.name}</button> : sure && <WalletPick verb="Let go with" busy={false} onPick={go} />}
        <button type="button" className="text-btn" onClick={() => { setAsking(false); setTyped(''); setState('') }}>Keep {row.name}</button>
      </div>
      <p className="note" role="status" aria-live="polite">{state}</p>
    </form>
  )
}

export default function CodeAndLetGo(props: Props & { onGone: (name: string) => void }) {
  return (
    <div className="care">
      <ShowCode {...props} />
      <LetGo {...props} />
    </div>
  )
}
