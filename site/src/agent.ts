export const DOMAIN = 'valididentity.pro'
export const ORIGIN: string = 'https://valididentity.pro' // search engines and shared links need it
export const X_HANDLE = 'validforagents'
export const X_URL = `https://x.com/${X_HANDLE}`
export const REPO_URL = 'https://github.com/valid-identity/valid-agent-id'
// The token's address on Robinhood Chain, filled in on launch day. While it is empty the hero shows no address and
// /token/ says the token isn't out yet, so no address is shown before the real one exists.
export const TOKEN_CA: string = '0xe945d89526906e2a5282b2cddec212e7d1947f23'
export const TICKER = 'VALID'
export const shortCa = (ca: string) => `${ca.slice(0, 6)}…${ca.slice(-4)}`

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export type Agent = { name: string; slug: string; email: string; job?: string }

export function toAgent(raw: string): Agent {
  const name = raw.normalize('NFKD').replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'Nova'
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent'
  return { name, slug, email: `${slug}@${DOMAIN}` }
}

function hash(text: string) {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619)
  return h >>> 0
}

export function seeded(text: string) {
  let seed = hash(text)
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
