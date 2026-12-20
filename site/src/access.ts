// Plain-text description of a role's permissions, shared by the docs and the permissions page.
import jobs from './jobs.json'

const ITEMS = jobs.permissions.flatMap(({ items }) => items)

export function describe({ allow }: { allow: string[] }) {
  if (ITEMS.every(({ id }) => allow.includes(id))) return 'Everything on the list. You still approve each step.'
  const can = ITEMS.filter(({ id }) => allow.includes(id)).map(({ title }) => title.toLowerCase())
  const cant = ITEMS.filter(({ id }) => !allow.includes(id)).map(({ title }) => title.toLowerCase())
  const first = can.length ? `${can[0][0].toUpperCase()}${can[0].slice(1)}${can.length > 1 ? `, ${can.slice(1).join(', ')}` : ''}.` : 'Nothing.'
  return `${first} Not: ${cant.join(', ')}.`
}
