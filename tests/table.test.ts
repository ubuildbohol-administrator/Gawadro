import { expect, test } from 'vitest'
import { fromLines, fromTable, guessMapping, otherColumns } from '../src/core/table'
import { parseFile } from '../src/worker/parse'
import { makeXlsx } from './helpers'

const utf8 = (s: string) => new TextEncoder().encode(s)

test('pasted lines keep originals and report blank lines', () => {
  const r = fromLines(' JUAN DELA CRUZ\r\n\r\nAna Reyes\n\n', 5)
  expect(r.attendees.map((a) => [a.id, a.original, a.name, a.source])).toEqual([
    [5, ' JUAN DELA CRUZ', 'Juan dela Cruz', 'pasted line 1'],
    [6, 'Ana Reyes', 'Ana Reyes', 'pasted line 3'],
  ])
  expect(r.blankRows).toEqual([2])
})

test('CSV with quotes, title row and separate name columns', async () => {
  const { sheets, notes } = await parseFile(
    utf8('Seminar 2026,,,\nLast Name,First Name,M.I.,Suffix\n"DELA CRUZ","JUAN","P.","JR."\n,,,\nSantos,,,\n'),
  )
  const rows = sheets[0]!.rows
  const { headerRow, mapping } = guessMapping(rows)
  expect(headerRow).toBe(2)
  const r = fromTable(rows, headerRow, mapping, 1, 'list.csv')
  expect(r.attendees.map((a) => a.name)).toEqual(['Juan P. dela Cruz Jr.', 'Santos'])
  expect(r.attendees[0]!.source).toBe('list.csv row 3')
  expect(r.blankRows).toEqual([4])
  expect(notes).toEqual([])
})

test('a row with data but no name is kept', () => {
  const r = fromTable([['Name', 'School'], ['', 'Fake High School']], 1, { mode: 'full', full: 0 }, 1)
  expect(r.attendees).toHaveLength(1)
  expect(r.attendees[0]!.name).toBe('')
})

test('Windows-1252 CSV keeps ñ and says so', async () => {
  const { sheets, notes } = await parseFile(Uint8Array.from([0x4e, 0x61, 0x6d, 0x65, 0x0a, 0x50, 0x65, 0xf1, 0x61])) // Name\nPeña
  expect(sheets[0]!.rows[1]).toEqual(['Peña'])
  expect(notes[0]).toMatch(/Windows-1252/)
})

test('XLSX: every sheet, blank rows and untrimmed text survive', async () => {
  const file = makeXlsx({ Notes: [['hello']], Attendees: [['Full Name', 'Email'], ['', ''], ['  NIÑO PEÑA ', 'nino@example.com']] })
  const { sheets } = await parseFile(file)
  expect(sheets.map((s) => s.name)).toEqual(['Notes', 'Attendees'])
  const rows = sheets[1]!.rows
  const { headerRow, mapping } = guessMapping(rows)
  const r = fromTable(rows, headerRow, mapping, 1)
  expect(r.attendees[0]).toMatchObject({ original: '  NIÑO PEÑA ', name: 'Niño Peña', source: 'row 3' })
  expect(r.blankRows).toEqual([2])
})

test.each([
  [Uint8Array.of(), /empty/],
  [Uint8Array.of(0x50, 0x4b, 3, 4, 9, 9), /damaged/],
  [Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0), /\.xls/],
  [Uint8Array.of(1, 0, 2, 0, 3), /does not look like/],
])('unreadable file %# gives a clear error', async (bytes, message) => {
  await expect(parseFile(bytes)).rejects.toThrow(message)
})

test('other columns become fields, matched to the ones already on the certificate', () => {
  const rows = [['Name', 'school', 'Date', 'Empty', ''], ['Ana Reyes', ' Fake  High School ', 'May 1', '', 'x'], ['Ben Cruz', '', '', '', '']]
  const columns = otherColumns(rows, 1, { mode: 'full', full: 0 }, ['School'])
  expect(columns).toEqual([{ column: 1, name: 'School', known: true }, { column: 2, name: 'Date 2', known: false }, { column: 4, name: 'Column 5', known: false }])
  expect(fromTable(rows, 1, { mode: 'full', full: 0 }, 1, '', columns).attendees.map((a) => a.extra)).toEqual([{ School: 'Fake High School', 'Date 2': 'May 1', 'Column 5': 'x' }, {}])
})
