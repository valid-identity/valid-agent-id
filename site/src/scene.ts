import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { H, MARK, PHOTO, W, outline } from './drawCard.ts'

const CW = 3.2, CH = (CW * H) / W, THICK = 0.05

function flat(shape: THREE.Shape, w: number, h: number) {
  const geo = new THREE.ShapeGeometry(shape, 10)
  const p = geo.attributes.position, uv = geo.attributes.uv
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w, p.getY(i) / h)
  return geo.translate(-w / 2, -h / 2, 0)
}

function texture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}

export type CardScene = { update(): void; spin(): void; dispose(): void }

// Throws when the browser has no WebGL; the caller keeps the flat card then.
export function mount(host: HTMLElement, art: HTMLCanvasElement, still: boolean): CardScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  host.append(renderer.domElement)
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  scene.environment = pmrem.fromScene(room, 0.04).texture
  scene.environmentIntensity = 0.55
  const lamp = new THREE.DirectionalLight(0xffffff, 1.6); lamp.position.set(-2, 3, 4); scene.add(lamp)
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50)

  const shape = new THREE.Shape(), k = CW / W
  outline(shape, CW, CH, 96 * k, 44 * k)
  const card = new THREE.Group(); scene.add(card)

  const body = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: THICK, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 3, curveSegments: 10 }).translate(-CW / 2, -CH / 2, -THICK / 2),
    new THREE.MeshStandardMaterial({ color: 0x9aa7b0, metalness: 1, roughness: 0.24 }),
  )
  card.add(body)

  const front = new THREE.CanvasTexture(art); front.colorSpace = THREE.SRGBColorSpace; front.anisotropy = 8
  const skin = (map: THREE.Texture) => new THREE.MeshPhysicalMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.6, metalness: 0.2, envMapIntensity: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.14 })
  const z = THICK / 2 + 0.0135
  const face = flat(shape, CW, CH)
  const top = new THREE.Mesh(face, skin(front)); top.position.z = z; card.add(top)

  const back = texture(W, H, (g) => {
    // Drawn mirrored: the back reuses the front outline, seen from behind.
    g.translate(W, 0); g.scale(-1, 1)
    g.fillStyle = '#0c1217'; g.fillRect(0, 0, W, H)
    g.fillStyle = '#17212a'; g.save(); g.translate(W / 2 - 320, H / 2 - 320); g.scale(20, 20); g.fill(new Path2D(MARK), 'evenodd'); g.restore()
  })
  const under = new THREE.Mesh(face, skin(back)); under.material.side = THREE.BackSide; under.position.z = -z; card.add(under)

  // Contact chip
  const cw = 0.44, ch = 0.345, pad = new THREE.Shape(), q = 0.05
  pad.moveTo(q, 0); pad.lineTo(cw - q, 0); pad.quadraticCurveTo(cw, 0, cw, q); pad.lineTo(cw, ch - q); pad.quadraticCurveTo(cw, ch, cw - q, ch)
  pad.lineTo(q, ch); pad.quadraticCurveTo(0, ch, 0, ch - q); pad.lineTo(0, q); pad.quadraticCurveTo(0, 0, q, 0)
  const contacts = texture(440, 345, (g) => {
    g.fillStyle = '#e9cf93'; g.fillRect(0, 0, 440, 345)
    g.strokeStyle = '#4d3c17'; g.lineWidth = 6
    for (const [a, b, c, d] of [[0, 115, 140, 115], [0, 230, 140, 230], [300, 115, 440, 115], [300, 230, 440, 230], [220, 0, 220, 70], [220, 275, 220, 345]]) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke() }
    g.beginPath(); g.roundRect(140, 70, 160, 205, 34); g.stroke()
  })
  const chip = new THREE.Mesh(flat(pad, cw, ch), new THREE.MeshStandardMaterial({ map: contacts, metalness: 0.95, roughness: 0.26, envMapIntensity: 2.2 }))
  chip.position.set(-CW / 2 + 112 * k + cw / 2, CH / 2 - 385 * k, z + 0.004); card.add(chip)

  // Foil: the colour depends on how the card is tilted, like a real hologram.
  const mask = texture(W, H, (g) => {
    g.strokeStyle = '#fff'; g.lineWidth = 2.4
    for (let i = 0; i < 44; i++) { g.beginPath(); g.ellipse(700, 400, 235, 74, (i * Math.PI) / 44, 0, 7); g.stroke() }
    g.globalAlpha = 0.3; g.fillStyle = '#fff'; g.font = '700 30px "Saira Variable", sans-serif'
    for (let y = 0; y < 30; y++) for (let x = 0; x < 16; x++) g.fillText('VALID', x * 118 - (y % 2) * 59, y * 40 + 10)
    // Thin over the portrait, so the robot stays clear.
    const cx = PHOTO.x + PHOTO.w / 2, cy = PHOTO.y + PHOTO.h / 2, fade = g.createRadialGradient(cx, cy, 0, cx, cy, PHOTO.w * 0.78)
    fade.addColorStop(0, '#000000e0'); fade.addColorStop(0.65, '#000000b0'); fade.addColorStop(1, '#0000')
    g.globalAlpha = 1; g.globalCompositeOperation = 'destination-out'; g.fillStyle = fade; g.fillRect(0, 0, W, H)
  })
  const foil = new THREE.ShaderMaterial({
    uniforms: { mask: { value: mask }, tilt: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D mask;uniform vec2 tilt;varying vec2 v;
      void main(){float b=v.x*.9+v.y*.55+tilt.x*1.5+tilt.y*1.1;
      vec3 c=.5+.5*cos(6.2832*(b*1.7+vec3(0.,.33,.67)));
      float s=pow(.5+.5*cos(6.2832*(b-.62)),5.);
      gl_FragColor=vec4(c,texture2D(mask,v).a*(.05+.8*s));}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  })
  const shine = new THREE.Mesh(face, foil); shine.position.z = z + 0.003; card.add(shine)

  let tx = 0, ty = 0, held = 0, turn = 0, seen = true, frame = 0
  // The card lies straight. Only the light wanders over the foil, so it still looks alive.
  let lx = -0.3, ly = 0.08
  const draw = () => { foil.uniforms.tilt.value.set(card.rotation.y + lx, card.rotation.x + ly); renderer.render(scene, camera) }
  const pose = (time: number) => {
    lx = Math.sin(time / 2100) * 0.42 - 0.1; ly = Math.cos(time / 2900) * 0.16 + 0.04
    if (time - held > 1200) tx = ty = 0
    turn *= 0.94
    card.rotation.y += (tx + turn - card.rotation.y) * (turn > 0.02 ? 1 : 0.07)
    card.rotation.x += (ty - card.rotation.x) * 0.07
  }
  const loop = (time: number) => { frame = requestAnimationFrame(loop); if (seen) { pose(time); draw() } }

  const size = () => {
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    const tan = Math.tan((camera.fov * Math.PI) / 360)
    camera.position.z = Math.max((CW * 1.12) / 2 / tan / camera.aspect, (CH * 1.16) / 2 / tan) + 0.35
    camera.updateProjectionMatrix(); draw()
  }
  const move = (e: PointerEvent) => {
    const b = host.getBoundingClientRect()
    held = performance.now()
    tx = ((e.clientX - b.left) / b.width - 0.5) * 0.4
    ty = ((e.clientY - b.top) / b.height - 0.5) * 0.25
  }
  const resize = new ResizeObserver(size); resize.observe(host)
  const view = new IntersectionObserver(([e]) => { seen = e.isIntersecting }); view.observe(host)
  if (!still) { host.addEventListener('pointermove', move); frame = requestAnimationFrame(loop) }

  return {
    update() { front.needsUpdate = true; draw() },
    spin() { if (!still) turn = Math.PI * 2 },
    dispose() {
      cancelAnimationFrame(frame); host.removeEventListener('pointermove', move); resize.disconnect(); view.disconnect()
      scene.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); o.material.dispose() } })
      for (const t of [front, back, contacts, mask]) t.dispose()
      room.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove()
    },
  }
}
