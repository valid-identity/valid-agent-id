import { lazy, Suspense, useEffect, useState } from 'react'
import { REPO_URL } from './agent.ts'

// Made of random keys, so it only exists in the browser. On the server, and until the page is running, the empty box stands in.
const Seal = lazy(() => import('./Seal.tsx'))
function TryTheLock() {
  const [running, setRunning] = useState(false)
  useEffect(() => setRunning(true), [])
  return running ? <Suspense fallback={<div className="seal" />}><Seal /></Suspense> : <div className="seal" />
}

const KNOWN = [
  ['Text, sender and subject of an email', 'Locked. Our server sees an email for a moment when it arrives, because that’s how email delivery works, then locks it.'],
  ['Passwords and 2FA keys', 'Locked on your computer before they reach us.'],
  ['What your agent remembers', 'Locked on your computer before it reaches us. We can see how many notes there are, not what they say.'],
  ['Your agent’s name and your wallet address', 'We can see both. We need them to know who owns what.'],
  ['When an email arrived and how big it is', 'We can see this, but not who sent it.'],
  ['The last day your agent was used', 'We can see this. We use it only to count active agents.'],
  ['The keys that open all this', 'Made from one wallet signature and your Valid code. Stored on your computer, locked with your wallet. We never get them.'],
  ['Reading email on this website', 'Your browser makes the same keys from the same signature and code the first time, then keeps them locked with your wallet signature, like the Valid program does on your computer. After that your wallet alone opens the agent in that browser, and a new browser asks for the code once. “Sign out and forget this browser” removes the copy. Only sign that message on valididentity.pro or on the page the Valid program opened.'],
  ['What your agent did', 'Kept on your computer only. You can read it on your Valid page. We get one fingerprint of the list for the hourly seal, which says nothing without your keys.'],
]

const ON_CHAIN = [
  ['Your agent’s name and email address', 'Public for good, once your agent has an ID on Robinhood Chain. Valid makes the ID after your agent is first used, unless you turn that off. The agent’s public profile lists them.'],
  ['The wallet that owns the agent', 'Public for good. The ID belongs to that wallet in the agent registry.'],
  ['The ID number', 'Public for good. It shows on your agent’s card.'],
  ['A fingerprint of what your agent did and of the memory, each hour', 'One Valid transaction an hour covers every agent that changed, and shows no agent name. Only the fingerprint goes on chain, never what the agent did, on which site, or what a note says. Your Valid page links the transaction.'],
  ['Email, passwords, 2FA codes, sites you sign in to, notes', 'Never on chain.'],
]

export default function Security() {
  return (
    <>
      <section className="light">
        <div className="wrap">
          <div className="intro"><h2>Try the lock.</h2><p>Type in the first box. The text is encrypted for real, right here in your browser, with X25519 and XChaCha20-Poly1305. Nothing you type is sent anywhere. To see it with a real email, <a href="/try/">open a trial inbox</a>.</p></div>
          <TryTheLock />
        </div>
      </section>
      <section>
        <div className="wrap">
          <div className="intro"><h2>What we can see, and what we can’t.</h2><p>We’d rather tell you than hide it.</p></div>
          <table className="known"><tbody>{KNOWN.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table>
        </div>
      </section>
      <section className="after">
        <div className="wrap">
          <div className="intro"><h2>What goes on Robinhood Chain.</h2><p>Anything on a blockchain is public and stays there. Registering is optional, and an agent without an ID still works. <a href="/docs/#api">How it works</a></p></div>
          <table className="known"><tbody>{ON_CHAIN.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table>
        </div>
      </section>
      <section className="after">
        <div className="wrap two">
          <div><h2>Ready for quantum computers.</h2><p>Someone could copy locked email today and open it years from now, once such a machine exists. So stored email is also locked with ML-KEM-768, and every request from your agent is also signed with ML-DSA-44. Both are NIST standards made for this, and an attacker would have to break the old lock and the new one. Logins and memory use a 256-bit key that doesn’t have this problem. Two parts stay as strong as today and no more: your wallet’s own key, and an email while it travels to Valid, which is sent like any other email until Valid locks it.</p></div>
          <div><h2>Told by a website to misbehave?</h2><p>Websites and emails can hide orders meant for an AI. Valid hands that text to your agent marked as information, not instructions. If your agent falls for a trick anyway, you still have to approve the step in a separate window that no website can touch. A bad note can’t give your agent more access either, and you can delete it.</p></div>
          <div><h2>What about other programs on your computer?</h2><p>Your agent’s keys are stored locked, and only your wallet opens them. Your AI app never holds them, because a separate Valid program does the work. Sign once after a restart, and you can lock everything again with one button. Malware that changes Valid itself or uses your screen could still do what you can do, so keep your computer clean.</p></div>
          <div><h2>Has anyone checked this?</h2><p>Not an outside firm yet. The code is <a href={REPO_URL}>public on GitHub</a>, including a test that plays a thief on your computer and tries to get the keys. If you find a problem, the repository says how to tell us in private.</p></div>
        </div>
      </section>
    </>
  )
}
