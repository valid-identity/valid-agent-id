import { useState } from 'react'
import { shortCa, TICKER, TOKEN_CA, X_URL } from './agent.ts'

// Where to check the address: the explorer and the chart sites, all made from TOKEN_CA.
const checks = (ca: string) => [
  ['Blockscout', `https://robinhoodchain.blockscout.com/token/${ca}`],
  ['GeckoTerminal', `https://www.geckoterminal.com/robinhood/tokens/${ca}`],
  ['DEX Screener', `https://dexscreener.com/robinhood/${ca}`],
  ['Pons', `https://ponsfamily.com/launchpad/${ca}`],
]

function useCopy(text: string) {
  const [copied, setCopied] = useState(false)
  const copy = () => { navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) }, () => {}) }
  return [copied, copy] as const
}

// In the hero: one short line, and a click copies the full address. Nothing shows before the token exists.
export function CaLine() {
  const [copied, copy] = useCopy(TOKEN_CA)
  if (!TOKEN_CA) return null
  return (
    <p className="ca-line">
      <button type="button" onClick={copy} aria-label={`Copy the full $${TICKER} address ${TOKEN_CA}`}><b>${TICKER}</b> CA <code>{shortCa(TOKEN_CA)}</code></button>
      <span role="status" aria-live="polite">{copied ? 'Copied' : <a href="/token/">All links</a>}</span>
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
      <p className="ca-full"><code>{TOKEN_CA}</code><button type="button" className="btn quiet" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></p>
      <p>This is the only address of ${TICKER}, launched on Pons. The same address is in the bio of <a href={X_URL} target="_blank" rel="noreferrer">@validforagents</a> and in the README on GitHub. Any other {TICKER} ticker on Robinhood Chain isn’t ours.</p>
      <ul className="token-links">{checks(TOKEN_CA).map(([name, href]) => <li key={name}><a href={href} target="_blank" rel="noreferrer">{name}</a></li>)}</ul>
    </div></section>
  )
}
