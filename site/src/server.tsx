import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import App from './App.tsx'

export { ORIGIN } from './agent.ts'
export { head, PAGES } from './meta.ts'
export const render = (path: string) => renderToString(<StrictMode><App path={path} /></StrictMode>)
