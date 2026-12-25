import type { ComponentChildren } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { pagePoint } from './preview'

export function PageHead({ title, text, hero, children }: { title: string; text: string; /** With the picture, for a first screen. */ hero?: boolean; children?: ComponentChildren }) {
  return (
    <div class={hero ? 'page-head hero' : 'page-head'}>
      <div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {children}
    </div>
  )
}

/** Also accepts a dropped file: the invisible input covers the whole area, and browsers let you drop files on it. */
export function DropFile({ label, hint, accept, onFile }: { label: string; hint: string; accept: string; onFile: (input: HTMLInputElement) => void }) {
  return (
    <label class="drop">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
      {label}
      <span>{hint}</span>
      {/* The empty title stops the browser from showing "No file chosen". */}
      <input type="file" title="" accept={accept} onChange={(e) => onFile(e.currentTarget)} />
    </label>
  )
}

/** Asks before something that needs a clear yes. Escape and Cancel mean no. */
export function ask(title: string, text: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, content = '') =>
      Object.assign(document.createElement(tag), { className, textContent: content })
    const dialog = make('dialog', '')
    const row = make('div', 'row')
    const no = make('button', '', 'Cancel')
    const yes = make('button', 'primary', action)
    no.onclick = () => dialog.close()
    yes.onclick = () => dialog.close('yes')
    row.append(no, yes)
    dialog.append(make('h2', '', title), make('p', '', text), row)
    dialog.setAttribute('aria-label', title)
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === 'yes')
    }
    document.body.append(dialog)
    dialog.showModal()
  })
}

/** A button that can also be dragged onto the certificate. Clicking (or tapping, or Enter) uses the usual place. */
export function DragButton({ children, onPick, ...rest }: { children: ComponentChildren; onPick: (at?: { x: number; y: number }) => void; disabled?: boolean; class?: string; 'aria-pressed'?: boolean }) {
  const start = useRef<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null)
  const target = () => document.querySelector<SVGSVGElement>('svg.preview')
  const over = (e: PointerEvent) => {
    const r = target()?.getBoundingClientRect()
    return !!r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
  }
  const end = () => {
    start.current = null
    setGhost(null)
    target()?.classList.remove('drop-target')
  }
  return (
    <>
      <button {...rest}
        onPointerDown={(e) => {
          dragged.current = false
          if (e.pointerType === 'touch' || e.button !== 0) return // on touch, dragging scrolls the page
          start.current = { x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId) // now, or a quick flick leaves the button unnoticed
        }}
        onPointerMove={(e) => {
          const s = start.current
          if (!s || (!dragged.current && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6)) return
          dragged.current = true
          setGhost({ x: e.clientX, y: e.clientY })
          target()?.classList.toggle('drop-target', over(e))
        }}
        onPointerUp={(e) => {
          if (dragged.current && start.current && over(e)) onPick(pagePoint(target()!, e))
          end()
        }}
        onPointerCancel={end}
        onClick={() => {
          if (!dragged.current) onPick()
          dragged.current = false
        }}>
        {children}
      </button>
      {ghost && <div class="ghost" aria-hidden="true" style={{ left: `${ghost.x}px`, top: `${ghost.y}px` }}>{children}</div>}
    </>
  )
}

/** Keys belong to the text box being typed in, or to an open dialog. */
export const keysTaken = () =>
  !!document.querySelector('dialog[open]') || !!document.activeElement?.matches("textarea, select, option, input:not([type='checkbox'], [type='radio'], [type='color'], [type='file'])")
