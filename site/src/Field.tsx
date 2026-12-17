import { useEffect, useRef } from 'react'
import { still, type Agent } from './agent.ts'

const CX = 12, CY = 21, REACH = 125, HEX = '0123456789abcdef'

// Scrambled characters behind the hero. Near the pointer they resolve into the agent's own details.
export default function Field({ agent, quiet }: { agent: Agent; quiet?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const words = useRef('')
  words.current = `${agent.email} . logins . 2fa codes . you approve . `

  useEffect(() => {
    const canvas = ref.current!, hero = canvas.parentElement!, g = canvas.getContext('2d')!
    const style = getComputedStyle(hero), ink = style.color, lit = style.getPropertyValue('--lens')
    let cols = 0, rows = 0, chars: string[] = [], heat = new Float32Array(), seen = true, frame = 0, last = 0
    const put = (i: number) => {
      const x = i % cols, y = (i / cols) | 0, h = heat[i], clear = h > 0.45
      g.clearRect(x * CX, y * CY, CX, CY)
      g.globalAlpha = clear ? 0.85 : 0.13 + h * 0.5
      g.fillStyle = clear ? lit : ink
      const text = words.current
      g.fillText(clear ? text[(x + y * 17) % text.length] : h > 0 ? HEX[(Math.random() * 16) | 0] : chars[i], x * CX + 1, y * CY + 15)
    }
    const size = () => {
      const w = hero.clientWidth, h = hero.clientHeight, k = Math.min(devicePixelRatio, 2)
      canvas.width = w * k; canvas.height = h * k; g.scale(k, k); g.font = '400 12px "Martian Mono Variable", monospace'
      cols = Math.ceil(w / CX); rows = Math.ceil(h / CY)
      chars = Array.from({ length: cols * rows }, () => HEX[(Math.random() * 16) | 0]); heat = new Float32Array(cols * rows)
      for (let i = 0; i < heat.length; i++) put(i)
    }
    const move = (e: PointerEvent) => {
      const b = canvas.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top
      for (let y = Math.max(0, ((py - REACH) / CY) | 0); y < Math.min(rows, (py + REACH) / CY); y++)
        for (let x = Math.max(0, ((px - REACH) / CX) | 0); x < Math.min(cols, (px + REACH) / CX); x++)
          if (Math.hypot(x * CX + 6 - px, y * CY + 10 - py) < REACH) heat[y * cols + x] = 1
    }
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop)
      if (!seen || time - last < 40) return
      last = time
      for (let n = 0; n < 5; n++) { const i = (Math.random() * heat.length) | 0; if (!heat[i]) { chars[i] = HEX[(Math.random() * 16) | 0]; put(i) } }
      for (let i = 0; i < heat.length; i++) if (heat[i]) { heat[i] = heat[i] > 0.03 ? heat[i] - 0.03 : 0; put(i) }
    }
    const view = new IntersectionObserver(([e]) => { seen = e.isIntersecting }); view.observe(hero)
    const resize = new ResizeObserver(size); resize.observe(hero)
    document.fonts.load('400 12px "Martian Mono Variable"').then(size)
    if (!still()) { if (!quiet) hero.addEventListener('pointermove', move); frame = requestAnimationFrame(loop) }
    return () => { cancelAnimationFrame(frame); hero.removeEventListener('pointermove', move); view.disconnect(); resize.disconnect() }
  }, [quiet])

  return <canvas ref={ref} className="field" aria-hidden="true" />
}
