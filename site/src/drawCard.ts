import { seeded, type Agent } from './agent.ts'

export const W = 1600
export const H = 1009
const SANS = '"Saira Variable", sans-serif'
const MONO = '"Martian Mono Variable", monospace'
const COLS = 50
const ROWS = 60
const CELL = 12
// Where the robot portrait sits, like the photo on an ID. The 3D foil fades out over it.
export const PHOTO = { x: W - COLS * CELL - 84, y: 118 }

// The card surface, made in Google Flow. Loaded once, in the browser only. Without it the card stays flat ink.
let surface: HTMLImageElement | undefined
let loading: Promise<void> | undefined
const loadSurface = () => {
  const img = new Image()
  img.src = new URL('./card-face.webp', import.meta.url).href
  return img.decode().then(() => { surface = img }, () => {})
}

export const cardReady = () => Promise.all([
  document.fonts.load(`700 100px ${SANS}`), document.fonts.load(`500 34px ${MONO}`), loading ??= loadSurface(),
])

// Card outline: two cut corners, two round ones. Shared by the flat card and the 3D one.
export function outline(g: { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; quadraticCurveTo(a: number, b: number, x: number, y: number): void }, w = W, h = H, cut = 96, r = 44) {
  g.moveTo(cut, 0)
  g.lineTo(w - r, 0); g.quadraticCurveTo(w, 0, w, r)
  g.lineTo(w, h - cut); g.lineTo(w - cut, h)
  g.lineTo(r, h); g.quadraticCurveTo(0, h, 0, h - r)
  g.lineTo(0, cut); g.lineTo(cut, 0)
}

// Grey robot bust, one pixel per LED. Same name, same face.
function bust(name: string, asleep: boolean) {
  const c = document.createElement('canvas')
  c.width = COLS; c.height = ROWS
  const g = c.getContext('2d', { willReadFrequently: true })!
  const r = seeded(name.toLowerCase())
  const pick = <T,>(a: T[]) => a[(r() * a.length) | 0]
  const box = (x: number, y: number, w: number, h: number, round: number, fill: string | CanvasGradient) => {
    g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, round); g.fill()
  }
  const shade = (x: number, w: number, a: number, b: number) => {
    const l = g.createLinearGradient(x, 0, x + w, 0)
    l.addColorStop(0, `rgb(${a},${a},${a})`); l.addColorStop(1, `rgb(${b},${b},${b})`)
    return l
  }
  const w = Math.round(COLS * (0.52 + r() * 0.12)), h = Math.round(ROWS * (0.36 + r() * 0.08))
  const x = Math.round((COLS - w) / 2), y = 14, round = pick([3, 6, 11])
  box(4, 47, 42, 20, 9, shade(4, 42, 150, 40))
  box(20, 36, 10, 14, 1, shade(20, 10, 90, 40))
  const top = pick([[0.5], [0.28, 0.72], []])
  for (const a of top) { box(Math.round(x + w * a), y - 7, 1, 8, 0, '#888'); box(Math.round(x + w * a) - 1, y - 10, 3, 3, 1, '#fff') }
  if (r() > 0.4) { box(x - 3, y + h * 0.32, 5, h * 0.36, 1, '#777'); box(x + w - 2, y + h * 0.32, 5, h * 0.36, 1, '#444') }
  box(x, y, w, h, round, shade(x, w, 215, 80))
  box(Math.round(x + w * 0.12), Math.round(y + h * 0.2), Math.round(w * 0.76), Math.round(h * 0.42), Math.min(round, 5), '#000')
  const eye = pick([[4, 4], [6, 2], [3, 6]])
  if (asleep) { eye[0] = 6; eye[1] = 1 }
  for (const a of [0.32, 0.68]) box(Math.round(x + w * a - eye[0] / 2), Math.round(y + h * 0.41 - eye[1] / 2), eye[0], eye[1], 0, '#fff')
  const teeth = pick([1, 3, 5])
  for (let i = 0; i < teeth; i++) box(Math.round(COLS / 2 - 4 + (i * 9) / teeth), Math.round(y + h * 0.77), teeth > 1 ? 1 : 8, 2, 0, '#000')
  const data = g.getImageData(0, 0, COLS, ROWS).data
  // Then the same canvas becomes a black silhouette, to clear the card behind the robot.
  g.globalCompositeOperation = 'source-in'; g.fillStyle = '#000'; g.fillRect(0, 0, COLS, ROWS)
  return { data, shape: c }
}

export function drawCard(canvas: HTMLCanvasElement, agent: Agent, led: string, foot = '3 logins   2FA on   owner: you', mark = 'sample', asleep = false) {
  canvas.width = W; canvas.height = H
  const g = canvas.getContext('2d')!
  g.beginPath(); outline(g); g.clip()
  if (surface) {
    const s = Math.max(W / surface.naturalWidth, H / surface.naturalHeight), w = surface.naturalWidth * s, h = surface.naturalHeight * s
    g.drawImage(surface, (W - w) / 2, (H - h) / 2, w, h)
    // Faint engraving: a wash of the metal's own colour dims the bright lines and leaves the metal as it is.
    g.fillStyle = '#21232399'; g.fillRect(0, 0, W, H)
  } else {
    g.fillStyle = '#0c1217'; g.fillRect(0, 0, W, H)
    g.strokeStyle = '#ffffff0b'; g.lineWidth = 2
    for (let y = 8; y < H; y += 12) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke() }
  }

  const { data: face, shape } = bust(agent.name, asleep), ox = PHOTO.x, oy = PHOTO.y
  // Keep the engraving off the robot, like the plain photo window on an ID.
  g.save(); g.globalAlpha = 0.85; g.shadowColor = '#000'; g.shadowBlur = 60
  g.drawImage(shape, ox, oy, COLS * CELL, ROWS * CELL); g.restore()
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const v = face[(y * COLS + x) * 4] / 255
    g.fillStyle = v > 0.95 ? '#ffffff' : v > 0.03 ? led : '#ffffff14'
    g.beginPath(); g.arc(ox + x * CELL + 6, oy + y * CELL + 6, v > 0.03 ? 1.6 + v * 3.9 : 1.3, 0, 7); g.fill()
  }

  g.fillStyle = '#eef3f6'
  g.font = `650 62px ${SANS}`; g.fillText('Valid', 196, 158)
  g.save(); g.translate(112, 104); g.scale(2, 2); g.fill(new Path2D(MARK), 'evenodd'); g.restore()

  let size = 190
  do { size -= 6; g.font = `700 ${size}px ${SANS}` } while (g.measureText(agent.name).width > 700)
  g.fillText(agent.name, 106, 742)
  if (agent.job) { g.font = `500 35px ${MONO}`; g.fillText(agent.job, 112, 742 - size * 0.72 - 34) }
  g.font = `500 35px ${MONO}`
  g.fillStyle = led
  let mail = agent.email
  while (g.measureText(mail).width > 730) mail = mail.slice(0, -2) + '…'
  g.fillText(mail, 112, 812)
  g.fillStyle = '#a9b7c0'; g.font = `400 31px ${MONO}`
  g.fillText(foot, 112, 912)
  g.textAlign = 'right'; g.fillText(mark, W - 130, 912)
}

export const MARK = 'M6.4 0H32v25.6L25.6 32H0V6.4zM6.4 9.6 13 25.6h6L27.1 6.4h-5L16 20.8 11.4 9.6z'
