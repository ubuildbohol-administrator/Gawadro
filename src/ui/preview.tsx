import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { artHeight, containRect, HOLLOW, layersOf, lineUp, pageSize, ruleY, STRETCHY, type Art, type Design, type Lines, type Recipient, type Signature } from '../core/design'
import { fitField } from '../core/check'
import { artShapes, templateShapes, type Shape } from '../pdf/templates'
import { useBackgroundUrl, type LoadedFonts } from './assets'
import { itemNames } from './labels'

export interface Edit {
  selected: string
  onSelect: (id: string) => void
  /** Double click or Enter. */
  onOpen: (id: string) => void
  /** Calls with the same key in a row are one undo step. */
  onMove: (id: string, x: number, y: number, key: string) => void
  onResize: (id: string, change: { x: number; w: number } | { h: number }, key: string) => void
  /** Escape during a drag: put everything back. */
  onCancel: () => void
  onRemove: (id: string) => void
  /** Right click. The id is empty on an empty part of the page. */
  onMenu: (id: string, e: MouseEvent) => void
}
interface Props {
  design: Design
  who: Recipient
  fonts: LoadedFonts
  backgroundUrl: string
  /** Leave out for a picture that cannot be edited. */
  edit?: Edit
  class?: string
}
interface Item {
  id: string
  label: string
  /** The point that x and y in the design refer to. */
  at: { x: number; y: number }
  box: { x: number; y: number; w: number; h: number }
  /** Extra height above and below a thin line, for grabbing. */
  pad?: number
  bad?: boolean
  locked?: boolean
  hollow?: boolean
  /** Its height can be changed too. */
  stretchy?: boolean
  node: ComponentChildren
}
type Drag = { id: string; mode: 'move' | 'left' | 'right' | 'bottom'; key: string; from: { x: number; y: number }; dx: number; dy: number; startX: number; startY: number; moved: boolean }
let drags = 0

const round = (n: number) => Math.round(n * 10) / 10
export const paths = (shapes: Shape[], opacity?: number) => shapes.map((s, i) => <path key={i} d={s.d} fill={s.fill ?? 'none'} stroke={s.stroke} stroke-width={s.strokeWidth} fill-opacity={opacity} stroke-opacity={opacity} />)

/** Screen position to page points. */
export function pagePoint(svg: SVGSVGElement, e: { clientX: number; clientY: number }) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
  return { x: p.x, y: p.y }
}

/** Drawn in page points with the same layout function as the PDF. */
export function Preview({ design, who, fonts, backgroundUrl, edit, class: className = 'preview' }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)
  const [guide, setGuide] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] })
  const { width, height } = pageSize(design.page)
  const bg = design.background

  // Same order as the PDF: decorations, pictures, text.
  const layers = new Map(layersOf(design).map((l) => [l.id, l]))
  const names = itemNames(design)
  const all: Item[] = [
    ...design.art.map((a): Item => {
      const h = artHeight(a)
      const pad = Math.max(0, 10 - h) / 2 // thin lines stay easy to grab
      return { id: a.id, label: names.get(a.id)!, at: a, pad, box: { x: a.x, y: a.y - pad, w: a.w, h: h + pad * 2 }, hollow: HOLLOW.has(a.kind), stretchy: STRETCHY.has(a.kind), node: a.kind === 'slot' ? edit && <Slot art={a} label={names.get(a.id)!} /> : paths(artShapes(a), layers.get(a.id)!.opacity) }
    }),
    ...design.signatures.map((s): Item => ({ id: s.id, label: names.get(s.id)!, at: s, box: { x: s.x, y: s.y, w: s.w, h: (s.w * s.height) / s.width }, node: <SignatureImage signature={s} opacity={layers.get(s.id)!.opacity} /> })),
    ...design.fields.map((f): Item => {
      const { layout } = fitField(design, f, who, fonts.metrics[f.font])
      const last = layout.lines.at(-1)!
      const { opacity } = layers.get(f.id)!
      const top = f.rule && f.kind !== 'name' ? ruleY(f) - 4 : f.y - layout.size
      return {
        id: f.id, label: names.get(f.id)!, at: f, bad: layout.overflow,
        box: { x: f.x, y: top, w: f.width, h: last.y + last.size * 0.3 - top },
        node: (
          <>
            {f.rule && <line x1={f.x} x2={f.x + f.width} y1={ruleY(f)} y2={ruleY(f)} stroke={f.color} stroke-width="0.8" stroke-opacity={opacity} />}
            {edit && !layout.lines.some((l) => l.text.trim()) && ( // says what goes here; never printed
              <text class="hint" x={f.x + f.width * { left: 0, center: 0.5, right: 1 }[f.align]} text-anchor={{ left: 'start', center: 'middle', right: 'end' }[f.align]} y={f.y} font-size={Math.min(f.size, 14)}>{names.get(f.id)}</text>
            )}
            {layout.lines.map((l, i) => (
              <text key={i} x={l.x} y={l.y} fill={f.color} fill-opacity={opacity} font-size={l.size} font-family={`cert-${f.font}`}>{l.text}</text>
            ))}
          </>
        ),
      }
    }),
  ]
  const items = [...layers.values()].filter((l) => !l.hidden).map((l) => {
    const item = all.find((i) => i.id === l.id)!
    return { ...item, locked: l.locked }
  })
  const active = edit && items.find((i) => i.id === edit.selected)

  const grab = (item: Item, mode: Drag['mode']) => (e: PointerEvent) => {
    if (!edit || e.button !== 0) return
    e.stopPropagation()
    if (item.locked) return edit.onSelect(item.id)
    const p = pagePoint(svg.current!, e)
    const from = mode === 'move' ? { x: item.at.x, y: item.at.y } : { x: item.box.x + (mode === 'right' ? item.box.w : 0), y: item.box.y + item.box.h }
    drag.current = { id: item.id, mode, key: `drag${++drags}`, from, dx: p.x - from.x, dy: p.y - from.y, startX: e.clientX, startY: e.clientY, moved: false }
    if (mode === 'move') edit.onSelect(item.id)
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    const item = d && items.find((i) => i.id === d.id)
    if (!edit || !d || !item) return
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return // a click, not a drag
      d.moved = true
      svg.current!.setPointerCapture(e.pointerId)
    }
    const p = pagePoint(svg.current!, e)
    const others = items.filter((i) => i.id !== d.id)
    const reach = e.altKey ? -1 : 6 / svg.current!.getScreenCTM()!.a // 6 pixels on screen; Alt moves freely
    const acrossOf = ({ box }: Item): Lines => ({ edges: [box.x, box.x + box.w], middle: box.x + box.w / 2 })
    const across = [{ edges: [0, width], middle: width / 2 }, ...others.map(acrossOf)]
    let x = p.x - d.dx
    if (d.mode === 'bottom') {
      const hit = lineUp({ edges: [p.y - d.dy] }, [{ edges: [0, height] }, ...others.map(({ box, pad = 0 }) => ({ edges: [box.y + pad, box.y + box.h - pad] }))], reach)
      setGuide({ x: [], y: hit?.at ?? [] })
      return edit.onResize(d.id, { h: round(Math.max(4, p.y - d.dy + (hit?.shift ?? 0) - item.at.y)) }, d.key)
    }
    if (d.mode !== 'move') {
      const [left, right] = [item.box.x, item.box.x + item.box.w]
      const hit = lineUp({ edges: [x] }, across, reach)
      x += hit?.shift ?? 0
      setGuide({ x: hit?.at ?? [], y: [] })
      const start = d.mode === 'left' ? Math.min(x, right - 12) : left
      return edit.onResize(d.id, { x: round(start), w: round(d.mode === 'left' ? right - start : Math.max(12, x - left)) }, d.key)
    }
    let y = p.y - d.dy
    const [far, down] = [Math.abs(x - d.from.x), Math.abs(y - d.from.y)]
    if (e.shiftKey && far >= down) y = d.from.y // Shift keeps to one direction
    else if (e.shiftKey) x = d.from.x
    const downOf = ({ box, pad = 0, at, id }: Item): Lines => ({ edges: [box.y + pad, box.y + box.h - pad], middle: box.y + box.h / 2, base: design.fields.some((f) => f.id === id) ? at.y : undefined })
    const moved = { ...item, at: { x, y }, box: { ...item.box, x: item.box.x + x - item.at.x, y: item.box.y + y - item.at.y } }
    const hitX = e.shiftKey && far < down ? null : lineUp(acrossOf(moved), across, reach)
    const hitY = e.shiftKey && far >= down ? null : lineUp(downOf(moved), [{ edges: [0, height], middle: height / 2 }, ...others.map(downOf)], reach)
    setGuide({ x: hitX?.at ?? [], y: hitY?.at ?? [] })
    edit.onMove(d.id, round(x + (hitX?.shift ?? 0)), round(y + (hitY?.shift ?? 0)), d.key)
  }
  const drop = () => {
    drag.current = null
    setGuide({ x: [], y: [] })
  }
  const cancel = useRef(() => {})
  cancel.current = () => {
    if (drag.current?.moved) edit?.onCancel()
    if (drag.current) drop()
  }
  useEffect(() => {
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && cancel.current()
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [])
  const key = (item: Item) => (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (item.locked && e.key !== 'Enter')) return
    const step = e.shiftKey ? 10 : 1
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (by) edit!.onMove(item.id, round(item.at.x + by[0]!), round(item.at.y + by[1]!), 'nudge')
    else if (e.key === 'Delete' || e.key === 'Backspace') edit!.onRemove(item.id)
    else if (e.key === 'Enter') edit!.onOpen(item.id)
    else return
    e.preventDefault()
  }

  return (
    <svg ref={svg} class={className} viewBox={`0 0 ${width} ${height}`} role={edit ? 'group' : 'img'} aria-label={`Certificate preview for ${who.name || 'sample name'}`}
      onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}
      onContextMenu={(e) => {
        if (!edit) return
        e.preventDefault()
        drop() // on touch, a long press also started a drag
        const on = e.target as Element
        edit.onMenu(on.closest('.handle') ? edit.selected : (on.closest('[data-id]')?.getAttribute('data-id') ?? ''), e)
      }}>
      <rect width={width} height={height} fill="#fff" />
      {bg.type === 'template'
        ? paths(templateShapes(bg.id, width, height))
        : backgroundUrl && <image href={backgroundUrl} {...containRect(bg.width, bg.height, { width, height })} preserveAspectRatio="none" />}
      {items.map((item) => edit ? (
        <g key={item.id} class={`field ${item.locked ? 'locked' : ''} ${item.hollow ? 'hollow' : ''}`} data-id={item.id} tabIndex={0} role="button" aria-label={item.label} aria-pressed={item.id === edit.selected}
          onPointerDown={grab(item, 'move')} onFocus={() => edit.onSelect(item.id)} onKeyDown={key(item)} onDblClick={() => edit.onOpen(item.id)}>
          <rect class={`box ${item.bad ? 'bad' : ''}`} x={item.box.x} y={item.box.y} width={item.box.w} height={item.box.h} />
          {item.node}
        </g>
      ) : <g key={item.id}>{item.node}</g>)}
      {guide.x.map((x) => <line key={`x${x}`} class="guide" x1={x} x2={x} y1={0} y2={height} />)}
      {guide.y.map((y) => <line key={`y${y}`} class="guide" x1={0} x2={width} y1={y} y2={y} />)}
      {active && <rect class="selection" x={active.box.x} y={active.box.y} width={active.box.w} height={active.box.h} />}
      {active && !active.locked && (['left', 'right', ...(active.stretchy ? ['bottom' as const] : [])] as const).map((side) => {
        const [cx, cy] = side === 'bottom' ? [active.box.x + active.box.w / 2, active.box.y + active.box.h] : [active.box.x + (side === 'right' ? active.box.w : 0), active.box.y + active.box.h / 2]
        return (
          <g key={side} class={`handle ${side}`} onPointerDown={grab(active, side)}>
            <circle cx={cx} cy={cy} r={Math.min(14, active.box.w / 3)} />
            <circle cx={cx} cy={cy} r="5" />
          </g>
        )
      })}
    </svg>
  )
}

/** Shows where a picture goes. Only in the editor. */
function Slot({ art, label }: { art: Art; label: string }) {
  const h = artHeight(art)
  const size = Math.max(5, Math.min(11, h * 0.26, art.w / (label.length * 0.62)))
  return (
    <g class="slot">
      <rect x={art.x} y={art.y} width={art.w} height={h} rx="4" />
      <text x={art.x + art.w / 2} y={art.y + h / 2 + size * 0.36} font-size={size} text-anchor="middle">{label}</text>
    </g>
  )
}

function SignatureImage({ signature: s, opacity }: { signature: Signature; opacity: number }) {
  const { url } = useBackgroundUrl(s)
  return url ? <image href={url} x={s.x} y={s.y} width={s.w} height={(s.w * s.height) / s.width} opacity={opacity} preserveAspectRatio="none" /> : null
}
