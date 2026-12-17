import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { head } from './src/meta.ts'

// prerender.mjs fills in the head of the built pages. This does the same while developing.
export default defineConfig({ build: { rolldownOptions: { input: ['index.html', 'dashboard/index.html'] } }, plugins: [react(), {
  name: 'head',
  apply: 'serve',
  transformIndexHtml: { order: 'pre', handler: (html, { originalUrl = '/' }) => html.replace('<!--head-->', () => head(originalUrl.split('?')[0])) },
}] })
