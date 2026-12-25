import { PDFDocument, rgb, type PDFEmbeddedPage, type PDFFont, type PDFPage } from '@cantoo/pdf-lib'
import { Zip, ZipPassThrough } from 'fflate'
import { containRect, fieldText, layersOf, layoutText, pageSize, ruleY, type Design, type Field, type FontId, type Recipient, type UploadedBackground } from '../core/design'
import { uniqueFileNames } from '../core/filenames'
import type { Role } from '../core/names'
import { sniffType } from '../core/project'
import { FEATURES, metricsOf, parseFont, type Font } from './fonts'
import { artShapes, templateShapes, type Shape } from './templates'

export type FontBytes = Partial<Record<FontId, Uint8Array>>
/** two: two certificates on each A4 page, for cutting in half. */
export type ExportMode = 'zip' | 'combined' | 'two'
export type Progress = (done: number, total: number) => void

// shortcut: whole ZIP lives in browser memory and classic ZIP stops at 4 GB; stream to disk if bigger exports are needed.
const MAX_EXPORT_BYTES = 1.5e9

const color = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/** Reads an uploaded background and rejects anything that would print differently from the preview. */
export async function inspectBackground(bytes: Uint8Array): Promise<Pick<UploadedBackground, 'type' | 'width' | 'height'>> {
  const type = sniffType(bytes)
  if (!type) throw new Error('Use a PNG, JPG, or PDF file.')
  const doc = await PDFDocument.create()
  if (type !== 'pdf') {
    const image = await (type === 'png' ? doc.embedPng(bytes) : doc.embedJpg(bytes)).catch(() => {
      throw new Error('This image is damaged or uses an unsupported format.')
    })
    return { type, width: image.width, height: image.height }
  }
  const source = await PDFDocument.load(bytes).catch(() => {
    throw new Error('This PDF is damaged or password-protected.')
  })
  if (source.getPageCount() !== 1) throw new Error(`This PDF has ${source.getPageCount()} pages. Use a one-page PDF.`)
  const page = source.getPage(0)
  if (page.getRotation().angle % 360 !== 0) {
    throw new Error('This PDF page is stored rotated. Re-export it upright, or save it as PNG.')
  }
  const { width, height } = page.getCropBox()
  return { type, width, height }
}

function newDocument(fonts: Map<Uint8Array, Font>) {
  return PDFDocument.create().then((doc) => {
    doc.registerFontkit({ create: (bytes) => fonts.get(bytes)! }) // parse each font once, not once per certificate
    return doc
  })
}

/** Where a certificate sits on the paper. x and y are its bottom-left corner. */
interface Slot {
  x: number
  y: number
  scale: number
}

function drawField(page: PDFPage, field: Field, text: string, font: PDFFont, parsed: Font, height: number, at: Slot, opacity: number) {
  const { lines } = layoutText(text, field, metricsOf(parsed))
  for (const line of lines) {
    if (!line.text.trim()) continue
    page.drawText(line.text, { x: at.x + line.x * at.scale, y: at.y + (height - line.y) * at.scale, size: line.size * at.scale, font, color: color(field.color), opacity })
  }
}

/** Paper and positions. A landscape design fills an upright A4 sheet top and bottom; a portrait one goes side by side. */
export function sheetLayout(design: Design, mode: ExportMode): { width: number; height: number; slots: Slot[] } {
  const size = pageSize(design.page)
  if (mode !== 'two') return { ...size, slots: [{ x: 0, y: 0, scale: 1 }] }
  const { landscape } = design.page
  const sheet = pageSize({ paper: 'A4', landscape: !landscape })
  const half = landscape ? { width: sheet.width, height: sheet.height / 2 } : { width: sheet.width / 2, height: sheet.height }
  const r = containRect(size.width, size.height, half)
  const slot = { x: r.x, y: r.y, scale: r.width / size.width }
  return { ...sheet, slots: landscape ? [{ ...slot, y: r.y + half.height }, slot] : [slot, { ...slot, x: r.x + half.width }] }
}

/** Certificates of one role: the parts everyone shares, drawn once, and between them the texts that differ. */
interface Base {
  /** One page for each run of shared layers, from the back to the front. */
  pages: PDFPage[]
  /** Texts drawn after the page with the same index. */
  personal: { field: Field; opacity: number }[][]
  bytes: number
}

async function buildBase(design: Design, people: Recipient[], fontBytes: FontBytes, fonts: Map<Uint8Array, Font>): Promise<Base> {
  const doc = await newDocument(fonts)
  const { width, height } = pageSize(design.page)
  let page = doc.addPage([width, height])
  const personal: Base['personal'] = [[]]
  const draw = (shapes: Shape[], opacity = 1) => {
    for (const s of shapes) {
      page.drawSvgPath(s.d, {
        x: 0,
        y: height,
        ...(s.fill && { color: color(s.fill), opacity }),
        ...(s.stroke && { borderColor: color(s.stroke), borderWidth: s.strokeWidth, borderOpacity: opacity }),
      })
    }
  }
  const bg = design.background
  if (bg.type === 'template') {
    draw(templateShapes(bg.id, width, height))
  } else {
    const r = containRect(bg.width, bg.height, { width, height })
    if (bg.type === 'pdf') {
      const source = (await PDFDocument.load(bg.bytes)).getPage(0)
      const c = source.getCropBox()
      const embedded = await doc.embedPage(source, { left: c.x, bottom: c.y, right: c.x + c.width, top: c.y + c.height })
      page.drawPage(embedded, r)
    } else {
      page.drawImage(await (bg.type === 'png' ? doc.embedPng(bg.bytes) : doc.embedJpg(bg.bytes)), r)
    }
  }
  const embedded = new Map<FontId, PDFFont>()
  for (const { id, hidden, opacity } of layersOf(design)) {
    if (hidden) continue
    const field = design.fields.find((f) => f.id === id)
    const differs = field && new Set(people.map((who) => fieldText(field, who))).size > 1
    // Something shared in front of a text that differs needs a page of its own.
    if (personal.at(-1)!.length && !(differs && !field.rule)) {
      page = doc.addPage([width, height])
      personal.push([])
    }
    const art = design.art.find((a) => a.id === id)
    if (art) draw(artShapes(art), opacity)
    const s = design.signatures.find((x) => x.id === id)
    if (s) {
      const h = (s.w * s.height) / s.width
      page.drawImage(await (s.type === 'png' ? doc.embedPng(s.bytes) : doc.embedJpg(s.bytes)), { x: s.x, y: height - s.y - h, width: s.w, height: h, opacity })
    }
    if (!field) continue
    if (field.rule) draw([{ d: `M${field.x} ${ruleY(field)}L${field.x + field.width} ${ruleY(field)}`, stroke: field.color, strokeWidth: 0.8 }], opacity)
    if (differs) {
      personal.at(-1)!.push({ field, opacity })
      continue
    }
    const text = fieldText(field, people[0]!)
    if (!text.trim()) continue
    const bytes = fontBytes[field.font]!
    if (!embedded.has(field.font)) embedded.set(field.font, await doc.embedFont(bytes, { subset: true, features: FEATURES }))
    drawField(page, field, text, embedded.get(field.font)!, fonts.get(bytes)!, height, { x: 0, y: 0, scale: 1 }, opacity)
  }
  const bytes = await doc.save()
  return { pages: (await PDFDocument.load(bytes)).getPages(), personal, bytes: bytes.length }
}

/** Builds the export. Names are printed exactly as given, in order. */
export async function exportCertificates(
  design: Design,
  people: Recipient[],
  mode: ExportMode,
  fontBytes: FontBytes,
  progress: Progress = () => {},
): Promise<Blob> {
  if (!people.length) throw new Error('There are no certificates to export.')
  const fonts = new Map(Object.values(fontBytes).map((b) => [b, parseFont(b)]))
  const bases = new Map<Role, Base>()
  for (const { role } of people) {
    if (!bases.has(role)) bases.set(role, await buildBase(design, people.filter((p) => p.role === role), fontBytes, fonts))
  }
  const largest = Math.max(...[...bases.values()].map((b) => b.bytes))
  if (mode === 'zip' && largest * people.length > MAX_EXPORT_BYTES) {
    const mb = Math.round((largest * people.length) / 1e6)
    throw new Error(`Separate PDFs would total about ${mb} MB. Use one combined PDF, or a smaller background image.`)
  }
  const { height } = pageSize(design.page)
  const sheet = sheetLayout(design, mode)

  const start = async (title: string) => {
    const doc = await newDocument(fonts)
    doc.setTitle(title)
    return { doc, embedded: new Map<FontId, PDFFont>(), backgrounds: new Map<Role, PDFEmbeddedPage[]>() }
  }
  const stamp = async (t: Awaited<ReturnType<typeof start>>, page: PDFPage, who: Recipient, at: Slot) => {
    const base = bases.get(who.role)!
    let shared = t.backgrounds.get(who.role)
    if (!shared) t.backgrounds.set(who.role, (shared = await t.doc.embedPages(base.pages)))
    for (const [i, part] of shared.entries()) {
      page.drawPage(part, { x: at.x, y: at.y, xScale: at.scale, yScale: at.scale })
      for (const { field, opacity } of base.personal[i]!) {
        const { font } = field
        if (!t.embedded.has(font)) t.embedded.set(font, await t.doc.embedFont(fontBytes[font]!, { subset: true, features: FEATURES }))
        drawField(page, field, fieldText(field, who), t.embedded.get(font)!, fonts.get(fontBytes[font]!)!, height, at, opacity)
      }
    }
  }

  if (mode !== 'zip') {
    const target = await start('Certificates')
    let page!: PDFPage
    for (const [i, who] of people.entries()) {
      const slot = i % sheet.slots.length
      if (slot === 0) page = target.doc.addPage([sheet.width, sheet.height])
      await stamp(target, page, who, sheet.slots[slot]!)
      progress(i + 1, people.length)
    }
    return new Blob([(await target.doc.save()) as BlobPart], { type: 'application/pdf' })
  }

  const parts: Blob[] = []
  let zipError: Error | null = null
  const zip = new Zip((error, chunk) => {
    if (error) zipError = error
    else parts.push(new Blob([chunk as BlobPart]))
  })
  const files = uniqueFileNames(people.map((p) => p.name), '.pdf')
  for (const [i, who] of people.entries()) {
    const target = await start(who.name)
    await stamp(target, target.doc.addPage([sheet.width, sheet.height]), who, sheet.slots[0]!)
    const entry = new ZipPassThrough(files[i]!) // PDFs are already compressed
    zip.add(entry)
    entry.push(await target.doc.save(), true)
    if (zipError) throw zipError
    progress(i + 1, people.length)
  }
  zip.end()
  if (zipError) throw zipError
  return new Blob(parts, { type: 'application/zip' })
}
