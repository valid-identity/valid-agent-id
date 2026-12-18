import { useMemo, useRef, useState } from 'react'
import { toAgent } from './agent.ts'
import Card from './Card.tsx'
import jobs from './jobs.json'
import { CODE, create } from './sample.ts'
import type { Custom, Level } from './sample.ts'

const CUSTOM = 'Custom role'
const LEVELS: [Level, string][] = [['off', 'Off'], ['read', 'Read'], ['write', 'Read & write']]
type Role = Custom & { id: string }
const READY: Role[] = Object.entries(jobs.roles).map(([id, { title, access, delete: del, orders }]) => ({ id, title, access: access as Record<string, Level>, delete: del, orders }))

// The real setup, played on the page. Nothing here opens a wallet, and only this tab remembers the agent.
export default function Setup() {
  const [at, setAt] = useState(0)
  const [raw, setRaw] = useState('')
  const [role, setRole] = useState(READY[0])
  const [prints, setPrints] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const agent = useMemo(() => ({ ...toAgent(raw), job: role.title }), [raw, role.title])

  const go = (step: number) => {
    setAt(step)
    requestAnimationFrame(() => {
      title.current?.focus({ preventScroll: true })
      if (box.current!.getBoundingClientRect().top < 0) box.current!.scrollIntoView() // The step before could be much longer.
    })
  }
  const finish = () => {
    create(agent, role.id === 'custom' ? { title: role.title, access: role.access, delete: role.delete, orders: role.orders } : role.id)
    location.assign('/dashboard/')
  }
  const change = (next: Partial<Custom>) => {
    const access = next.access ?? role.access
    setRole({ id: 'custom', title: role.id === 'custom' ? role.title : CUSTOM, access, delete: next.delete ?? role.delete, orders: (next.orders ?? role.orders) && access.websites === 'write' })
  }
  const setLevel = (area: string, level: Level) => change({ access: { ...role.access, [area]: level } })

  const views = [
    <>
      <h1 ref={title} tabIndex={-1}>Sign in with your wallet.</h1>
      <p>Your wallet owns your agents. Signing in is free and moves no money.</p>
      <button className="btn" onClick={() => go(1)}>Sign in</button>
      <p className="small">This is a preview. No wallet opens and nothing is saved.</p>
    </>,
    <form onSubmit={(e) => { e.preventDefault(); go(2) }}>
      <h1 ref={title} tabIndex={-1}>Name your agent.</h1>
      <p>The name goes on your agent’s card and in the email address.</p>
      <label htmlFor="name">Agent name</label>
      <input id="name" maxLength={14} autoComplete="off" spellCheck={false} placeholder="Nova" value={raw} onChange={(e) => setRaw(e.target.value)} />
      <button className="btn">Continue</button>
    </form>,
    <>
      <h1 ref={title} tabIndex={-1}>Choose what {agent.name} can do.</h1>
      <p>Pick a role, or set the access yourself. You can change it anytime.</p>
      <fieldset className="pick">
        <legend>Role</legend>
        {[...READY, { ...role, id: 'custom', title: role.id === 'custom' ? role.title : CUSTOM }].map((r) => <label key={r.id}><input type="radio" name="role" checked={role.id === r.id} onChange={() => setRole(r)} /><span>{r.id === 'custom' ? 'Custom' : r.title}</span></label>)}
      </fieldset>
      {role.id === 'custom' && <><label htmlFor="role">Role name</label><input id="role" maxLength={24} autoComplete="off" value={role.title} onChange={(e) => setRole({ ...role, title: e.target.value })} /></>}
      <p className="small">{role.id === 'custom' ? 'Your own mix.' : jobs.roles[role.id as keyof typeof jobs.roles].about} You approve every reply, sign-in and website change.</p>
      {jobs.areas.map(({ id, title, read, write }) => {
        const level = role.access[id]
        return (
          <fieldset className="grid" key={id}>
            <legend>{title}</legend>
            <div className="levels">
              {LEVELS.map(([value, name]) => <label key={value}><input type="radio" name={`area-${id}`} checked={level === value} onChange={() => setLevel(id, value)} /><span>{name}</span></label>)}
            </div>
            <p className="small">{level === 'off' ? 'The agent has no access.' : level === 'read' ? read : `${read} ${write}`}</p>
          </fieldset>
        )
      })}
      <fieldset className="access">
        <legend>Switches</legend>
        {jobs.switches.map(({ id, title, about }) => {
          const blocked = id === 'orders' && role.access.websites !== 'write'
          const on = id === 'delete' ? role.delete : role.orders
          return <label key={id}><input type="checkbox" checked={on} disabled={blocked} onChange={(e) => change({ [id]: e.target.checked })} /><b>{title}</b><span>{about}</span></label>
        })}
      </fieldset>
      <button className="btn" onClick={() => { setPrints(prints + 1); go(3) }}>Create {agent.name}</button>
    </>,
    <>
      <h1 ref={title} tabIndex={-1}>Save your recovery code.</h1>
      <p>On a new computer, this code and your wallet bring {agent.name} back. This one is a sample.</p>
      <p className="secret">{CODE}</p>
      <button className="btn" onClick={finish}>I saved it. Open the dashboard</button>
    </>,
  ]

  return (
    <div className="setup" ref={box}>
      <div className="now">
        <ol aria-label="Steps">{jobs.steps.map((step, i) => <li key={step.title} className={i < at ? 'done' : undefined}><button aria-current={i === at ? 'step' : undefined} onClick={() => go(i)}>{step.title}</button></li>)}</ol>
        {views[at]}
      </div>
      <Card agent={agent} prints={prints} foot={at > 2 ? '0 logins   owner: you' : 'not issued yet'} />
    </div>
  )
}
