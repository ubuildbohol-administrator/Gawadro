import { useRef, useState } from 'preact/hooks'
import { artHeight, layersOf, moveLayer, patchLayer, type Design, type Item, type Layer } from '../core/design'
import { artShapes } from '../pdf/templates'
import { itemNames } from './labels'
import { paths } from './preview'

export const itemOf = (design: Design, id: string): Item | undefined => [...design.fields, ...design.signatures, ...design.art].find((x) => x.id === id)

function Icon({ item }: { item: Item }) {
  if ('text' in item) return <svg viewBox="0 0 24 24" aria-hidden="true"><path class="ink" d="M5 5h14v4h-2V7h-4v11h2v2H9v-2h2V7H7v2H5z" /></svg>
  if ('bytes' in item || item.kind === 'slot') return <svg viewBox="0 0 24 24" aria-hidden="true"><path class="pen" d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 4" /><circle class="ink" cx="15.5" cy="9" r="1.6" /></svg>
  const w = Math.min(20, 20 / (artHeight(item) / item.w))
  const h = (w * artHeight(item)) / item.w
  return <svg viewBox="0 0 24 24" aria-hidden="true">{paths(artShapes({ ...item, x: 12 - w / 2, y: 12 - h / 2, w, ...(item.h !== undefined && { h }), color: '#7b8b9c' }))}</svg>
}

/** Front first, as in other design programs. Rows can be dragged; the buttons do the same from the keyboard. */
export function Layers({ design, selected, background, onSelect, onChange, onMenu }: { design: Design; selected: string; background: string; onSelect: (id: string) => void; onChange: (change: (d: Design) => Design) => void; onMenu: (id: string, e: MouseEvent) => void }) {
  const list = useRef<HTMLUListElement>(null)
  const drag = useRef<{ id: string; y: number; moved: boolean } | null>(null)
  const [drop, setDrop] = useState<{ id: string; row: number } | null>(null)
  const [renaming, setRenaming] = useState('')
  const rows = layersOf(design).reverse()
  const names = itemNames(design)
  const at = rows.findIndex((l) => l.id === selected)
  /** Row 0 is the front. */
  const move = (id: string, row: number) => onChange((d) => moveLayer(d, id, rows.length - 1 - row))
  const target = (y: number) => {
    const tops = [...list.current!.querySelectorAll<HTMLElement>('li[data-row]')].map((li) => li.getBoundingClientRect())
    const i = tops.findIndex((r) => y < r.top + r.height / 2)
    return i < 0 ? tops.length : i // the gap above this row
  }
  const end = () => {
    drag.current = null
    setDrop(null)
  }
  const toggle = (l: Layer, key: 'hidden' | 'locked') => onChange((d) => patchLayer(d, l.id, { [key]: !l[key] }))

  return (
    <section>
      <h2>Layers</h2>
      <p class="muted">The top one is in front. Drag to change the order, and double-click a name to change it. Right-click for more.</p>
      {/* Handled by the list, because a quick drag has already left the row it started on. */}
      <ul class="layers" ref={list}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || (!d.moved && Math.abs(e.clientY - d.y) < 5)) return
          if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId)
          d.moved = true
          setDrop({ id: d.id, row: target(e.clientY) })
        }}
        onPointerUp={(e) => {
          const d = drag.current
          if (d?.moved) {
            const [gap, from] = [target(e.clientY), rows.findIndex((l) => l.id === d.id)]
            move(d.id, gap > from ? gap - 1 : gap)
            onSelect(d.id)
          }
          end()
        }}
        onPointerCancel={end}>
        {rows.map((l, row) => {
          const item = itemOf(design, l.id)!
          const label = names.get(l.id)!
          return (
            <li key={l.id} data-row={row} class={`${l.id === selected ? 'on' : ''} ${l.hidden ? 'off' : ''} ${drop?.id === l.id ? 'dragging' : ''} ${drop?.row === row ? 'gap-above' : ''} ${drop?.row === rows.length && row === rows.length - 1 ? 'gap-below' : ''}`}
              onContextMenu={(e) => {
                if ((e.target as Element).closest('input')) return
                e.preventDefault()
                onMenu(l.id, e)
              }}
              onPointerDown={(e) => {
                const on = e.target as Element
                if (e.button !== 0 || on.closest('.act, input') || (e.pointerType === 'touch' && !on.closest('.grip'))) return
                drag.current = { id: l.id, y: e.clientY, moved: false }
              }}>
              <svg class="grip" viewBox="0 0 12 24" aria-hidden="true"><path d="M4 7h.01M8 7h.01M4 12h.01M8 12h.01M4 17h.01M8 17h.01" /></svg>
              <Icon item={item} />
              {renaming === l.id
                ? <input value={label} aria-label="Layer name" ref={(el) => el?.focus()} onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') e.currentTarget.value = label; e.currentTarget.blur() } }}
                    onBlur={(e) => {
                      const name = e.currentTarget.value.trim()
                      setRenaming('')
                      if (name !== label) onChange((d) => patchLayer(d, l.id, { name: name.slice(0, 60) }))
                    }} />
                : <button class="name" aria-pressed={l.id === selected} onClick={() => onSelect(l.id)} onDblClick={() => setRenaming(l.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'F2') setRenaming(l.id)
                      else if (e.altKey && e.key === 'ArrowUp') move(l.id, row - 1)
                      else if (e.altKey && e.key === 'ArrowDown') move(l.id, row + 1)
                      else return
                      e.preventDefault()
                    }}>{label}</button>}
              <button class="act" aria-pressed={l.locked} aria-label={`Lock ${label}`} title={l.locked ? 'Unlock' : 'Lock'} onClick={() => toggle(l, 'locked')}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={l.locked ? 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3' : 'M6 11h12v9H6zM8.5 11V7a3.5 3.5 0 0 1 6.8-1.2'} /></svg>
              </button>
              <button class="act" aria-pressed={l.hidden} aria-label={`Hide ${label}`} title={l.hidden ? 'Show' : 'Hide'} onClick={() => toggle(l, 'hidden')}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={`M3 12c2.5-4 5.5-6 9-6s6.5 2 9 6c-2.5 4-5.5 6-9 6s-6.5-2-9-6zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z${l.hidden ? 'M4 20L20 4' : ''}`} /></svg>
              </button>
            </li>
          )
        })}
        <li class="base"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="pen" d="M4 5h16v14H4z" /></svg><span>{background}</span></li>
      </ul>
      {at >= 0 && (
        <div class="row" role="group" aria-label="Order">
          <button class="slim" disabled={at === 0} onClick={() => move(selected, 0)}>To front</button>
          <button class="slim" disabled={at === 0} onClick={() => move(selected, at - 1)}>Forward</button>
          <button class="slim" disabled={at === rows.length - 1} onClick={() => move(selected, at + 1)}>Backward</button>
          <button class="slim" disabled={at === rows.length - 1} onClick={() => move(selected, rows.length - 1)}>To back</button>
        </div>
      )}
    </section>
  )
}
