import { useState } from 'react'
import { REPO_URL, shortCa, TICKER, TOKEN_CA, X_URL, X_HANDLE } from './agent.ts'

// Every official link in one place. The chain and chart links are made from TOKEN_CA. Each logo is the brand's own:
// Blockscout, GeckoTerminal and Pons from their sites (as on Stockpit), DEX Screener from dexscreener.com, X and
// GitHub from Simple Icons. They sit on a white tile so the black marks show on the dark page; the Pons mark is
// silver glass, so it keeps a dark tile.
type Link = { name: string; note: string; href: string; logo: string; dark?: boolean }
const chainLinks = (ca: string): Link[] => [
  { name: 'DEX Screener', note: 'Price chart and trades', href: `https://dexscreener.com/robinhood/${ca}`, logo: '/logos/dexscreener.svg' },
  { name: 'GeckoTerminal', note: 'Price chart and pool', href: `https://www.geckoterminal.com/robinhood/tokens/${ca}`, logo: '/logos/geckoterminal.svg' },
  { name: 'Blockscout', note: 'Explorer: holders and transfers', href: `https://robinhoodchain.blockscout.com/token/${ca}`, logo: '/logos/blockscout.png' },
  { name: 'Pons', note: 'Where it launched', href: `https://ponsfamily.com/launchpad/${ca}`, logo: '/logos/pons.png', dark: true },
]
const accounts: Link[] = [
  { name: `@${X_HANDLE}`, note: 'News and the same address in the bio', href: X_URL, logo: '/logos/x.svg' },
  { name: 'GitHub', note: 'The code, open source', href: REPO_URL, logo: '/logos/github.svg' },
]
const Links = ({ list }: { list: Link[] }) => (
  <ul className="token-links">{list.map((l) => (
    <li key={l.name}><a href={l.href} target="_blank" rel="noreferrer"><span className={l.dark ? 'logo dark' : 'logo'}><img src={l.logo} alt="" width="22" height="22" /></span><span><b>{l.name}</b><small>{l.note}</small></span></a></li>
  ))}</ul>
)

function useCopy(text: string) {
  const [copied, setCopied] = useState(false)
  const copy = () => { navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }, () => {}) }
  return [copied, copy] as const
}

// Two overlapping sheets, and a tick once the address is copied.
const CopyIcon = () => <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M10.5 3.5v-1h-8v8h1" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
const TickIcon = () => <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>

// In the hero: one button. A click copies the full address and the copy icon turns into a tick for 2 s.
// Nothing shows before the token exists.
export function CaLine() {
  const [copied, copy] = useCopy(TOKEN_CA)
  if (!TOKEN_CA) return null
  return (
    <p className="ca-line">
      <button type="button" onClick={copy} aria-label={`Copy the full $${TICKER} address ${TOKEN_CA}`}><b>${TICKER}</b> CA <code>{shortCa(TOKEN_CA)}</code>{copied ? <TickIcon /> : <CopyIcon />}</button>
      <span className="sr-only" role="status" aria-live="polite">{copied ? 'Address copied' : ''}</span>
    </p>
  )
}

export default function Token() {
  const [copied, copy] = useCopy(TOKEN_CA)
  if (!TOKEN_CA) return (
    <section className="first token"><div className="wrap narrow">
      <p>The token isn’t out yet. The address will be posted only on this page and on <a href={X_URL} target="_blank" rel="noreferrer">@validforagents</a>. A token posted anywhere before that isn’t ours.</p>
    </div></section>
  )
  return (
    <section className="first token"><div className="wrap narrow">
      <button type="button" className="ca-full" onClick={copy} aria-label={`Copy the full $${TICKER} address ${TOKEN_CA}`}><code>{TOKEN_CA}</code>{copied ? <TickIcon /> : <CopyIcon />}</button>
      <span className="sr-only" role="status" aria-live="polite">{copied ? 'Address copied' : ''}</span>
      <p>The only address of ${TICKER}, launched on Pons on Robinhood Chain. Any other {TICKER} ticker isn’t ours.</p>
      <h2>Check it</h2>
      <Links list={chainLinks(TOKEN_CA)} />
      <h2>Valid</h2>
      <Links list={accounts} />
    </div></section>
  )
}
