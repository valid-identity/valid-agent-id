import { ORIGIN, X_HANDLE } from './agent.ts'
import { ASKED } from './asked.ts'

export const PAGES = [
  { path: '/', nav: '', title: 'Valid: an ID for your AI agent', description: 'Give your AI agent a separate email address, logins, 2FA codes and memory. You approve every sign-in. Works with Claude, Codex, Cursor and other MCP apps.' },
  { path: '/try/', nav: '', foot: 'Try an inbox', title: 'Try Valid: a locked inbox, no wallet needed', description: 'Open a temporary email address, send an email to it and see what the Valid server stores. Only the key in your browser tab opens it. No wallet needed.' },
  { path: '/permissions/', nav: 'Permissions', title: 'Valid permissions: your AI agent asks, you decide', description: 'See one sign-in step by step, and what each role lets an AI agent do. Pick Assistant, Researcher, Support or Shopper, or set up a role of your own.' },
  { path: '/security/', nav: 'Security', title: 'Valid security: how your agent’s email and memory are locked', description: 'See what Valid stores, what we can read and what we can’t. Try the encryption in your browser, with X25519 and ML-KEM-768.' },
  { path: '/tools/', nav: 'Tools', title: 'The 19 MCP tools your AI agent gets from Valid', description: 'Every tool an agent can use through Valid: email, logins, 2FA sign-in, memory, new accounts and websites. No tool reveals a password.' },
  { path: '/docs/', nav: 'Docs', title: 'Valid docs: connect an AI app, roles, server API and prices', description: 'How to connect Claude Code, Codex or Cursor to your agent, how Valid uses Robinhood Chain, what each role can do, the server API, the prices and how to run it yourself.' },
  { path: '/guides/auspex/', nav: '', foot: 'Auspex guide', title: 'Send Auspex alerts to your AI agent’s inbox | Valid', description: 'Get Auspex alerts about Robinhood Chain tokens in your agent’s own inbox, then have Claude read them and remember them in new chats. Four steps, no code.' },
  { path: '/stats/', nav: 'Stats', title: 'Valid stats: agents, what they hold and what Valid earned', description: 'Live totals from the Valid server: AI agents and wallets, agents with email, logins and memory, IDs on Robinhood Chain and USDG earned.' },
  { path: '/token/', nav: '$VALID', title: 'The Valid token: the one real address', description: 'The only official address of the Valid token on Robinhood Chain, with links to check it on the explorer and the charts. Posted on launch day.' },
  { path: '/faq/', nav: 'FAQ', title: 'Valid FAQ: AI apps, roles, wallets and price', description: 'Answers about supported AI apps, custom roles, wallets, Valid codes, email, your own domain and what happens on a new computer.' },
  { path: '/account/', nav: '', title: 'Your Valid account: agents owned by your wallet', description: 'Sign in with your wallet to see your AI agents and read their email, logins and memory, unlocked in your browser. A new browser asks for the Valid code once.' },
  { path: '/approve/', nav: '', title: 'Answer your Valid agent', description: 'Allow or deny what your AI agent asked, from your phone. Your wallet signs the answer.' },
  { path: '/start/', nav: '', title: 'Sign in to Valid and set up your AI agent', description: 'Sign in with your wallet, name your agent, choose what the agent may do and save a Valid code. Then connect Claude, Codex, Cursor or another AI app.' },
]
const MISSING = { path: '', nav: '', title: 'Page not found | Valid', description: 'This page does not exist.' }

export const pageAt = (path: string) => PAGES.find((p) => p.path === path.replace(/\/*$/, '/')) ?? MISSING

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

// Everything a search engine or a shared link reads. Full addresses are left out until the domain is known.
export function head(path: string) {
  const page = pageAt(path)
  const meta = (kind: string, name: string, content: string) => `<meta ${kind}="${name}" content="${escape(content)}">`
  const data = [
    path === '/' && { '@type': 'SoftwareApplication', name: 'Valid', applicationCategory: 'SecurityApplication', operatingSystem: 'macOS, Windows, Linux', description: page.description, ...(ORIGIN ? { url: ORIGIN } : {}) },
    path === '/faq/' && { '@type': 'FAQPage', mainEntity: ASKED.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })) },
  ].filter(Boolean)
  return [
    `<title>${escape(page.title)}</title>`,
    meta('name', 'description', page.description),
    (page === MISSING || page.path === '/account/' || page.path === '/approve/') && meta('name', 'robots', 'noindex'), // Nothing to find there without a wallet.
    meta('property', 'og:type', 'website'), meta('property', 'og:site_name', 'Valid'),
    meta('property', 'og:title', page.title), meta('property', 'og:description', page.description),
    meta('name', 'twitter:card', 'summary_large_image'), meta('name', 'twitter:site', `@${X_HANDLE}`),
    ORIGIN && page.path && `<link rel="canonical" href="${ORIGIN}${page.path}">`,
    ORIGIN && meta('property', 'og:url', ORIGIN + page.path),
    ORIGIN && meta('property', 'og:image', `${ORIGIN}/share.png`), ORIGIN && meta('property', 'og:image:alt', 'A Valid ID card for an AI agent'),
    ...data.map((d) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...d }).replaceAll('<', '\\u003c')}</script>`),
  ].filter(Boolean).join('\n')
}
