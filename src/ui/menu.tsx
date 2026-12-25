import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'

export interface Choice {
  label: string
  /** Keyboard shortcut, shown beside it. */
  keys?: string
  off?: boolean
  run: () => void
}
/** The four order steps and the whole stack, front first. */
export interface Stack {
  rows: { id: string; name: string }[]
  id: string
  move: (row: number) => void
}

/** The right-click menu. Groups are separated by a line. */
export function Menu({ x, y, title, groups, note, stack, onClose }: { x: number; y: number; title: string; groups: Choice[][]; note?: string; stack?: Stack; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState<'main' | 'stack'>('main')
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const away = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target))) close.current() }
    const events = ['pointerdown', 'wheel', 'resize', 'blur']
    events.forEach((name) => addEventListener(name, away, { capture: true, passive: true }))
    return () => events.forEach((name) => removeEventListener(name, away, { capture: true }))
  }, [])
  useLayoutEffect(() => {
    const el = box.current!
    el.style.left = `${Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8))}px`
    el.focus({ preventScroll: true })
  }, [x, y, page])

  const at = stack ? stack.rows.findIndex((r) => r.id === stack.id) : -1
  const last = (stack?.rows.length ?? 0) - 1
  const order: Choice[] = stack ? [
    { label: 'Bring to front', off: at === 0, run: () => stack.move(0) },
    { label: 'Bring forward', keys: 'Ctrl+]', off: at === 0, run: () => stack.move(at - 1) },
    { label: 'Send backward', keys: 'Ctrl+[', off: at === last, run: () => stack.move(at + 1) },
    { label: 'Send to back', off: at === last, run: () => stack.move(last) },
  ] : []
  const button = (c: Choice) => (
    <button key={c.label} role="menuitem" tabIndex={-1} disabled={c.off} onClick={() => { onClose(); c.run() }}>
      <span>{c.label}</span>{c.keys && <kbd>{c.keys}</kbd>}
    </button>
  )
  const [first, ...others] = groups

  return (
    <div ref={box} class="menu" role="menu" aria-label={title} tabIndex={-1}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const all = [...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
        const now = all.indexOf(document.activeElement as HTMLButtonElement)
        const to = { ArrowDown: now + 1, ArrowUp: now < 0 ? -1 : now - 1, Home: 0, End: -1 }[e.key]
        if (to !== undefined) all.at(to % all.length)?.focus()
        else if (e.key === 'Escape' || e.key === 'Tab') onClose()
        else if (e.ctrlKey || e.metaKey) return onClose() // the shortcut itself still runs
        else return
        e.preventDefault()
      }}>
      {page === 'stack' && stack ? (
        <>
          <button role="menuitem" tabIndex={-1} onClick={() => setPage('main')}><span>‹ Back</span></button>
          <hr />
          <p>Click the place where “{title.replace(/[“”]/g, '')}” should go. The top one is in front.</p>
          {stack.rows.map((r, row) => (
            <button key={r.id} role="menuitem" tabIndex={-1} disabled={row === at} class={row === at ? 'on' : ''} onClick={() => { onClose(); stack.move(row) }}>
              <span>{r.name}</span>{row === at && <kbd>Now here</kbd>}
            </button>
          ))}
        </>
      ) : (
        <>
          <p class="title">{title}</p>
          {first!.map(button)}
          {stack && last > 0 && (
            <>
              <hr />
              {order.map(button)}
              <button role="menuitem" tabIndex={-1} aria-haspopup="menu" onClick={() => setPage('stack')}><span>Choose its layer</span><kbd>›</kbd></button>
            </>
          )}
          {others.map((g, i) => <div key={i} role="group"><hr />{g.map(button)}</div>)}
          {note && <p>{note}</p>}
        </>
      )}
    </div>
  )
}
