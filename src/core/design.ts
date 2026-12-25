// The certificate design and the text-fitting rules shared by the preview and the PDF.

import { cleanSpaces, type Attendee, type Role } from './names'

export const FONT_IDS = ['sans', 'sansBold', 'serif', 'serifBold', 'script', 'display', 'roman', 'wide'] as const
export type FontId = (typeof FONT_IDS)[number]
export const TEMPLATE_IDS = ['contour', 'arches', 'common', 'voices', 'capiz', 'solihiya', 'track', 'court', 'finish', 'pencils', 'honor', 'fiesta', 'sweep', 'gems', 'shards', 'bars', 'facets', 'circuit', 'ribbons', 'drape', 'border', 'guilloche', 'header', 'banig', 'waves', 'leaves', 'night', 'sunrise', 'mosaic', 'headline', 'band', 'corners'] as const
export type TemplateId = (typeof TEMPLATE_IDS)[number]
/** Decorations, with height as a share of width. */
export const ART_RATIO = {
  seal: 1, ribbon: 1.35, laurel: 0.85, star: 0.95, line: 0.006, divider: 0.05,
  medal: 1.45, trophy: 1.1, shield: 1.18, badge: 1, stars: 0.24, banner: 0.24, rays: 1, flourish: 0.16, sprig: 0.5,
  cap: 0.72, book: 0.74, bulb: 1.4, mic: 1.5, people: 0.72, globe: 1, calendar: 1, pin: 1.35, clock: 1, laptop: 0.68, gear: 1, heart: 0.9, quote: 0.76, check: 1,
  box: 0.6, round: 0.6, oval: 0.7, hexagon: 0.87, triangle: 0.87, dots: 0.6, frame: 0.7, double: 0.7, corners: 0.7, slot: 0.6,
}
export type ArtKind = keyof typeof ART_RATIO
export const ART_KINDS = Object.keys(ART_RATIO) as ArtKind[]
/** These can be any height. The others keep their shape. */
export const STRETCHY: ReadonlySet<ArtKind> = new Set<ArtKind>(['box', 'round', 'oval', 'dots', 'frame', 'double', 'corners', 'slot'])
/** Empty in the middle, so clicks there go to what is behind. */
export const HOLLOW: ReadonlySet<ArtKind> = new Set<ArtKind>(['frame', 'double', 'corners'])
export const artHeight = (a: Pick<Art, 'kind' | 'w' | 'h'>) => a.h ?? a.w * ART_RATIO[a.kind]
export type Align = 'left' | 'center' | 'right'

export interface Field {
  id: string
  kind: 'name' | 'number' | 'event' | 'date' | 'text'
  /** Participant wording. Ignored for the name and number fields. Line breaks are kept. */
  text: string
  /** Wording for other roles. A role that is not listed uses the participant wording. */
  byRole: Partial<Record<Role, string>>
  /** Points from the top-left of the page. y is the baseline of the first line. */
  x: number
  y: number
  width: number
  size: number
  minSize: number
  font: FontId
  color: string
  align: Align
  /** A line as wide as the box: above the text for signing on, or below an attendee's name. */
  rule: boolean
  /** Prints in capitals with the first word large and the rest small on the next line. The text itself is not changed. */
  stacked: boolean
  /** Most lines a paragraph may take before the text shrinks. 0 = lines break only where typed. */
  wrap: number
}

/** A blank to fill in, written {like this} in any text. Built-in ones are not listed here. */
export interface Placeholder {
  name: string
  /** For everyone whose own value is empty. */
  value: string
}

/** How one item is stacked. An item that is not listed yet sits on top, visible and unlocked. */
export interface Layer {
  id: string
  /** Given by the user. Empty = named after what it holds. */
  name: string
  hidden: boolean
  locked: boolean
  /** 0 to 1. */
  opacity: number
}

export interface Page {
  paper: 'A4' | 'Letter'
  landscape: boolean
}

export interface UploadedBackground {
  type: 'png' | 'jpg' | 'pdf'
  fileName: string
  bytes: Uint8Array
  /** Pixels or points; only the ratio matters. */
  width: number
  height: number
}
export type Background = { type: 'template'; id: TemplateId } | UploadedBackground

/** A signature, logo or other picture. */
export interface Signature {
  id: string
  type: 'png' | 'jpg'
  fileName: string
  bytes: Uint8Array
  /** Pixels; only the ratio matters. */
  width: number
  height: number
  /** Points: top-left corner and printed width. */
  x: number
  y: number
  w: number
}

/** x and y are the top-left corner, w the width, in points. */
export interface Art {
  id: string
  kind: ArtKind
  x: number
  y: number
  w: number
  /** Only for kinds that stretch. */
  h?: number
  color: string
}

export interface Numbering {
  prefix: string
  digits: number
  /** The next number to give out. Numbers are never reused unless all are cleared. */
  next: number
}

export interface Design {
  page: Page
  background: Background
  fields: Field[]
  signatures: Signature[]
  art: Art[]
  /** Printed only when the design has a number field. */
  numbering: Numbering
  placeholders: Placeholder[]
  /** From the back to the front. Read it with layersOf, which fills the gaps. */
  layers: Layer[]
}
export type Item = Field | Signature | Art

/** What changes from one certificate to the next. */
export interface Recipient {
  name: string
  role: Role
  number: string
  /** What each {placeholder} prints, by its key. A blank value prints nothing. */
  values?: Record<string, string>
}

export const BUILT_IN = ['Name', 'Event', 'Date', 'Role', 'Number'] as const
export const tokenKey = (name: string) => cleanSpaces(name).toLowerCase()
const TOKEN = /\{([^{}\n]+)\}/g
/** Fills in every {placeholder} it knows. Any other text in braces prints as typed. */
export const fill = (text: string, values: Record<string, string> = {}) =>
  text.replace(TOKEN, (all, name: string) => (Object.hasOwn(values, tokenKey(name)) ? values[tokenKey(name)]! : all))
/** Placeholder names as typed, without the braces. */
export const tokenNames = (text: string) => [...text.matchAll(TOKEN)].map((m) => cleanSpaces(m[1]!)).filter(Boolean)
export const tokensIn = (text: string) => tokenNames(text).map(tokenKey)
/** A name that can be typed between braces and is not taken yet: "Date" becomes "Date 2". */
export function placeholderName(wanted: string, taken: string[]): string {
  const base = cleanSpaces(wanted.replace(/[{}]/g, ' ')).slice(0, 40).trim() || 'Field'
  const used = new Set([...BUILT_IN, ...taken].map(tokenKey))
  let name = base
  for (let i = 2; used.has(tokenKey(name)); i++) name = `${base} ${i}`
  return name
}

/** Lists new placeholders in the design. Names it already has are left alone. */
export function addPlaceholders(design: Design, names: string[]): Design {
  const added = names.reduce<Placeholder[]>((list, name) => ([...design.placeholders, ...list, ...BUILT_IN.map((b) => ({ name: b }))].some((p) => tokenKey(p.name) === tokenKey(name)) ? list : [...list, { name, value: '' }]), [])
  return added.length ? { ...design, placeholders: [...design.placeholders, ...added] } : design
}

/** The event title or date with its placeholders filled in, as used in file names and reports. */
export const eventText = (design: Design, kind: 'event' | 'date') =>
  fill(design.fields.find((f) => f.kind === kind)?.text ?? '', Object.fromEntries(design.placeholders.map((p) => [tokenKey(p.name), p.value])))

export const numberText = ({ prefix, digits }: Numbering, n: number | null) => (n === null ? '' : prefix + String(n).padStart(digits, '0'))
export function recipientOf(design: Design, a: Pick<Attendee, 'name' | 'role' | 'number' | 'extra'>): Recipient {
  const number = numberText(design.numbering, a.number)
  const own = Object.fromEntries(design.placeholders.map((p) => [tokenKey(p.name), (Object.hasOwn(a.extra, p.name) && a.extra[p.name]) || p.value]))
  const text = (kind: Field['kind']) => {
    const f = design.fields.find((x) => x.kind === kind)
    return fill((f?.byRole[a.role] ?? f?.text ?? '').trim(), own)
  }
  return {
    name: a.name, role: a.role, number,
    values: { ...own, name: a.name, event: text('event'), date: text('date'), role: a.role[0]!.toUpperCase() + a.role.slice(1), number },
  }
}
const texts = (f: Field) => [f.text, ...Object.values(f.byRole)]
/** Every field that can print. Hidden ones cannot. */
export const shownFields = (design: Design) => {
  const hidden = new Set(design.layers.filter((l) => l.hidden).map((l) => l.id))
  return design.fields.filter((f) => !hidden.has(f.id))
}
export const usesNumbers = (design: Design) => shownFields(design).some((f) => f.kind === 'number' || (f.kind !== 'name' && texts(f).some((t) => tokensIn(t).includes('number'))))
/** Keys of the placeholders that the visible text uses. */
export const usedTokens = (design: Design) => new Set(shownFields(design).flatMap((f) => (f.kind === 'name' || f.kind === 'number' ? [] : texts(f).flatMap(tokensIn))))

/** Gives a number to every included record that has none. Existing numbers stay as they are. */
export function assignNumbers<P extends { attendees: Attendee[]; design: Design }>(project: P): P {
  let { next } = project.design.numbering
  const attendees = project.attendees.map((a) => (a.include && a.number === null ? { ...a, number: next++ } : a))
  return { ...project, attendees, design: { ...project.design, numbering: { ...project.design.numbering, next } } }
}

export function pageSize({ paper, landscape }: Page): { width: number; height: number } {
  const [short, long] = paper === 'A4' ? [595.28, 841.89] : [612, 792]
  return landscape ? { width: long!, height: short! } : { width: short!, height: long! }
}

/** Changes the paper and keeps every field at the same relative position. */
export function changePage(design: Design, page: Page): Design {
  const from = pageSize(design.page)
  const to = pageSize(page)
  const sx = to.width / from.width
  const sy = to.height / from.height
  return {
    ...design,
    page,
    fields: design.fields.map((f) => ({ ...f, x: f.x * sx, width: f.width * sx, y: f.y * sy })),
    signatures: design.signatures.map((s) => ({ ...s, x: s.x * sx, y: s.y * sy, w: s.w * sx })),
    art: design.art.map((a) => ({ ...a, x: a.x * sx, y: a.y * sy, w: a.w * sx, ...(a.h !== undefined && { h: a.h * sy }) })),
  }
}

export type ItemChange = Partial<Field> | Partial<Signature> | Partial<Art>

/** Changes one item, whatever kind it is. */
export function patchItem(design: Design, id: string, change: ItemChange): Design {
  const patch = <T extends { id: string }>(list: T[]): T[] => list.map((x) => (x.id === id ? Object.assign({}, x, change) : x))
  return { ...design, fields: patch(design.fields), signatures: patch(design.signatures), art: patch(design.art) }
}

/** Lines of sample wording, to be replaced before printing. */
export const SAMPLE_LINES = ['New text', 'Name of signer', 'Position']

/** The name, event title and date always stay: the app fills them in or uses them elsewhere. */
export const removable = (f: Field) => f.kind === 'text' || f.kind === 'number'
export function removeItem(design: Design, id: string): Design {
  return {
    ...design,
    fields: design.fields.filter((f) => f.id !== id || !removable(f)),
    signatures: design.signatures.filter((s) => s.id !== id),
    art: design.art.filter((a) => a.id !== id),
    layers: design.fields.some((f) => f.id === id && !removable(f)) ? design.layers : design.layers.filter((l) => l.id !== id),
  }
}

/** Every item from the back to the front, with its settings. */
export function layersOf(design: Design): Layer[] {
  const rest = new Set([...design.art, ...design.signatures, ...design.fields].map((x) => x.id))
  const listed = design.layers.filter((l) => rest.delete(l.id))
  return [...listed, ...[...rest].map((id): Layer => ({ id, name: '', hidden: false, locked: false, opacity: 1 }))]
}
export const patchLayer = (design: Design, id: string, change: Partial<Omit<Layer, 'id'>>): Design =>
  ({ ...design, layers: layersOf(design).map((l) => (l.id === id ? { ...l, ...change } : l)) })
/** Moves an item so that it ends up at this place, 0 being the back. */
export function moveLayer(design: Design, id: string, to: number): Design {
  const layers = layersOf(design)
  const from = layers.findIndex((l) => l.id === id)
  const place = Math.min(layers.length - 1, Math.max(0, to))
  if (from < 0 || from === place) return design
  const [layer] = layers.splice(from, 1)
  layers.splice(place, 0, layer!)
  return { ...design, layers }
}
/** Adds an item in front of everything else. */
export function addItem(design: Design, item: Item, name = ''): Design {
  const next = { ...design, layers: layersOf(design) }
  if ('text' in item) next.fields = [...design.fields, item]
  else if ('bytes' in item) next.signatures = [...design.signatures, item]
  else next.art = [...design.art, item]
  return name ? patchLayer(next, item.id, { name }) : next
}

/** Puts a picture where a placeholder or another picture is: inside the same box, in the same layer, never stretched. */
export function fillSlot(design: Design, id: string, picture: Omit<Signature, 'id' | 'x' | 'y' | 'w'>): Design {
  const old = design.signatures.find((s) => s.id === id)
  const slot = old ?? design.art.find((a) => a.id === id)
  if (!slot) return design
  const box = { width: slot.w, height: old ? (old.w * old.height) / old.width : artHeight(slot as Art) }
  const r = containRect(picture.width, picture.height, box)
  const filled = { ...picture, id, x: slot.x + r.x, y: slot.y + r.y, w: r.width }
  return {
    ...design,
    layers: layersOf(design),
    art: design.art.filter((a) => a.id !== id),
    signatures: old ? design.signatures.map((s) => (s.id === id ? filled : s)) : [...design.signatures, filled],
  }
}

/** Where the line of a field sits. Fixed to the full size, so shrinking the text does not move it. */
export const ruleY = (f: Field) => (f.kind === 'name' ? f.y + f.size * 0.35 : f.y - f.size * 1.2)

/** Adds a copy of a text, picture or decoration, a little lower and to the right. */
export function addCopy(design: Design, item: Item, id: string): Design {
  return addItem(design, { ...item, id, x: item.x + 12, y: item.y + 12 })
}

/** The positions of one item along one direction that others can line up with. */
export interface Lines {
  edges: number[]
  middle?: number
  /** Baseline of a text. */
  base?: number
}

/** The smallest shift within reach that lines up edges with edges, middles with middles or baselines with baselines, and every line that then matches. */
export function lineUp(own: Lines, others: Lines[], reach: number): { shift: number; at: number[] } | null {
  const pairs = others.flatMap((o) => [
    ...own.edges.flatMap((from) => o.edges.map((to) => ({ from, to }))),
    ...(own.middle !== undefined && o.middle !== undefined ? [{ from: own.middle, to: o.middle }] : []),
    ...(own.base !== undefined && o.base !== undefined ? [{ from: own.base, to: o.base }] : []),
  ])
  const shift = pairs.reduce((best, { from, to }) => (Math.abs(to - from) < Math.abs(best) ? to - from : best), Infinity)
  if (Math.abs(shift) > reach) return null
  return { shift, at: [...new Set(pairs.filter(({ from, to }) => Math.abs(from + shift - to) < 0.1).map(({ to }) => Math.round(to * 10) / 10))] }
}

/** Whole background visible, centred, never stretched. */
export function containRect(w: number, h: number, page: { width: number; height: number }) {
  const scale = Math.min(page.width / w, page.height / h)
  const width = w * scale
  const height = h * scale
  return { x: (page.width - width) / 2, y: (page.height - height) / 2, width, height }
}

export const LINE_HEIGHT = 1.35

export interface FontMetrics {
  /** Width of one line at size 1. */
  width(line: string): number
  /** Characters the font cannot draw. */
  missing(text: string): string[]
}

export interface TextLayout {
  size: number
  lines: { text: string; x: number; y: number; size: number }[]
  shrunk: boolean
  /** Still wider than the box at the minimum size. */
  overflow: boolean
}

/** Size of one line against the size of the field. */
export const lineScale = (field: Field, line: number) => (field.stacked && line > 0 ? 0.45 : 1)

/** Breaks a text into lines no wider than room, given at size 1. A single word is never split. */
function wrapText(text: string, room: number, width: (s: string) => number): string[] {
  const space = width(' ')
  return text.split('\n').flatMap((typed) => {
    const lines: string[] = []
    let used = 0
    for (const word of typed.split(' ')) {
      const w = width(word)
      if (lines.length && used + space + w <= room) {
        lines[lines.length - 1] += ` ${word}`
        used += space + w
      } else {
        lines.push(word)
        used = w
      }
    }
    return lines
  })
}

/** Largest size that fits the box, in 0.5 pt steps, never below minSize. */
export function layoutText(text: string, field: Field, metrics: FontMetrics): TextLayout {
  const known = new Map<string, number>()
  const width = (s: string) => known.get(s) ?? (known.set(s, metrics.width(s)), known.get(s)!)
  const min = Math.min(field.minSize, field.size)
  const paragraph = field.wrap > 0 && !field.stacked
  let size = field.size
  let lines = paragraph ? wrapText(text, field.width / size, width) : text.split('\n')
  const measure = () => lines.map((l, i) => width(l) * lineScale(field, i))
  let widths = measure()
  let widest = Math.max(...widths)
  if (paragraph) {
    while (size > min && (lines.length > field.wrap || widest * size > field.width)) {
      size = Math.max(min, size - 0.5)
      lines = wrapText(text, field.width / size, width)
      widths = measure()
      widest = Math.max(...widths)
    }
  } else if (widest * size > field.width) size = Math.max(min, Math.floor((field.width / widest) * 2) / 2)
  const free = field.align === 'left' ? 0 : field.align === 'center' ? 0.5 : 1
  return {
    size,
    lines: lines.map((line, i) => ({
      text: line,
      x: field.x + (field.width - widths[i]! * size) * free,
      y: field.y + i * size * lineScale(field, i) * LINE_HEIGHT,
      size: size * lineScale(field, i),
    })),
    shrunk: size < field.size,
    overflow: widest * size > field.width + 0.01 || (paragraph && lines.length > field.wrap),
  }
}

export const fieldText = (field: Field, who: Recipient) => {
  const text = field.kind === 'name' ? who.name : field.kind === 'number' ? who.number : fill(field.byRole[who.role] ?? field.text, who.values)
  return field.stacked ? text.trim().replace(/\s+/, '\n').toUpperCase() : text
}

export function defaultDesign(): Design {
  const page: Page = { paper: 'A4', landscape: true }
  const { width } = pageSize(page)
  const box = { byRole: {}, rule: false, stacked: false, wrap: 0, x: 90, width: width - 180, align: 'center' as const }
  return {
    page,
    background: { type: 'template', id: 'border' },
    fields: [
      { ...box, id: 'heading', kind: 'text', text: 'Certificate of Participation', byRole: { speaker: 'Certificate of Appreciation', organizer: 'Certificate of Appreciation', winner: 'Certificate of Recognition' }, y: 150, size: 34, minSize: 14, font: 'serifBold', color: '#1f3a4d' },
      { ...box, id: 'intro', kind: 'text', text: 'This certificate is presented to', y: 205, size: 14, minSize: 8, font: 'serif', color: '#444444' },
      { ...box, id: 'name', kind: 'name', text: '', y: 275, size: 36, minSize: 18, font: 'serifBold', color: '#1f3a4d' },
      { ...box, id: 'reason', kind: 'text', text: 'for taking part in', byRole: { speaker: 'for serving as a speaker at', organizer: 'for helping to organize', winner: 'for winning at' }, y: 325, size: 14, minSize: 8, font: 'serif', color: '#444444' },
      { ...box, id: 'event', kind: 'event', text: '', y: 365, size: 22, minSize: 10, font: 'serifBold', color: '#222222' },
      { ...box, id: 'date', kind: 'date', text: '', y: 400, size: 14, minSize: 8, font: 'serif', color: '#444444' },
    ],
    signatures: [],
    art: [],
    numbering: { prefix: '', digits: 4, next: 1 },
    placeholders: [],
    layers: [],
  }
}
