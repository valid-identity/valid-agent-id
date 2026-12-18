import jobs from './jobs.json'
import SignIn from './SignIn.tsx'

const title = (id: string) => jobs.abilities.find((a) => a.id === id)!.title
const ROLES = [
  ...Object.values(jobs.roles).map((r) => [r.title, r.about, r.can.length === jobs.abilities.length ? 'Everything, with your approval each time' : r.can.map((id, i) => (i ? title(id).toLowerCase() : title(id))).join(', ') || 'Read only']),
  ['Custom', 'You name the role.', 'Any mix you like, from read only to placing orders'],
]

const ASKS = [
  ['Signing in', 'Allow. The password and 2FA code are filled in for you.'],
  ['Replying to an email', 'Send, after you read the text.'],
  ['Opening a new account', 'Allow, then you agree to the site’s terms yourself.'],
  ['Opening a confirmation link from an email', 'Allow.'],
  ['Sending or changing anything on a website', 'Allow. Whatever the page would send waits until you answer.'],
  ['Saving a login', 'You type the password in the window yourself.'],
  ['Deleting email or a login', 'Delete. Deleted means gone for good.'],
]

const NEVER = [
  ['See a password or 2FA code', 'Pages reach your agent with passwords hidden, and saved logins are filled in without being shown.'],
  ['Type card details or attach a file', 'Those fields are yours to fill in, in the window that is open.'],
  ['Wander off to another site', 'Your agent can’t type an address, and a link to another site is stopped.'],
  ['Email someone first', 'Replies only go to people who wrote to your agent.'],
  ['Change the role or the limits', 'Only you can, on your Valid page.'],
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
      <section className="after">
        <div className="wrap">
          <div className="intro"><h2>Always asks you first.</h2><p>These open a window on your computer and wait for your answer, whatever the role.</p></div>
          <table className="known"><tbody>{ASKS.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table>
        </div>
      </section>
      <section className="after">
        <div className="wrap">
          <div className="intro"><h2>Never possible.</h2><p>Blocked by the program itself, not just asked of the AI.</p></div>
          <table className="known"><tbody>{NEVER.map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody></table>
        </div>
      </section>
      <section className="after">
        <div className="wrap two">
          <div><h2>Every approval, on the record.</h2><p>Coming soon: each hour, a fingerprint of the approvals you gave goes on Robinhood Chain, so anyone can check that your agent only acted with your yes. What you approved and where stays private. <a href="/security/">What goes on chain</a></p></div>
          <div><h2>Trusted sites, later.</h2><p>On the roadmap: let your agent sign in to sites you pick, or answer senders you pick, without asking each time. New sites, payments and deletes will always ask, and every step will still go on the record.</p></div>
        </div>
      </section>
    </>
  )
}
