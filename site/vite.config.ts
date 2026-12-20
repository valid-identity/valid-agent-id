import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { head } from './src/meta.ts'

// prerender.mjs fills in the head of the built pages. This does the same while developing.
// The account page opens agents with the program's own crypto (../app/src/crypto.mjs), so the dev server may read it.
// Its @noble imports resolve from this folder, so the site builds without the program's node_modules.
export default defineConfig({ resolve: { dedupe: ['@noble/ciphers', '@noble/curves', '@noble/hashes', '@noble/post-quantum'] }, server: { fs: { allow: ['..'] } }, build: { rolldownOptions: { input: ['index.html'] } }, plugins: [react(), {
  name: 'head',
  apply: 'serve',
  transformIndexHtml: { order: 'pre', handler: (html, { originalUrl = '/' }) => html.replace('<!--head-->', () => head(originalUrl.split('?')[0])) },
}] })
