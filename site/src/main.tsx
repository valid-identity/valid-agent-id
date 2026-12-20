import { StrictMode, useEffect, useState } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import '@fontsource-variable/saira/wdth.css'
import '@fontsource-variable/mona-sans/index.css'
import '@fontsource-variable/martian-mono/index.css'
import './styles.css'
import App from './App.tsx'
import { pageAt } from './meta.ts'
import { NAVIGATE } from './nav.ts'

// Follows the address when the signed-in pages move without a reload, and on Back and Forward.
function Root() {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => {
    const follow = () => { setPath(location.pathname); document.title = pageAt(location.pathname).title }
    addEventListener(NAVIGATE, follow)
    addEventListener('popstate', follow)
    return () => { removeEventListener(NAVIGATE, follow); removeEventListener('popstate', follow) }
  }, [])
  return <App path={path} />
}

const root = document.getElementById('root')!
const app = <StrictMode><Root /></StrictMode>
if (root.firstElementChild) hydrateRoot(root, app) // Built pages already hold their text.
else createRoot(root).render(app)
