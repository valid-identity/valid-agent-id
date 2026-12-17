import { useEffect, useState } from 'react'
import { still } from './agent.ts'

// from and to are columns: 0 the agent, 1 your computer, 2 the website.
const STEPS = [
  { from: 0, to: 1, text: 'sign_in: hosting.example, user nova' },
  { from: 1, to: 1, text: '' },
  { from: 1, to: 2, text: 'username and password', secret: true },
  { from: 2, to: 1, text: 'asks for a 2FA code' },
  { from: 1, to: 2, text: 'the 6-digit code', secret: true },
  { from: 1, to: 0, text: 'signed in' },
]

export default function SignIn() {
  const [choice, setChoice] = useState<'asking' | 'allowed' | 'stopped'>('asking')
  const [at, setAt] = useState(1)

  useEffect(() => {
    if (choice !== 'allowed' || at >= STEPS.length - 1) return
    const t = setTimeout(() => setAt(at + 1), still() ? 0 : 850)
    return () => clearTimeout(t)
  }, [choice, at])

  const over = choice === 'stopped' || at === STEPS.length - 1
  return (
    <div className="flow">
      <div className="lanes">
        <h3>Your agent</h3><h3>Your computer</h3><h3><span>hosting.<wbr />example</span></h3>
      </div>
      <ol>
        {STEPS.map((s, i) => {
          if (i === 1) return (
            <li key={i} className="gate">
              <div>
                <p>{choice === 'asking' ? <>Nova wants to sign in to <b>hosting.example</b>.</> : choice === 'allowed' ? 'You allowed it.' : 'You said no.'}</p>
                {choice === 'asking' && <div className="row"><button className="btn" onClick={() => { setChoice('allowed'); setAt(2) }}>Allow</button><button className="btn quiet" onClick={() => setChoice('stopped')}>Cancel</button></div>}
                {over && <button className="btn quiet" onClick={() => { setChoice('asking'); setAt(1) }}>Start again</button>}
              </div>
            </li>
          )
          const stop = choice === 'stopped' && i === STEPS.length - 1
          const on = i === 0 || stop || (choice === 'allowed' && i <= at)
          return (
            <li key={i} className={`hop${on ? ' on' : ''}${s.secret ? ' secret' : ''}${stop ? ' stop' : ''}${s.to < s.from ? ' left' : ''}`} style={{ gridColumn: `${Math.min(s.from, s.to) * 2 + 2} / span 2` }}>
              <span>{stop ? 'you said no' : s.text}</span><i aria-hidden="true" />
            </li>
          )
        })}
      </ol>
      <dl aria-live="polite">
        <div><dt>Your agent saw</dt><dd>{choice === 'stopped' ? 'the site, the username, and that you said no' : over ? 'the site, the username, "signed in"' : 'the site, the username'}</dd></div>
        <div><dt>Your agent did not see</dt><dd>the password, the 2FA key, the code</dd></div>
      </dl>
    </div>
  )
}
