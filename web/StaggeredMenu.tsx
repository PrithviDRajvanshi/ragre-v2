import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { gsap } from 'gsap'
import './StaggeredMenu.css'

type MenuItem = { label: string; link: string }
type Props = {
  items: MenuItem[]
  current: string
  children: ReactNode
}

const layers = ['var(--gold)', 'var(--deep)']
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function ToggleFace({ close = false }: { close?: boolean }) {
  return (
    <>
      <span className="sm-toggle-textWrap" aria-hidden="true">
        <span className="sm-toggle-textInner">
          {(close ? ['Menu', 'Close', 'Menu', 'Close'] : ['Menu']).map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </span>
      </span>
      <span className="sm-icon" aria-hidden="true" />
    </>
  )
}

export default function StaggeredMenu({ items, current, children }: Props) {
  const panel = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  useEffect(() => {
    window.addEventListener('hashchange', close)
    return () => window.removeEventListener('hashchange', close)
  }, [close])

  useLayoutEffect(() => {
    const dialog = panel.current!
    if (!open && !dialog.open) return
    const finish = () => {
      dialog.close()
      dialog.querySelector('.sm-panel-inner')!.scrollTop = 0
    }
    // A native modal confines focus and restores it to the trigger on dismissal.
    if (open && !dialog.open) dialog.showModal()
    const ctx = gsap.context(() => {
      const tl = gsap.timeline()
      if (open) {
        tl.fromTo('.sm-shade', { opacity: 0 }, { opacity: 1, duration: 0.36 }, 0)
          .fromTo(
            '.sm-prelayer',
            { xPercent: 100 },
            { xPercent: 0, duration: 0.5, stagger: 0.07, ease: 'power4.out' },
            0,
          )
          .fromTo(
            '.sm-sheet',
            { xPercent: 100 },
            { xPercent: 0, duration: 0.65, ease: 'power4.out' },
            0.15,
          )
          .fromTo(
            '.sm-panel-itemLabel',
            { yPercent: 140, rotation: 10 },
            { yPercent: 0, rotation: 0, duration: 0.75, stagger: 0.07, ease: 'power4.out' },
            0.24,
          )
          .fromTo('.sm-index', { opacity: 0 }, { opacity: 1, duration: 0.42, stagger: 0.07 }, 0.32)
          .fromTo(
            '.sm-account',
            { opacity: 0, y: 25 },
            { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out' },
            0.6,
          )
          .fromTo('.sm-icon', { rotation: 0 }, { rotation: 225, duration: 0.8, ease: 'power4.out' }, 0)
          .fromTo(
            '.sm-toggle-textInner',
            { yPercent: 0 },
            { yPercent: -75, duration: 0.72, ease: 'power4.out' },
            0,
          )
      } else {
        tl.to('.sm-icon', { rotation: 0, duration: 0.31, ease: 'power3.inOut' }, 0)
          .to('.sm-toggle-textInner', { yPercent: 0, duration: 0.3 }, 0)
          .to('.sm-shade', { opacity: 0, duration: 0.32 }, 0)
          .to('.sm-sheet, .sm-prelayer', { xPercent: 100, duration: 0.32, ease: 'power3.in' }, 0)
          .eventCallback('onComplete', finish)
      }
      if (reducedMotion()) tl.progress(1)
    }, dialog)
    return () => {
      // Preserve the current transforms when closing during the entrance.
      ctx.kill(false)
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        className="sm-toggle"
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls="staggered-menu-panel"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <ToggleFace />
      </button>
      <dialog
        ref={panel}
        className="staggered-menu"
        id="staggered-menu-panel"
        aria-label="Workspace menu"
        onCancel={(event) => {
          event.preventDefault()
          close()
        }}
      >
        <div className="sm-shade" onClick={close} aria-hidden="true" />
        <div className="sm-panel">
          {layers.map((color) => (
            <div className="sm-prelayer" aria-hidden="true" key={color} style={{ background: color }} />
          ))}
          <div className="sm-sheet">
            <div className="sm-top">
              <span>Navigation</span>
              <button type="button" className="sm-toggle" aria-label="Close menu" onClick={close}>
                <ToggleFace close />
              </button>
            </div>
            <div className="sm-panel-inner">
              <nav aria-label="Main navigation">
                <ul className="sm-panel-list">
                  {items.map(({ label, link }, idx) => (
                    <li key={link}>
                      <a
                        href={link}
                        className="sm-panel-item"
                        aria-current={current === link ? 'page' : undefined}
                        onClick={close}
                      >
                        <span className="sm-panel-itemLabel">{label}</span>
                        <span className="sm-index" aria-hidden="true">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="sm-account">{children}</div>
            </div>
          </div>
        </div>
      </dialog>
    </>
  )
}
