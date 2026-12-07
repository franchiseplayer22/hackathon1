import { useEffect, useRef } from 'react'

/**
 * Animated background of faint white sine-wave lines (ported from the Nexus/Omni landing).
 * Fills its nearest positioned parent; brightest through the middle, fading toward top and bottom.
 */
export default function WaveLines({ lines = 30, intensity = 0.15 }: { lines?: number; intensity?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let width = 0
    let height = 0
    let time = 0
    let raf = 0

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = canvas.clientWidth
      height = canvas.clientHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const draw = () => {
      ctx.clearRect(0, 0, width, height)
      const centerY = height / 2
      ctx.lineWidth = 1
      for (let i = 0; i < lines; i++) {
        const baseY = (i / lines) * height
        const opacity = Math.max(0, 1 - Math.abs(baseY - centerY) / (height / 2))
        ctx.beginPath()
        ctx.strokeStyle = `rgba(255, 255, 255, ${opacity * intensity})`
        for (let x = 0; x <= width; x += 5) {
          const wave1 = Math.sin(x * 0.005 + time + i * 0.2) * 20
          const wave2 = Math.sin(x * 0.01 + time * 1.5 + i * 0.1) * 10
          const wave3 = Math.sin(x * 0.003 + time * 0.5) * 30
          const y = baseY + wave1 + wave2 + wave3
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }
    }

    const loop = () => {
      time += 0.005
      draw()
      raf = requestAnimationFrame(loop)
    }

    const ro = new ResizeObserver(() => { resize(); draw() })
    ro.observe(canvas)
    resize()

    const start = () => { if (!raf && !reduceMotion) raf = requestAnimationFrame(loop) }
    const stop = () => { cancelAnimationFrame(raf); raf = 0 }
    const onVisibility = () => (document.hidden ? stop() : start())

    draw()
    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      ro.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [lines, intensity])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 0 }}
    />
  )
}
