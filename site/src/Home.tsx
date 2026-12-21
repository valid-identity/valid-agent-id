import { useMemo, useState } from 'react'
import { shortCa, TICKER, toAgent, TOKEN_CA, X_URL } from './agent.ts'
import Card from './Card.tsx'
import { CaLine } from './Token.tsx'
import jobs from './jobs.json'

const INBOX = [['Dr. Miller', 'Your blood test results'], ['Your bank', 'Statement for November'], ['Crypto exchange', 'Your withdrawal code'], ['Hosting company', 'Invoice for December']]

// Each of these can start a program on the owner's computer, checked in their own docs on 2026-12-17.
const WORKS_WITH = [
  ['Claude Code', 'claude.svg'], ['Claude Desktop', 'claude.svg'], ['Codex', 'openai.svg'], ['Cursor', 'cursor.svg'], ['GitHub Copilot', 'github-copilot.svg'],
  ['Gemini CLI', 'gemini.svg'], ['JetBrains AI', 'jetbrains.svg'], ['Zed', 'zed.svg'], ['Warp', 'warp.svg'], ['Cline', 'cline.svg'],
  ['Goose', 'goose.svg'], ['OpenCode', 'opencode.svg'], ['Hermes Agent', 'hermes-agent.png'], ['Other MCP apps', 'mcp.svg'],
]
// The same prices as the Docs and the FAQ. Change them together.
const FREE_TO_START = [
  ['Your first agent', 'Free. One per wallet.'],
  ['Email address, logins, 2FA codes and memory', 'Included with every agent.'],
  ['ID on Robinhood Chain', 'Free. Valid pays the network fee and moves the ID to your wallet.'],
  ['Hourly seal on Robinhood Chain', 'Free. One Valid transaction an hour covers every agent.'],
  ['More agents', 'Paid once in USDG: 1 agent for 3, 5 for 10, 10 for 15.'],
  ['Email at your own domain', 'Receiving is free. Replying from it will be 12 USDG a year per domain.'],
]
// The same tiers as TIERS in app/src/holders.mjs. The token has no ticker or address on the site until it is out.
const FOR_HOLDERS = [
  ['Hold 1,000,000', '2 agents free'],
  ['Hold 5,000,000', '5 agents free, and replies from your own domain'],
  ['Hold 10,000,000', '10 agents free, and replies from your own domain'],
]

export function Hero() {
  const [raw, setRaw] = useState('')
  const [prints, setPrints] = useState(0)
  const agent = useMemo(() => toAgent(raw), [raw])
  return (
    <div className="stage">
      <div>
        {/* Checked on 2026-12-18: QuantSafe seals files, fly.ai signs trade logs, Mortise is a vault with post-quantum signatures. None is an agent ID that encrypts. */}
        <h1 className="claim">The first AI agent ID with post-quantum encryption on Robinhood Chain.</h1>
        <ul className="facts" aria-label="What is behind the card">
          <li>ML-KEM-768 + ML-DSA-44</li>
          <li>ERC-8004 ID on Robinhood Chain</li>
          <li>First agent free</li>
        </ul>
        <CaLine />
        <label htmlFor="agent" className="sr-only">What’s your agent’s name?</label>
        <form onSubmit={(e) => { e.preventDefault(); setPrints(prints + 1) }}>
          <input id="agent" maxLength={14} autoComplete="off" spellCheck={false} placeholder="Nova" value={raw} onChange={(e) => setRaw(e.target.value)} />
          <button className="btn">Print the card</button>
        </form>
      </div>
      <Card agent={agent} prints={prints} />
    </div>
  )
}

export default function Home() {
  const agent = toAgent('')
  return (
    <>
      <section>
        <div className="wrap intro">
          <div className="ask">
            <h2>Your AI needs a valid ID.</h2>
            <a className="btn" href="/start/">Make your first agent</a>
            <small>Your first agent is free. Signing with your wallet moves no money.</small>
            <a className="ask-try" href="/try/">Try an inbox without a wallet</a>
          </div>
          <div>
            <p className="first-line">An email address, logins, 2FA codes and memory for your agent. You approve every sign-in.</p>
            <p>Agents are starting to work without you. You give one a role, close the laptop, and the work goes on. Soon you’ll have several, each with a different job.</p>
            <p>Today most of them borrow your inbox and your accounts. With Valid, each agent gets a separate name, address, logins, memory and limits. Switch to another AI app, and your agent still remembers you.</p>
          </div>
        </div>
      </section>
      <section className="after">
        <div className="wrap">
          <div className="intro"><h2>Right now, your AI uses your inbox.</h2><p>To let an AI read one invoice, you usually connect everything. Give your agent a separate address, and your agent only sees what’s sent there.</p></div>
          <div className="boxes">
            <div>
              <h3>you@mail.example<span>your inbox, connected</span></h3>
              <ul>{INBOX.map(([a, b]) => <li key={a}><b>{a}</b><span>{b}</span><i>AI can read</i></li>)}</ul>
            </div>
            <div className="own">
              <h3>{agent.email}<span>your agent’s inbox</span></h3>
              <ul><li><b>Hosting company</b><span>Invoice for December</span><i>AI can read</i></li></ul>
              <p>Your private email stays with you.</p>
            </div>
          </div>
        </div>
      </section>
      <section className="after">
        <div className="wrap">
          <div className="intro"><h2>Four steps, then get to work.</h2><p>Start with your wallet. After that your agent asks before signing in, sending or changing anything.</p></div>
          <ol className="steps">{jobs.steps.map(({ title, about }) => <li key={title}><h3>{title}</h3><p>{about}</p></li>)}</ol>
        </div>
      </section>
      <section className="light">
        <div className="wrap">
          <div className="intro"><h2>Works with the AI app you already use.</h2><p>Copy one message from the Valid program on your computer and paste it into your AI. The AI connects to your agent and keeps the same name, email, logins and memory.</p></div>
          <ul className="works">{WORKS_WITH.map(([name, logo]) => <li key={name}><img src={`/logos/${logo}`} alt="" width="32" height="32" />{name}</li>)}</ul>
          <p className="works-note">The AI app needs to be on your computer. AI chats that only run on a website can’t connect yet.</p>
        </div>
      </section>
      <section className="after">
        <div className="wrap">
          <div className="intro"><h2>Free to start.</h2><p>Your first agent costs nothing, and neither does signing in with your wallet. You only pay for more agents.</p></div>
          <table className="known"><tbody>{FREE_TO_START.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table>
          <div className="holders">
            <h3>More free agents for holders.</h3>
            <p>Hold the Valid token in the wallet you sign in with. Valid reads the balance on Robinhood Chain, so there is nothing to stake or send. Packs add on top.</p>
            <table className="known"><tbody>{FOR_HOLDERS.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table>
            {TOKEN_CA
              ? <p className="not-out">The only ${TICKER} address is <a href="/token/"><code>{shortCa(TOKEN_CA)}</code></a>, the same as on <a href={X_URL} target="_blank" rel="noreferrer"><img src="/logos/x.svg" alt="" width="14" height="14" /> @validforagents</a>. Any other {TICKER} token isn’t ours.</p>
              : <p className="not-out">The token isn’t out yet. The address will be posted only on this site and on <a href={X_URL} target="_blank" rel="noreferrer"><img src="/logos/x.svg" alt="" width="14" height="14" /> @validforagents</a>. A token posted anywhere before that isn’t ours.</p>}
          </div>
          <p className="more"><a href="/docs/#robinhood">How Valid uses Robinhood Chain</a></p>
        </div>
      </section>
    </>
  )
}
