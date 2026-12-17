import jobs from './jobs.json'
import SignIn from './SignIn.tsx'

const title = (id: string) => jobs.abilities.find((a) => a.id === id)!.title
const ROLES = [
  ...Object.values(jobs.roles).map((r) => [r.title, r.about, r.can.length === jobs.abilities.length ? 'Everything, with your approval each time' : r.can.map((id, i) => (i ? title(id).toLowerCase() : title(id))).join(', ') || 'Read only']),
  ['Custom', 'You name the role.', 'Any mix you like, from read only to placing orders'],
]

export default function Permissions() {
  return (
    <>
      <section>
        <div className="wrap">
          <div className="intro"><h2>One sign-in, step by step.</h2><p>The password and the 2FA code go from your computer straight to the website, and your agent never sees them. Click a button to try it.</p></div>
          <SignIn />
        </div>
      </section>
      <section className="after">
        <div className="wrap">
          <div className="intro"><h2>Pick a role, or make your own.</h2><p>The role sets the limits, and you can change it anytime. Anything you turn off stops right away.</p></div>
          <table className="roles">
            <thead><tr><th scope="col">Role</th><th scope="col">What the agent does</th><th scope="col">Allowed</th></tr></thead>
            <tbody>{ROLES.map(([a, b, c]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td><td data-label="Allowed">{c}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </>
  )
}
