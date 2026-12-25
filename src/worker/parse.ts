import Papa from 'papaparse'
import readWorkbook from 'read-excel-file/universal-single-thread'
import { decodeText, type ParsedFile } from '../core/table'

const cellText = (v: unknown) =>
  v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 19).replace('T', ' ').replace(' 00:00:00', '') : String(v)

/** Decides by content, not by extension. */
export async function parseFile(bytes: Uint8Array): Promise<ParsedFile> {
  if (!bytes.length) throw new Error('This file is empty.')
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const book = await readWorkbook(bytes, { trim: false }).catch(() => {
      throw new Error('This Excel file is damaged or is not an .xlsx workbook.')
    })
    return { sheets: book.map((s) => ({ name: s.sheet, rows: s.data.map((r) => r.map(cellText)) })), notes: [] }
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new Error('This is an old .xls file or a password-protected workbook. Save it as an unprotected .xlsx or CSV first.')
  }
  const { text, encoding } = decodeText(bytes)
  if (text.includes('\0')) throw new Error('This does not look like a CSV or Excel file.')
  const { data, errors } = Papa.parse<string[]>(text)
  const notes = errors
    .filter((e) => e.code !== 'UndetectableDelimiter') // normal for a one-column file
    .map((e) => `Row ${(e.row ?? 0) + 1}: ${e.message}`)
  if (encoding === 'windows-1252') {
    notes.unshift('This CSV is not UTF-8. It was read as Windows-1252 (the usual Excel format). Check that ñ and accents look right.')
  }
  while (data.length && data.at(-1)!.every((c) => c === '')) data.pop() // the line break at the end of the file
  return { sheets: [{ name: 'CSV', rows: data }], notes }
}
