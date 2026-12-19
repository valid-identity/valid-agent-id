import { describe } from './access.ts'
import jobs from './jobs.json'
import SignIn from './SignIn.tsx'

const ROLES = [
  ...Object.values(jobs.roles).map((r) => [r.title, r.about, describe(r)]),
  ['Custom', 'You name the role.', 'You set email, logins, websites and memory to off, read, or read and write, and switch delete and orders on or off.'],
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
          <div className="intro"><h2>Always asks you first.</h2><p>These open a window on your computer and wait for your answer, whatever the role. You can also answer them on your phone, signed with your wallet. Sign-ins, replies and steps on a site can skip the window once you put them on your trusted list.</p></div>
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
          <div><h2>Every action, on the record.</h2><p>Each hour, Valid puts one fingerprint of what your agent did and of the locked memory on Robinhood Chain. After that, no line of the activity list can be changed or left out without it showing, not even by Valid. What the agent did, where, and what a note says stays private. <a href="/security/">What goes on chain</a></p></div>
          <div><h2>Trusted, if you choose.</h2><p>Tick “Don’t ask again” in a window, or add a site or a sender on your Valid page. Your agent then signs in there, replies to that sender, or repeats that one step without a window, up to 20 times a day each. New accounts, payments, deletes and other sites always ask, every skipped window goes on the record, and you remove an entry with one click.</p></div>
        </div>
      </section>
    </>
  )
}
