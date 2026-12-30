import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pause, Play } from 'lucide-react'
import * as THREE from 'three'

// ColorBends with the workspace's fixed settings. With one iteration and
// warpStrength = 1, the displacement in the supplied shader simplifies to r.
const frag = `
uniform vec2 uCanvas;
uniform vec2 uPointer;
uniform float uTime;
uniform vec3 uColors[3];
varying vec2 vUv;

void main() {
  float t = uTime * 0.2;
  // Frame the bends beside the overview text, with space for the toolbar.
  vec2 p = vUv * 2.0 - 1.0 + uPointer * 0.05 - vec2(0.45, 0.29);
  vec2 rp = vec2(-p.y, p.x);
  vec2 q = vec2(rp.x * (clamp(uCanvas.x / uCanvas.y, 1.4, 1.8)), rp.y);
  q /= 0.5 + 0.2 * dot(q, q);
  q += 0.2 * cos(t) - 7.56;
  q += (uPointer - rp) * 0.2;

  vec3 col = vec3(0.0);
  float cover = 0.0;
  for (int i = 0; i < 3; ++i) {
    q -= 0.09;
    vec2 r = sin(1.5 * q.yx + 2.0 * cos(q));
    float m = length(r + sin(5.0 * r.y - 3.0 * t + float(i)) / 4.0);
    float w = 1.0 - exp(-6.0 / exp(6.0 * m));
    col += uColors[i] * w;
    cover = max(cover, w);
  }
  float n = fract(sin(dot(gl_FragCoord.xy + vec2(uTime), vec2(12.9898, 78.233))) * 43758.5453123);
  // Tint translucent edges green so they stay clean on both page colors.
  col = mix(uColors[1], col * 1.5, 0.55 * cover);
  cover = smoothstep(0.04, 0.9, cover);
  col = clamp(col + (n - 0.5) * 0.15, 0.0, 1.0);
  gl_FragColor = vec4(col * cover, cover);
}
`

const vert = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.0);
}
`

const greens = ['#062614', '#1e8e5a', '#10542e'].map((hex) => new THREE.Color(hex).convertLinearToSRGB())

export default function ColorBends() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [paused, setPaused] = useState(false)
  const playback = useRef<(paused: boolean) => void>(null)

  useEffect(() => {
    const element = canvas.current!
    const context = element.getContext('webgl2', { alpha: true, powerPreference: 'low-power' })
    if (!context) return
    const renderer = new THREE.WebGLRenderer({ canvas: element, context, alpha: true })
    const scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const geometry = new THREE.PlaneGeometry(2, 2)
    const pointer = new THREE.Vector2()
    const target = new THREE.Vector2()
    const size = new THREE.Vector2()
    const time = { value: 0 }
    const material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uCanvas: { value: size },
        uTime: time,
        uPointer: { value: pointer },
        uColors: { value: greens },
      },
      premultipliedAlpha: true,
    })
    scene.add(new THREE.Mesh(geometry, material))
    const available = () => !renderer.getContext().isContextLost()

    let stopped = false
    let frame = 0
    let last = 0
    function animate(now: number) {
      frame = requestAnimationFrame(animate)
      if (now - last < 32) return
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0
      last = now
      time.value += dt
      pointer.lerp(target, 1 - Math.exp(-8 * dt))
      renderer.render(scene, camera)
    }
    function resize() {
      const w = element.clientWidth || 1,
        h = element.clientHeight || 1
      const scale = Math.min(1, Math.sqrt(950000 / (w * h)))
      size.set(w, h)
      renderer.setSize(w * scale, h * scale, false)
      renderer.render(scene, camera)
    }
    function sync() {
      cancelAnimationFrame(frame)
      last = 0
      if (!document.hidden && !stopped && available()) frame = requestAnimationFrame(animate)
    }
    function move(event: PointerEvent) {
      target.set((2 * event.clientX) / innerWidth - 1, 1 - (2 * event.clientY) / innerHeight)
    }
    function availability() {
      setReady(available())
      if (available()) resize()
      sync()
    }
    playback.current = (value) => {
      stopped = value
      sync()
    }
    availability()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    window.addEventListener('pointermove', move)
    document.addEventListener('visibilitychange', sync)
    element.addEventListener('webglcontextlost', availability)
    element.addEventListener('webglcontextrestored', availability)
    return () => {
      playback.current = null
      observer.disconnect()
      window.removeEventListener('pointermove', move)
      document.removeEventListener('visibilitychange', sync)
      element.removeEventListener('webglcontextlost', availability)
      element.removeEventListener('webglcontextrestored', availability)
      cancelAnimationFrame(frame)
      geometry.dispose()
      material.dispose()
      renderer.dispose()
    }
  }, [])

  useEffect(() => playback.current?.(paused), [paused])
  const label = paused ? 'Play animation' : 'Pause animation'
  return (
    <>
      {createPortal(
        <canvas className="bends" ref={canvas} aria-hidden="true" data-ready={ready} />,
        document.body,
      )}
      {ready && (
        <button className="round" aria-label={label} title={label} onClick={() => setPaused(!paused)}>
          {paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
      )}
    </>
  )
}
