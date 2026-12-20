import { useEffect, useRef, useState } from 'react'
import { still, type Agent } from './agent.ts'
import { cardReady, drawCard } from './drawCard.ts'
import type { CardScene } from './scene.ts'

const led = () => getComputedStyle(document.documentElement).getPropertyValue('--led').trim()

// mark is the corner text: 'sample' on the public pages, the ID number or 'no chain ID' for an owner's real agent.
export default function Card({ agent, prints, foot, mark }: { agent: Agent; prints: number; foot?: string; mark?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const art = useRef<HTMLCanvasElement>(null)
  const scene = useRef<CardScene>(undefined)
  const [solid, setSolid] = useState(false)

  useEffect(() => {
    let gone = false
    Promise.all([import('./scene.ts'), cardReady()]).then(([{ mount }]) => {
      if (gone) return
      scene.current = mount(host.current!, art.current!, still())
      setSolid(true)
    }).catch((e) => console.warn('3D card unavailable, showing the flat one', e))
    return () => { gone = true; scene.current?.dispose(); scene.current = undefined; setSolid(false) }
  }, [])

  useEffect(() => {
    let gone = false
    cardReady().then(() => { if (!gone) { drawCard(art.current!, agent, led(), foot, mark); scene.current?.update() } })
    return () => { gone = true }
  }, [agent, foot, mark, solid])

  useEffect(() => { if (prints) scene.current?.spin() }, [prints])

  return (
    <div className="card" role="img" aria-label={`${mark ? 'Valid card' : 'Sample Valid card'} for an AI agent called ${agent.name}, email ${agent.email}`}>
      <canvas ref={art} className={solid ? 'flat hidden' : 'flat'} />
      <div ref={host} className="solid" />
    </div>
  )
}
