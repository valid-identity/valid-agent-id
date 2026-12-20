import { useEffect, useState, type ComponentType } from 'react'
import PermissionPicker from './PermissionPicker.tsx'
import { said, type AgentRow, type Session } from './session.ts'
import { knows, recall, remember } from './device.ts'
import { keysFor, listEmails, listLogins, listNotes, opens, readEmail, readRole, saveRole, UNLOCK, type Email, type Job, type Keys } from './vault.ts'
import WalletPick from './WalletPick.tsx'
import { signIn, type Wallet } from './wallet.ts'

const when = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
type Panel = { keys: Keys; row: AgentRow }

// A browser that opened the agent before needs the wallet alone. A new browser needs the Valid code once, then
// remembers the agent too (see device.ts). The keys never leave this browser.
function Unlock({ row, session, wallet, setWallet, onKeys }: { row: AgentRow; session: Session; wallet: Wallet | null; setWallet: (w: Wallet) => void; onKeys: (k: Keys) => void }) {
  const [needCode, setNeedCode] = useState(() => !knows(session.wallet, row.name))
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  async function open(w: Wallet) {
    setWallet(w)
    setProblem('')
    if (needCode && code.replace(/[\s-]/g, '').length !== 30) return setProblem('The Valid code has 30 letters and numbers.')
    try {
      setBusy(`Sign the message in ${w.name}. It opens ${row.address} in this browser. It moves no money.`)
      const { address, signature } = await signIn(w, () => UNLOCK)
      if (address !== session.wallet) throw new Error('Use the wallet you signed in with.')
      if (!needCode) {
        const known = await recall(address, row.name, signature)
        if (known) return onKeys(known)
        setNeedCode(true)
        throw new Error(`That signature doesn’t open the copy in this browser. Type the Valid code once instead.`)
      }
      let keys: Keys
      try { keys = keysFor(row.name, signature, code) } catch { throw new Error('This is not a Valid code. It has 30 letters and numbers.') }
      setBusy('Checking the keys.')
      if (!(await opens(keys))) throw new Error(`This wallet and Valid code don’t open ${row.address}.`)
      await remember(keys, address, signature, code.toLowerCase().replace(/[\s-]/g, '').match(/.{1,5}/g)!.join('-')) // Kept as it was first shown.
      onKeys(keys)
    } catch (e) { setProblem(said(e)) } finally { setBusy('') }
  }
  return (
    <form className="unlock" onSubmit={(e) => { e.preventDefault(); if (wallet) open(wallet) }}>
      {needCode
        ? <>
            <p>This browser hasn’t opened {row.name} before. Type the Valid code once, then sign with your wallet. After that, your wallet alone opens {row.name} here.</p>
            <label htmlFor="code">Valid code</label>
            <input id="code" autoComplete="off" spellCheck={false} placeholder="xxxxx-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx" value={code} onChange={(e) => setCode(e.target.value)} />
          </>
        : <p>This browser knows {row.name}. Sign once with your wallet to open the email, logins and memory. Valid never sees them.</p>}
      {wallet ? <button className="btn" disabled={!!busy}>Open {row.name}</button> : <WalletPick verb="Open with" busy={!!busy} onPick={open} />}
      {!needCode && <button type="button" className="text-btn" onClick={() => setNeedCode(true)}>Use the Valid code instead</button>}
      <p className="note" role="status" aria-live="polite">{busy || problem}</p>
    </form>
  )
}

type Opened = Awaited<ReturnType<typeof readEmail>>
function Emails({ keys }: Panel) {
  const [list, setList] = useState<Email[] | null>(null)
  const [next, setNext] = useState<string>()
  const [open, setOpen] = useState<Opened | null>(null)
  const [problem, setProblem] = useState('')
  const more = (before?: string) => listEmails(keys, before).then(({ emails, next }) => { setList((old) => [...(before ? old ?? [] : []), ...emails]); setNext(next) }).catch((e) => setProblem(e.message))
  useEffect(() => { more() }, [keys])
  if (problem) return <p className="note" role="alert">{problem}</p>
  if (!list) return <p className="note" role="status">Opening the email.</p>
  if (open) return (
    <article className="email">
      <button className="btn quiet" onClick={() => setOpen(null)}>Back to the list</button>
      <h3>{open.subject || '(no subject)'}</h3>
      <p className="mail">From {open.from}{open.date && ` · ${when(Date.parse(open.date))}`}</p>
      <pre className="body">{open.text || 'This email has no text.'}</pre>
      {open.attachments.length > 0 && <p>Attachments: {open.attachments.join(', ')}. Your agent can read them in your AI app.</p>}
    </article>
  )
  if (!list.length) return <p>No email yet. Anything sent to this address shows up here.</p>
  return (
    <>
      <ul className="inbox">{list.map((e) => (
        <li key={e.id}><button onClick={() => readEmail(keys, e.id).then(setOpen).catch((x) => setProblem(x.message))}>
          <b>{e.subject || '(no subject)'}</b><span>{e.from}</span><time>{when(e.receivedAt)}</time>
        </button></li>))}
      </ul>
      {next && <button className="btn quiet" onClick={() => more(next)}>Older email</button>}
    </>
  )
}

function Logins({ keys }: Panel) {
  const [list, setList] = useState<Awaited<ReturnType<typeof listLogins>> | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => { listLogins(keys).then(setList).catch((e) => setProblem(e.message)) }, [keys])
  if (problem) return <p className="note" role="alert">{problem}</p>
  if (!list) return <p className="note" role="status">Opening the logins.</p>
  if (!list.length) return <p>No logins yet. Your agent saves them when it opens an account, and you approve each one.</p>
  return (
    <>
      <p className="small">Passwords and 2FA keys never show on this page. Your agent fills them in without seeing them.</p>
      <ul className="inbox">{list.map((l) => <li key={l.id}><div><b>{l.site}</b><span>{l.username}</span><time>{l.has2fa ? '2FA saved' : ''}</time></div></li>)}</ul>
    </>
  )
}

function Memory({ keys }: Panel) {
  const [list, setList] = useState<Awaited<ReturnType<typeof listNotes>> | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => { listNotes(keys).then(setList).catch((e) => setProblem(e.message)) }, [keys])
  if (problem) return <p className="note" role="alert">{problem}</p>
  if (!list) return <p className="note" role="status">Opening the memory.</p>
  if (!list.length) return <p>No notes yet. Your agent saves what will matter later, in every chat and AI app.</p>
  return <ul className="inbox notes">{list.map((n) => <li key={n.id}><div><p>{n.text}</p><time>{n.savedBy === 'owner' ? 'You' : 'Your agent'} · {when(n.savedAt)}</time></div></li>)}</ul>
}

function Role({ keys }: Panel) {
  const [job, setJob] = useState<Job | null>(null)
  const [state, setState] = useState('')
  useEffect(() => { readRole(keys).then((r) => setJob(r?.job ?? 'researcher')).catch((e) => setState(e.message)) }, [keys])
  if (!job) return <p className="note" role="status">{state || 'Opening the permissions.'}</p>
  const save = () => { setState('Saving.'); saveRole(keys, job).then(() => setState('Saved. Your agent follows these from the next step on.'), (e) => setState(e.message)) }
  return (
    <div className="role">
      <PermissionPicker job={job} onChange={(j) => { setJob(j); setState('') }} idPrefix="agent" />
      <button className="btn" disabled={typeof job !== 'string' && !job.title.trim()} onClick={save}>Save permissions</button>
      <p className="note" role="status" aria-live="polite">{state}</p>
    </div>
  )
}

function Connect({ row }: Panel) {
  return (
    <div className="connect">
      <p>Your AI app reaches {row.name} through the Valid program on the same computer. It holds the keys there and opens the windows where you approve each step.</p>
      <ol className="list">
        <li>On the computer with Claude, Codex or Cursor, run:<pre><code>npx -y valid-agent-id open</code></pre></li>
        <li>Open “Bring back an agent you already have”, type {row.name} and the Valid code, and sign with this wallet. {row.name} is now on that computer too.</li>
        <li>Open the Connect tab there and paste the message into your AI app.</li>
      </ol>
      <p><a href="/docs/#connect">More about connecting an AI app</a></p>
    </div>
  )
}

// The tabs of an opened agent, in the order they show.
const PANELS: Record<string, ComponentType<Panel>> = { Email: Emails, Logins, Memory, Permissions: Role, Connect }

// The tabs of one agent. They are always there; until the agent is opened in this browser, every tab but Connect
// shows the form that opens it.
export default function AgentView({ row, session, keys, wallet, setWallet, onKeys }: { row: AgentRow; session: Session; keys: Keys | null; wallet: Wallet | null; setWallet: (w: Wallet) => void; onKeys: (k: Keys) => void }) {
  const [tab, setTab] = useState('Email')
  const Shown = PANELS[tab]
  const locked = !keys && tab !== 'Connect'
  return (
    <div className="agent-view">
      <div role="tablist" aria-label={`${row.name}’s things`} className="tabs">{Object.keys(PANELS).map((t) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}</div>
      <div role="tabpanel" className="panel">
        {locked ? <Unlock row={row} session={session} wallet={wallet} setWallet={setWallet} onKeys={onKeys} /> : <Shown keys={keys!} row={row} />}
      </div>
    </div>
  )
}
