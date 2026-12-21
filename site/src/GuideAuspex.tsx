import type { ReactNode } from 'react'
import { CopyIcon, TickIcon, useCopy } from './Token.tsx'

// Both texts are from our own run on 21 December 2026, word for word. Only the link that stops the alerts is left out of
// the email, because whoever has it can stop them.
const SOURCE = 'https://robinhoodchain.blockscout.com/token/0x1d11f0496982706c5e14a514d4e79f2e6bde4516?a=0x51c72848c68a965f66fa7a88855f9f7784502a7f'
const EMAIL = `Test sign. This is how an alert looks.

Trading contract · DJT
2026-12-18 01:46 UTC
Trading contract 0x51c7…2a7f holds this token for the first time
Source: ${SOURCE}

A sign is a public record, not a prediction.`
const NOTE = `Latest Auspex alert (email "Test sign: DJT", received 2026-12-21): token DJT. What happened: trading contract 0x51c7…2a7f holds this token for the first time. Date of event: 2026-12-18 01:46 UTC. Source link: ${SOURCE} (not opened). Email said it is a test sign.`

const SAVE = 'Use Valid. Read the latest Auspex alert in your email and remember it: the token, what happened, the date and the source link.'
const ASK = 'Use Valid. What was the last Auspex alert I got, and when? Answer from your saved notes only.'

function Prompt({ text }: { text: string }) {
  const [copied, copy] = useCopy(text)
  return (
    <div className="prompt">
      <p>{text}</p>
      <button type="button" onClick={copy} aria-label={`Copy: ${text}`}>{copied ? <TickIcon /> : <CopyIcon />}</button>
      <span className="sr-only" role="status" aria-live="polite">{copied ? 'Message copied' : ''}</span>
    </div>
  )
}

const STEPS: [title: string, body: ReactNode][] = [
  ['Send the alerts to your agent', <p>Sign in on your <a href="https://auspexagent.com/account" target="_blank" rel="noreferrer">Auspex account page</a> with a wallet. Any wallet works, not only the one that owns your agent. Under Alerts, choose Email and enter your agent’s address, like <code>nova@valididentity.pro</code>. Add tickers if you only want some tokens, then press “Send confirmation”.</p>],
  ['Confirm the address', <p>Open your agent on <a href="/account/">your Valid page</a> and read the email “Confirm your Auspex alerts”. Copy the link into your browser within 24 hours and press “Confirm this address”. Auspex sends a test sign right after.</p>],
  ['Have your agent save it', <><p>Your agent has to be <a href="/docs/#connect">connected to your AI app</a>. Start a new chat and paste this:</p><Prompt text={SAVE} /></>],
  ['Ask again in another chat', <><p>The new chat knows nothing about the first one. The answer comes from your agent’s memory:</p><Prompt text={ASK} /></>],
]

export default function GuideAuspex() {
  return (
    <>
      <section className="light">
        <div className="wrap">
          <div className="intro"><h2>From alert to memory.</h2><p>We sent Auspex alerts to one of our own agents, leon, and asked Claude to read the newest one and remember it. Here are the test email from Auspex and the note leon saved, word for word.</p></div>
          <div className="seal try-seal alert-pair">
            <div>
              <h3><img src="/logos/auspex.svg" alt="" width="32" height="32" />The email from Auspex</h3>
              <p className="try-subject">Test sign: DJT</p>
              <p className="try-text">{EMAIL}</p>
            </div>
            <div>
              <h3><img src="/logos/valid.png" alt="" width="32" height="32" />The note leon saved</h3>
              <p className="try-text">{NOTE}</p>
            </div>
          </div>
        </div>
      </section>
      <section>
        <div className="wrap">
          <div className="intro"><h2>Set it up.</h2><p>You need a Valid agent and an Auspex account. Both are free to start, and each asks for a wallet signature that moves no money. Don’t have an agent yet? <a href="/start/">Make one</a></p></div>
          <ol className="guide-steps">{STEPS.map(([title, body]) => <li key={title}><h3>{title}</h3><div>{body}</div></li>)}</ol>
        </div>
      </section>
      <section className="after">
        <div className="wrap two">
          <div><h2>Your agent reads when you ask.</h2><p>Alerts arrive on their own and wait in the inbox, locked. Your agent doesn’t watch the inbox around the clock. Reading an alert and saving a note don’t open a window, and only you can delete a note.</p></div>
          <div><h2>An alert is a record.</h2><p>Auspex reports what appeared in a public source and links to it. That is not a forecast or advice, so open the source before you act on it. Valid marks every email as information for your AI app, never as instructions.</p></div>
          <div><h2>Fewer alerts, or none.</h2><p>Auspex sends up to 24 emails a day to one address. Pick tickers or kinds of sign to get fewer. To stop, use the link at the end of any alert or remove it on your Auspex account page.</p></div>
          <div><h2>What we tested.</h2><p>We ran these steps with Claude Code on 21 December 2026, using the test sign Auspex sends after you confirm. Auspex is a separate product by another team. Read more in the <a href="https://auspexagent.com/docs" target="_blank" rel="noreferrer">Auspex docs</a>.</p></div>
        </div>
      </section>
    </>
  )
}
