// After the build: one finished HTML file per page, so the text is there without running any script.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { head, ORIGIN, PAGES, render } from './.ssr/server.js'

const template = readFileSync('dist/index.html', 'utf8')
const page = (path) => template.replace('<!--head-->', () => head(path)).replace('<!--page-->', () => render(path))
for (const { path } of PAGES) {
  mkdirSync(`dist${path}`, { recursive: true })
  writeFileSync(`dist${path}index.html`, page(path))
}
writeFileSync('dist/404.html', page('/404'))
writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\n${ORIGIN && `Sitemap: ${ORIGIN}/sitemap.xml\n`}`)
if (ORIGIN) writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${PAGES.filter(({ path }) => !['/account/', '/approve/'].includes(path)).map(({ path }) => `<url><loc>${ORIGIN}${path}</loc></url>`).join('\n')}\n</urlset>\n`)
else console.warn('No ORIGIN in src/agent.ts yet: built without sitemap, canonical links and share picture.')
rmSync('.ssr', { recursive: true })
