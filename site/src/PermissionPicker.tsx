// A role is a starting point that turns switches on, like the permission list of an API token. Changing a switch makes it a
// custom role. The Valid program checks the same list (app/connector/jobs.mjs), so what is unticked stays closed.
import jobs from './jobs.json'
import type { Job } from './vault.ts'

const CUSTOM = 'Custom role'
const ITEMS = jobs.permissions.flatMap(({ items }) => items as { id: string; title: string; about: string; needs?: string }[])
export const READY = Object.entries(jobs.roles).map(([id, { title, about, allow }]) => ({ id, title, about, allow }))

export const allowOf = (job: Job): string[] => (typeof job === 'string' ? READY.find((r) => r.id === job)?.allow ?? [] : job.allow)
export const titleOf = (job: Job) => (typeof job === 'string' ? READY.find((r) => r.id === job)?.title ?? 'Researcher' : job.title)

// Unticking a box also unticks what needs it: no replying without reading, no paying without posting.
function tidy(wanted: Set<string>) {
  const kept = new Set<string>()
  for (const { id, needs } of ITEMS) if (wanted.has(id) && (!needs || kept.has(needs))) kept.add(id)
  return [...kept]
}

export default function PermissionPicker({ job, onChange, idPrefix = 'p' }: { job: Job; onChange: (job: Job) => void; idPrefix?: string }) {
  const custom = typeof job !== 'string'
  const have = new Set(allowOf(job))
  const tick = (id: string, on: boolean) => {
    const wanted = new Set(have)
    if (on) wanted.add(id); else wanted.delete(id)
    onChange({ title: custom ? job.title : CUSTOM, allow: tidy(wanted) })
  }
  const picked = custom ? 'custom' : job
  const choose = (value: string) => onChange(value === 'custom' ? { title: CUSTOM, allow: [...have] } : value)
  return (
    <div className="perms">
      <label htmlFor={`${idPrefix}-role`}>Role</label>
      <select id={`${idPrefix}-role`} className="role-pick" value={picked} onChange={(e) => choose(e.target.value)}>
        {READY.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
        <option value="custom">Custom</option>
      </select>
      <p className="small">{custom ? 'Your own mix. Give it a name below.' : READY.find((r) => r.id === job)?.about} You approve every reply, sign-in and website change.</p>
      {custom && <><label htmlFor={`${idPrefix}-title`}>Role name</label><input id={`${idPrefix}-title`} maxLength={24} autoComplete="off" value={job.title} onChange={(e) => onChange({ ...job, title: e.target.value })} /></>}
      {/* One group per kind of access. Each opens to its switches, and the closed line says how many are on. */}
      <div className="access">
        {jobs.permissions.map(({ id, title, items }, i) => {
          const on = items.filter((item: { id: string }) => have.has(item.id)).length
          return (
            <details key={id} open={i === 0}>
              <summary><b>{title}</b><small>{on} of {items.length} allowed</small></summary>
              {items.map((item: { id: string; title: string; about: string; needs?: string }) => (
                <label key={item.id}>
                  <span><b>{item.title}</b><span>{item.about}</span></span>
                  <input type="checkbox" role="switch" checked={have.has(item.id)} disabled={Boolean(item.needs) && !have.has(item.needs!)} onChange={(e) => tick(item.id, e.target.checked)} />
                </label>
              ))}
            </details>
          )
        })}
      </div>
    </div>
  )
}
