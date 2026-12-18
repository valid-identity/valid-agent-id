// Copied from site by "npm run card". Change it there.
export const DOMAIN = 'valididentity.pro'
export const ORIGIN         = 'https://valididentity.pro' // search engines and shared links need it
export const X_HANDLE = 'validforagents'
export const X_URL = `https://x.com/${X_HANDLE}`
export const REPO_URL = 'https://github.com/valid-identity/valid-agent-id'

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches



export function toAgent(raw        )        {
  const name = raw.normalize('NFKD').replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'Nova'
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent'
  return { name, slug, email: `${slug}@${DOMAIN}` }
}

function hash(text        ) {
  let h = 2166136261
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0) , 16777619)
  return h >>> 0
}

export function seeded(text        ) {
  let seed = hash(text)
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
