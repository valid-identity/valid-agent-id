import { useEffect, useState, type ComponentType } from 'react'
import Account from './Account.tsx'
import Approve from './Approve.tsx'
import { toAgent } from './agent.ts'
import { ASKED } from './asked.ts'
import { Brand, Social } from './Brand.tsx'
import Docs from './Docs.tsx'
import Field from './Field.tsx'
import GuideAuspex from './GuideAuspex.tsx'
import Home, { Hero } from './Home.tsx'
import Permissions from './Permissions.tsx'
import { PAGES, pageAt } from './meta.ts'
import Security from './Security.tsx'
import { kept } from './session.ts'
import Setup from './Setup.tsx'
import Stats from './Stats.tsx'
import Token from './Token.tsx'
import Tools from './Tools.tsx'
import Try from './Try.tsx'

const Faq = () => <section className="first"><div className="wrap narrow">{ASKED.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div></section>

const VIEWS: Record<string, [title: string, lead: string, body: ComponentType]> = {
  '/try/': ['Send an email we can’t read later.', 'We give you a temporary address. You write to it from your own email. Then you see what our server keeps, next to what your browser opens.', Try],
  '/permissions/': ['Your agent asks. You decide.', 'Your agent works inside your AI app. Before signing in, sending or changing anything, a window opens on your computer and waits for your answer.', Permissions],
  '/security/': ['You hold the only key.', 'Stored email, logins and memory are locked with keys made from your wallet and your Valid code. We have neither.', Security],
  '/tools/': ['19 tools. None of them reveal a password.', 'Valid plugs into your AI app as an MCP server, the standard way to give an AI new abilities. Your agent’s role decides which of these are switched on.', Tools],
  '/docs/': ['Docs', 'Connect an AI app, pick a role, and see what the program sends to the server.', Docs],
  '/guides/auspex/': ['Let your agent remember Auspex alerts.', 'Auspex watches public records on Robinhood Chain. Send the alerts to your agent’s own inbox, and your AI app can read them, save them and find them again in a new chat.', GuideAuspex],
  '/account/': ['Your account', 'The agents your wallet owns. Open an agent to read the email, logins and memory. A browser that opened it before needs only your wallet. A new browser asks for the Valid code once.', Account],
  '/approve/': ['Answer your agent.', 'Questions from your agent open here, in your wallet app’s browser. Your wallet signs the answer, and your computer checks it.', Approve],
  '/stats/': ['Valid in numbers.', 'Live totals from the Valid server: the agents, what they hold, and what Valid has earned. Nobody is named.', Stats],
  '/token/': ['The Valid token.', 'The one real address, and where to check it.', Token],
  '/faq/': ['Questions and answers', 'Still wondering about something? Start here.', Faq],
}

export default function App({ path }: { path: string }) {
  const page = pageAt(path)
  const [title, lead, Body] = VIEWS[page.path] ?? ['Page not found.', 'This page doesn’t exist. Pick another one above.', () => null]
  const home = page.path === '/'
  const start = page.path === '/start/'
  const agent = toAgent('')
  const [signedIn, setSignedIn] = useState(false)
  useEffect(() => setSignedIn(Boolean(kept())), [path]) // Only the browser knows, so not in the built page.
  return (
    <>
      <div className="hero">
        <Field agent={agent} quiet={start} />
        <div className="wrap">
          <header>
            <Brand />
            <nav aria-label="Main">{PAGES.filter((p) => p.nav).map((p) => <a key={p.path} href={p.path} aria-current={p === page ? 'page' : undefined}>{p.nav}</a>)}</nav>
            <Social />
            {signedIn ? <a className="btn" href="/account/">Account</a> : <a className="btn" href="/start/">Sign in</a>}
          </header>
          {home ? <Hero /> : start ? <Setup /> : <div className="top"><h1>{title}</h1><p className="lead">{lead}</p></div>}
        </div>
      </div>
      <main>{home ? <Home /> : !start && <Body />}</main>
      {!start && page.path !== '/account/' && (
        <div className="close">
          <Field agent={agent} />
          <div className="wrap"><h2>Give your agent a name.</h2><a className="btn" href="/start/">Get started</a></div>
        </div>
      )}
      <footer>
        <div className="wrap">
          <div><Brand /><p>An ID for AI agents: a name, an email address, saved logins, 2FA codes and memory. The ID belongs to your wallet, and you approve what your agent does.</p><Social /></div>
          <nav aria-label="Footer">{PAGES.filter((p) => !['/account/', '/approve/'].includes(p.path)).map((p) => <a key={p.path} href={p.path}>{p.nav || p.foot || (p.path === '/' ? 'Home' : 'Sign in')}</a>)}</nav>
          <small>© 2026 Valid. Released under the MIT License.</small>
        </div>
      </footer>
    </>
  )
}
