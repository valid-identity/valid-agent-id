import { useMemo, useRef, useState } from 'react'
import { toAgent } from './agent.ts'
import Card from './Card.tsx'
import jobs from './jobs.json'
import PermissionPicker, { titleOf } from './PermissionPicker.tsx'
import { said, type Session } from './session.ts'
import { remember } from './device.ts'
import { claim, claimText, keysFor, MAIL_DOMAIN, newRecoveryCode, saveRole, UNLOCK, type Job, type Keys } from './vault.ts'
import WalletPick from './WalletPick.tsx'
import { signIn, type Wallet } from './wallet.ts'

const NAME = /^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/ // The server's rule (app/src/names.mjs). It also refuses names that look official.
type Made = { keys: Keys; code: string; address: string }

// A new agent, for real: name, permissions, then two free signatures. The first makes the keys that lock the
// agent's email, here in this tab, with a new Valid code. The second claims the name for exactly those keys.
export default function Onboard({ session, wallet, setWallet, onDone, onBack }: { session: Session; wallet: Wallet | null; setWallet: (w: Wallet) => void; onDone: (keys: Keys) => void; onBack?: () => void }) {
  const [at, setAt] = useState(1)
  const [raw, setRaw] = useState('')
  const [job, setJob] = useState<Job>('researcher')
  const [publicId, setPublicId] = useState(true)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  const [made, setMade] = useState<Made | null>(null)
  const [typed, setTyped] = useState('')
  const [copied, setCopied] = useState(false)
  const [prints, setPrints] = useState(0)
  const title = useRef<HTMLHeadingElement>(null)
  const base = toAgent(raw)
  const agent = useMemo(() => ({ ...base, email: `${base.slug}@${MAIL_DOMAIN}`, job: titleOf(job) }), [base.slug, base.name, job])
  const shown = base.name
  const go = (step: number) => { setProblem(''); setAt(step); requestAnimationFrame(() => title.current?.focus({ preventScroll: true })) }

  async function create(w: Wallet) {
    setWallet(w)
    setProblem('')
    try {
      setBusy(`Sign the first message in ${w.name}. It makes the keys that lock ${shown}’s email. It moves no money.`)
      const unlock = await signIn(w, () => UNLOCK)
      if (unlock.address !== session.wallet) throw new Error(`Use the wallet you signed in with, ${session.wallet.slice(0, 6)}…${session.wallet.slice(-4)}.`)
      const code = newRecoveryCode()
      const keys = keysFor(base.slug, unlock.signature, code)
      const issuedAt = Date.now()
      setBusy(`Sign the second message. It claims ${agent.email} for these keys.`)
      const { signature } = await signIn(w, () => claimText(keys, issuedAt))
      setBusy('Creating your agent.')
      const answer = await claim(keys, unlock.address, issuedAt, signature, publicId)
      if (answer.packs) throw new Error('This wallet has used the free agents. For now, more agents are bought on the Valid page on your computer: run npx -y valid-agent-id open.')
      if (!answer.address) throw new Error(answer.error ?? 'The server did not answer')
      await saveRole(keys, job).catch(() => {}) // The role can be set again on the agent's page.
      await remember(keys, unlock.address, unlock.signature, code) // This browser opens it with the wallet alone from now on, and can show the code.
      setMade({ keys, code, address: answer.address })
      setPrints(prints + 1)
      go(4)
    } catch (e) { setProblem(said(e)) } finally { setBusy('') }
  }

  const steps = [...jobs.steps.map((s) => s.title)]
  const views: Record<number, React.ReactNode> = {
    1: <form onSubmit={(e) => { e.preventDefault(); if (NAME.test(base.slug) && raw.trim()) go(2); else setProblem('Use 3 to 30 letters and numbers. A dash in the middle is fine.') }}>
      <h1 ref={title} tabIndex={-1}>Name your agent.</h1>
      <p>The name goes on your agent’s card and in the email address: <b className="mono">{agent.email}</b></p>
      <label htmlFor="name">Agent name</label>
      <input id="name" maxLength={30} autoComplete="off" spellCheck={false} placeholder="Nova" value={raw} onChange={(e) => setRaw(e.target.value)} />
      <div className="actions">
        <button className="btn">Continue</button>
        {onBack && <button type="button" className="btn quiet" onClick={onBack}>Back to your agents</button>}
      </div>
    </form>,
    2: <>
      <h1 ref={title} tabIndex={-1}>What can {shown} do?</h1>
      <p>Pick a role, then switch each permission on or off. You can change it anytime.</p>
      <PermissionPicker job={job} onChange={setJob} />
      <fieldset className="access">
        <legend>Public ID</legend>
        <label>
          <span><b>Give {shown} a free ID on Robinhood Chain</b><span>Valid makes it after {shown} is first used and moves it to your wallet. The name, the address and your wallet become public for good.</span></span>
          <input type="checkbox" role="switch" checked={publicId} onChange={(e) => setPublicId(e.target.checked)} />
        </label>
      </fieldset>
      <div className="actions">
        <button className="btn" disabled={typeof job !== 'string' && !job.title.trim()} onClick={() => go(3)}>Continue</button>
        <button type="button" className="btn quiet" onClick={() => go(1)}>Back</button>
      </div>
    </>,
    3: <>
      <h1 ref={title} tabIndex={-1}>Lock {shown}’s email.</h1>
      <p>Two free signatures. The first makes the keys that lock {shown}’s email, logins and memory, here in this tab. The second claims {agent.email}. Then you get your Valid code.</p>
      {wallet
        ? <div className="actions"><button className="btn" disabled={!!busy} onClick={() => create(wallet)}>Sign and create {shown}</button><button type="button" className="btn quiet" disabled={!!busy} onClick={() => go(2)}>Back</button></div>
        : <WalletPick verb="Sign with" busy={!!busy} onPick={create} />}
    </>,
    4: made && <form onSubmit={(e) => { e.preventDefault(); if (typed.trim().toLowerCase() === made.code.slice(-5)) onDone(made.keys); else setProblem('That isn’t the end of the code. Look again.') }}>
      <h1 ref={title} tabIndex={-1}>Save your Valid code.</h1>
      <p>{made.address} is ready. This browser opens it with your wallet. Anywhere else also needs this code.</p>
      <div className="code-box"><p className="secret">{made.code}</p><button type="button" className="btn quiet" onClick={() => { navigator.clipboard?.writeText(made.code).then(() => setCopied(true), () => {}) }}>{copied ? 'Copied' : 'Copy'}</button></div>
      <dl className="code-note">
        <div><dt>Needed for</dt><dd>A new browser or laptop, connecting an AI app, signing in after a disconnect.</dd></div>
        <div><dt>Keep it</dt><dd>In a password manager or on paper. Alone it opens nothing.</dd></div>
        <div><dt>Lost it?</dt><dd>The Valid program on your computer can show it again. Valid can’t.</dd></div>
      </dl>
      <label htmlFor="saved">Saved it? Type the last 5 characters</label>
      <input id="saved" maxLength={5} autoComplete="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} />
      <button className="btn">Open {shown}</button>
    </form>,
  }

  return (
    <div className="setup">
      <div className="now">
        <ol aria-label="Steps">{steps.map((step, i) => <li key={step} className={i < Math.min(at, 4) ? 'done' : undefined}><span aria-current={i === at ? 'step' : undefined}>{step}</span></li>)}</ol>
        {views[at]}
        <p className="note" role="status" aria-live="polite">{busy || problem}</p>
      </div>
      <Card agent={agent} prints={prints} foot={made ? `owner: ${session.wallet.slice(0, 6)}…${session.wallet.slice(-4)}` : 'not issued yet'} />
    </div>
  )
}
