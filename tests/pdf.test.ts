import { PDFDocument, degrees } from '@cantoo/pdf-lib'
import { unzipSync } from 'fflate'
import { beforeAll, expect, test, vi } from 'vitest'
import { fitNames } from '../src/core/check'
import { addItem, ART_KINDS, ART_RATIO, defaultDesign, layersOf, moveLayer, patchLayer, recipientOf, FONT_IDS, pageSize, patchItem, TEMPLATE_IDS, type Design, type FontId, type FontMetrics, type Recipient } from '../src/core/design'
import { makeAttendee, type Role } from '../src/core/names'
import { exportCertificates, sheetLayout, inspectBackground, type FontBytes } from '../src/pdf/build'
import { metricsOf, parseFont } from '../src/pdf/fonts'
import { addLogo, applyTemplate, artShapes, turnPage } from '../src/pdf/templates'
import { applyExample, EXAMPLE_IDS, exampleSample } from '../src/pdf/examples'
import { GROUPS, nameItems } from '../src/ui/labels'
import { checkText } from '../src/core/check'
import { allFonts, readPdf, TINY_PNG } from './helpers'

let fonts: Required<FontBytes>
let metrics: Record<FontId, FontMetrics>
beforeAll(async () => {
  fonts = await allFonts()
  metrics = Object.fromEntries(FONT_IDS.map((id) => [id, metricsOf(parseFont(fonts[id]))])) as typeof metrics
})
const people = (names: string[], role: Role = 'participant', number = ''): Recipient[] => names.map((name) => ({ name, role, number }))
const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
const withEvent = (over: Partial<Design> = {}): Design => {
  const d = { ...defaultDesign(), ...over }
  return { ...d, fields: d.fields.map((f) => (f.kind === 'event' ? { ...f, text: 'Pagsasanay sa Araling Peñafrancia' } : f)) }
}

test('every font draws ñ and accents, and the text can be read back from the PDF', async () => {
  for (const font of FONT_IDS) {
    const d = withEvent()
    d.fields = d.fields.map((f) => (f.kind === 'name' ? { ...f, font } : f))
    const [text] = await readPdf(await bytesOf(await exportCertificates(d, people(['Niño Muñoz-Peña É Ü']), 'combined', fonts)))
    expect(text).toContain('Niño Muñoz-Peña É Ü')
    expect(text).toContain('Peñafrancia')
  }
})

test('ZIP: one PDF per person, in order, unique names for identical people', async () => {
  const zip = unzipSync(await bytesOf(await exportCertificates(withEvent(), people(['Ana Reyes', 'Niño Peña', 'Ana Reyes']), 'zip', fonts)))
  expect(Object.keys(zip)).toEqual(['Ana Reyes.pdf', 'Niño Peña.pdf', 'Ana Reyes (2).pdf'])
  const pages = await readPdf(zip['Niño Peña.pdf']!)
  expect(pages).toHaveLength(1)
  expect(pages[0]).toContain('Niño Peña')
})

test('combined PDF keeps order, page size and embedded fonts', async () => {
  const design = withEvent({ page: { paper: 'Letter', landscape: false } })
  const pdf = await bytesOf(await exportCertificates(design, people(['Ana Reyes', 'Juan dela Cruz']), 'combined', fonts))
  const pages = await readPdf(pdf)
  expect(pages[0]).toContain('Ana Reyes')
  expect(pages[1]).toContain('Juan dela Cruz')
  expect((await PDFDocument.load(pdf)).getPage(0).getSize()).toEqual({ width: 612, height: 792 })
})

test('a template restyles everything but keeps every word, picture and decoration', () => {
  const signer = { ...defaultDesign().fields[0]!, id: 'signer', text: 'Dr. Ana Cruz', rule: true, x: 111, y: 500 }
  const d = withEvent({ art: [{ id: 'a', kind: 'seal', x: 9, y: 9, w: 50, color: '#000000' }] })
  d.fields = [...d.fields, signer]
  for (const id of TEMPLATE_IDS) {
    for (const page of [d.page, { paper: 'Letter', landscape: false } as const]) {
      const from = { ...d, page }
      const t = applyTemplate(from, id)
      expect(t.background).toEqual({ type: 'template', id })
      expect(t.fields.map((f) => [f.id, f.text, f.byRole])).toEqual(d.fields.map((f) => [f.id, f.text, f.byRole]))
      expect(t.fields.at(-1)).toMatchObject({ x: 111, y: 500, rule: true })
      expect(t.art).toMatchObject([{ x: 9, y: 9, w: 50 }])
      const { width, height } = pageSize(page)
      for (const f of t.fields.slice(0, -1)) expect(f.x >= 0 && f.x + f.width <= width && f.y > 0 && f.y < height).toBe(true)
      expect(fitNames(t, [makeAttendee(1, 'Juan Miguel dela Cruz', '')], metrics)[0]).toMatchObject({ offPage: false, layout: { overflow: false } })
    }
  }
  // Turning the paper keeps the template's own layout, unless something was moved.
  const turned = { paper: 'A4', landscape: false } as const
  const mosaic = applyTemplate(defaultDesign(), 'mosaic')
  expect(turnPage(mosaic, turned)).toEqual(applyTemplate({ ...defaultDesign(), page: turned }, 'mosaic'))
  expect(turnPage(patchItem(mosaic, 'name', { x: 61 }), turned).fields[2]!.x).toBeCloseTo((61 * 595.28) / 841.89)
  // The starting design is the first template.
  expect(applyTemplate(defaultDesign(), 'border')).toEqual(defaultDesign())
})

test('logos line up in one row over the main text', () => {
  const logo = (id: string, width: number) => ({ id, type: 'png' as const, fileName: id, bytes: TINY_PNG, width, height: 100, w: width / 2, x: 0, y: 0 })
  const two = addLogo(addLogo(defaultDesign(), logo('a', 100)), logo('b', 200))
  const [a, b] = two.signatures
  expect(b!.x - (a!.x + a!.w)).toBeCloseTo(12)
  expect((a!.x + b!.x + b!.w) / 2).toBeCloseTo(841.89 / 2)
  expect(addLogo(applyTemplate(defaultDesign(), 'gems'), logo('a', 100)).signatures[0]!.x).toBe(60)
  // One that was moved away stays there.
  const moved = addLogo(patchItem(two, 'a', { x: 5, y: 400 }), logo('c', 100))
  expect(moved.signatures.map((s) => s.id)).toEqual(['a', 'b', 'c'])
  expect(moved.signatures[0]).toMatchObject({ x: 5, y: 400 })
})

test('decorations stay inside their box, and print with signing lines', async () => {
  for (const kind of ART_KINDS) {
    for (const s of artShapes({ kind, x: 100, y: 50, w: 80, color: '#c08a2d' })) {
      const v = s.d.match(/-?[\d.]+/g)!.map(Number)
      expect([kind, ...v.filter((n, i) => (i % 2 ? n < 49 || n > 51 + 80 * ART_RATIO[kind] : n < 99 || n > 181))]).toEqual([kind])
    }
  }
  const d = withEvent({ art: ART_KINDS.map((kind, i) => ({ id: kind, kind, x: 60 + i * 110, y: 440, w: 80, color: '#c08a2d' })) })
  d.fields = [...d.fields, { ...d.fields[1]!, id: 'signer', text: 'Dr. Ana Cruz', rule: true, y: 520 }]
  expect((await readPdf(await bytesOf(await exportCertificates(d, people(['Ana']), 'combined', fonts))))[0]).toContain('Dr. Ana Cruz')
})

test('templates and PNG / PDF backgrounds export', async () => {
  for (const id of TEMPLATE_IDS) {
    const one = await exportCertificates(applyTemplate(withEvent(), id), people(['Ana']), 'combined', fonts)
    expect(one.size).toBeLessThan(120_000) // each separate PDF carries its own copy
  }
  const png = { ...(await inspectBackground(TINY_PNG)), fileName: 'a.png', bytes: TINY_PNG }
  expect(png).toMatchObject({ type: 'png', width: 2, height: 1 })
  await exportCertificates(withEvent({ background: png }), people(['Ana']), 'zip', fonts)
  const bytes = await bytesOf(await exportCertificates(withEvent(), people(['BACKGROUND TEXT']), 'combined', fonts))
  const pdf = { ...(await inspectBackground(bytes)), fileName: 'a.pdf', bytes }
  const out = await readPdf(await bytesOf(await exportCertificates(withEvent({ background: pdf }), people(['Ana']), 'combined', fonts)))
  expect(out[0]).toContain('BACKGROUND TEXT')
})

test('unusable backgrounds are rejected with a reason', async () => {
  const make = async (pages: number, rotate = 0) => {
    const d = await PDFDocument.create()
    for (let i = 0; i < pages; i++) d.addPage().setRotation(degrees(rotate))
    return d.save()
  }
  await expect(inspectBackground(await make(2))).rejects.toThrow(/2 pages/)
  await expect(inspectBackground(await make(1, 90))).rejects.toThrow(/rotated/)
  await expect(inspectBackground(TINY_PNG.slice(0, 20))).rejects.toThrow(/damaged/)
  await expect(inspectBackground(Uint8Array.of(1, 2, 3))).rejects.toThrow(/PNG, JPG, or PDF/)
  await expect(inspectBackground(new TextEncoder().encode('%PDF-1.7 junk'))).rejects.toThrow()
})

test('very long names shrink, then get flagged; unsupported letters are reported', () => {
  const list = [
    'Ana Sy',
    'Maria Concepcion Guadalupe de los Santos-Villanueva',
    'Ma. Immaculada Concepcion Guadalupe Esperanza de los Santos-Villanueva y Buenaventura-Macapagal de Guzman III',
    '王小明',
  ].map((n, i) => makeAttendee(i, n, `row ${i}`))
  const [longest, second] = fitNames(withEvent(), list, metrics)
  expect(longest).toMatchObject({ attendee: { id: 2 }, layout: { overflow: true, size: 18 } })
  expect(second).toMatchObject({ attendee: { id: 1 }, layout: { overflow: false, shrunk: true } })
  expect(fitNames(withEvent(), list, metrics).find((f) => f.attendee.id === 3)!.missing).toEqual(['王', '小', '明'])
})

test('500 people, with no network request', async () => {
  const net = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw new Error('network used') })
  const names = Array.from({ length: 500 }, (_, i) => `Fake Attendee Peña ${i % 100}`)
  const seen: number[] = []
  const started = performance.now()
  const zip = unzipSync(await bytesOf(await exportCertificates(withEvent(), people(names), 'zip', fonts, (d) => seen.push(d))))
  console.log(`500 separate PDFs: ${Math.round(performance.now() - started)} ms, ${Math.round(Object.values(zip).reduce((s, f) => s + f.length, 0) / 1e3)} kB`)
  expect(new Set(Object.keys(zip).map((n) => n.toLowerCase())).size).toBe(500)
  expect(seen.at(-1)).toBe(500)
  expect(net).not.toHaveBeenCalled()
  net.mockRestore()
})

test('each role gets its own wording, numbers and signatures, in list order', async () => {
  const d = withEvent()
  d.fields = [...d.fields, { ...d.fields.find((f) => f.kind === 'date')!, id: 'no', kind: 'number' }]
  d.signatures = ['a', 'b'].map((id, i) => ({ id, type: 'png' as const, fileName: 'a.png', bytes: TINY_PNG, width: 2, height: 1, x: 100 + i * 200, y: 480, w: 80 }))
  const who = [...people(['Ana Reyes'], 'speaker', 'S-0002'), ...people(['Juan dela Cruz'], 'participant', 'S-0001'), ...people(['Niño Peña'], 'speaker', 'S-0003')]
  const pages = await readPdf(await bytesOf(await exportCertificates(d, who, 'combined', fonts)))
  expect(pages.map((p) => [/Appreciation/.test(p), /Participation/.test(p), /S-\d+/.exec(p)?.[0]])).toEqual([
    [true, false, 'S-0002'], [false, true, 'S-0001'], [true, false, 'S-0003'],
  ])
  const zip = unzipSync(await bytesOf(await exportCertificates(d, who, 'zip', fonts)))
  expect((await readPdf(zip['Ana Reyes.pdf']!))[0]).toContain('S-0002')
})

test('two per page: A4 sheets, both halves used, odd one out gets its own sheet', async () => {
  for (const [paper, landscape] of [['A4', true], ['A4', false], ['Letter', true], ['Letter', false]] as const) {
    const design = withEvent({ page: { paper, landscape } })
    const pdf = await bytesOf(await exportCertificates(design, people(['Ana Reyes', 'Juan dela Cruz', 'Niño Peña']), 'two', fonts))
    const pages = await readPdf(pdf)
    expect(pages).toHaveLength(2)
    expect(pages[0]).toMatch(/Ana Reyes[^]*Juan dela Cruz/)
    expect(pages[1]).toContain('Niño Peña')
    const { width, height } = (await PDFDocument.load(pdf)).getPage(0).getSize()
    expect([Math.round(Math.min(width, height)), Math.round(Math.max(width, height))]).toEqual([595, 842])
    expect(width > height).toBe(!landscape)
    // Each certificate stays inside its own half.
    const { slots } = sheetLayout(design, 'two')
    const { width: w, height: h } = pageSize(design.page)
    slots.forEach((s, i) => {
      const box = landscape ? [s.y, s.y + h * s.scale, height / 2] : [s.x, s.x + w * s.scale, width / 2]
      const half = landscape ? 1 - i : i
      expect(box[0]!).toBeGreaterThanOrEqual(half * box[2]! - 0.01)
      expect(box[1]!).toBeLessThanOrEqual((half + 1) * box[2]! + 0.01)
    })
  }
})

test('ready-made certificates fit, fill in, and survive every change of style', async () => {
  for (const paper of ['A4', 'Letter'] as const) for (const id of EXAMPLE_IDS) {
    const d = exampleSample(paper, id)
    expect(new Set(layersOf(d).map((l) => l.id)).size).toBe(d.fields.length + d.art.length)
    for (const style of [null, ...(paper === 'A4' ? TEMPLATE_IDS : [])]) {
      const styled = style ? applyTemplate(d, style) : d
      const { width, height } = pageSize(styled.page)
      for (const role of ['participant', 'speaker', 'organizer', 'winner'] as const) {
        const who = recipientOf(styled, { ...makeAttendee(1, 'Maria Concepcion Santos', ''), role, number: 1 })
        for (const f of styled.fields) {
          const c = checkText(styled, f, [who], metrics[f.font])
          expect([id, style, f.id, c.overflow.length, c.offPage.length, c.unknown, c.blank.length, c.missing]).toEqual([id, style, f.id, 0, 0, [], 0, []])
        }
      }
      for (const a of styled.art) expect([id, style, a.id, a.x >= 0 && a.y >= 0 && a.x + a.w <= width && a.y < height]).toEqual([id, style, a.id, true])
    }
  }
})

test('a ready-made certificate keeps typed details, filled pictures and signers', () => {
  const one = applyExample(withEvent(), 'seminar')
  const typed = patchItem({ ...one, placeholders: one.placeholders.map((p) => ({ ...p, value: 'X' })) }, 'signer1', { text: 'Dr. Ana Cruz\nChair' })
  const logo = { id: 'logo', type: 'png' as const, fileName: 'l.png', bytes: TINY_PNG, width: 2, height: 1, x: 0, y: 0, w: 20 }
  const two = applyExample({ ...typed, art: typed.art.filter((a) => a.id !== 'logo'), signatures: [logo] }, 'filipino')
  expect(two.fields.find((f) => f.kind === 'event')!.text).toBe('Pagsasanay sa Araling Peñafrancia')
  expect(two.fields.find((f) => f.id === 'signer1')!.text).toBe('Dr. Ana Cruz\nChair')
  expect(two.placeholders).toEqual([{ name: 'Organizer', value: 'X' }, { name: 'Venue', value: 'X' }])
  expect(two.signatures).toHaveLength(1)
  expect(two.art.some((a) => a.id === 'logo')).toBe(false)
})

test('the PDF follows the layers: order, hidden, and texts that differ per person', async () => {
  let d = addItem(withEvent(), { id: 'box', kind: 'box', x: 50, y: 50, w: 700, h: 400, color: '#ffffff' })
  d = { ...d, placeholders: [{ name: 'School', value: '' }] }
  d = patchItem(d, 'reason', { text: 'from {School}' })
  d = patchLayer(d, 'intro', { hidden: true })
  const who = ['Ana Reyes', 'Ben Cruz'].map((n, i) => recipientOf(d, { ...makeAttendee(i, n, ''), extra: { School: `School ${i}` } }))
  const order = async (x: Design) => (await readPdf(await bytesOf(await exportCertificates(x, who, 'combined', fonts))))
  const pages = await order(d)
  expect(pages[0]).toContain('Ana Reyes|from School 0')
  expect(pages[1]).toContain('Ben Cruz|from School 1')
  expect(pages[0]).not.toContain('presented to')
  // Moved behind the title, the name is written first.
  const [first] = await order(moveLayer(d, 'name', 0))
  expect(first!.indexOf('Ana Reyes')).toBeLessThan(first!.indexOf('Certificate of'))
  expect(pages[0]!.indexOf('Certificate of')).toBeLessThan(pages[0]!.indexOf('Ana Reyes'))
})

test('items have plain, distinct names, sorted into groups', () => {
  const list = (id: (typeof EXAMPLE_IDS)[number]) => Object.fromEntries(GROUPS.map((g) => [g, nameItems(applyExample(defaultDesign(), id)).filter((i) => i.group === g).map((i) => i.name)]))
  expect(list('race')).toEqual({
    'Filled in for you': ['Event title', 'Attendee name', 'Distance', 'Time', 'Rank', 'Date'],
    'Your words': ['“FINISHER”', '“This runner crossed the finish…”', '“Distance”', '“Time”', '“Rank”'],
    'Signatures and pictures': ['Signer: Race Director', 'Signature 1', 'Logo'],
    'Shapes and symbols': ['Rectangle 1', 'Rectangle 2', 'Rectangle 3'],
    'Hidden, does not print': ['Event title', 'Date'],
  })
  for (const id of EXAMPLE_IDS) {
    const shown = nameItems(applyExample(defaultDesign(), id)).filter((i) => !i.group.startsWith('Hidden')).map((i) => i.name)
    expect(new Set(shown).size).toBe(shown.length)
    for (const name of shown) expect(name).not.toMatch(/[{}]/)
  }
})
