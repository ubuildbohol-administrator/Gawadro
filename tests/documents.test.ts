import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from 'vitest'
import { emptyCheck, runCheck, type CheckState } from '../src/core/eligibility'
import { buildReport, defaultReport, type ReportConfig } from '../src/core/report'
import { attendanceSheets, reportSheets } from '../src/core/sheets'
import { toRecords } from '../src/core/table'
import { buildExcel, buildWord } from '../src/worker/documents'
import { parseFile } from '../src/worker/parse'

const map = { name: { mode: 'full' as const, full: 0 }, email: 1, time: -1 }
const state: CheckState = {
  ...emptyCheck(),
  files: {
    r: toRecords([['Niño Peña', 'nino.secret@example.com'], ['Absent Uy', 'absent@example.com']], 0, map, 'r', 'r').file,
    a: toRecords([['Niño Peña', 'nino.secret@example.com'], ['=HYPERLINK("http://x")', 'w@example.com']], 0, map, 'a', 'a').file,
    e: toRecords([
      ['Name', 'Email', 'Clear <b>?', 'Empty question', 'Comments'],
      ['Niño Peña', 'nino.secret@example.com', '4', '', '=1+1'],
      ['=HYPERLINK("http://x")', 'w@example.com', '5', '', 'Salamat po! \u0007 ñ & <i>\nSecond line'],
    ], 1, map, 'e', 'e').file,
  },
}
const rating = { use: 'rating' as const, scale: 'scale-1' }
const config: ReportConfig = { ...defaultReport(), columns: { 2: rating, 3: rating, 4: { use: 'comment' } } }
const check = runCheck(state)
const report = buildReport(state, config, check)
const info = { title: 'Pagsasanay sa Peñafrancia', date: 'March 3, 2026' }
const open = async (blob: Blob) => {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strFromU8(v)]))
}

test('Excel report: figures, N/A, user text as text, and no names or emails', async () => {
  const blob = await buildExcel(reportSheets(report, info))
  const files = await open(blob)
  const all = Object.values(files).join('')
  expect(all).not.toMatch(/<f[ >]/) // no formula cells anywhere
  expect(all).not.toContain('nino.secret')
  expect(all).not.toContain('Niño')
  const { sheets } = await parseFile(new Uint8Array(await blob.arrayBuffer()))
  expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Ratings', 'Frequency', 'Comments'])
  const ratings = sheets[1]!.rows
  expect(ratings[2]).toEqual(['Clear <b>?', '2', '4.5', 'Strongly Agree'])
  expect(ratings[3]).toEqual(['Empty question', '0', 'N/A', 'N/A'])
  expect(ratings[4]!.filter(Boolean)).toEqual(['Mean of question means', '4.5', 'Strongly Agree'])
  expect(sheets[3]!.rows.flat()).toContain('=1+1')
  expect(sheets[0]!.rows.flat()).toContain('100.00% (2 of 2 attendees)')
})

test('attendance Excel: a name that looks like a formula stays text', async () => {
  const blob = await buildExcel(attendanceSheets(check, state))
  expect(Object.values(await open(blob)).join('')).not.toMatch(/<f[ >]/)
  const { sheets } = await parseFile(new Uint8Array(await blob.arrayBuffer()))
  expect(sheets[0]!.rows[1]!.slice(0, 5)).toEqual(['Niño Peña', 'nino.secret@example.com', 'Registered', 'Yes', 'Eligible'])
  expect(sheets[0]!.rows[2]!.slice(0, 3)).toEqual(['=HYPERLINK("http://x")', 'w@example.com', 'Walk-in'])
  expect(sheets[1]!.rows[1]).toEqual(['Absent Uy', 'absent@example.com'])
})

test('Word report: editable text, escaped, without names or emails', async () => {
  const files = await open(await buildWord(report, info))
  const xml = files['word/document.xml']!
  for (const text of ['Pagsasanay sa Peñafrancia', 'Mean of question means', '4.50', 'N/A', 'Clear &lt;b&gt;?', '=1+1', 'Second line', 'may still identify']) expect(xml).toContain(text)
  expect(xml).toContain('<w:tbl>')
  expect(Object.values(files).join('')).not.toMatch(/nino\.secret|Niño/)
  expect(xml).not.toContain('\u0007')
})
