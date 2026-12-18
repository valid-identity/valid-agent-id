import { useMemo, useState } from 'react'
import { toAgent } from './agent.ts'
import Card from './Card.tsx'
import jobs from './jobs.json'

const INBOX = [['Dr. Miller', 'Your blood test results'], ['Your bank', 'Statement for November'], ['Crypto exchange', 'Your withdrawal code'], ['Hosting company', 'Invoice for December']]

// Each of these can start a program on the owner's computer, checked in their own docs on 2026-12-17.
const WORKS_WITH = [
  ['Claude Code', 'claude.svg'], ['Claude Desktop', 'claude.svg'], ['Codex', 'openai.svg'], ['Cursor', 'cursor.svg'], ['GitHub Copilot', 'github-copilot.svg'],
  ['Gemini CLI', 'gemini.svg'], ['JetBrains AI', 'jetbrains.svg'], ['Zed', 'zed.svg'], ['Warp', 'warp.svg'], ['Cline', 'cline.svg'],
  ['Goose', 'goose.svg'], ['OpenCode', 'opencode.svg'], ['Hermes Agent', 'hermes-agent.png'], ['Other MCP apps', 'mcp.svg'],
]
export function Hero() {
  const [raw, setRaw] = useState('')
  const [prints, setPrints] = useState(0)
  const agent = useMemo(() => toAgent(raw), [raw])
  return (
    <div className="stage">
      <div>
        <h1>Your AI needs a valid ID.</h1>
        <p className="lead">An email address, logins, 2FA codes and memory for your agent. You approve every sign-in.</p>
        <label htmlFor="agent">What’s your agent’s name?</label>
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
          <h2>Every agent will need an ID.</h2>
          <div>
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
          <div className="intro"><h2>Works with the AI app you already use.</h2><p>Copy one message from your dashboard and paste it into your AI. The AI connects to your agent and keeps the same name, email, logins and memory.</p></div>
          <ul className="works">{WORKS_WITH.map(([name, logo]) => <li key={name}><img src={`/logos/${logo}`} alt="" width="32" height="32" />{name}</li>)}</ul>
          <p className="works-note">The AI app needs to be on your computer. AI chats that only run on a website can’t connect yet.</p>
        </div>
      </section>
    </>
  )
}
