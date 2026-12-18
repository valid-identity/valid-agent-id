// The agents made on /start/, kept in this tab only so that /dashboard/ can show them.
import type { Agent } from './agent.ts'

export type Level = 'off' | 'read' | 'write'
export type Custom = { title: string; access: Record<string, Level>; delete: boolean; orders: boolean }
export type Job = string | Custom
export type Sample = { name: string; address: string; job: Job; paused: boolean; connectedAt: null; logins: object[]; notes: object[]; gone: string[] }

const KEY = 'sample-agents'
export const CODE = 'k4m9x-7tqpe-n2wrd-h8vca-5zjfu-b3gys'

export const agents = (): Sample[] => JSON.parse(sessionStorage.getItem(KEY) ?? '[]')
export const keep = (list: Sample[]) => sessionStorage.setItem(KEY, JSON.stringify(list))

export function create({ slug, email }: Agent, job: Job) {
  keep([...agents().filter((a) => a.address !== email), { name: slug, address: email, job, paused: false, connectedAt: null, logins: [], notes: [], gone: [] }])
  sessionStorage.setItem('agent', email) // The dashboard opens on this one.
}
