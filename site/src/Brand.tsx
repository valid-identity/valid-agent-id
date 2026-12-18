import { REPO_URL, X_URL } from './agent.ts'

export const Brand = () => <a className="brand" href="/"><img src="/logos/valid.png" alt="" width="36" height="36" />Valid</a>

// Official marks from Simple Icons. The marks have no alt text; the hidden label names the link.
const LINKS = [[X_URL, '/logos/x.svg', 'Valid on X'], [REPO_URL, '/logos/github.svg', 'Valid on GitHub']] as const

export const Social = () => (
  <ul className="social">
    {LINKS.map(([href, logo, label]) => <li key={href}><a href={href} target="_blank" rel="noreferrer"><img src={logo} alt="" width="18" height="18" /><span className="sr-only">{label}</span></a></li>)}
  </ul>
)
