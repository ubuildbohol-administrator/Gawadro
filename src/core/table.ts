import { placeholderName, tokenKey } from './design'
import type { SourceFile } from './eligibility'
import type { FileId } from './match'
import { cleanSpaces, makeAttendee, type Attendee } from './names'

export interface Sheet {
  name: string
  rows: string[][]
}
export interface ParsedFile {
  sheets: Sheet[]
  notes: string[]
}

export type Mapping =
  | { mode: 'full'; full: number }
  | { mode: 'parts'; first: number; middle: number; last: number; suffix: number } // -1 = not in the file

export interface ImportResult {
  attendees: Attendee[]
  /** 1-based numbers of rows with no data in any column. */
  blankRows: number[]
}

/** Excel on Windows often saves CSV as Windows-1252, which would break ñ if read as UTF-8. */
export function decodeText(bytes: Uint8Array): { text: string; encoding: string } {
  const bom = bytes[0]! * 256 + bytes[1]!
  if (bom === 0xfffe) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16' }
  if (bom === 0xfeff) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16' }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252' }
  }
}

/** Pasted text: one name per line. */
export function fromLines(text: string, firstId: number): ImportResult {
  const lines = text.replace(/\s+$/, '').split(/\r\n|\r|\n/)
  return collect(lines.map((l) => [l]), 0, (r) => r[0] ?? '', firstId, 'pasted line')
}

/** headerRow is 1-based; 0 means the file has no header. Rows above the header are not data. */
export function fromTable(rows: string[][], headerRow: number, map: Mapping, firstId: number, file = '', extras: ExtraColumn[] = []): ImportResult {
  return collect(rows, headerRow, (row) => nameFromRow(row, map), firstId, `${file} row`.trim(), (row) =>
    Object.fromEntries(extras.map(({ column, name }) => [name, cleanSpaces(row[column] ?? '')] as const).filter(([, value]) => value)))
}

/** A column kept for each person, to fill in a {placeholder}. */
export interface ExtraColumn {
  column: number
  name: string
}

/** Columns that are not part of the name, with the placeholder each one would fill. Same name as an existing placeholder = same placeholder. */
export function otherColumns(rows: string[][], headerRow: number, map: Mapping, placeholders: string[]): (ExtraColumn & { known: boolean })[] {
  const used = map.mode === 'full' ? [map.full] : [map.first, map.middle, map.last, map.suffix]
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0)
  const header = headerRow > 0 ? rows[headerRow - 1]! : []
  const taken: string[] = []
  return Array.from({ length: width }, (_, c) => c)
    .filter((c) => !used.includes(c) && rows.some((r, i) => i >= headerRow && cleanSpaces(r[c] ?? '')))
    .map((column) => {
      const title = cleanSpaces(header[column] ?? '') || `Column ${column + 1}`
      const same = placeholders.find((p) => tokenKey(p) === tokenKey(title) && !taken.includes(p))
      const name = same ?? placeholderName(title, [...placeholders, ...taken])
      taken.push(name)
      return { column, name, known: same !== undefined }
    })
}

export function nameFromRow(row: string[], map: Mapping): string {
  if (map.mode === 'full') return row[map.full] ?? ''
  return [map.first, map.middle, map.last, map.suffix]
    .map((c) => (c < 0 ? '' : cleanSpaces(row[c] ?? '')))
    .filter(Boolean)
    .join(' ')
}

export interface RecordMapping {
  name: Mapping | null // null = not in the file
  email: number // -1 = not in the file
  time: number
}

/** Rows of a registration, attendance or evaluation file. Unused columns are kept only for evaluations. */
export function toRecords(rows: string[][], headerRow: number, map: RecordMapping, id: FileId, fileName: string): { file: SourceFile; blankRows: number[] } {
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0)
  const header = headerRow > 0 ? rows[headerRow - 1]! : []
  const blankRows: number[] = []
  const records = rows.flatMap((row, i) => {
    if (i < headerRow) return []
    if (row.every((c) => !cleanSpaces(c))) {
      blankRows.push(i + 1)
      return []
    }
    return [{
      id: `${id}${i + 1}`,
      row: i + 1,
      name: map.name ? nameFromRow(row, map.name) : '',
      email: map.email < 0 ? '' : (row[map.email] ?? ''),
      time: map.time < 0 ? '' : (row[map.time] ?? ''),
      cells: id === 'e' ? Array.from({ length: width }, (_, c) => row[c] ?? '') : [],
    }]
  })
  const columns = id === 'e' ? Array.from({ length: width }, (_, c) => cleanSpaces(header[c] ?? '') || `Column ${c + 1}`) : []
  const nameColumns = !map.name ? [] : map.name.mode === 'full' ? [map.name.full] : [map.name.first, map.name.middle, map.name.last, map.name.suffix]
  const identity = id === 'e' ? [...nameColumns, map.email, map.time].filter((c) => c >= 0) : []
  return { file: { fileName, columns, identity, records }, blankRows }
}

function collect(
  rows: string[][],
  skip: number,
  getName: (row: string[]) => string,
  firstId: number,
  label: string,
  getExtra: (row: string[]) => Record<string, string> = () => ({}),
): ImportResult {
  const attendees: Attendee[] = []
  const blankRows: number[] = []
  rows.forEach((row, i) => {
    if (i < skip) return
    if (row.every((c) => !cleanSpaces(c))) return void blankRows.push(i + 1)
    // A row with data but no name is kept, and flagged as "missing".
    attendees.push({ ...makeAttendee(firstId + attendees.length, getName(row), `${label} ${i + 1}`), extra: getExtra(row) })
  })
  return { attendees, blankRows }
}

const HEADERS = {
  full: /^(full |complete |participant'?s? |attendee'?s? )?names?( of (participant|attendee)s?)?( ?\(.*\))?$/i,
  first: /^(first|given) ?names?$/i,
  middle: /^(middle ?(name|initial)?|m\.?i\.?)$/i,
  last: /^(last ?name|surname|family ?name)$/i,
  suffix: /^(suffix|ext(ension)?\.?|name ext(ension)?\.?)$/i,
}

/** Email and submission-time columns, by header text. */
export function guessExtra(header: string[] | undefined): { email: number; time: number } {
  const find = (re: RegExp) => (header ?? []).findIndex((c) => re.test(cleanSpaces(c)))
  return { email: find(/^(e-?mail|username)( ?address)?$|e-?mail/i), time: find(/^(timestamp|time ?stamp|date submitted|submitted( at| on)?|submission (time|date)|completion time)$/i) }
}

/** Best guess from header text. The user always sees and can change it. */
export function guessMapping(rows: string[][]): { headerRow: number; mapping: Mapping } {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = rows[r]!.map((c) => cleanSpaces(c).replace(/_/g, ' '))
    const find = (re: RegExp) => cells.findIndex((c) => re.test(c))
    const [first, middle, last, suffix] = [HEADERS.first, HEADERS.middle, HEADERS.last, HEADERS.suffix].map(find)
    if (first! >= 0 && last! >= 0) {
      return { headerRow: r + 1, mapping: { mode: 'parts', first: first!, middle: middle!, last: last!, suffix: suffix! } }
    }
    const full = find(HEADERS.full)
    if (full >= 0) return { headerRow: r + 1, mapping: { mode: 'full', full } }
  }
  return { headerRow: 0, mapping: { mode: 'full', full: 0 } }
}
