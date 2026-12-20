import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { SERVER } from './vault.ts'

// The public totals from the server's /stats: how many agents there are, what they hold and what Valid has earned,
// plus the last 30 days one by one. Only totals, never which wallet or agent. Read live each time the page opens;
// nothing here is typed in by hand.
type Day = { date: string; agents: number; emails: number; payments: number }
type Totals = {
  wallets: number; agents: number; activeThisWeek: number
  withEmail: number; emails: number; withLogins: number; logins: number; withMemory: number; notes: number
  chainIds: number; seals: number; payments: number; earnedUsdg: number
  days: { agentsBefore: number; list: Day[] }
}

const count = (n: number) => n.toLocaleString('en-US')
const usdg = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

// The width the chart really has, so text stays the same size on a phone and on a wide screen.
function useWidth<T extends HTMLElement>() {
  const box = useRef<T>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const seen = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    seen.observe(box.current!)
    return () => seen.disconnect()
  }, [])
  return [box, width] as const
}

// A round top for the y axis: 1, 2 or 5 times a power of ten, and at least 4.
function roundTop(max: number) {
  const top = Math.max(4, max)
  const step = 10 ** Math.floor(Math.log10(top))
  return [1, 2, 5, 10].map((m) => m * step).find((v) => v >= top)!
}

type Point = { date: string; value: number }

// One series over 30 days. "line" for a running total, "bars" for a count per day. The pointer or the arrow keys pick
// a day; the readout above the plot shows that day's value, and the table under the charts has every day too.
function DayChart({ points, kind, unit, label }: { points: Point[]; kind: 'line' | 'bars'; unit: [string, string]; label: string }) {
  const [box, width] = useWidth<HTMLDivElement>()
  const [at, setAt] = useState<number | null>(null)
  const H = 200, top = 12, bottom = 26, left = 36, right = 12
  const plotW = Math.max(120, width - left - right), plotH = H - top - bottom
  const max = roundTop(Math.max(...points.map((p) => p.value)))
  const slot = plotW / points.length
  const x = (i: number) => left + slot * i + slot / 2
  const y = (v: number) => top + plotH - (v / max) * plotH
  const shown = at ?? points.length - 1
  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setAt(Math.min(points.length - 1, Math.max(0, Math.floor((e.clientX - r.left - left) / slot))))
  }
  const key = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!step) return
    e.preventDefault()
    setAt(Math.min(points.length - 1, Math.max(0, shown + step)))
  }
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('')
  const area = `${line}L${x(points.length - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z`
  const bar = Math.min(24, Math.max(3, slot - 2))
  const p = points[shown]

  return (
    <div className="day-chart" ref={box}>
      <p className="readout" aria-live="polite"><b>{count(p.value)}</b> {p.value === 1 ? unit[0] : unit[1]} <span>{shortDate(p.date)}</span></p>
      <svg width={width} height={H} role="img" aria-label={label} tabIndex={0} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        {[0, max / 2, max].map((t) => (
          <g key={t}>
            <line x1={left} x2={left + plotW} y1={y(t)} y2={y(t)} className="grid" />
            <text x={left - 8} y={y(t) + 4} className="tick" textAnchor="end">{count(t)}</text>
          </g>
        ))}
        {[0, Math.floor(points.length / 2), points.length - 1].map((i) => (
          <text key={i} x={x(i)} y={H - 6} className="tick" textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}>{shortDate(points[i].date)}</text>
        ))}
        {kind === 'line' ? (
          <>
            <path d={area} className="wash" />
            <path d={line} className="trace" />
            {at !== null && <line x1={x(shown)} x2={x(shown)} y1={top} y2={top + plotH} className="cross" />}
            <circle cx={x(shown)} cy={y(p.value)} r={5} className="dot" />
          </>
        ) : points.map((d, i) => {
          const h = (d.value / max) * plotH
          const r = Math.min(4, h / 2)
          const x0 = x(i) - bar / 2, y0 = top + plotH - h
          return <path key={d.date} className={i === shown && at !== null ? 'bar lit' : 'bar'}
            d={h <= 0 ? '' : `M${x0},${top + plotH}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + bar - r}Q${x0 + bar},${y0} ${x0 + bar},${y0 + r}V${top + plotH}Z`} />
        })}
      </svg>
    </div>
  )
}

// A share of all agents, as a filled track with the count beside it.
function Share({ label, part, all, note }: { label: string; part: number; all: number; note: string }) {
  const pct = all ? Math.round((part / all) * 100) : 0
  return (
    <div className="share">
      <div className="share-head"><span>{label}</span><b>{count(part)}</b></div>
      <div className="track" role="img" aria-label={`${label}: ${count(part)} of ${count(all)} agents, ${pct}%`}><i style={{ width: `${pct}%` }} /></div>
      <small>{all ? `${pct}% of agents · ${note}` : note}</small>
    </div>
  )
}

export default function Stats() {
  const [totals, setTotals] = useState<Totals | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (!SERVER) return setProblem('The Valid server isn’t online yet, so there are no numbers to show.')
    fetch(`${SERVER}/stats`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : Promise.reject())).then(setTotals).catch(() => setProblem('Valid didn’t answer. Try again in a minute.'))
  }, [])

  if (problem) return <section className="first stats"><div className="wrap"><p className="note" role="alert">{problem}</p></div></section>
  if (!totals) return <section className="first stats"><div className="wrap"><p className="note" role="status">Counting.</p></div></section>

  const t = totals
  let running = t.days.agentsBefore
  const grown = t.days.list.map((d) => ({ date: d.date, value: (running += d.agents) }))
  const mail = t.days.list.map((d) => ({ date: d.date, value: d.emails }))
  const madeThisMonth = t.agents - t.days.agentsBefore

  return (
    <section className="first stats"><div className="wrap">
      <dl className="heads">
        <div><dt>Agents</dt><dd>{count(t.agents)}</dd><small>owned by {count(t.wallets)} {t.wallets === 1 ? 'wallet' : 'wallets'}</small></div>
        <div><dt>Used this week</dt><dd>{count(t.activeThisWeek)}</dd><small>agents that did something in 7 days</small></div>
        <div><dt>Emails received</dt><dd>{count(t.emails)}</dd><small>locked before they were stored</small></div>
        <div><dt>USDG earned</dt><dd>{usdg(t.earnedUsdg)}</dd><small>from {count(t.payments)} {t.payments === 1 ? 'payment' : 'payments'} on Robinhood Chain</small></div>
      </dl>

      <div className="charts">
        <figure>
          <figcaption><h2>Agents, day by day</h2><p>Every agent ever made, over the last 30 days. {count(madeThisMonth)} new in that time.</p></figcaption>
          <DayChart points={grown} kind="line" unit={['agent', 'agents']} label={`Line chart of all agents over the last 30 days, from ${count(grown[0].value)} to ${count(grown.at(-1)!.value)}.`} />
        </figure>
        <figure>
          <figcaption><h2>Emails arriving</h2><p>Emails that reached an agent each day, over the last 30 days.</p></figcaption>
          <DayChart points={mail} kind="bars" unit={['email', 'emails']} label={`Bar chart of emails received each day over the last 30 days, ${count(mail.reduce((n, d) => n + d.value, 0))} in all.`} />
        </figure>
      </div>

      <div className="hold">
        <h2>What the agents hold</h2>
        <Share label="Agents with email" part={t.withEmail} all={t.agents} note={`${count(t.emails)} emails`} />
        <Share label="Agents with saved logins" part={t.withLogins} all={t.agents} note={`${count(t.logins)} logins, locked on the owner’s device`} />
        <Share label="Agents with memory" part={t.withMemory} all={t.agents} note={`${count(t.notes)} notes, locked the same way`} />
      </div>

      <dl className="chain">
        <div><dt>Agent IDs on Robinhood Chain<small>in the ERC-8004 agent registry</small></dt><dd>{count(t.chainIds)}</dd></div>
        <div><dt>Hourly seals<small>transactions holding a fingerprint of what the agents did</small></dt><dd>{count(t.seals)}</dd></div>
      </dl>

      <details className="day-table">
        <summary>Every day as a table</summary>
        <table>
          <thead><tr><th scope="col">Day</th><th scope="col">New agents</th><th scope="col">All agents</th><th scope="col">Emails</th><th scope="col">Payments</th></tr></thead>
          <tbody>{t.days.list.map((d, i) => (
            <tr key={d.date}><th scope="row">{shortDate(d.date)}</th><td>{count(d.agents)}</td><td>{count(grown[i].value)}</td><td>{count(d.emails)}</td><td>{count(d.payments)}</td></tr>
          ))}</tbody>
        </table>
      </details>

      <p className="small">Live from the server’s public <a href="/docs/#api"><code>GET /stats</code></a>, read fresh each time you open this page. Days are in UTC. Only totals: no wallet, agent or email is named, and what agents hold stays locked.</p>
    </div></section>
  )
}
