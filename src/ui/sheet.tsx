import { useState } from 'preact/hooks'
import { guessExtra, guessMapping, type Mapping, type ParsedFile } from '../core/table'
import { runJob } from '../worker/client'
import { readUpload } from './assets'

/** State for one spreadsheet being mapped. "records" adds email and time columns and makes the name optional. */
export function useSheet(records = false) {
  const [file, setFile] = useState<(ParsedFile & { fileName: string }) | null>(null)
  const [sheet, setSheet] = useState(0)
  const [headerRow, setHeaderRow] = useState(0)
  const [mapping, setMapping] = useState<Mapping | null>({ mode: 'full', full: 0 })
  const [extra, setExtra] = useState({ email: -1, time: -1 })
  const [status, setStatus] = useState('')
  const rows = file?.sheets[sheet]?.rows

  const pick = (parsed: ParsedFile, i: number) => {
    const all = parsed.sheets[i]!.rows
    const guess = guessMapping(all)
    let row = guess.headerRow
    if (records && !row) {
      // No name header. A form export may still have an email or timestamp header.
      row = all.slice(0, 15).findIndex((r) => Object.values(guessExtra(r)).some((c) => c >= 0)) + 1
    }
    setSheet(i)
    setHeaderRow(row)
    setMapping(records && row && !guess.headerRow ? null : guess.mapping)
    setExtra(guessExtra(row ? all[row - 1] : undefined))
  }
  const load = async (input: HTMLInputElement) => {
    const chosen = input.files?.[0]
    if (!chosen) return
    setStatus(`Reading "${chosen.name}"...`)
    setFile(null)
    try {
      const parsed = await runJob('parseFile', [await readUpload(chosen, 20)]).result
      if (!parsed.sheets.length) throw new Error('This workbook has no sheets.')
      // Open on the first sheet that has something in it.
      pick(parsed, Math.max(0, parsed.sheets.findIndex((s) => s.rows.length > 0)))
      setFile({ ...parsed, fileName: chosen.name })
      setStatus('')
    } catch (e) {
      setStatus((e as Error).message)
    } finally {
      input.value = ''
    }
  }
  const label = file && (file.sheets.length > 1 ? `${file.fileName} / ${file.sheets[sheet]!.name}` : file.fileName)
  return { records, file, rows, sheet, headerRow, setHeaderRow, mapping, setMapping, extra, setExtra, status, setStatus, pick, load, label, clear: () => setFile(null) }
}

const PARTS = { first: 'First name', middle: 'Middle name', last: 'Last name', suffix: 'Jr., Sr. or III' }

export function SheetMapper({ s }: { s: ReturnType<typeof useSheet> }) {
  const { file, rows, headerRow, mapping, extra } = s
  if (!file || !rows) return null
  const columns = rows.reduce((n, r) => Math.max(n, r.length), 0)
  const header = headerRow > 0 ? rows[headerRow - 1] : undefined
  const sample = rows[headerRow]
  const picker = (label: string, value: number, set: (n: number) => void, optional = true) => (
    <label key={label}>
      {label}
      <select value={value} onChange={(e) => set(Number(e.currentTarget.value))}>
        {optional && <option value={-1}>Not in this file</option>}
        {Array.from({ length: columns }, (_, i) => (
          <option key={i} value={i}>
            {header?.[i]?.trim() || `Column ${i + 1}`}{!header && sample?.[i] ? ` (${sample[i]})` : ''}
          </option>
        ))}
      </select>
    </label>
  )
  const setMode = (mode: string) =>
    s.setMapping(mode === 'none' ? null : mode === 'full' ? { mode: 'full', full: 0 } : { mode: 'parts', first: 0, middle: -1, last: Math.min(1, columns - 1), suffix: -1 })

  return (
    <>
      <p><strong>{file.fileName}</strong> <button onClick={s.clear}>Cancel</button></p>
      {file.notes.slice(0, 10).map((n) => <p key={n} class="warning">{n}</p>)}
      {file.notes.length > 10 && <p class="warning">And {file.notes.length - 10} more reading problems.</p>}
      <div class="grid">
        {file.sheets.length > 1 && (
          <label>
            Which sheet?
            <select value={s.sheet} onChange={(e) => s.pick(file, Number(e.currentTarget.value))}>
              {file.sheets.map((x, i) => <option key={i} value={i}>{x.name} ({x.rows.length} rows)</option>)}
            </select>
          </label>
        )}
        <label>
          Where are the column titles?
          <select value={headerRow} onChange={(e) => s.setHeaderRow(Number(e.currentTarget.value))}>
            <option value={0}>There are none</option>
            {rows.slice(0, Math.max(30, headerRow)).map((r, i) => <option key={i} value={i + 1}>Row {i + 1}: {r.filter((c) => c.trim()).slice(0, 3).join(', ').slice(0, 50) || 'empty'}</option>)}
          </select>
        </label>
        <label>
          How are the names written?
          <select value={mapping?.mode ?? 'none'} onChange={(e) => setMode(e.currentTarget.value)}>
            <option value="full">Full name in one column</option>
            <option value="parts">First and last name in their own columns</option>
            {s.records && <option value="none">No names in this file</option>}
          </select>
        </label>
        {mapping?.mode === 'full' && picker('Which column has the names?', mapping.full, (full) => s.setMapping({ mode: 'full', full }), false)}
        {mapping?.mode === 'parts' && (['first', 'middle', 'last', 'suffix'] as const).map((part) =>
          picker(PARTS[part], mapping[part], (n) => s.setMapping({ ...mapping, [part]: n })))}
        {s.records && picker('Which column has the emails?', extra.email, (email) => s.setExtra({ ...extra, email }))}
        {s.records && picker('Which column has the time it was sent?', extra.time, (time) => s.setExtra({ ...extra, time }))}
      </div>
      {headerRow > 1 && <p class="muted">{headerRow === 2 ? 'Row 1 is' : `Rows 1 to ${headerRow - 1} are`} above the column titles, so {headerRow === 2 ? 'it is' : 'they are'} skipped.</p>}
    </>
  )
}

export function BlankRows({ rows }: { rows: number[] }) {
  if (!rows.length) return null
  return (
    <p class="warning">
      {rows.length} empty {rows.length === 1 ? 'row' : 'rows'} will be skipped: row {rows.slice(0, 20).join(', ')}{rows.length > 20 ? '...' : ''}
    </p>
  )
}
