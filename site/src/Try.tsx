import { useEffect, useRef, useState } from 'react'
import { forgetInbox, keptInbox, listInbox, newInbox, openEmail, sendSample, type Inbox, type Opened, type Row } from './tryInbox.ts'

const SHOWN = 420 // Bytes. Enough to see that it is noise, without a wall of it.
const LOOK_MS = 4_000
const hex = (b: Uint8Array) => Array.from(b.subarray(0, SHOWN), (x) => x.toString(16).padStart(2, '0')).join(' ')
const clock = (time: number) => new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export default function Try() {
  const [inbox, setInbox] = useState<Inbox | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [picked, setPicked] = useState<string | null>(null)
  const [mail, setMail] = useState<Opened | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => setInbox(keptInbox()), []) // Only the browser knows, so not in the built page.

  const look = async (from: Inbox) => {
    const next = await listInbox(from)
    setRows(next)
    setPicked((now) => (next.some(({ id }) => id === now) ? now : next[0]?.id ?? null))
  }
  const end = (e: unknown) => {
    if ((e as { status?: number }).status !== 404) return setError((e as Error).message)
    forgetInbox(); setInbox(null); setRows([]); setPicked(null); setMail(null)
    setError('The hour is over, so this inbox is gone. You can open a new one.')
  }

  useEffect(() => {
    if (!inbox) return
    let timer = 0
    let stopped = false
    const again = async () => {
      if (!document.hidden) await look(inbox).then(() => setError(''), (e) => { if (!stopped) end(e) })
      if (!stopped) timer = window.setTimeout(again, LOOK_MS)
    }
    again()
    return () => { stopped = true; clearTimeout(timer) }
  }, [inbox])

  useEffect(() => {
    if (!inbox || !picked) return
    let current = true
    openEmail(inbox, picked).then((m) => current && setMail(m), (e) => current && setError(e.message))
    return () => { current = false }
  }, [inbox, picked])

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError('')
    await work().catch(end)
    setBusy(false)
  }
  const start = () => run(async () => { setInbox(await newInbox()); requestAnimationFrame(() => box.current?.focus()) })
  const sample = () => run(async () => { await sendSample(inbox!); const next = await listInbox(inbox!); setRows(next); setPicked(next[0]?.id ?? null) })
  const copy = async () => { await navigator.clipboard.writeText(inbox!.address); setCopied(true); setTimeout(() => setCopied(false), 2_000) }

  return (
    <>
      <section className="light">
        <div className="wrap">
          {!inbox ? (
            <div className="intro">
              <h2>Open an inbox for an hour.</h2>
              <div>
                <p>Your browser makes a key and keeps it in this tab. You get a temporary email address to write to, and no wallet is needed.</p>
                <button className="btn try-start" onClick={start} disabled={busy}>{busy ? 'Opening…' : 'Open my inbox'}</button>
              </div>
            </div>
          ) : (
            <div ref={box} tabIndex={-1} className="try-open">
              <h2>Now send an email to this address.</h2>
              <div className="code-box"><span className="try-address">{inbox.address}</span><button className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
              <ol className="try-steps">
                <li>Copy the address above. It belongs to this page, not to you.</li>
                <li>Open your own email, like Gmail, and send any message to it.</li>
                <li>Come back here. Your message shows up below.</li>
              </ol>
              <p className="try-ways"><a className="btn" href={`mailto:${inbox.address}?subject=${encodeURIComponent('Hello Valid')}&body=${encodeURIComponent('Can your server read this?')}`}>Write the email</a><button className="try-sample" onClick={sample} disabled={busy || rows.length >= 5}>Or skip it and use a sample</button></p>
              <p className="try-note">Works until {clock(inbox.until)}. Holds 5 emails.</p>
            </div>
          )}
          <p className="try-error" role="alert">{error}</p>
          {inbox && rows.length > 1 && (
            <div className="try-list" role="group" aria-label="Emails in this inbox">
              {rows.map((row) => <button key={row.id} aria-pressed={row.id === picked} onClick={() => setPicked(row.id)}>{clock(row.received_at)}</button>)}
            </div>
          )}
          {inbox && (
            <div className="seal try-seal">
              <div>
                <h3>What our server stores</h3>
                {mail ? <><p className="hex">{hex(mail.stored)}</p>{mail.stored.length > SHOWN && <p className="try-more">{(mail.stored.length - SHOWN).toLocaleString()} more bytes like this</p>}</> : <p className="hex">Nothing yet.</p>}
              </div>
              <div aria-live="polite">
                <h3>Opened with the key in your tab</h3>
                {mail ? <><p className="try-subject">{mail.subject || 'No subject'}</p><p className="try-from">From {mail.from || 'unknown'}</p><p className="try-text">{mail.text || 'This email has no text.'}</p></> : <p>Your message will show up here.</p>}
              </div>
            </div>
          )}
        </div>
      </section>
      <section>
        <div className="wrap two">
          <div><h2>What we can see.</h2><p>Our server sees an email for a moment when it arrives, because that’s how email delivery works. Then it locks the email for the key in your tab. After that we can see when it arrived and how big it is, not who sent it or what it says.</p></div>
          <div><h2>What happens to it.</h2><p>Close the tab and the key is gone, so nobody can open those emails again, including you. The address stops after one hour, and everything in the inbox is deleted at the next hourly cleanup.</p></div>
          <div><h2>How a real agent differs.</h2><p>An agent keeps the address. The keys come from your wallet and a Valid code, so you can open the inbox again later. An agent can also reply once you allow it, sign in to websites and remember things. This trial inbox only receives.</p></div>
          <div><h2>Check it yourself.</h2><p>Open the network panel in your browser and look at what the server sends back for an email. It is the same scrambled data as in the dark box. <a href="/security/">Read how the lock works</a></p></div>
        </div>
      </section>
    </>
  )
}
