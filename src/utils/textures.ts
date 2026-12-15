import * as THREE from 'three'
import { seededRNG } from './rng'

function makeCanvas(size: number) {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  return { canvas: c, ctx: c.getContext('2d')! }
}

function toTex(canvas: HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat, repeat)
  t.needsUpdate = true
  return t
}

/** Dark organic bark texture */
export function barkTexture(): THREE.CanvasTexture {
  const SZ = 256
  const { canvas, ctx } = makeCanvas(SZ)
  const rng = seededRNG(11)

  ctx.fillStyle = '#1a0d06'
  ctx.fillRect(0, 0, SZ, SZ)

  // Vertical grain lines
  for (let i = 0; i < 60; i++) {
    const x = rng() * SZ
    ctx.beginPath()
    ctx.moveTo(x, 0)
    for (let y = 0; y < SZ; y += 8) {
      ctx.lineTo(x + (rng() - 0.5) * 10, y)
    }
    ctx.strokeStyle = `rgba(${40 + rng() * 30}, ${15 + rng() * 10}, ${5 + rng() * 8}, ${0.4 + rng() * 0.4})`
    ctx.lineWidth = 0.8 + rng() * 2.5
    ctx.stroke()
  }

  // Horizontal cracks
  for (let i = 0; i < 20; i++) {
    const y = rng() * SZ
    ctx.beginPath()
    ctx.moveTo(0, y)
    for (let x = 0; x < SZ; x += 12) {
      ctx.lineTo(x, y + (rng() - 0.5) * 6)
    }
    ctx.strokeStyle = `rgba(10, 5, 2, ${0.3 + rng() * 0.3})`
    ctx.lineWidth = 0.5 + rng() * 1.2
    ctx.stroke()
  }

  // Knots
  for (let i = 0; i < 4; i++) {
    const kx = rng() * SZ
    const ky = rng() * SZ
    const r = 6 + rng() * 10
    const g = ctx.createRadialGradient(kx, ky, 0, kx, ky, r)
    g.addColorStop(0, 'rgba(10,5,2,0.8)')
    g.addColorStop(1, 'rgba(10,5,2,0)')
    ctx.beginPath()
    ctx.ellipse(kx, ky, r, r * 0.6, rng() * Math.PI, 0, Math.PI * 2)
    ctx.fillStyle = g
    ctx.fill()
  }

  const tex = toTex(canvas, 2)
  tex.userData.rfBark = true   // lets the daylight lift treat bark as grey-brown
  return tex
}

/** Green canopy / leaf texture */
export function leafTexture(): THREE.CanvasTexture {
  const SZ = 256
  const { canvas, ctx } = makeCanvas(SZ)
  const rng = seededRNG(22)

  ctx.fillStyle = '#0f2a14'
  ctx.fillRect(0, 0, SZ, SZ)

  for (let i = 0; i < 300; i++) {
    const x = rng() * SZ
    const y = rng() * SZ
    const r = 3 + rng() * 14
    const hue = 100 + rng() * 50
    const light = 12 + rng() * 20
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `hsla(${hue}, 55%, ${light + 8}%, 0.9)`)
    g.addColorStop(1, `hsla(${hue}, 45%, ${light}%, 0)`)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = g
    ctx.fill()
  }

  // Vein lines
  for (let i = 0; i < 10; i++) {
    ctx.beginPath()
    ctx.moveTo(rng() * SZ, rng() * SZ)
    ctx.lineTo(rng() * SZ, rng() * SZ)
    ctx.strokeStyle = `rgba(20,60,25,${0.3 + rng() * 0.2})`
    ctx.lineWidth = 0.5
    ctx.stroke()
  }

  return toTex(canvas, 3)
}

/** Forest floor — dark soil + moss */
export function groundTexture(): THREE.CanvasTexture {
  const SZ = 512
  const { canvas, ctx } = makeCanvas(SZ)
  const rng = seededRNG(33)

  ctx.fillStyle = '#0d1f10'
  ctx.fillRect(0, 0, SZ, SZ)

  // Large moss blobs
  for (let i = 0; i < 120; i++) {
    const x = rng() * SZ
    const y = rng() * SZ
    const r = 8 + rng() * 30
    const hue = 110 + rng() * 40
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `hsla(${hue}, 48%, ${14 + rng() * 10}%, ${0.5 + rng() * 0.4})`)
    g.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = g
    ctx.fill()
  }

  // Pebbles
  for (let i = 0; i < 80; i++) {
    const x = rng() * SZ
    const y = rng() * SZ
    const r = 1.5 + rng() * 4
    ctx.beginPath()
    ctx.ellipse(x, y, r, r * (0.5 + rng() * 0.5), rng() * Math.PI, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(${30 + rng() * 20}, ${25 + rng() * 15}, ${20 + rng() * 10}, ${0.6 + rng() * 0.3})`
    ctx.fill()
  }

  // Root lines
  for (let i = 0; i < 40; i++) {
    ctx.beginPath()
    ctx.moveTo(rng() * SZ, rng() * SZ)
    ctx.bezierCurveTo(rng() * SZ, rng() * SZ, rng() * SZ, rng() * SZ, rng() * SZ, rng() * SZ)
    ctx.strokeStyle = `rgba(20,10,4,${0.4 + rng() * 0.3})`
    ctx.lineWidth = 1 + rng() * 2.5
    ctx.stroke()
  }

  return toTex(canvas, 8)
}

/** Rock surface */
export function rockTexture(): THREE.CanvasTexture {
  const SZ = 128
  const { canvas, ctx } = makeCanvas(SZ)
  const rng = seededRNG(44)

  ctx.fillStyle = '#252520'
  ctx.fillRect(0, 0, SZ, SZ)

  for (let i = 0; i < 200; i++) {
    const x = rng() * SZ
    const y = rng() * SZ
    const r = rng() * 8 + 1
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    const l = 15 + rng() * 25
    ctx.fillStyle = `rgba(${l + 5}, ${l}, ${l - 2}, ${rng() * 0.4})`
    ctx.fill()
  }

  for (let i = 0; i < 15; i++) {
    ctx.beginPath()
    ctx.moveTo(rng() * SZ, rng() * SZ)
    ctx.lineTo(rng() * SZ, rng() * SZ)
    ctx.strokeStyle = `rgba(5,5,5,${0.3 + rng() * 0.3})`
    ctx.lineWidth = 0.5 + rng() * 1.5
    ctx.stroke()
  }

  return toTex(canvas, 1)
}

/** Mushroom cap texture */
export function mushroomCapTexture(): THREE.CanvasTexture {
  const SZ = 128
  const { canvas, ctx } = makeCanvas(SZ)
  const rng = seededRNG(55)

  const g = ctx.createRadialGradient(SZ / 2, SZ / 2, 4, SZ / 2, SZ / 2, SZ / 2)
  g.addColorStop(0, '#8b1a1a')
  g.addColorStop(0.6, '#6b1212')
  g.addColorStop(1, '#3d0a0a')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, SZ, SZ)

  for (let i = 0; i < 12; i++) {
    const x = rng() * SZ
    const y = rng() * SZ
    const r = 4 + rng() * 10
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(255,245,220,${0.6 + rng() * 0.3})`
    ctx.fill()
  }

  return toTex(canvas, 1)
}
