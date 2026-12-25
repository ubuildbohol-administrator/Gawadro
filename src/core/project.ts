import { ROLES, type Attendee } from './names'
import { emptyCheck, type CheckState, type SourceFile } from './eligibility'
import type { FileId, Rec } from './match'
import { defaultReport, type ReportConfig, type Scale } from './report'
import { ART_KINDS, FONT_IDS, TEMPLATE_IDS, type Art, type Background, type Design, type Field, type Layer, type Numbering, type Placeholder, type Signature, BUILT_IN, STRETCHY, tokenKey } from './design'

// Older than the name Gawadro. Kept, so project files saved before still open.
export const FORMAT = 'seminar-certificates-project'
/** 1: names and design. 2: eligibility check and evaluation report. 3: roles, numbers and signatures. 4: decorations and signing lines. 5: two-size titles. 6: more templates. 7: layers, placeholders, paragraphs and shapes of any height. */
export const SCHEMA_VERSION = 7

export interface Project {
  attendees: Attendee[]
  design: Design
  check: CheckState
  report: ReportConfig
}

export class ProjectError extends Error {}

export function serializeProject(project: Project): string {
  const { background } = project.design
  return JSON.stringify({
    format: FORMAT,
    schemaVersion: SCHEMA_VERSION,
    notice: 'This file contains personal data (names, and any emails and evaluation answers you imported). Share it only with people who need it.',
    attendees: project.attendees,
    check: project.check,
    report: project.report,
    design: {
      ...project.design,
      signatures: project.design.signatures.map((s) => ({ ...s, bytes: toBase64(s.bytes) })),
      background: background.type === 'template' ? background : { ...background, bytes: toBase64(background.bytes) },
    },
  })
}

/** Rebuilds the project field by field, so unknown or malformed data never reaches the app. */
export function parseProject(json: string): Project {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    throw new ProjectError('This file is damaged or is not a project file (it is not valid JSON).')
  }
  const root = obj(data, 'file')
  if (root.format !== FORMAT) throw new ProjectError('This is not a project file from this app.')
  const version = root.schemaVersion
  if (typeof version !== 'number' || !Number.isInteger(version)) throw new ProjectError('The project file has no valid schema version.')
  if (version > SCHEMA_VERSION) {
    throw new ProjectError(`This project was saved by a newer version of the app (schema ${version}; this app reads ${SCHEMA_VERSION}).`)
  }
  if (version < 1) throw new ProjectError(`Project schema ${version} is too old to open. This app reads ${SCHEMA_VERSION}.`)

  const attendees = list(root.attendees, 'attendees').map((v, i): Attendee => {
    const at = `attendees[${i}]`
    const a = obj(v, at)
    return {
      id: num(a.id, `${at}.id`, 0, Number.MAX_SAFE_INTEGER),
      source: str(a.source, `${at}.source`),
      original: str(a.original, `${at}.original`),
      name: str(a.name, `${at}.name`),
      include: bool(a.include, `${at}.include`),
      link: version < 2 || a.link === null ? null : str(a.link, `${at}.link`),
      role: version < 3 ? 'participant' : oneOf(a.role, ROLES, `${at}.role`),
      number: version < 3 || a.number === null ? null : whole(a.number, `${at}.number`),
      extra: version < 7 ? {} : Object.fromEntries(Object.entries(obj(a.extra, `${at}.extra`)).map(([k, v]) => [k, str(v, `${at}.extra`)])),
    }
  })
  unique(attendees.map((a) => a.id), 'attendee')
  unique(attendees.flatMap((a) => (a.number === null ? [] : [a.number])), 'certificate number')

  const d = obj(root.design, 'design')
  const p = obj(d.page, 'design.page')
  const fields = list(d.fields, 'design.fields').map((v, i): Field => {
    const at = `design.fields[${i}]`
    const f = obj(v, at)
    return {
      id: str(f.id, `${at}.id`),
      kind: oneOf(f.kind, ['name', 'number', 'event', 'date', 'text'] as const, `${at}.kind`),
      text: str(f.text, `${at}.text`),
      byRole: version < 3 ? {} : Object.fromEntries(Object.entries(obj(f.byRole, `${at}.byRole`)).map(([k, v]) => [oneOf(k, ROLES, `${at}.byRole`), str(v, `${at}.byRole`)])),
      x: num(f.x, `${at}.x`, -2000, 2000),
      y: num(f.y, `${at}.y`, -2000, 2000),
      width: num(f.width, `${at}.width`, 1, 2000),
      size: num(f.size, `${at}.size`, 1, 400),
      minSize: num(f.minSize, `${at}.minSize`, 1, 400),
      font: oneOf(f.font, FONT_IDS, `${at}.font`),
      color: hex(f.color, `${at}.color`),
      align: oneOf(f.align, ['left', 'center', 'right'] as const, `${at}.align`),
      rule: version >= 4 && bool(f.rule, `${at}.rule`),
      stacked: version >= 5 && bool(f.stacked, `${at}.stacked`),
      wrap: version < 7 ? 0 : whole(f.wrap, `${at}.wrap`, 50),
    }
  })
  unique(fields.map((f) => f.id), 'field')
  if (fields.filter((f) => f.kind === 'name').length !== 1) fail('design.fields (needs exactly one name field)')

  if (fields.filter((f) => f.kind === 'number').length > 1) fail('design.fields (more than one number field)')

  const art = version < 4 ? [] : list(d.art, 'design.art').map((v, i): Art => {
    const at = `design.art[${i}]`
    const a = obj(v, at)
    const kind = oneOf(a.kind, ART_KINDS, `${at}.kind`)
    return {
      id: str(a.id, `${at}.id`),
      kind,
      x: num(a.x, `${at}.x`, -2000, 2000),
      y: num(a.y, `${at}.y`, -2000, 2000),
      w: num(a.w, `${at}.w`, 1, 2000),
      ...(a.h !== undefined && STRETCHY.has(kind) && { h: num(a.h, `${at}.h`, 1, 2000) }),
      color: hex(a.color, `${at}.color`),
    }
  })

  let extras: Pick<Design, 'signatures' | 'numbering'> = { signatures: [], numbering: { prefix: '', digits: 4, next: 1 } }
  if (version >= 3) {
    const n = obj(d.numbering, 'design.numbering')
    const numbering: Numbering = {
      prefix: str(n.prefix, 'design.numbering.prefix'),
      digits: whole(n.digits, 'design.numbering.digits', 10),
      next: whole(n.next, 'design.numbering.next'),
    }
    // A lower counter would hand out a number that is already in use.
    if (attendees.some((a) => a.number !== null && a.number >= numbering.next)) fail('design.numbering.next')
    const signatures = list(d.signatures, 'design.signatures').map((v, i): Signature => {
      const at = `design.signatures[${i}]`
      const s = obj(v, at)
      return {
        id: str(s.id, `${at}.id`),
        type: oneOf(s.type, ['png', 'jpg'] as const, `${at}.type`),
        ...imageFile(s, at),
        x: num(s.x, `${at}.x`, -2000, 2000),
        y: num(s.y, `${at}.y`, -2000, 2000),
        w: num(s.w, `${at}.w`, 1, 2000),
      }
    })
    extras = { signatures, numbering }
  }
  unique([...fields, ...extras.signatures, ...art].map((x) => x.id), 'item')

  const placeholders = version < 7 ? [] : list(d.placeholders, 'design.placeholders').map((v, i): Placeholder => {
    const at = `design.placeholders[${i}]`
    const p = obj(v, at)
    const name = str(p.name, `${at}.name`)
    if (!name.trim() || /[{}\n]/.test(name)) fail(`${at}.name`)
    return { name, value: str(p.value, `${at}.value`) }
  })
  unique([...BUILT_IN, ...placeholders.map((p) => p.name)].map(tokenKey), 'placeholder')
  const layers = version < 7 ? [] : list(d.layers, 'design.layers').map((v, i): Layer => {
    const at = `design.layers[${i}]`
    const l = obj(v, at)
    return { id: str(l.id, `${at}.id`), name: str(l.name, `${at}.name`), hidden: bool(l.hidden, `${at}.hidden`), locked: bool(l.locked, `${at}.locked`), opacity: num(l.opacity, `${at}.opacity`, 0, 1) }
  })
  unique(layers.map((l) => l.id), 'layer')

  return {
    attendees,
    ...(version < 2 ? { check: emptyCheck(), report: defaultReport() } : parseCheck(root.check, root.report)),
    design: {
      page: {
        paper: oneOf(p.paper, ['A4', 'Letter'] as const, 'design.page.paper'),
        landscape: bool(p.landscape, 'design.page.landscape'),
      },
      background: parseBackground(d.background),
      fields,
      art,
      placeholders,
      layers,
      ...extras,
    },
  }
}

function parseBackground(v: unknown): Background {
  const at = 'design.background'
  const b = obj(v, at)
  if (b.type === 'template') return { type: 'template', id: oneOf(b.id, TEMPLATE_IDS, `${at}.id`) }
  return { type: oneOf(b.type, ['png', 'jpg', 'pdf'] as const, `${at}.type`), ...imageFile(b, at) }
}

/** The uploaded file inside a background or signature. */
function imageFile(b: Record<string, unknown>, at: string) {
  let bytes: Uint8Array
  try {
    bytes = fromBase64(str(b.bytes, `${at}.bytes`))
  } catch {
    return fail(`${at}.bytes`)
  }
  if (sniffType(bytes) !== b.type) fail(`${at}.bytes`)
  return {
    fileName: str(b.fileName, `${at}.fileName`),
    bytes,
    width: num(b.width, `${at}.width`, 1, 100_000),
    height: num(b.height, `${at}.height`, 1, 100_000),
  }
}

function parseCheck(rawCheck: unknown, rawReport: unknown): Pick<Project, 'check' | 'report'> {
  const c = obj(rawCheck, 'check')
  const f = obj(c.files, 'check.files')
  const file = (id: FileId): SourceFile | null => {
    if (f[id] === null) return null
    const at = `check.files.${id}`
    const s = obj(f[id], at)
    const columns = list(s.columns, `${at}.columns`).map((v) => str(v, `${at}.columns`))
    const records = list(s.records, `${at}.records`).map((v, i): Rec => {
      const here = `${at}.records[${i}]`
      const r = obj(v, here)
      const row = num(r.row, `${here}.row`, 1, 10_000_000)
      if (r.id !== `${id}${row}`) fail(`${here}.id`)
      const cells = list(r.cells, `${here}.cells`).map((x) => str(x, `${here}.cells`))
      if (cells.length !== columns.length) fail(`${here}.cells`)
      return { id: `${id}${row}`, row, name: str(r.name, `${here}.name`), email: str(r.email, `${here}.email`), time: str(r.time, `${here}.time`), cells }
    })
    unique(records.map((r) => r.id), 'record')
    const identity = list(s.identity, `${at}.identity`).map((v) => num(v, `${at}.identity`, 0, 100_000))
    return { fileName: str(s.fileName, `${at}.fileName`), columns, identity, records }
  }
  const files = { r: file('r'), a: file('a'), e: file('e') }
  const known = new Set(Object.values(files).flatMap((x) => x?.records.map((r) => r.id) ?? []))
  const id = (v: unknown, at: string) => (known.has(str(v, at)) ? (v as string) : fail(at))
  const ids = (v: unknown, at: string) => list(v, at).map((x) => id(x, at))
  const decisions = Object.fromEntries(Object.entries(obj(c.decisions, 'check.decisions')).map(([k, v]) => {
    const [rec, kind] = k.split(':')
    id(rec, 'check.decisions')
    oneOf(kind, ['repeatR', 'repeatA', 'reg', 'eval'] as const, 'check.decisions')
    return [k, v === null ? null : id(v, 'check.decisions')]
  }))

  const r = obj(rawReport, 'report')
  const scales = list(r.scales, 'report.scales').map((v, i): Scale => {
    const at = `report.scales[${i}]`
    const s = obj(v, at)
    return {
      id: str(s.id, `${at}.id`),
      name: str(s.name, `${at}.name`),
      min: num(s.min, `${at}.min`, 0, 1000),
      max: num(s.max, `${at}.max`, 0, 1000),
      words: list(s.words, `${at}.words`).map((w) => {
        const x = obj(w, `${at}.words`)
        return { text: str(x.text, `${at}.words`), value: num(x.value, `${at}.words`, 0, 1000) }
      }),
      ranges: list(s.ranges, `${at}.ranges`).map((g) => {
        const x = obj(g, `${at}.ranges`)
        return { from: num(x.from, `${at}.ranges`, 0, 1_000_000), to: num(x.to, `${at}.ranges`, 0, 1_000_000), label: str(x.label, `${at}.ranges`) }
      }),
    }
  })
  unique(scales.map((s) => s.id), 'scale')
  const columns = Object.fromEntries(Object.entries(obj(r.columns, 'report.columns')).map(([k, v]): [number, ReportConfig['columns'][number]] => {
    const column = Number(k)
    if (!files.e?.columns[column] || files.e.identity.includes(column)) fail('report.columns')
    const x = obj(v, 'report.columns')
    if (x.use === 'comment') return [column, { use: 'comment' }]
    oneOf(x.use, ['rating'] as const, 'report.columns')
    return [column, { use: 'rating', scale: oneOf(x.scale, scales.map((s) => s.id), 'report.columns') }]
  }))
  return {
    check: {
      files, decisions,
      rule: oneOf(c.rule, ['attendance', 'both'] as const, 'check.rule'),
      excluded: ids(c.excluded, 'check.excluded'),
      chosen: ids(c.chosen, 'check.chosen'),
    },
    report: { columns, scales, includeUnmatched: bool(r.includeUnmatched, 'report.includeUnmatched') },
  }
}

/** File type from its content, not its extension. */
export function sniffType(b: Uint8Array): 'png' | 'jpg' | 'pdf' | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf'
  return null
}

export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

function fail(at: string): never {
  throw new ProjectError(`The project file is damaged: "${at}" is missing or invalid. Nothing was changed.`)
}
function obj(v: unknown, at: string): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : fail(at)
}
const list = (v: unknown, at: string): unknown[] => (Array.isArray(v) ? v : fail(at))
const str = (v: unknown, at: string): string => (typeof v === 'string' ? v : fail(at))
const hex = (v: unknown, at: string): string => (/^#[0-9a-f]{6}$/i.test(str(v, at)) ? (v as string) : fail(at))
const bool = (v: unknown, at: string): boolean => (typeof v === 'boolean' ? v : fail(at))
const num = (v: unknown, at: string, min: number, max: number): number =>
  typeof v === 'number' && v >= min && v <= max ? v : fail(at)
const whole = (v: unknown, at: string, max = 1e9): number => (Number.isInteger(v) ? num(v, at, 0, max) : fail(at))
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], at: string): T =>
  allowed.includes(v as T) ? (v as T) : fail(at)
function unique(ids: unknown[], what: string) {
  if (new Set(ids).size !== ids.length) fail(`${what} ids (duplicates)`)
}
