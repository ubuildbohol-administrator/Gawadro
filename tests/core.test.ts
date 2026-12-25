import { expect, test } from 'vitest'
import { addItem, addPlaceholders, fill, fillSlot, layersOf, moveLayer, patchLayer, placeholderName, recipientOf, shownFields, usesNumbers, assignNumbers, changePage, patchItem, removeItem, addCopy, lineUp, fieldText, numberText, containRect, defaultDesign, layoutText, type FontMetrics } from '../src/core/design'
import { checkText, fitField } from '../src/core/check'
import { safeFileName, uniqueFileNames } from '../src/core/filenames'
import { exifOrientation } from '../src/core/image'
import { makeAttendee } from '../src/core/names'
import { parseProject, serializeProject, SCHEMA_VERSION, type Project } from '../src/core/project'
import { defaultReport } from '../src/core/report'
import { toRecords } from '../src/core/table'
import { emptyCheck } from '../src/core/eligibility'
import { TINY_PNG } from './helpers'

test('file names are safe and unique', () => {
  expect(safeFileName('Ana/Reyes: "A"?')).toBe('Ana Reyes A')
  expect(safeFileName('../../etc')).toBe('etc')
  expect(safeFileName('CON')).toBe('_CON')
  expect(safeFileName('Pedro Santos Jr.')).toBe('Pedro Santos Jr')
  expect(safeFileName('Niño Peña')).toBe('Niño Peña')
  expect(safeFileName('  ')).toBe('certificate')
  expect([...safeFileName('ñ'.repeat(300))]).toHaveLength(80)
  expect(uniqueFileNames(['Ana Reyes', 'ANA REYES', 'Ana Reyes (2)', 'Ana Reyes'], '.pdf')).toEqual([
    'Ana Reyes.pdf', 'ANA REYES (2).pdf', 'Ana Reyes (2) (2).pdf', 'Ana Reyes (3).pdf',
  ])
})

const mono: FontMetrics = { width: (s) => s.length * 0.5, missing: () => [] }
const field = { ...defaultDesign().fields.find((f) => f.kind === 'name')!, x: 100, y: 200, width: 200, size: 40, minSize: 20 }

const ana = { name: 'Ana', role: 'participant' as const, number: '' }

test('text shrinks only as needed, stops at the minimum, and is flagged', () => {
  expect(layoutText('a'.repeat(10), field, mono)).toMatchObject({ size: 40, shrunk: false, overflow: false }) // exactly fits
  expect(layoutText('a'.repeat(11), field, mono)).toMatchObject({ size: 36, shrunk: true, overflow: false })
  expect(layoutText('a'.repeat(20), field, mono)).toMatchObject({ size: 20, overflow: false })
  expect(layoutText('a'.repeat(21), field, mono)).toMatchObject({ size: 20, shrunk: true, overflow: true })
  expect(layoutText('', field, mono)).toMatchObject({ size: 40, overflow: false })
})

test('alignment and line breaks', () => {
  expect(layoutText('aa', { ...field, align: 'left' }, mono).lines[0]!.x).toBe(100)
  expect(layoutText('aa', { ...field, align: 'center' }, mono).lines[0]!.x).toBe(180)
  expect(layoutText('aa', { ...field, align: 'right' }, mono).lines[0]!.x).toBe(260)
  // A stacked title prints in capitals with the first word large; the stored words do not change.
  const title = { ...field, kind: 'text' as const, text: 'Certificate of  Merit', stacked: true }
  expect(fieldText(title, { name: '', role: 'participant', number: '' })).toBe('CERTIFICATE\nOF  MERIT')
  const [big, small] = layoutText('AA\nBBBB', title, mono).lines
  expect([big!.size, small!.size]).toEqual([40, 18])
  expect(small!.y).toBeCloseTo(200 + 18 * 1.35)
  expect(layoutText('a\nb', field, mono).lines[1]!.y).toBeCloseTo(200 + 40 * 1.35)
})

test('text outside the page is reported', () => {
  expect(fitField(defaultDesign(), { ...field, y: 5 }, ana, mono).offPage).toBe(true)
  expect(fitField(defaultDesign(), field, ana, mono).offPage).toBe(false)
})

test('changing paper keeps relative positions; backgrounds are never stretched', () => {
  const d = changePage(defaultDesign(), { paper: 'Letter', landscape: false })
  expect(d.fields[0]!.x + d.fields[0]!.width / 2).toBeCloseTo(306)
  expect(containRect(100, 100, { width: 200, height: 100 })).toEqual({ x: 50, y: 0, width: 100, height: 100 })
})

const map = { name: { mode: 'full' as const, full: 0 }, email: 1, time: -1 }
const project: Project = {
  check: {
    files: {
      r: null,
      a: toRecords([['Ana Reyes', 'a@x.ph'], ['Ana Reyes', '']], 0, map, 'a', 'a.csv').file,
      e: toRecords([['Name', 'Email', 'Q1'], ['Ana Reyes', 'a@x.ph', '5']], 1, map, 'e', 'e.csv').file,
    },
    rule: 'both', decisions: { 'a2:repeatA': null, 'e2:eval': 'a1' }, excluded: ['a2'], chosen: ['e2'],
  },
  report: { ...defaultReport(), columns: { 2: { use: 'rating', scale: 'scale-1' } } },
  attendees: [{ ...makeAttendee(1, 'NIÑO PEÑA', 'row 2'), role: 'speaker', number: 7 }, { ...makeAttendee(2, 'Ana', 'row 3'), include: false, name: 'Anna' }],
  design: { ...defaultDesign(), numbering: { prefix: 'SEM-', digits: 3, next: 8 }, art: [{ id: 'art1', kind: 'seal', x: 10, y: 20, w: 80, color: '#c08a2d' }], signatures: [{ id: 's1', type: 'png', fileName: 's.png', bytes: TINY_PNG, width: 2, height: 1, x: 1, y: 2, w: 50 }], background: { type: 'png', fileName: 'bg.png', bytes: TINY_PNG, width: 2, height: 1 } },
}

test('project file round trip', () => expect(parseProject(serializeProject(project))).toEqual(project))

/** Removes what version 3 added from the saved file, and returns the project it should open as. */
function withoutPhase3(old: any): Project {
  old.attendees.forEach((a: any) => { delete a.role; delete a.number })
  old.design.fields.forEach((f: any) => delete f.byRole)
  delete old.design.signatures
  delete old.design.art
  delete old.design.numbering
  return {
    ...project,
    attendees: project.attendees.map((a) => ({ ...a, role: 'participant', number: null })),
    design: { ...project.design, fields: project.design.fields.map((f) => ({ ...f, byRole: {} })), signatures: [], art: [], numbering: defaultDesign().numbering },
  }
}

test('a version 2 project still opens, everyone a participant without a number', () => {
  const old = JSON.parse(serializeProject(project))
  old.schemaVersion = 2
  const expected = withoutPhase3(old)
  expect(parseProject(JSON.stringify(old))).toEqual(expected)
})

test('a version 3 project still opens, without decorations or signing lines', () => {
  const old = JSON.parse(serializeProject(project))
  old.schemaVersion = 3
  delete old.design.art
  old.design.fields.forEach((f: any) => { delete f.rule; delete f.stacked })
  expect(parseProject(JSON.stringify(old))).toEqual({ ...project, design: { ...project.design, art: [] } })
})

test('items: any kind can be changed or removed, except the name, event and date', () => {
  const d = project.design
  expect(patchItem(d, 'art1', { x: 99 }).art[0]).toMatchObject({ x: 99, y: 20 })
  expect(patchItem(d, 's1', { w: 70 }).signatures[0]!.w).toBe(70)
  expect(patchItem(d, 'intro', { x: 5 }).fields.map((f) => f.x === 5)).toEqual(d.fields.map((f) => f.id === 'intro'))
  const less = ['art1', 's1', 'intro', 'name', 'event', 'date'].reduce(removeItem, d)
  expect([less.art, less.signatures, less.fields.map((f) => f.id)]).toEqual([[], [], ['heading', 'name', 'reason', 'event', 'date']])
  // Edges meet edges and middles meet middles, the closest first. Every line that matches is shown.
  const page = { edges: [0, 800], middle: 400 }
  expect(lineUp({ edges: [103, 203], middle: 153 }, [page, { edges: [100, 200], middle: 150 }], 4)).toEqual({ shift: -3, at: [100, 200, 150] })
  expect(lineUp({ edges: [352, 452], middle: 402 }, [page], 4)).toEqual({ shift: -2, at: [400] })
  expect(lineUp({ edges: [397, 500], middle: 448 }, [page], 4)).toBeNull() // an edge does not stick to a middle
  expect(lineUp({ edges: [1, 9], base: 50 }, [{ edges: [80, 90], base: 52 }], 4)).toEqual({ shift: 2, at: [52] })
  expect(lineUp({ edges: [1] }, [], 4)).toBeNull()
  const twice = addCopy(defaultDesign(), defaultDesign().fields[0]!, 'copy')
  expect(twice.fields.at(-1)).toEqual({ ...defaultDesign().fields[0]!, id: 'copy', x: 102, y: 162 })
})

test('a number is given once, kept, and never reused', () => {
  const list = ['Ana', 'Ben', 'Cora'].map((n, i) => makeAttendee(i, n, `row ${i}`))
  list[1]!.include = false
  const start = { attendees: list, design: { ...defaultDesign(), numbering: { prefix: 'S-', digits: 3, next: 1 } } }
  const one = assignNumbers(start)
  expect(one.attendees.map((a) => a.number)).toEqual([1, null, 2])
  // Ana leaves, Ben is included: Cora keeps 2, and 1 is not handed out again.
  const two = assignNumbers({ ...one, attendees: one.attendees.slice(1).map((a) => ({ ...a, include: true })) })
  expect(two.attendees.map((a) => a.number)).toEqual([3, 2])
  expect(numberText(two.design.numbering, 3)).toBe('S-003')
  expect(numberText(two.design.numbering, 12345)).toBe('S-12345')
  expect(numberText(two.design.numbering, null)).toBe('')
})

test('wording by role falls back to the participant wording, but blank stays blank', () => {
  const f = { ...field, kind: 'text' as const, text: 'took part', byRole: { speaker: 'spoke', winner: '' } }
  expect((['participant', 'speaker', 'organizer', 'winner'] as const).map((role) => fieldText(f, { ...ana, role }))).toEqual(['took part', 'spoke', 'took part', ''])
})

test('a version 1 project still opens, with an empty eligibility check', () => {
  const { check: _c, report: _r, ...old } = JSON.parse(serializeProject(project))
  old.schemaVersion = 1
  old.attendees.forEach((a: any) => delete a.link)
  expect(parseProject(JSON.stringify(old))).toEqual({ ...withoutPhase3(old), check: emptyCheck(), report: defaultReport() })
})

test('project file with a damaged, foreign, older or newer content is rejected', () => {
  const edit = (change: (p: any) => void) => {
    const p = JSON.parse(serializeProject(project))
    change(p)
    return () => parseProject(JSON.stringify(p))
  }
  expect(() => parseProject(serializeProject(project).slice(0, -20))).toThrow(/damaged/)
  expect(() => parseProject('{}')).toThrow(/not a project file/)
  expect(() => parseProject('null')).toThrow(/damaged/)
  expect(edit((p) => (p.schemaVersion = 0))).toThrow(/too old/)
  expect(edit((p) => (p.schemaVersion = SCHEMA_VERSION + 1))).toThrow(/newer version/)
  expect(edit((p) => delete p.schemaVersion)).toThrow(/schema version/)
  expect(edit((p) => (p.attendees[0].name = 5))).toThrow(/attendees\[0\]\.name/)
  expect(edit((p) => (p.attendees[1].id = 1))).toThrow(/duplicates/)
  expect(edit((p) => (p.design.fields[0].color = 'url(x)'))).toThrow(/color/)
  expect(edit((p) => (p.design.fields[0].size = null))).toThrow(/size/)
  expect(edit((p) => (p.design.fields = []))).toThrow(/name field/)
  expect(edit((p) => (p.attendees[0].role = 'boss'))).toThrow(/role/)
  expect(edit((p) => (p.attendees[1].number = 7))).toThrow(/certificate number/)
  expect(edit((p) => (p.design.numbering.next = 7))).toThrow(/numbering\.next/)
  expect(edit((p) => (p.design.signatures[0].bytes = btoa('<svg/>')))).toThrow(/signatures\[0\]\.bytes/)
  expect(edit((p) => (p.design.art[0].kind = 'cat'))).toThrow(/art\[0\]\.kind/)
  expect(edit((p) => (p.design.art[0].color = 'red'))).toThrow(/art\[0\]\.color/)
  expect(edit((p) => (p.design.art[0].id = 'name'))).toThrow(/duplicates/)
  expect(edit((p) => delete p.check)).toThrow(/check/)
  expect(edit((p) => (p.check.decisions = { 'a99:reg': null }))).toThrow(/decisions/)
  expect(edit((p) => (p.check.files.a.records[0].id = 'a7'))).toThrow(/records\[0\]\.id/)
  expect(edit((p) => (p.report.columns = { 9: { use: 'comment' } }))).toThrow(/columns/)
  expect(edit((p) => (p.report.columns[2].scale = 'nope'))).toThrow(/columns/)
  expect(edit((p) => (p.design.background.bytes = '%%%'))).toThrow(/bytes/)
  expect(edit((p) => (p.design.background.bytes = btoa('<svg/>')))).toThrow(/bytes/)
})

test('EXIF orientation', () => {
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0]
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  expect(exifOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, app1.length + 2, ...app1, 0xff, 0xda]))).toBe(6)
  expect(exifOrientation(Uint8Array.of(0xff, 0xd8, 0xff))).toBe(1)
})

test('layers: order, hiding and locking, with new items in front', () => {
  const d = addItem(defaultDesign(), { id: 'box', kind: 'box', x: 0, y: 0, w: 10, h: 40, color: '#000000' }, 'Panel')
  const ids = (x: typeof d) => layersOf(x).map((l) => l.id)
  expect(ids(d)).toEqual(['heading', 'intro', 'name', 'reason', 'event', 'date', 'box'])
  expect(layersOf(d).at(-1)).toEqual({ id: 'box', name: 'Panel', hidden: false, locked: false, opacity: 1 })
  const back = moveLayer(d, 'box', 0)
  expect(ids(back)).toEqual(['box', 'heading', 'intro', 'name', 'reason', 'event', 'date'])
  expect(ids(moveLayer(back, 'heading', 99)).at(-1)).toBe('heading')
  expect(moveLayer(back, 'box', -3)).toBe(back)
  expect(shownFields(patchLayer(d, 'event', { hidden: true })).map((f) => f.kind)).not.toContain('event')
  expect(ids(removeItem(d, 'box'))).not.toContain('box')
  // Items the list does not know yet go on top, and names of removed items are ignored.
  expect(ids({ ...defaultDesign(), layers: [{ id: 'gone', name: '', hidden: true, locked: false, opacity: 1 }, layersOf(d)[5]!] })[0]).toBe('date')
})

test('placeholders: own value first, then the shared one; other braces print as typed', () => {
  const d = addPlaceholders({ ...defaultDesign(), fields: defaultDesign().fields.map((f) => (f.kind === 'event' ? { ...f, text: 'Forum at {venue}' } : f)) }, ['Venue', 'School', 'venue', 'Date'])
  expect(d.placeholders.map((p) => p.name)).toEqual(['Venue', 'School'])
  d.placeholders[0]!.value = 'City Hall'
  const who = recipientOf(d, { ...makeAttendee(1, 'Ana Reyes', ''), number: 5, extra: { School: 'Fake High School' } })
  expect(fill('{Name}, {SCHOOL}: {Event} {role} {Number} {constructor} {oops}', who.values)).toBe('Ana Reyes, Fake High School: Forum at City Hall Participant 0005 {constructor} {oops}')
  expect(recipientOf(d, makeAttendee(2, 'Ben', '')).values!.school).toBe('')
  expect([placeholderName(' {Date} ', []), placeholderName('Team', ['team', 'Team 2']), placeholderName('{}', [])]).toEqual(['Date 2', 'Team 3', 'Field'])
  const numbered = patchItem(d, 'reason', { text: 'No. {number}' })
  expect([usesNumbers(d), usesNumbers(numbered), usesNumbers(patchLayer(numbered, 'reason', { hidden: true }))]).toEqual([false, true, false])
})

test('paragraphs wrap, then shrink to the most lines allowed', () => {
  const f = { ...field, text: '', width: 100, size: 10, minSize: 5, wrap: 2 }
  const at = (text: string) => layoutText(text, f, mono)
  const long = at('aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj')
  expect(long.lines.length).toBeLessThanOrEqual(2)
  expect(long.shrunk).toBe(true)
  expect(long.lines.map((l) => l.text).join(' ')).toBe('aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj')
  for (const l of long.lines) expect(mono.width(l.text) * l.size).toBeLessThanOrEqual(100.01)
  expect(at('x'.repeat(200)).overflow).toBe(true)
})

test('text checks name the people a problem affects', () => {
  const d = addPlaceholders(patchItem(defaultDesign(), 'reason', { text: 'from {School} in {Rom}' }), ['School'])
  const list = [{ ...makeAttendee(1, 'Ana', ''), extra: { School: 'Fake High School' } }, makeAttendee(2, 'Ben', '')].map((a) => recipientOf(d, a))
  const c = checkText(d, d.fields.find((f) => f.id === 'reason')!, list, mono)
  expect(c.blank.map((b) => [b.name, b.people.map((p) => p.name)])).toEqual([['School', ['Ben']]])
  expect([c.unknown, c.versions, c.empty]).toEqual([['rom'], 2, []])
})

test('a picture placeholder takes a picture without stretching it, in the same layer', () => {
  const d = moveLayer(addItem(defaultDesign(), { id: 'logo', kind: 'slot', x: 100, y: 50, w: 60, h: 60, color: '#000000' }, 'Logo'), 'logo', 0)
  const filled = fillSlot(d, 'logo', { type: 'png', fileName: 'a.png', bytes: TINY_PNG, width: 2, height: 1 })
  expect(filled.art).toEqual([])
  expect(filled.signatures).toMatchObject([{ id: 'logo', x: 100, y: 65, w: 60 }])
  expect(layersOf(filled)[0]).toMatchObject({ id: 'logo', name: 'Logo' })
})

test('version 7 round trip and a version 6 file', () => {
  const full: Project = { ...project, attendees: project.attendees.map((a) => ({ ...a, extra: { School: 'Fake High School' } })), design: patchLayer(addPlaceholders(addItem(project.design, { id: 'f', kind: 'frame', x: 1, y: 2, w: 300, h: 200, color: '#112233' }), ['School']), 'f', { locked: true, opacity: 0.4 }) }
  expect(parseProject(serializeProject(full))).toEqual(full)
  const old = JSON.parse(serializeProject(project))
  old.schemaVersion = 6
  delete old.design.layers
  delete old.design.placeholders
  old.design.fields.forEach((f: any) => delete f.wrap)
  old.attendees.forEach((a: any) => delete a.extra)
  expect(parseProject(JSON.stringify(old))).toEqual(project)
  const bad = JSON.parse(serializeProject(full))
  bad.design.placeholders.push({ name: 'name', value: '' })
  expect(() => parseProject(JSON.stringify(bad))).toThrow(/placeholder/)
})
