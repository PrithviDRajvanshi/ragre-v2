import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
export function Heatwave() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [paused, set] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const c = canvas.current!,
      ctx = c.getContext('2d')!
    let id = 0,
      last = 0,
      t = 0
    const small = matchMedia('(max-width: 700px)')
    const draw = (time: number, force = false) => {
      if (!force && (document.hidden || paused || small.matches)) return
      if (force || time - last > 48) {
        last = time
        const w = c.clientWidth,
          h = c.clientHeight,
          s = Math.min(window.devicePixelRatio || 1, 2)
        if (c.width !== Math.round(w * s) || c.height !== Math.round(h * s)) {
          c.width = Math.round(w * s)
          c.height = Math.round(h * s)
        }
        ctx.setTransform(s, 0, 0, s, 0, 0)
        ctx.clearRect(0, 0, w, h)
        const { sin, cos, exp } = Math
        // Project flowing contour lines in two layers with a moving ridge.
        for (let layer = 0; layer < 2; layer++) {
          const count = layer ? 95 : 64
          for (let i = 0; i < count; i++) {
            const z = i / count
            const grad = ctx.createLinearGradient(0, 0, w, 0)
            grad.addColorStop(0, '#05846000')
            grad.addColorStop(0.3, '#45c28925')
            grad.addColorStop(0.58, layer ? '#a8f692bd' : '#54d3928f')
            grad.addColorStop(0.78, layer ? '#ffdf65' : '#cfd967')
            grad.addColorStop(1, layer ? '#f6d551ad' : '#58b678ab')
            ctx.strokeStyle = grad
            ctx.globalAlpha = layer ? 0.23 + 0.68 * (1 - z) : 0.18 + 0.4 * (1 - z)
            ctx.lineWidth = layer ? 1 : 0.75
            ctx.beginPath()
            for (let px = 0; px <= w + 3; px += 3) {
              const x = px / w
              const crest = (center: number, width: number) => exp(-(((x - center) / width) ** 2))
              const y = layer
                ? 0.84 +
                  0.44 * z -
                  0.49 * crest(0.739 + 0.142 * z + 0.018 * sin(t), 0.118 + 0.05 * z) -
                  0.288 * crest(1.079 - 0.075 * z, 0.105) +
                  0.083 * sin(x * 16 + t + 4 * z) +
                  0.036 * cos(x * 21 + z * 8 + t)
                : 0.78 +
                  0.25 * z -
                  0.32 * crest(0.49 + 0.152 * z, 0.103) -
                  0.54 * crest(0.88 + 0.142 * z + 0.02 * cos(t), 0.136) +
                  0.103 * sin(x * 17 + 5 * z + t * 0.76) +
                  0.028 * cos(26 * x + t)
              ctx.lineTo(px, y * h)
            }
            ctx.stroke()
          }
        }
        let seed = 231
        const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
        for (let i = 0; i < 680; i++) {
          const x = 0.3 + rand() * 0.72,
            y = rand()
          ctx.globalAlpha = rand() * 0.78 * Math.min(1, (x - 0.3) * 3) * (0.6 + 0.4 * sin(i + t))
          ctx.fillStyle = i % 3 ? '#ffde6e' : '#b2f8a3'
          ctx.beginPath()
          ctx.arc(w * x, h * y + 5 * sin(i + t), rand() ** 4 * 1.35 + 0.25, 0, 7)
          ctx.fill()
        }
        ctx.globalAlpha = 1
        t += 0.012
      }
      if (!paused && !small.matches && !document.hidden) id = requestAnimationFrame((n) => draw(n))
    }
    const reset = () => {
      cancelAnimationFrame(id)
      draw(0, true)
    }
    const ro = new ResizeObserver(reset)
    ro.observe(c)
    document.addEventListener('visibilitychange', reset)
    return () => {
      cancelAnimationFrame(id)
      ro.disconnect()
      document.removeEventListener('visibilitychange', reset)
    }
  }, [paused])
  return (
    <>
      <canvas ref={canvas} aria-hidden="true" />
      <button
        className="pause"
        aria-label={paused ? 'Play animation' : 'Pause animation'}
        onClick={() => set(!paused)}
      >
        {paused ? <Play size={14} /> : <Pause size={14} />}
      </button>
    </>
  )
}
