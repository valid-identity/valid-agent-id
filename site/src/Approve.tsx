import { useEffect, useState } from 'react'
import { approvalMessage, hashOf, keepKey, keys, openWith } from './approve.ts'
import { findWallets, type Wallet } from './wallet.ts'

const SERVER: string = import.meta.env.VITE_VALID_SERVER ?? ''
type Question = { name: string; id: string; title: string; text: string; hash: string; until: number }
type View = { kind: 'loading' | 'empty' | 'paired' | 'nokey' | 'gone' | 'answered' | 'error'; note?: string } | { kind: 'question'; question: Question }

const hex = (text: string) => `0x${[...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, '0')).join('')}`
const shown = (name: string) => name[0].toUpperCase() + name.slice(1)

// Opened from the QR code once (#k=key&a=name), then from each Telegram link (#a=name&r=id).
export default function Approve() {
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [wallets, setWallets] = useState<Wallet[] | null>(null)
  const [busy, setBusy] = useState('')
  const [sent, setSent] = useState<'allow' | 'deny' | null>(null)

  useEffect(() => {
    const found = findWallets(setWallets)
    const params = new URLSearchParams(location.hash.slice(1))
    const [name, key, id] = ['a', 'k', 'r'].map((p) => params.get(p) ?? '')
    if (/^[a-z0-9-]{3,30}$/.test(name) && /^[0-9a-f]{64}$/.test(key)) {
      keepKey(name, key)
      history.replaceState(null, '', '/approve/') // The key leaves the address bar and the history.
      setView({ kind: 'paired', note: name })
    } else if (/^[a-z0-9-]{3,30}$/.test(name) && /^[0-9a-f]{32}$/.test(id)) {
      const kept = keys()[name]
      if (!kept) setView({ kind: 'nokey', note: name })
      else {
        fetch(`${SERVER}/approve/${name}/${id}`).then((r) => r.json().then((body) => ({ ok: r.ok, body }))).then(async ({ ok, body }) => {
          if (!ok) return setView({ kind: 'gone', note: body.error })
          if (body.answered) return setView({ kind: 'answered' })
          if (!body.open) return setView({ kind: 'gone', note: 'This question timed out. Your agent will ask again if it still needs it.' })
          const plain = await openWith(kept, body.sealed)
          const { title, text } = JSON.parse(plain)
          setView({ kind: 'question', question: { name, id, title, text, hash: await hashOf(plain), until: body.until } })
        }).catch(() => setView({ kind: 'error', note: 'This question could not be opened here. Answer it on your computer.' }))
      }
    } else setView({ kind: 'empty' })
    // A second link opened in the same tab only changes the part after #, which loads nothing by itself.
    const next = () => location.reload()
    addEventListener('hashchange', next)
    return () => { found(); removeEventListener('hashchange', next) }
  }, [])

  async function answer(wallet: Wallet, said: 'allow' | 'deny', question: Question) {
    setBusy('Sign the answer in your wallet.')
    try {
      const [address] = (await wallet.provider.request({ method: 'eth_requestAccounts' })) as string[]
      const signature = (await wallet.provider.request({ method: 'personal_sign', params: [hex(approvalMessage({ name: question.name, id: question.id, answer: said, hash: question.hash })), address] })) as string
      setBusy('Sending.')
      const response = await fetch(`${SERVER}/approve/${question.name}/${question.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answer: said, signature }) })
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? 'That did not go through')
      setSent(said)
    } catch (error) {
      setBusy((error as { code?: number }).code === 4001 ? 'You canceled it in the wallet.' : (error as Error).message)
      return
    }
    setBusy('')
  }

  const body = (() => {
    switch (view.kind) {
      case 'loading': return <p className="note" role="status">Opening.</p>
      case 'empty': return <p>Questions from your agent open here, from the link Valid sends to your Telegram. To set it up, open “Answer on your phone” on your Valid page.</p>
      case 'paired': return <><h2>Paired.</h2><p>Questions from {shown(view.note ?? '')} will open on this browser. Keep using this browser, in your wallet app, for the links that come to your Telegram.</p></>
      case 'nokey': return <><h2>Not paired in this browser.</h2><p>Open the link in the browser of your wallet app, where you scanned the QR code. Or pair again on your Valid page.</p><button className="btn quiet" onClick={() => navigator.clipboard.writeText(location.href)}>Copy this link</button></>
      case 'answered': return <p>This question is already answered.</p>
      case 'gone': case 'error': return <p role="alert">{view.note}</p>
      case 'question': {
        const { question } = view
        if (sent) return <><h2>{sent === 'allow' ? 'Allowed.' : 'Denied.'}</h2><p>Your computer checks your signature and goes on. You can close this page.</p></>
        return (
          <>
            <h2>{question.title}</h2>
            <pre className="asked">{question.text}</pre>
            <p className="note">Answer by {new Date(question.until).toLocaleTimeString()}. Your wallet signs the answer. It opens nothing and moves no money.</p>
            {wallets === null ? <p className="note" role="status">Looking for your wallet.</p>
              : wallets.length ? wallets.slice(0, 1).map((w) => (
                <div className="choice" key={w.id}>
                  <button className="btn" disabled={!!busy && !busy.startsWith('You')} onClick={() => answer(w, 'allow', question)}>Allow</button>
                  <button className="btn quiet" disabled={!!busy && !busy.startsWith('You')} onClick={() => answer(w, 'deny', question)}>Deny</button>
                </div>))
                : <p className="note">No wallet in this browser. Open the link in your wallet app’s browser.</p>}
            <p className="note" role="status" aria-live="polite">{busy}</p>
          </>
        )
      }
    }
  })()
  return <section className="first account approve"><div className="wrap narrow">{body}</div></section>
}
