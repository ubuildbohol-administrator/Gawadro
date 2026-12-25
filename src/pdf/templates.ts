// Original artwork, drawn as plain paths so the preview and the PDF match exactly.
import { ART_RATIO, artHeight, changePage, pageSize, type Align, type Art, type ArtKind, type Design, type Field, type FontId, type Page, type Signature, type TemplateId } from '../core/design'

/** One SVG path in page points, y down. The preview and the PDF draw the same list. */
export interface Shape {
  d: string
  fill?: string
  stroke?: string
  strokeWidth?: number
}

type Point = [number, number]
const K = 0.5523 // cubic curve that stands in for a quarter circle
const n = (v: number) => String(Math.round(v * 100) / 100)
const poly = (points: Point[]) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`
const rect = (x: number, y: number, w: number, h: number) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])
const diamond = (x: number, y: number, r: number) => poly([[x, y - r], [x + r, y], [x, y + r], [x - r, y]])
const curve = (...v: number[]) => `C${v.map(n).join(' ')}`
const circle = (x: number, y: number, r: number) =>
  `M${n(x - r)} ${n(y)}${curve(x - r, y - r * K, x - r * K, y - r, x, y - r)}${curve(x + r * K, y - r, x + r, y - r * K, x + r, y)}` +
  `${curve(x + r, y + r * K, x + r * K, y + r, x, y + r)}${curve(x - r * K, y + r, x - r, y + r * K, x - r, y)}Z`
/** Corner at (x, y), opening towards (dx, dy). */
const quarter = (x: number, y: number, r: number, dx: 1 | -1, dy: 1 | -1) =>
  `M${n(x)} ${n(y)}L${n(x + dx * r)} ${n(y)}${curve(x + dx * r, y + dy * r * K, x + dx * r * K, y + dy * r, x, y + dy * r)}Z`
const star = (x: number, y: number, outer: number, inner: number, points: number) =>
  poly(Array.from({ length: points * 2 }, (_, i): Point => {
    const a = (i * Math.PI) / points - Math.PI / 2
    const r = i % 2 ? inner : outer
    return [x + r * Math.cos(a), y + r * Math.sin(a)]
  }))
const leaf = (x: number, y: number, angle: number, length: number, width: number) => {
  const at = (along: number, side: number): Point => [
    x + along * Math.cos(angle) - side * Math.sin(angle),
    y + along * Math.sin(angle) + side * Math.cos(angle),
  ]
  const [tip, a, b, c, d] = [at(length, 0), at(length * 0.3, width), at(length * 0.75, width * 0.8), at(length * 0.75, -width * 0.8), at(length * 0.3, -width)]
  return `M${n(x)} ${n(y)}${curve(...a, ...b, ...tip)}${curve(...c, ...d, x, y)}Z`
}
/** A cosine wave from x0 to x1 made of half waves. swap draws it down the page instead of across. */
const wave = (from: number, to: number, base: number, amp: number, halves: number, swap = false) => {
  const step = (to - from) / halves
  const p = (along: number, off: number) => (swap ? [base + off, along] : [along, base + off])
  let d = `M${p(from, amp).map(n).join(' ')}`
  for (let i = 0; i < halves; i++) {
    const s = i % 2 ? -amp : amp
    const x = from + i * step
    d += curve(...p(x + step * 0.3642, s), ...p(x + step * 0.6358, -s), ...p(x + step, -s))
  }
  return d
}
/** The same path turned half way round the page, for the opposite corner. */
const spin = (w: number, h: number, d: string) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${n(w - x)} ${n(h - y)}`)
/** The same path mirrored top to bottom. */
const flip = (h: number, d: string) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${x} ${n(h - y)}`)
/** The same path mirrored left to right. */
const flop = (w: number, d: string) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${n(w - x)} ${y}`)
/** t = 0 keeps the first colour, 1 gives the second. */
export const mix = (a: string, b: string, t: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('')

export const CATEGORIES = ['Seminars', 'Sports', 'School', 'Tech', 'Culture', 'Formal'] as const
export type Category = (typeof CATEGORIES)[number]

interface Template {
  label: string
  /** Where it is listed. The first is its main category. */
  for: Category[]
  heading: string
  body: string
  /** Event title and attendee name. */
  strong: string
  /** Decorations take this colour when the template is applied. */
  accent: string
  fonts: { heading: FontId; name: FontId; strong: FontId; body: FontId }
  align?: Align
  /** Side margins in points. Centred text narrows with the paper; left-aligned text keeps clear of the artwork. */
  left?: number
  right?: number
  /** Baselines and sizes on A4 landscape: heading, intro, name, reason, event, date. */
  y?: number[]
  size?: number[]
  /** Title in two sizes, and a line under the name. */
  stacked?: boolean
  underline?: boolean
  shapes: (w: number, h: number) => Shape[]
}

const SERIF = { heading: 'serifBold', name: 'serifBold', strong: 'serifBold', body: 'serif' } as const
const SCRIPT = { ...SERIF, name: 'script' } as const
const SANS = { heading: 'sansBold', name: 'sansBold', strong: 'sansBold', body: 'sans' } as const
const ORDER = ['heading', 'intro', 'name', 'reason', 'event', 'date']
const BASELINES = [150, 205, 275, 325, 365, 400]
const SIZES = [34, 14, 36, 14, 22, 14]
const SCRIPT_SIZES = [34, 14, 52, 14, 22, 14]
/** Big first word, room for a row of logos above it, and a line under the name. */
const STACKED = { stacked: true, underline: true, y: [142, 208, 270, 322, 360, 394], size: [48, 14, 36, 14, 22, 14] }

export const TEMPLATES: Record<TemplateId, Template> = {
  contour: {
    label: 'Contour lines', for: ['Seminars'], heading: '#22453c', body: '#4d5650', strong: '#22453c', accent: '#b9783f', fonts: SERIF, left: 120, right: 120,
    shapes: (w, h) => {
      const rings = (x: number, y: number, count: number, turn: number) => Array.from({ length: count }, (_, i) =>
        poly(Array.from({ length: 60 }, (_, j): Point => {
          const a = (j * Math.PI) / 30
          const r = (26 + i * 21) * (1 + 0.13 * Math.sin(3 * a + turn + i * 0.12) + 0.05 * Math.sin(5 * a - i * 0.2))
          return [x + r * Math.cos(a), y + r * Math.sin(a)]
        }))).join('')
      return [
        { d: rect(0, 0, w, h), fill: '#fbf8f1' },
        { d: rings(w - 30, 24, w < h ? 6 : 7, 0.6), stroke: '#c98d58', strokeWidth: 1.1 },
        { d: rings(18, h - 14, 4, 2.2), stroke: '#5d8a78', strokeWidth: 1.1 },
        { d: circle(w - 30, 24, 7), fill: '#b9783f' },
        { d: circle(18, h - 14, 7), fill: '#22453c' },
      ]
    },
  },
  arches: {
    label: 'Arches', for: ['Seminars', 'Culture'], heading: '#2f4a3f', body: '#5a544c', strong: '#a4502f', accent: '#c56a43', fonts: SANS, align: 'left', left: 60, right: 240,
    shapes: (w, h) => {
      const arch = (x: number, r: number, top: number) => `M${n(x - r)} ${n(h)}L${n(x - r)} ${n(top + r)}${curve(x - r, top + r - r * K, x - r * K, top, x, top)}${curve(x + r * K, top, x + r, top + r - r * K, x + r, top + r)}L${n(x + r)} ${n(h)}Z`
      const nest = (x: number, r: number, top: number, fills: string[]) => fills.map((fill, i) => ({ d: arch(x, r * (1 - i * 0.24), top + r * i * 0.24), fill }))
      return [
        { d: rect(0, 0, w, h), fill: '#fcf6ee' },
        { d: circle(w - 62, h * 0.15, 30), fill: '#e8b04a' },
        ...nest(w - 70, 92, h * 0.3, ['#2f4a3f', '#fcf6ee', '#c56a43', '#f0cdb4']),
        ...nest(w - 160, 58, h * 0.62, ['#e8b04a', '#fcf6ee', '#2f4a3f']),
      ]
    },
  },
  common: {
    label: 'Common ground', for: ['Seminars'], heading: '#1f3d52', body: '#4b5963', strong: '#1f3d52', accent: '#e08e4f', fonts: SANS, align: 'left', left: 60, right: 240,
    shapes: (w, h) => {
      const r = 104
      const [a, b]: Point[] = [[w - 118, h / 2 - 66], [w - 84, h / 2 + 66]]
      const near = (x: number, y: number, [cx, cy]: Point) => Math.hypot(x - cx, y - cy) <= r
      const [mx, my] = [(a![0] + b![0]) / 2, (a![1] + b![1]) / 2]
      const lens = [a!, b!].flatMap(([cx, cy], k) => Array.from({ length: 180 }, (_, i): Point => [cx + r * Math.cos((i * Math.PI) / 90), cy + r * Math.sin((i * Math.PI) / 90)]).filter(([x, y]) => near(x, y, k ? a! : b!)))
        .sort((p, q) => Math.atan2(p[1] - my, p[0] - mx) - Math.atan2(q[1] - my, q[0] - mx))
      return [
        { d: circle(...a!, r), fill: '#2d6480' },
        { d: circle(...b!, r), fill: '#f0a467' },
        { d: poly(lens), fill: '#1f3d52' },
        { d: circle(w - 52, h / 2 - 186, 16), fill: '#f0a467' },
        { d: circle(w - 176, h / 2 + 178, 10), fill: '#2d6480' },
        { d: rect(60, 48, 40, 5), fill: '#f0a467' },
      ]
    },
  },
  voices: {
    label: 'Voices', for: ['Seminars'], heading: '#44246b', body: '#56505f', strong: '#44246b', accent: '#e4646a', fonts: SANS, align: 'left', left: 60, right: 240,
    shapes: (w, h) => {
      const count = Math.round(h / 13)
      return Array.from({ length: count }, (_, i): Shape => {
        const t = (i + 0.5) / count
        const long = 14 + 170 * Math.sin(Math.PI * t) * Math.abs(0.55 * Math.sin(t * 23) + 0.45 * Math.sin(t * 9.5 + 1))
        return { d: rect(w - 116 - long / 2, t * h - 3.5, long, 7), fill: mix('#5b2f8f', '#f0706a', t) }
      })
    },
  },
  capiz: {
    label: 'Capiz window', for: ['Seminars', 'Culture'], heading: '#4d3524', body: '#5c5148', strong: '#4d3524', accent: '#8a6238', fonts: SERIF, y: [158, 212, 280, 328, 367, 401],
    shapes: (w, h) => {
      const [across, down] = [Math.round(w / 34), Math.round(h / 34)]
      const [a, b] = [w / across, h / down]
      const tints = ['#f4f0e4', '#e6e2d2', '#dfe8e2', '#efe6d3', '#f8f5ec']
      const panes = tints.map(() => '')
      for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
        if (x && y && x < across - 1 && y < down - 1) continue
        panes[(x * 7 + y * 3 + ((x * y) % 3)) % 5] += rect(x * a + 2, y * b + 2, a - 4, b - 4)
      }
      return [
        { d: rect(0, 0, w, h), fill: '#7a5534' },
        ...panes.map((d, i) => ({ d, fill: tints[i]! })),
        { d: rect(a, b, w - 2 * a, h - 2 * b), fill: '#5f4127' },
        { d: rect(a + 5, b + 5, w - 2 * a - 10, h - 2 * b - 10), fill: '#fffdf8' },
      ]
    },
  },
  solihiya: {
    label: 'Solihiya weave', for: ['Seminars', 'Culture'], heading: '#5a3a1c', body: '#5d5247', strong: '#2f5d50', accent: '#b8864a', fonts: SERIF, align: 'left', left: 156, right: 60,
    shapes: (_, h) => {
      const down = Math.round(h / 24)
      const s = h / down
      const cells = Array.from({ length: down * 4 }, (_, i): Point => [(i % 4) * s + 9, Math.floor(i / 4) * s])
      const line = (x: number, y: number, x2: number, y2: number) => `M${n(x)} ${n(y)}L${n(x2)} ${n(y2)}`
      return [
        { d: rect(0, 0, s * 4 + 18, h), fill: '#f7ecd8' },
        { d: cells.map(([x, y]) => line(x, y, x + s, y + s) + line(x + s, y, x, y + s)).join(''), stroke: '#d9b27c', strokeWidth: 2.2 },
        { d: cells.map(([x, y]) => [0.38, 0.62].map((k) => line(x + s * k, y, x + s * k, y + s) + line(x, y + s * k, x + s, y + s * k)).join('')).join(''), stroke: '#b8864a', strokeWidth: 1.8 },
        { d: rect(0, 0, 9, h) + rect(s * 4 + 9, 0, 9, h), fill: '#5a3a1c' },
        { d: rect(s * 4 + 24, 0, 2, h), fill: '#2f5d50' },
      ]
    },
  },
  track: {
    label: 'Running track', for: ['Sports'], heading: '#8f2f20', body: '#4f4a48', strong: '#1f5a3a', accent: '#b8432e', fonts: SANS, ...STACKED, align: 'left', left: 60, right: 240,
    shapes: (w, h) => {
      const r = h * 0.58
      const x = w - 206 + r
      return [
        { d: circle(x, h / 2, r), fill: '#b8432e' },
        { d: [1, 2, 3, 4, 5].map((i) => circle(x, h / 2, r - i * 22)).join(''), stroke: '#ffffff', strokeWidth: 1.8 },
        { d: circle(x, h / 2, r - 132), fill: '#ffffff' },
        { d: circle(x, h / 2, r - 137), fill: '#2f7d4f' },
      ]
    },
  },
  court: {
    label: 'Center court', for: ['Sports'], heading: '#f6faf7', body: '#d6e8df', strong: '#ffd166', accent: '#ffd166', fonts: SANS, ...STACKED, left: 120, right: 120,
    shapes: (w, h) => {
      const side = (x: number, dir: 1 | -1) => `M${n(x)} ${n(h / 2 - 70)}L${n(x + dir * 62)} ${n(h / 2 - 70)}${curve(x + dir * 154, h / 2 - 70, x + dir * 154, h / 2 + 70, x + dir * 62, h / 2 + 70)}L${n(x)} ${n(h / 2 + 70)}`
      return [
        { d: rect(0, 0, w, h), fill: '#c8643a' },
        { d: rect(26, 26, w - 52, h - 52), fill: '#155846' },
        { d: `M${n(w / 2)} 32L${n(w / 2)} ${n(h - 32)}${circle(w / 2, h / 2, 96)}${side(32, 1)}${side(w - 32, -1)}`, stroke: '#23705a', strokeWidth: 3 },
        { d: rect(32, 32, w - 64, h - 64), stroke: '#ffffff', strokeWidth: 3 },
      ]
    },
  },
  finish: {
    label: 'Finish line', for: ['Sports'], heading: '#20242b', body: '#4c5057', strong: '#d8431f', accent: '#d8431f', fonts: SANS, ...STACKED, align: 'left', left: 60, right: 240,
    shapes: (w, h) => {
      const rows = Math.round(h / 38)
      const [s, lean] = [h / rows, w < h ? 0.09 : 0.22]
      const at = (x: number, y: number): Point => [w - 60 - y * lean + (h * lean) / 2 + x, y]
      const strip = (x: number, x2: number, y: number, y2: number) => poly([at(x, y), at(x2, y), at(x2, y2), at(x, y2)])
      return [
        { d: strip(-92, 400, 0, h), fill: '#20242b' },
        { d: Array.from({ length: rows * 6 }, (_, i) => {
          const [row, column] = [Math.floor(i / 6), i % 6]
          return (row + column) % 2 ? '' : strip(column * s - 92, (column + 1) * s - 92, row * s, (row + 1) * s)
        }).join(''), fill: '#ffffff' },
        { d: strip(-112, -98, 0, h), fill: '#d8431f' },
        { d: strip(-122, -117, 0, h), fill: '#f2a33a' },
      ]
    },
  },
  pencils: {
    label: 'Colored pencils', for: ['School'], heading: '#28407a', body: '#4d5261', strong: '#28407a', accent: '#e2573f', fonts: SANS, align: 'left', left: 60, right: 240,
    shapes: (w, h) => {
      const colours = ['#e2573f', '#f2a63b', '#3f9b6d', '#2f7fc1', '#7a55a8', '#d9558b', '#37a0a6']
      const long = [150, 196, 128, 208, 168, 116, 184]
      return colours.flatMap((fill, i): Shape[] => {
        const [y, r, x] = [(h * (i + 0.5)) / 7, 15, w - long[i]!]
        return [
          { d: poly([[x, y], [x + 40, y - r], [x + 40, y + r]]), fill: '#f0d3a8' },
          { d: poly([[x, y], [x + 14, y - r * 0.35], [x + 14, y + r * 0.35]]), fill },
          { d: rect(x + 40, y - r, w - x, r * 2), fill },
          { d: rect(x + 40, y - r, w - x, r * 0.62), fill: mix(fill, '#ffffff', 0.28) },
          { d: rect(x + 40, y + r * 0.38, w - x, r * 0.62), fill: mix(fill, '#000000', 0.16) },
        ]
      })
    },
  },
  honor: {
    label: 'Honor roll', for: ['School', 'Formal'], heading: '#6b1f2e', body: '#554a45', strong: '#6b1f2e', accent: '#a98336', fonts: SERIF, left: 120, right: 120,
    shapes: (w, h) => {
      const size = Math.min(w, h) * 0.86
      return [
        { d: rect(0, 0, w, h), fill: '#fffcf5' },
        ...artShapes({ kind: 'laurel', x: (w - size) / 2, y: (h - size * ART_RATIO.laurel) / 2, w: size, color: '#f3ead3' }),
        { d: rect(0, 0, w, 16) + rect(0, h - 16, w, 16), fill: '#6b1f2e' },
        { d: rect(0, 21, w, 2) + rect(0, h - 23, w, 2), fill: '#a98336' },
      ]
    },
  },
  fiesta: {
    label: 'Fiesta flags', for: ['Culture', 'School'], heading: '#a3262f', body: '#54483f', strong: '#1f5f8b', accent: '#e0a019', fonts: SERIF, left: 110, right: 110,
    shapes: (w, h) => {
      const colours = ['#d8343f', '#f0b429', '#2b8a6e', '#2a78b5', '#e8743b']
      const flags = colours.map(() => '')
      let strings = ''
      for (const [reach, down, count, shift] of [[w * 0.36, 176, 9, 0], [w * 0.2, 84, 5, 2]] as const) {
        // A sagging string from the side edge up to the top edge.
        const [bx, by] = [reach * 0.42, down * 0.62]
        const at = (t: number): Point => [2 * t * (1 - t) * bx + t * t * reach, (1 - t) ** 2 * down + 2 * t * (1 - t) * by]
        const string = `M0 ${n(down)}${curve((bx * 2) / 3, down + ((by - down) * 2) / 3, reach + ((bx - reach) * 2) / 3, (by * 2) / 3, reach, 0)}`
        strings += string + flop(w, string)
        for (let i = 0; i < count; i++) {
          const [x, y] = at((i + 0.5) / count)
          const flag = poly([[x - 9, y], [x + 9, y], [x + 9, y + 27], [x, y + 20], [x - 9, y + 27]])
          flags[(i + shift) % 5] += flag + flop(w, flag)
        }
      }
      return [
        { d: rect(0, 0, w, h), fill: '#fffbf2' },
        ...flags.map((d, i) => ({ d, fill: colours[i]! })),
        { d: strings, stroke: '#6d5a48', strokeWidth: 1.2 },
        ...colours.map((fill, i) => ({ d: rect((w * i) / 5, h - 12, w / 5 + 0.3, 12), fill })),
      ]
    },
  },
  sweep: {
    label: 'Gold sweep', for: ['Seminars', 'Formal'], heading: '#0d2b5e', body: '#25406f', strong: '#0d2b5e', accent: '#b9852b', fonts: SANS, ...STACKED, left: 110, right: 110,
    shapes: (w, h) => {
      const k = w < h ? 0.84 : 1
      const corner = (a: number, b: number) => `M0 0L${n(a)} 0${curve(a * 0.45, b * 0.12, a * 0.16, b * 0.42, 0, b)}Z`
      const frame = [{ d: rect(26, 26, w - 52, h - 52), stroke: '#b9852b', strokeWidth: 1.6 }, { d: rect(32, 32, w - 64, h - 64), stroke: '#d3a344', strokeWidth: 0.6 }]
      const layers: [number, number, string][] = [[330, 400, '#ffffff'], [316, 384, '#c9cfee'], [298, 366, '#b9852b'], [290, 356, '#f3d98b'], [268, 330, '#d3a344'], [246, 304, '#0d2b5e'], [130, 160, '#1d4687']]
      return [...frame, ...layers.map(([a, b, fill]) => ({ d: corner(a * k, b * k) + spin(w, h, corner(a * k, b * k)), fill }))]
    },
  },
  gems: {
    label: 'Gold diamonds', for: ['Tech', 'Formal'], heading: '#0c2a6b', body: '#2d3c5c', strong: '#0c2a6b', accent: '#c99a2e', fonts: SANS, ...STACKED, align: 'left', left: 60, right: 250,
    shapes: (w, h) => {
      const gem = (x: number, y: number, r: number): Shape[] => [['#0c2a6b', 1], ['#e3b84a', 0.84], ['#b98a22', 0.77], ['#123c94', 0.72], ['#eaf1fb', 0.42]].map(([fill, k]) => ({ d: diamond(x, y, r * Number(k)), fill: String(fill) }))
      return [
        { d: rect(0, 0, w, h), fill: '#eaf1fb' },
        { d: [0, 1, 2, 3].map((i) => { const x = w * (0.05 + i * 0.26); return poly([[x, 0], [x + w * 0.1, 0], [x + w * 0.1 - h * 0.6, h], [x - h * 0.6, h]]) }).join(''), fill: '#dce8f8' },
        ...gem(w - 14, h * 0.5, 104), ...gem(w - 100, h * 0.5 - 178, 118), ...gem(w - 100, h * 0.5 + 178, 118),
        { d: diamond(w - 196, h * 0.5, 26) + diamond(w - 172, h * 0.5, 26), stroke: '#c99a2e', strokeWidth: 4 },
      ]
    },
  },
  shards: {
    label: 'Blue shards', for: ['Seminars', 'Tech'], heading: '#122b45', body: '#3b4856', strong: '#122b45', accent: '#1757b8', fonts: SERIF, ...STACKED, left: 130, right: 130,
    shapes: (w, h) => ([
      [[0, 0, 178, 0, 0, 158], '#3a86c8'], [[178, 0, 338, 0, 196, 60], '#45aee3'], [[108, 0, 222, 0, 152, 60], '#24627c'], [[0, 0, 84, 0, 0, 92], '#1450b0'],
      [[0, 118, 64, 96, 0, 238], '#3fc0d0'], [[0, 206, 48, 250, 0, 334], '#1450b0'], [[0, 304, 32, 288, 0, 404], '#45aee3'],
      [[92, 96, 146, 80, 114, 126], '#3fc0d0'], [[62, 186, 104, 208, 78, 262], '#3a86c8'], [[40, 372, 76, 380, 48, 432], '#24627c'],
    ] as [number[], string][]).map(([[a, b, c, d, e, f], fill]) => {
      const p = poly([[a!, b!], [c!, d!], [e!, f!]])
      return { d: p + spin(w, h, p), fill }
    }),
  },
  bars: {
    label: 'Diagonal bars', for: ['Seminars', 'Tech', 'Sports'], heading: '#1b1b2f', body: '#3c3f4c', strong: '#1c62ab', accent: '#1c62ab', fonts: SERIF, ...STACKED, align: 'left', left: 60, right: 190,
    shapes: (w, h) => {
      // Slanted strips that start above the page at x and run down to the right.
      const bar = (x: number, across: number, from: number, to: number) => poly([[x + from, from], [x + across + from, from], [x + across + to, to], [x + to, to]])
      const right: [number, number, number, number, string][] = [[w - 296, 34, -10, 330, '#12a5ec'], [w - 236, 74, -10, 250, '#2a2168'], [w - 150, 92, -10, 160, '#1c62ab'], [w - 50, 60, -10, 80, '#12a5ec'], [w - 246, 4, 120, 260, '#ffffff']]
      const mirrored = right.map(([x, across, from, to, fill]) => ({ d: bar(x, across, from, to) + flip(h, bar(x, across, from, to)), fill }))
      return [
        { d: rect(0, 0, w, h), fill: '#f6f7fa' },
        ...mirrored,
        { d: poly([[0, h - 96], [96, h], [58, h], [0, h - 58]]), fill: '#12a5ec' },
        { d: poly([[0, h - 46], [46, h], [0, h]]), fill: '#2a2168' },
      ]
    },
  },
  facets: {
    label: 'Deep blue', for: ['Tech', 'Formal'], heading: '#f4f7fb', body: '#d5e0ee', strong: '#ffffff', accent: '#9fc4ec', fonts: SERIF, ...STACKED, left: 130, right: 130,
    shapes: (w, h) => [
      { d: rect(0, 0, w, h), fill: '#0f3d73' },
      { d: poly([[w * 0.38, 0], [w, 0], [w, h * 0.34]]), fill: '#1763b5' },
      { d: poly([[w * 0.68, 0], [w, 0], [w, h * 0.17]]), fill: '#2b7fd6' },
      { d: poly([[0, h * 0.7], [w * 0.42, h], [0, h]]), fill: '#1459a4' },
      { d: poly([[0, 0], [w * 0.36, 0], [0, h * 0.44]]), fill: '#e6ecf3' },
      { d: poly([[0, 0], [w * 0.28, 0], [0, h * 0.4]]), fill: '#061a33' },
      { d: poly([[w, h], [w * 0.62, h], [w, h * 0.82]]), fill: '#e6ecf3' },
      { d: poly([[w, h], [w * 0.7, h], [w, h * 0.835]]), fill: '#061a33' },
    ],
  },
  circuit: {
    label: 'Circuit', for: ['Tech'], heading: '#f5a524', body: '#dbe6ec', strong: '#45d0dc', accent: '#f5a524', fonts: SANS, ...STACKED, align: 'left', left: 60, right: 250,
    shapes: (w, h) => {
      const panel = (x: number) => `M${n(w)} 0L${n(w - 236 + x)} 0${curve(w - 170 + x, h * 0.2, w - 96 + x, h * 0.32, w - 96 + x, h * 0.5)}${curve(w - 96 + x, h * 0.68, w - 170 + x, h * 0.8, w - 236 + x, h)}L${n(w)} ${n(h)}Z`
      const traces: [number, number, number][] = [[0.07, 150, 26], [0.13, 104, 30], [0.24, 74, 24], [0.36, 44, 22], [0.45, 42, 14]]
      const nodes = traces.map(([y, reach, drop]): Point => [w - reach, h * y + drop])
      const lines = traces.map(([y, reach, drop]) => `M${n(w)} ${n(h * y)}L${n(w - reach + drop)} ${n(h * y)}L${n(w - reach)} ${n(h * y + drop)}`).join('')
      const dots = nodes.map(([x, y]) => circle(x, y, 5)).join('')
      return [
        { d: rect(0, 0, w, h), fill: '#101f2e' },
        { d: panel(-14), fill: '#35c9d6' },
        { d: panel(0), fill: '#0d5560' },
        { d: panel(46), fill: '#0a434d' },
        { d: lines + flip(h, lines), stroke: '#45d0dc', strokeWidth: 1.6 },
        { d: dots + flip(h, dots), fill: '#f5a524' },
        { d: rect(60, h - 24, 96, 5) + rect(162, h - 24, 5, 5) + rect(172, h - 24, 5, 5) + rect(60, 22, 5, 5) + rect(70, 22, 5, 5) + rect(80, 22, 60, 5), fill: '#f5a524' },
      ]
    },
  },
  ribbons: {
    label: 'Ribbon corners', for: ['Formal', 'Sports'], heading: '#16265c', body: '#46516b', strong: '#16265c', accent: '#c4922c', fonts: SERIF, y: BASELINES, left: 110, right: 110,
    shapes: (w, h) => {
      const both = (points: Point[]) => poly(points) + spin(w, h, poly(points))
      return [
        { d: rect(0, 0, w, h), fill: '#fffdf6' },
        { d: rect(28, 28, w - 56, h - 56), stroke: '#8a93ac', strokeWidth: 1 },
        { d: both([[0, 0], [246, 0], [0, 164]]), fill: '#16265c' },
        { d: both([[0, 0], [160, 0], [0, 107]]), fill: '#c4922c' },
        { d: both([[199, 0], [204, 0], [0, 136], [0, 132.7]]), fill: '#e8c574' },
        { d: both([[266, 0], [270, 0], [0, 180], [0, 177.3]]), fill: '#c4922c' },
      ]
    },
  },
  drape: {
    label: 'Dark header', for: ['Tech', 'Formal'], heading: '#ffffff', body: '#4a5160', strong: '#262b36', accent: '#d9a520', fonts: SANS, stacked: true, underline: true,
    y: [128, 236, 296, 342, 378, 410], size: [44, 14, 36, 14, 22, 14],
    shapes: (w, h) => {
      const drop = (side: number, middle: number) => `M0 0L${n(w)} 0L${n(w)} ${n(h * side)}${curve(w * 0.7, h * middle, w * 0.3, h * middle, 0, h * side)}Z`
      return [[0.44, 0.314, '#dfe2f8'], [0.37, 0.33, '#8f9be8'], [0.31, 0.342, '#2a45d8'], [0.235, 0.352, '#c9252d'], [0.15, 0.36, '#262b36']].map(([side, middle, fill]) => ({ d: drop(Number(side), Number(middle)), fill: String(fill) }))
    },
  },
  border: {
    label: 'Double border', for: ['Seminars', 'Formal'], heading: '#1f3a4d', body: '#444444', strong: '#222222', accent: '#1f3a4d', fonts: SERIF,
    shapes: (w, h) => [
      { d: rect(24, 24, w - 48, h - 48), stroke: '#1f3a4d', strokeWidth: 3 },
      { d: rect(33, 33, w - 66, h - 66), stroke: '#c08a2d', strokeWidth: 0.8 },
      { d: [[33, 33], [w - 33, 33], [33, h - 33], [w - 33, h - 33]].map(([x, y]) => diamond(x!, y!, 8)).join(''), fill: '#c08a2d' },
    ],
  },
  guilloche: {
    label: 'Engraved frame', for: ['Formal'], heading: '#173f35', body: '#3f4a46', strong: '#173f35', accent: '#2c6e5c', fonts: SCRIPT, size: SCRIPT_SIZES,
    shapes: (w, h) => {
      const m = 34
      const [across, down] = [Math.round((w - 2 * m) / 40) * 2, Math.round((h - 2 * m) / 40) * 2]
      const strands = [10, 5, -5, -10].map((amp) =>
        wave(m, w - m, m, amp, across) + wave(m, w - m, h - m, amp, across) + wave(m, h - m, m, amp, down, true) + wave(m, h - m, w - m, amp, down, true)).join('')
      const corners: Point[] = [[m, m], [w - m, m], [m, h - m], [w - m, h - m]]
      return [
        { d: strands, stroke: '#2c6e5c', strokeWidth: 0.7 },
        { d: rect(m + 16, m + 16, w - 2 * m - 32, h - 2 * m - 32), stroke: '#2c6e5c', strokeWidth: 0.6 },
        { d: corners.map(([x, y]) => star(x, y, 20, 17, 16)).join(''), fill: '#2c6e5c' },
        { d: corners.map(([x, y]) => circle(x, y, 12)).join(''), fill: '#ffffff' },
        { d: corners.map(([x, y]) => star(x, y, 9, 4, 8)).join(''), fill: '#2c6e5c' },
      ]
    },
  },
  header: {
    label: 'Color header', for: ['Seminars', 'School', 'Formal'], heading: '#ffffff', body: '#4a4044', strong: '#6d1f3a', accent: '#b98a3e', fonts: SERIF,
    y: [92, 212, 280, 328, 368, 403],
    shapes: (w, h) => [
      { d: poly([[0, 0], [w, 0], [w, h * 0.222], [w / 2, h * 0.276], [0, h * 0.222]]), fill: '#c99b4f' },
      { d: poly([[0, 0], [w, 0], [w, h * 0.208], [w / 2, h * 0.262], [0, h * 0.208]]), fill: '#6d1f3a' },
      { d: rect(0, h - 14, w, 14), fill: '#6d1f3a' },
      { d: rect(0, h - 19, w, 2.5), fill: '#c99b4f' },
    ],
  },
  banig: {
    label: 'Woven mat', for: ['Culture'], heading: '#8c2f1b', body: '#4b3a30', strong: '#2f241e', accent: '#c4581f', fonts: SERIF,
    shapes: (w, h) => {
      const count = Math.round(w / 30)
      const s = w / count
      const tiles = (draw: (x: number, y: number, i: number) => string) =>
        [0, h - s].flatMap((y) => Array.from({ length: count }, (_, i) => draw(i * s, y, i))).join('')
      const mid = s / 2
      return [
        { d: rect(0, 0, w, s) + rect(0, h - s, w, s), fill: '#f0c25a' },
        { d: tiles((x, y, i) => (i % 2 ? diamond(x + mid, y + mid, mid) : '')), fill: '#c4581f' },
        { d: tiles((x, y, i) => (i % 2 ? '' : diamond(x + mid, y + mid, mid))), fill: '#1f6b62' },
        { d: tiles((x, y) => diamond(x + mid, y + mid, mid / 2.4)), fill: '#fdf3dc' },
        { d: rect(0, s + 5, w, 2) + rect(0, h - s - 7, w, 2), fill: '#8c2f1b' },
      ]
    },
  },
  waves: {
    label: 'Waves', for: ['Seminars'], heading: '#12507a', body: '#3d4d59', strong: '#12384f', accent: '#1c7fae', fonts: SANS,
    shapes: (w, h) => [[46, 6, '#d5ebf5', 3], [34, 6, '#7dbfdc', 4], [21, 5, '#12507a', 3]].flatMap(([up, amp, fill, halves]) => [
      { d: `${wave(0, w, h - Number(up), Number(amp), Number(halves))}L${n(w)} ${n(h)}L0 ${n(h)}Z`, fill: String(fill) },
      { d: `${wave(0, w, Number(up) * 0.7, -Number(amp), Number(halves))}L${n(w)} 0L0 0Z`, fill: String(fill) },
    ]),
  },
  leaves: {
    label: 'Leaves', for: ['Seminars', 'Culture'], heading: '#2f5233', body: '#48524a', strong: '#2b3a2d', accent: '#5f8f5a', fonts: SCRIPT, size: SCRIPT_SIZES,
    shapes: (w, h) => {
      const spray = (x: number, y: number, turn: number, count: number, size: number, shift: number) =>
        Array.from({ length: count }, (_, i) => {
          const along = 18 + i * size * 0.42
          const bend = turn + i * 0.035
          const [px, py] = [x + along * Math.cos(bend), y + along * Math.sin(bend)]
          const length = size * (1 - i / (count * 1.5))
          return leaf(px, py, bend + (i % 2 ? 0.75 : -0.75) + shift, length, length * 0.24)
        }).join('')
      const corner = (x: number, y: number, turn: number): Shape[] => [
        { d: spray(x, y, turn + 0.42, 9, 50, 0.1), fill: '#cfe0c8' },
        { d: spray(x, y, turn - 0.42, 9, 50, -0.1), fill: '#8fb588' },
        { d: spray(x, y, turn, 6, 46, 0), fill: '#3f7045' },
      ]
      return [...corner(-8, -8, Math.PI / 4), ...corner(w + 8, h + 8, (Math.PI * 5) / 4)]
    },
  },
  night: {
    label: 'Midnight gold', for: ['Formal'], heading: '#ecca78', body: '#e4e8f0', strong: '#ffffff', accent: '#ecca78', fonts: SCRIPT, size: SCRIPT_SIZES,
    shapes: (w, h) => {
      const frame = (m: number, c: number) => poly([[m + c, m], [w - m - c, m], [w - m, m + c], [w - m, h - m - c], [w - m - c, h - m], [m + c, h - m], [m, h - m - c], [m, m + c]])
      const corners: Point[] = [[36, 36], [w - 36, 36], [36, h - 36], [w - 36, h - 36]]
      return [
        { d: rect(0, 0, w, h), fill: '#14213d' },
        { d: frame(24, 34), stroke: '#d9b45f', strokeWidth: 2 },
        { d: frame(31, 34), stroke: '#d9b45f', strokeWidth: 0.6 },
        { d: corners.map(([x, y]) => star(x, y, 9, 2.6, 4)).join(''), fill: '#ecca78' },
      ]
    },
  },
  sunrise: {
    label: 'Sunrise', for: ['Culture', 'School'], heading: '#9a4a10', body: '#574738', strong: '#3d2a1b', accent: '#e08a1e', fonts: SERIF,
    shapes: (w, h) => {
      const reach = Math.hypot(w, h)
      const rays = 12
      return [
        { d: rect(0, 0, w, h), fill: '#fffaf0' },
        { d: Array.from({ length: rays }, (_, i) => {
          const at = (k: number): Point => [w / 2 + reach * Math.cos(k), h - reach * Math.sin(k)]
          return poly([[w / 2, h], at((i * Math.PI) / rays), at(((i + 0.5) * Math.PI) / rays)])
        }).join(''), fill: '#fdf0d2' },
        { d: circle(w / 2, h, 46), fill: '#f6c667' },
        { d: circle(w / 2, h, 32), fill: '#e08a1e' },
        { d: rect(0, 0, w, 10), fill: '#e08a1e' },
      ]
    },
  },
  mosaic: {
    label: 'Mosaic', for: ['Seminars', 'School', 'Tech'], heading: '#23395b', body: '#4a5160', strong: '#23395b', accent: '#e0563f', fonts: SANS, align: 'left', left: 60, right: 200,
    shapes: (w, h) => {
      const s = Math.min(w, h) / 8
      const rows = Math.round(h / s)
      const t = h / rows
      const colours = ['#23395b', '#e0563f', '#f2b441', '#3b8f8c', '#dfe6ee']
      return Array.from({ length: rows * 2 }, (_, i): Shape[] => {
        const [x, y] = [w - s * (2 - (i % 2)), Math.floor(i / 2) * t]
        const [back, front] = [colours[(i * 3) % 5]!, colours[(i * 3 + 2) % 5]!]
        const kind = (i * 5 + Math.floor(i / 3)) % 4
        const d = kind === 0 ? quarter(x, y, Math.min(s, t), 1, 1)
          : kind === 1 ? poly([[x, y + t], [x + s, y], [x + s, y + t]])
          : kind === 2 ? circle(x + s / 2, y + t / 2, Math.min(s, t) * 0.32)
          : quarter(x + s, y + t, Math.min(s, t), -1, -1)
        return [{ d: rect(x, y, s, t), fill: back }, { d, fill: front }]
      }).flat()
    },
  },
  headline: {
    label: 'Headline', for: ['Seminars'], heading: '#161616', body: '#4d4d4d', strong: '#161616', accent: '#c8372d', fonts: SANS, align: 'left', left: 60, right: 60,
    y: [138, 200, 262, 312, 350, 384], size: [42, 14, 38, 14, 22, 14],
    shapes: (w, h) => [
      { d: rect(60, 48, w - 120, 10), fill: '#161616' },
      { d: rect(60, 48, 96, 10), fill: '#c8372d' },
      { d: rect(60, h - 40, w - 120, 1), fill: '#161616' },
    ],
  },
  band: {
    label: 'Side band', for: ['Seminars', 'School'], heading: '#22594f', body: '#444f4c', strong: '#1c3a35', accent: '#e0a526', fonts: SANS, align: 'left', left: 96, right: 60,
    shapes: (w, h) => [
      { d: rect(0, 0, 44, h), fill: '#22594f' },
      { d: rect(50, 0, 4, h), fill: '#e0a526' },
      { d: rect(w - 60, h - 34, 36, 4), fill: '#e0a526' },
      { d: rect(w - 60, 30, 36, 4), fill: '#22594f' },
    ],
  },
  corners: {
    label: 'Corner arcs', for: ['Culture'], heading: '#7b2d3b', body: '#544448', strong: '#3d2228', accent: '#d9765a', fonts: SCRIPT, size: SCRIPT_SIZES,
    shapes: (w, h) => [[150, '#f3d9cf'], [105, '#d9765a'], [60, '#7b2d3b']].map(([r, fill]) => (
      { d: quarter(0, 0, Number(r), 1, 1) + quarter(w, h, Number(r), -1, -1), fill: String(fill) }
    )),
  },
}

export const templateShapes = (id: TemplateId, w: number, h: number): Shape[] => TEMPLATES[id].shapes(w, h)

/**
 * Restyles the whole certificate. Every word, picture and element stays.
 * The simple starting layout takes the template's own positions. A ready-made certificate keeps its layout, moved to fit beside the new artwork.
 */
export function applyTemplate(design: Design, id: TemplateId): Design {
  const t = TEMPLATES[id]
  const old = design.background.type === 'template' ? TEMPLATES[design.background.id] : null
  const page = pageSize(design.page)
  const a4 = pageSize({ paper: 'A4', landscape: true })
  const sy = page.height / a4.height
  const column = ({ left = 90, right = 90, align = 'center' }: Partial<Template>) => {
    const sx = align === 'left' ? 1 : page.width / a4.width
    return { x: left * sx, width: page.width - (left + right) * sx }
  }
  const { align = 'center', y = BASELINES, size = SIZES } = t
  const room = column(t)
  const nameLook = { color: t.heading === '#ffffff' ? t.strong : t.heading, font: t.fonts.name }
  const background = { type: 'template', id } as const
  // Colors the user picked by hand stay. After an uploaded background nothing is known, so text takes the new look.
  const templateColor = (color: string) => !old || [old.heading, old.body, old.strong, old.accent].includes(color)
  const accent = (a: Art): Art => (old && a.color === old.accent ? { ...a, color: t.accent } : a)
  const layers = new Map(design.layers.map((l) => [l.id, l]))

  if (design.fields.some((f) => f.id === 'heading')) {
    const style = (f: Field): Field => {
      const i = ORDER.indexOf(f.kind === 'text' ? f.id : f.kind)
      if (i < 0) return templateColor(f.color) ? { ...f, color: t.body, font: t.fonts.body } : f
      const look = i === 0 ? { color: t.heading, font: t.fonts.heading }
        : i === 2 ? nameLook
        : i === 4 ? { color: t.strong, font: t.fonts.strong }
        : { color: t.body, font: t.fonts.body }
      const lines = i === 0 ? { stacked: t.stacked ?? false } : i === 2 ? { rule: t.underline ?? false } : {}
      return { ...f, ...look, ...lines, align, ...room, y: y[i]! * sy, size: size[i]!, minSize: Math.min(f.minSize, size[i]!) }
    }
    return { ...design, background, fields: design.fields.map(style), art: design.art.map(accent) }
  }

  const from = old ? column(old) : { x: 90, width: page.width - 180 }
  const title = design.fields.find((f) => f.id === 'title')
  const [top, bottom] = [(title?.y ?? y[0]! * sy), page.height * 0.93]
  // The title lands on the template's own title. White titles sit on a dark band, so the next line has to clear it too.
  const lead = design.fields.find((f) => f.id === 'lead')
  const steps: Point[] = [[top, y[0]! * sy], ...(lead && lead.y > top && t.heading === '#ffffff' ? [[lead.y, y[1]! * sy] as Point] : []), [bottom, bottom]]
  const down = (v: number) => {
    if (v <= top) return v + steps[0]![1] - top
    const i = steps.findIndex(([a]) => v <= a)
    if (i < 0) return v
    const [[a, to], [b, end]] = [steps[i - 1]!, steps[i]!]
    return to + ((v - a) * (end - to)) / (b - a)
  }
  const across = (v: number) => room.x + ((v - from.x) * room.width) / from.width
  const scale = Math.min(1, room.width / from.width)
  /** Only what sits in the text column moves. Artwork placed outside it stays. */
  const inside = (x: number, w: number) => x >= from.x - 8 && x + w <= from.x + from.width + 8
  const shrink = <T extends Signature | Art>(item: T, h: number): T => {
    if (!inside(item.x, item.w)) return item
    let k = scale
    let y = down(item.y + h / 2) - (h * k) / 2
    if (y < 14 && item.y + h <= top) { // little room above this title: a smaller logo, still clear of it
      k = Math.min(scale, Math.max(12, steps[0]![1] - (title?.size ?? 30) * 0.85 - 14) / h)
      y = 14
    }
    const w = item.w * k
    return { ...item, x: across(item.x + item.w / 2) - w / 2, y, w, ...('h' in item && item.h !== undefined && { h: item.h * k }) }
  }
  const styled: Design = {
    ...design,
    background,
    fields: design.fields.map((f) => {
      const look = f.id === 'title' ? { color: t.heading, font: t.fonts.heading } : f.kind === 'name' ? nameLook
        : !templateColor(f.color) ? {} : old && f.color === old.strong && f.color !== old.body ? { color: t.strong, font: t.fonts.strong } : { color: t.body, font: t.fonts.body }
      if (layers.get(f.id)?.hidden || !inside(f.x, f.width)) return { ...f, ...look }
      return { ...f, ...look, x: across(f.x), width: (f.width * room.width) / from.width, y: down(f.y) }
    }),
    signatures: design.signatures.map((s) => shrink(s, (s.w * s.height) / s.width)),
    art: design.art.map((a) => shrink(accent(a), artHeight(a))),
  }
  return (old?.align === 'left') && align === 'center' ? centreRows(styled, room) : styled
}

/** A left-aligned layout on artwork made for centred text: wide text is centred, and everything else moves row by row. */
function centreRows(design: Design, room: { x: number; width: number }): Design {
  const hidden = new Set(design.layers.filter((l) => l.hidden).map((l) => l.id))
  const within = (x: number, w: number) => x >= room.x - 8 && x + w <= room.x + room.width + 8
  const wide = (f: Field) => f.align === 'left' && f.width > room.width * 0.6
  const boxes = [
    ...design.fields.filter((f) => !wide(f)).map((f) => ({ id: f.id, x: f.x, w: f.width, top: f.y - f.size, end: f.y + (f.text.split('\n').length - 1) * f.size * 1.35 })),
    ...design.signatures.map((s) => ({ id: s.id, x: s.x, w: s.w, top: s.y, end: s.y + (s.w * s.height) / s.width })),
    ...design.art.map((a) => ({ id: a.id, x: a.x, w: a.w, top: a.y, end: a.y + artHeight(a) })),
  ].filter((b) => !hidden.has(b.id) && within(b.x, b.w)).sort((a, b) => a.top - b.top)
  const rows: (typeof boxes)[] = []
  for (const b of boxes) {
    const row = rows.at(-1)
    if (row && b.top < Math.max(...row.map((r) => r.end))) row.push(b)
    else rows.push([b])
  }
  const shift = new Map(rows.flatMap((row) => {
    const [from, to] = [Math.min(...row.map((b) => b.x)), Math.max(...row.map((b) => b.x + b.w))]
    return row.map((b) => [b.id, room.x + room.width / 2 - (from + to) / 2] as const)
  }))
  const move = <T extends { id: string; x: number }>(item: T): T => ({ ...item, x: item.x + (shift.get(item.id) ?? 0) })
  return { ...design, fields: design.fields.map((f) => (wide(f) ? { ...f, ...room, align: 'center' } : move(f))), signatures: design.signatures.map(move), art: design.art.map(move) }
}

/** Turns or swaps the paper. A certificate still laid out as its template gets that template's layout for the new paper. */
export function turnPage(design: Design, page: Page): Design {
  const next = changePage(design, page)
  const bg = design.background
  const untouched = bg.type === 'template' && JSON.stringify(applyTemplate(design, bg.id).fields) === JSON.stringify(design.fields)
  return untouched ? applyTemplate(next, bg.id) : next
}

const LOGO_ROW = 62 // the middle of the row of logos, from the top of the page
/** Adds a logo to the row at the top and spaces the row over the main text. Logos moved out of the row stay where they are. */
export function addLogo(design: Design, logo: Signature): Design {
  const tall = (s: Signature) => (s.w * s.height) / s.width
  const column = design.fields.find((f) => f.kind === 'name')!
  const row = [...design.signatures.filter((s) => Math.abs(s.y + tall(s) / 2 - LOGO_ROW) < 1).sort((a, b) => a.x - b.x), logo]
  const total = row.reduce((sum, s) => sum + s.w + 12, -12)
  let x = column.align === 'left' ? column.x : column.x + (column.width - total) / 2
  const placed = new Map(row.map((s) => {
    const at = { ...s, x, y: LOGO_ROW - tall(s) / 2 }
    x += s.w + 12
    return [s.id, at]
  }))
  return { ...design, signatures: [...design.signatures, logo].map((s) => placed.get(s.id) ?? s) }
}

export const ART_LABELS: Record<ArtKind, string> = {
  seal: 'Seal', ribbon: 'Ribbon seal', laurel: 'Laurel', star: 'Star', line: 'Line', divider: 'Divider',
  medal: 'Medal', trophy: 'Trophy', shield: 'Shield', badge: 'Round badge', stars: 'Five stars', banner: 'Banner', rays: 'Sunburst', flourish: 'Flourish', sprig: 'Sprig',
  cap: 'Graduation cap', book: 'Open book', bulb: 'Light bulb', mic: 'Microphone', people: 'People', globe: 'Globe', calendar: 'Calendar', pin: 'Map pin', clock: 'Clock',
  laptop: 'Laptop', gear: 'Gear', heart: 'Heart', quote: 'Quote mark', check: 'Check mark',
  box: 'Rectangle', round: 'Rounded box', oval: 'Oval', hexagon: 'Hexagon', triangle: 'Triangle', dots: 'Dots', frame: 'Frame', double: 'Double frame', corners: 'Corner brackets', slot: 'Picture placeholder',
}
/** How the elements are listed. The picture placeholder is listed with the pictures. */
export const ART_GROUPS: Record<string, ArtKind[]> = {
  'Badges and awards': ['seal', 'ribbon', 'medal', 'trophy', 'shield', 'badge', 'laurel', 'star', 'stars'],
  'Lines and ornaments': ['line', 'divider', 'flourish', 'sprig', 'banner', 'rays'],
  'Shapes and frames': ['box', 'round', 'oval', 'hexagon', 'triangle', 'dots', 'frame', 'double', 'corners'],
  Symbols: ['cap', 'book', 'bulb', 'mic', 'people', 'globe', 'calendar', 'pin', 'clock', 'laptop', 'gear', 'heart', 'quote', 'check'],
}

/** Decorations in page points, inside the box from (x, y) that is w wide. */
export function artShapes(art: Pick<Art, 'kind' | 'x' | 'y' | 'w' | 'h' | 'color'>): Shape[] {
  const { kind, x, y, w, color } = art
  const h = artHeight(art)
  const [cx, cy, r] = [x + w / 2, y + h / 2, w / 2]
  const pale = mix(color, '#ffffff', 0.82)
  const dark = mix(color, '#000000', 0.3)
  /** Points and paths given as shares of the width, so a symbol can be drawn on a 1 x ratio grid. */
  const at = (...points: Point[]): Point[] => points.map(([px, py]) => [x + px * w, y + py * w])
  const shape = (...points: Point[]) => poly(at(...points))
  const bar = (px: number, py: number, pw: number, ph: number) => rect(x + px * w, y + py * w, pw * w, ph * w)
  const dot = (px: number, py: number, size: number) => circle(x + px * w, y + py * w, size * w)
  const bend = (from: Point, ...curves: number[][]) => `M${at(from).flat().map(n).join(' ')}` + curves.map((c) => curve(...c.map((v, k) => (k % 2 ? y : x) + v * w))).join('')
  const ellipse = (ox: number, oy: number, rx: number, ry: number) =>
    `M${n(ox - rx)} ${n(oy)}${curve(ox - rx, oy - ry * K, ox - rx * K, oy - ry, ox, oy - ry)}${curve(ox + rx * K, oy - ry, ox + rx, oy - ry * K, ox + rx, oy)}${curve(ox + rx, oy + ry * K, ox + rx * K, oy + ry, ox, oy + ry)}${curve(ox - rx * K, oy + ry, ox - rx, oy + ry * K, ox - rx, oy)}Z`
  const rounded = (rx: number, ry: number, rw: number, rh: number, c: number) =>
    `M${n(rx + c)} ${n(ry)}L${n(rx + rw - c)} ${n(ry)}${curve(rx + rw - c + c * K, ry, rx + rw, ry + c - c * K, rx + rw, ry + c)}L${n(rx + rw)} ${n(ry + rh - c)}${curve(rx + rw, ry + rh - c + c * K, rx + rw - c + c * K, ry + rh, rx + rw - c, ry + rh)}` +
    `L${n(rx + c)} ${n(ry + rh)}${curve(rx + c - c * K, ry + rh, rx, ry + rh - c + c * K, rx, ry + rh - c)}L${n(rx)} ${n(ry + c)}${curve(rx, ry + c - c * K, rx + c - c * K, ry, rx + c, ry)}Z`
  const card = (px: number, py: number, pw: number, ph: number, c: number) => rounded(x + px * w, y + py * w, pw * w, ph * w, c * w)
  const stroke = (d: string, width: number, tint = color): Shape => ({ d, stroke: tint, strokeWidth: width * w })
  const seal = (middle: number, size: number): Shape[] => [
    { d: star(cx, middle, size, size * 0.9, 24), fill: color },
    { d: circle(cx, middle, size * 0.74), stroke: pale, strokeWidth: size * 0.035 },
    { d: star(cx, middle, size * 0.5, size * 0.21, 5), fill: pale },
  ]
  switch (kind) {
    case 'seal': return seal(y + r, r)
    case 'ribbon': {
      const tail = (dir: 1 | -1) => poly([[cx, y + r], [cx + dir * r * 0.5, y + r * 0.8], [cx + dir * r * 0.86, y + h], [cx + dir * r * 0.5, y + h * 0.92], [cx + dir * r * 0.24, y + h]])
      return [{ d: tail(1) + tail(-1), fill: dark }, ...seal(y + r, r)]
    }
    case 'laurel': {
      const count = 8
      const branch = (dir: 1 | -1) => Array.from({ length: count }, (_, i) => {
        const a = Math.PI / 2 - dir * (0.25 + (i / (count - 1)) * 2.05) // from the bottom, up one side
        const [px, py] = [cx + r * 0.72 * Math.cos(a), y + h * 0.5 + h * 0.4 * Math.sin(a)]
        const along = a - (dir * Math.PI) / 2
        const size = w * 0.17 * (1 - i * 0.045)
        return leaf(px, py, along + dir * 0.6, size, size * 0.26) + leaf(px, py, along - dir * 0.6, size * 0.85, size * 0.24)
      }).join('')
      return [{ d: branch(1) + branch(-1), fill: color }]
    }
    case 'star': return [{ d: star(cx, y + r, r, r * 0.42, 5), fill: color }]
    case 'line': return [{ d: rect(x, y, w, h), fill: color }]
    case 'divider': return [{ d: rect(x, y + h / 2 - w * 0.0025, w * 0.44, w * 0.005) + rect(x + w * 0.56, y + h / 2 - w * 0.0025, w * 0.44, w * 0.005) + diamond(cx, y + h / 2, h / 2) + diamond(cx - w * 0.05, y + h / 2, h / 4) + diamond(cx + w * 0.05, y + h / 2, h / 4), fill: color }]
    case 'medal': return [
      { d: shape([0.08, 0], [0.36, 0], [0.62, 0.56], [0.4, 0.62]), fill: dark },
      { d: shape([0.92, 0], [0.64, 0], [0.38, 0.56], [0.6, 0.62]), fill: mix(color, '#000000', 0.12) },
      { d: dot(0.5, 0.97, 0.47), fill: color },
      stroke(dot(0.5, 0.97, 0.37), 0.025, pale),
      { d: star(cx, y + w * 0.98, w * 0.24, w * 0.1, 5), fill: pale },
    ]
    case 'trophy': return [
      stroke(bend([0.25, 0.16], [0, 0.1, 0.02, 0.5, 0.34, 0.5]) + bend([0.75, 0.16], [1, 0.1, 0.98, 0.5, 0.66, 0.5]), 0.06),
      { d: `${bend([0.22, 0.04], [0.22, 0.42, 0.3, 0.62, 0.46, 0.68])}L${at([0.46, 0.84], [0.54, 0.84], [0.54, 0.68]).map((p) => p.map(n).join(' ')).join('L')}${curve(...at([0.7, 0.62], [0.78, 0.42], [0.78, 0.04]).flat())}Z`, fill: color },
      { d: bar(0.18, 0, 0.64, 0.07) + shape([0.34, 0.84], [0.66, 0.84], [0.7, 0.93], [0.3, 0.93]), fill: dark },
      { d: card(0.22, 0.93, 0.56, 0.17, 0.03), fill: color },
      { d: star(cx, y + w * 0.32, w * 0.14, w * 0.06, 5), fill: pale },
    ]
    case 'shield': {
      const outline = (k: number) => {
        const [half, top, low] = [0.5 - k, k * 0.8, 1.18 - k * 1.25]
        return `${bend([0.5, top], [0.5 + half * 0.4, top + 0.1, 0.5 + half * 0.8, top + 0.12, 0.5 + half, top + 0.12], [0.5 + half, 0.72, 0.5 + half * 0.6, low - 0.16, 0.5, low], [0.5 - half * 0.6, low - 0.16, 0.5 - half, 0.72, 0.5 - half, top + 0.12], [0.5 - half * 0.8, top + 0.12, 0.5 - half * 0.4, top + 0.1, 0.5, top])}Z`
      }
      return [{ d: outline(0), fill: color }, stroke(outline(0.07), 0.022, pale), { d: star(cx, y + w * 0.55, w * 0.23, w * 0.097, 5), fill: pale }]
    }
    case 'badge': return [{ d: circle(cx, cy, r), fill: color }, stroke(circle(cx, cy, r * 0.88), 0.012, pale), stroke(circle(cx, cy, r * 0.8), 0.028, pale)]
    case 'stars': return [{ d: [0.08, 0.27, 0.5, 0.73, 0.92].map((px, i) => {
      const size = [0.08, 0.1, 0.12, 0.1, 0.08][i]! * w
      return star(x + px * w, y + h / 2 + (0.12 * w - size) * 0.3, size, size * 0.42, 5)
    }).join(''), fill: color }]
    case 'banner': return [
      { d: shape([0, 0.07], [0.2, 0.07], [0.2, 0.24], [0, 0.24], [0.045, 0.155]) + shape([1, 0.07], [0.8, 0.07], [0.8, 0.24], [1, 0.24], [0.955, 0.155]), fill: mix(color, '#000000', 0.18) },
      { d: shape([0.12, 0.18], [0.2, 0.18], [0.2, 0.24]) + shape([0.88, 0.18], [0.8, 0.18], [0.8, 0.24]), fill: mix(color, '#000000', 0.5) },
      { d: bar(0.12, 0, 0.76, 0.18), fill: color },
    ]
    case 'rays': return [{ d: Array.from({ length: 20 }, (_, i) => {
      const a = (i * Math.PI) / 10
      const p = (angle: number, size: number): Point => [cx + size * Math.cos(angle), cy + size * Math.sin(angle)]
      return poly([p(a - 0.03, r * 0.42), p(a - 0.075, r), p(a + 0.075, r), p(a + 0.03, r * 0.42)])
    }).join('') + circle(cx, cy, r * 0.32), fill: color }]
    case 'flourish': {
      const half = (d: 1 | -1) => {
        const m = (px: number) => 0.5 + d * px
        return bend([m(0.05), 0.08], [m(0.14), 0, m(0.2), 0.16, m(0.32), 0.1], [m(0.4), 0.06, m(0.38), 0.01, m(0.34), 0.03], [m(0.3), 0.055, m(0.36), 0.115, m(0.49), 0.08])
      }
      return [stroke(half(1) + half(-1), 0.007), { d: diamond(cx, y + w * 0.08, w * 0.035) + dot(0.42, 0.08, 0.009) + dot(0.58, 0.08, 0.009), fill: color }]
    }
    case 'sprig': return [
      stroke(bend([0.02, 0.44], [0.3, 0.4, 0.66, 0.3, 0.9, 0.09]), 0.014),
      { d: Array.from({ length: 6 }, (_, i) => {
        const t = 0.12 + i * 0.145
        const [px, py] = [0.02 + 0.88 * t, 0.44 - 0.1 * t - 0.25 * t * t]
        const size = w * (0.21 - i * 0.017)
        const lean = -0.12 - t * 0.6
        return leaf(x + px * w, y + py * w, lean - 0.75, size * (1 - t * 0.15), size * 0.2) + (i < 5 ? leaf(x + px * w, y + py * w, lean + 0.62, size * 0.86, size * 0.18) : '')
      }).join(''), fill: color },
    ]
    case 'cap': return [
      { d: `${bend([0.22, 0.34], [0.22, 0.34, 0.22, 0.6, 0.22, 0.6], [0.34, 0.72, 0.66, 0.72, 0.78, 0.6], [0.78, 0.6, 0.78, 0.34, 0.78, 0.34])}Z`, fill: dark },
      { d: shape([0.5, 0.02], [1, 0.25], [0.5, 0.48], [0, 0.25]), fill: color },
      { d: bar(0.895, 0.3, 0.025, 0.24) + dot(0.907, 0.56, 0.035) + shape([0.88, 0.58], [0.935, 0.58], [0.95, 0.72], [0.865, 0.72]), fill: color },
    ]
    case 'book': {
      const leafOf = (d: 1 | -1) => {
        const m = (px: number) => 0.5 + d * px
        return `${bend([m(0.02), 0.12], [m(0.14), 0.02, m(0.34), 0, m(0.5), 0.04], [m(0.5), 0.04, m(0.5), 0.6, m(0.5), 0.6], [m(0.34), 0.56, m(0.14), 0.58, m(0.02), 0.68])}Z`
      }
      const ruled = (d: 1 | -1) => [0.2, 0.31, 0.42].map((v) => bend([0.5 + d * 0.1, v], [0.5 + d * 0.2, v - 0.045, 0.5 + d * 0.3, v - 0.06, 0.5 + d * 0.41, v - 0.05])).join('')
      return [{ d: leafOf(1) + leafOf(-1), fill: color }, stroke(ruled(1) + ruled(-1), 0.022, pale)]
    }
    case 'bulb': return [
      { d: `${bend([0.32, 1.02], [0.32, 0.86, 0.02, 0.8, 0.02, 0.48], [0.02, 0.2, 0.24, 0, 0.5, 0], [0.76, 0, 0.98, 0.2, 0.98, 0.48], [0.98, 0.8, 0.68, 0.86, 0.68, 1.02])}Z`, fill: color },
      stroke(`M${at([0.5, 0.98], [0.5, 0.6]).map((p) => p.map(n).join(' ')).join('L')}M${at([0.34, 0.46], [0.5, 0.62], [0.66, 0.46]).map((p) => p.map(n).join(' ')).join('L')}`, 0.05, pale),
      { d: card(0.32, 1.07, 0.36, 0.08, 0.04) + card(0.32, 1.18, 0.36, 0.08, 0.04) + card(0.4, 1.29, 0.2, 0.09, 0.04), fill: dark },
    ]
    case 'mic': return [
      { d: card(0.28, 0, 0.44, 0.88, 0.22), fill: color },
      stroke(bend([0.1, 0.62], [0.1, 1.24, 0.9, 1.24, 0.9, 0.62]), 0.07),
      { d: bar(0.465, 1.06, 0.07, 0.3) + card(0.2, 1.36, 0.6, 0.1, 0.05), fill: color },
      { d: [0.24, 0.38, 0.52].map((v) => bar(0.38, v, 0.24, 0.035)).join(''), fill: pale },
    ]
    case 'people': {
      const person = (px: number, size: number, py: number) => ({
        head: dot(px, py + size * 0.36, size * 0.36),
        body: `${bend([px - size * 0.72, 0.72], [px - size * 0.72, py + size * 0.7, px + size * 0.72, py + size * 0.7, px + size * 0.72, 0.72])}Z`,
      })
      const [a, b, c] = [person(0.2, 0.27, 0.16), person(0.8, 0.27, 0.16), person(0.5, 0.37, 0)]
      return [{ d: a.head + a.body + b.head + b.body, fill: mix(color, '#ffffff', 0.4) }, { d: c.head + c.body, fill: color }]
    }
    case 'globe': return [
      { d: circle(cx, cy, r), fill: color },
      stroke(ellipse(cx, cy, r * 0.42, r * 0.97) + `M${n(x + w * 0.02)} ${n(cy)}L${n(x + w * 0.98)} ${n(cy)}` + bend([0.14, 0.24], [0.34, 0.35, 0.66, 0.35, 0.86, 0.24]) + bend([0.14, 0.76], [0.34, 0.65, 0.66, 0.65, 0.86, 0.76]), 0.026, pale),
    ]
    case 'calendar': return [
      { d: card(0.04, 0.1, 0.92, 0.88, 0.09), fill: color },
      { d: bar(0.11, 0.36, 0.78, 0.55), fill: pale },
      { d: card(0.22, 0.01, 0.09, 0.2, 0.045) + card(0.69, 0.01, 0.09, 0.2, 0.045), fill: dark },
      { d: [0.45, 0.66].flatMap((v) => [0.2, 0.43, 0.66].map((u) => bar(u, v, 0.14, 0.13))).join(''), fill: color },
    ]
    case 'pin': return [
      { d: `${bend([0.5, 1.34], [0.34, 1.06, 0.02, 0.82, 0.02, 0.48], [0.02, 0.2, 0.24, 0, 0.5, 0], [0.76, 0, 0.98, 0.2, 0.98, 0.48], [0.98, 0.82, 0.66, 1.06, 0.5, 1.34])}Z`, fill: color },
      { d: dot(0.5, 0.48, 0.2), fill: pale },
    ]
    case 'clock': return [
      { d: circle(cx, cy, r), fill: color },
      { d: circle(cx, cy, r * 0.8), fill: pale },
      stroke(`M${at([0.5, 0.24], [0.5, 0.5], [0.68, 0.6]).map((p) => p.map(n).join(' ')).join('L')}`, 0.055),
    ]
    case 'laptop': return [
      { d: card(0.12, 0, 0.76, 0.54, 0.05), fill: color },
      { d: bar(0.18, 0.06, 0.64, 0.42), fill: pale },
      { d: shape([0, 0.58], [1, 0.58], [0.95, 0.67], [0.05, 0.67]), fill: dark },
      stroke(`M${at([0.42, 0.17], [0.32, 0.27], [0.42, 0.37]).map((p) => p.map(n).join(' ')).join('L')}M${at([0.58, 0.17], [0.68, 0.27], [0.58, 0.37]).map((p) => p.map(n).join(' ')).join('L')}`, 0.035),
    ]
    case 'gear': {
      const teeth = 8
      const outline = Array.from({ length: teeth }, (_, i) => [[-0.24, 0.76], [-0.15, 1], [0.15, 1], [0.24, 0.76]].map(([off, size]): Point => {
        const a = (i * 2 * Math.PI) / teeth + off!
        return [cx + r * size! * Math.cos(a), cy + r * size! * Math.sin(a)]
      })).flat()
      return [{ d: poly(outline), fill: color }, { d: circle(cx, cy, r * 0.32), fill: pale }]
    }
    case 'heart': return [{ d: `${bend([0.5, 0.9], [0.28, 0.72, 0, 0.52, 0, 0.26], [0, 0, 0.38, -0.01, 0.5, 0.2], [0.62, -0.01, 1, 0, 1, 0.26], [1, 0.52, 0.72, 0.72, 0.5, 0.9])}Z`, fill: color }]
    case 'quote': {
      const mark = (o: number) => `${bend([o + 0.4, 0.02], [o + 0.24, 0.06, o, 0.2, o, 0.5], [o, 0.66, o + 0.09, 0.75, o + 0.21, 0.75], [o + 0.33, 0.75, o + 0.42, 0.66, o + 0.42, 0.55], [o + 0.42, 0.44, o + 0.34, 0.36, o + 0.23, 0.36], [o + 0.25, 0.26, o + 0.32, 0.18, o + 0.42, 0.13])}Z`
      return [{ d: mark(0) + mark(0.55), fill: color }]
    }
    case 'check': return [{ d: circle(cx, cy, r), fill: color }, stroke(`M${at([0.27, 0.52], [0.43, 0.68], [0.74, 0.34]).map((p) => p.map(n).join(' ')).join('L')}`, 0.09, pale)]
    case 'box': return [{ d: rect(x, y, w, h), fill: color }]
    case 'round': return [{ d: rounded(x, y, w, h, Math.min(w, h, 60) * 0.2), fill: color }]
    case 'oval': return [{ d: ellipse(cx, cy, r, h / 2), fill: color }]
    case 'hexagon': return [{ d: shape([0.25, 0], [0.75, 0], [1, 0.435], [0.75, 0.87], [0.25, 0.87], [0, 0.435]), fill: color }]
    case 'triangle': return [{ d: shape([0.5, 0], [1, 0.87], [0, 0.87]), fill: color }]
    case 'dots': {
      const gap = 12 // the same spacing at any size
      const [across, down] = [Math.max(1, Math.floor(w / gap)), Math.max(1, Math.floor(h / gap))]
      return [{ d: Array.from({ length: Math.min(across * down, 900) }, (_, i) => circle(x + (i % across + 0.5) * (w / across), y + (Math.floor(i / across) + 0.5) * (h / down), Math.min(1.7, w / 2, h / 2))).join(''), fill: color }]
    }
    case 'frame': return [{ d: rect(x + 1, y + 1, w - 2, h - 2), stroke: color, strokeWidth: 2 }]
    case 'double': return [{ d: rect(x + 1.25, y + 1.25, w - 2.5, h - 2.5), stroke: color, strokeWidth: 2.5 }, { d: rect(x + 7, y + 7, w - 14, h - 14), stroke: color, strokeWidth: 0.8 }]
    case 'corners': {
      const arm = Math.min(w, h) * 0.22
      const corner = (dx: 1 | -1, dy: 1 | -1) => {
        const [ox, oy] = [dx > 0 ? x + 1 : x + w - 1, dy > 0 ? y + 1 : y + h - 1]
        const inner = arm * 0.2
        return `M${n(ox)} ${n(oy + dy * arm)}L${n(ox)} ${n(oy)}L${n(ox + dx * arm)} ${n(oy)}M${n(ox + dx * inner)} ${n(oy + dy * arm * 0.7)}L${n(ox + dx * inner)} ${n(oy + dy * inner)}L${n(ox + dx * arm * 0.7)} ${n(oy + dy * inner)}`
      }
      return [{ d: corner(1, 1) + corner(-1, 1) + corner(1, -1) + corner(-1, -1), stroke: color, strokeWidth: 1.6 }]
    }
    case 'slot': return [] // never printed; the editor draws its outline
  }
}
