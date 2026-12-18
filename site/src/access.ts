// Plain-text description of a role's access, shared by the docs and the permissions page.
import jobs from './jobs.json'

type Access = { access: Record<string, string>; delete: boolean; orders: boolean }
const WORDS: Record<string, string> = { off: 'off', read: 'read', write: 'read and write' }

export function describe({ access, delete: del, orders }: Access) {
  const areas = jobs.areas.map(({ id, title }) => `${title.toLowerCase()} ${WORDS[access[id]]}`)
  const cant = [del ? '' : 'delete', orders ? '' : 'pay'].filter(Boolean)
  const first = areas[0][0].toUpperCase() + areas[0].slice(1)
  return `${[first, ...areas.slice(1)].join(', ')}. ${cant.length === 2 ? 'Can’t delete or pay.' : cant.length ? `Can’t ${cant[0]}.` : 'Can delete and pay.'}`
}
