import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import '@fontsource-variable/saira/wdth.css'
import '@fontsource-variable/mona-sans/index.css'
import '@fontsource-variable/martian-mono/index.css'
import './styles.css'
import App from './App.tsx'

const root = document.getElementById('root')!
const app = <StrictMode><App path={location.pathname} /></StrictMode>
if (root.firstElementChild) hydrateRoot(root, app) // Built pages already hold their text.
else createRoot(root).render(app)
