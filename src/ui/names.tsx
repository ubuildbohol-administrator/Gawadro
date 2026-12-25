import { useEffect, useMemo, useState } from 'preact/hooks'
import { addPlaceholders, numberText, tokenKey, usedTokens, usesNumbers, type Design } from '../core/design'
import { cleanSpaces, findIssues, fixName, ROLES, suggestFlip, type Attendee, type NameIssue, type Role } from '../core/names'
import { fromLines, fromTable, otherColumns, type ImportResult } from '../core/table'
import { QUALIFY, type Commit } from './app'
import { DropFile, PageHead } from './parts'
import { BlankRows, SheetMapper, useSheet } from './sheet'

const PAGE = 200
const count = (n: number) => `${n} ${n === 1 ? 'name' : 'names'}`
export const ROLE_LABELS: Record<Role, string> = { participant: 'Participant', speaker: 'Speaker', organizer: 'Organizer', winner: 'Winner' }

export function RoleSelect({ value, onChange, label }: { value: Role; onChange: (r: Role) => void; label?: string }) {
  return (
    <select value={value} aria-label={label} onChange={(e) => onChange(e.currentTarget.value as Role)}>
      {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
    </select>
  )
}

interface Props {
  attendees: Attendee[]
  design: Design
  commit: Commit
  onImporting: (busy: boolean) => void
}

export function NamesStep({ attendees, design, commit, onImporting, goTo }: Props & { goTo: (step: number) => void }) {
  return (
    <>
      <PageHead hero={!attendees.length} title="Who gets a certificate?" text="Add the names, check the spelling, then go to the design. Nothing you add here leaves your computer.">
        {attendees.length > 0
          ? <button class="large primary" onClick={() => goTo(1)}>Continue to design</button>
          : <p>Only some of them earned one? <button class="link" onClick={() => goTo(QUALIFY)}>Check who qualifies first</button></p>}
      </PageHead>
      <Import attendees={attendees} design={design} commit={commit} onImporting={onImporting} />
      {attendees.length > 0 && <NameTable attendees={attendees} design={design} commit={commit} />}
    </>
  )
}

function Import({ attendees, design, commit, onImporting }: Props) {
  const [text, setText] = useState('')
  const [adding, setAdding] = useState(false)
  const [role, setRole] = useState<Role>('participant')
  const s = useSheet()
  const { file, rows, headerRow, mapping, label } = s
  const firstId = attendees.reduce((max, a) => Math.max(max, a.id), 0) + 1

  // Columns that fill a field already on the certificate are kept unless unticked. Others only when ticked.
  const [ticked, setTicked] = useState<Record<string, boolean>>({})
  useEffect(() => setTicked({}), [rows, headerRow])
  const columns = useMemo(() => (rows && mapping ? otherColumns(rows, headerRow, mapping, design.placeholders.map((p) => p.name)) : []), [rows, headerRow, mapping, design.placeholders])
  const kept = useMemo(() => columns.filter((c) => ticked[c.column] ?? c.known), [columns, ticked])

  const result: ImportResult | null = useMemo(() => {
    if (rows && mapping) return fromTable(rows, headerRow, mapping, firstId, label!, kept)
    return text.trim() ? fromLines(text, firstId) : null
  }, [text, rows, headerRow, mapping, firstId, label, kept])

  const importing = result !== null
  useEffect(() => onImporting(importing), [importing])

  const finish = (replace: boolean) => {
    const added = result!.attendees.map((a) => ({ ...a, role }))
    commit((p) => ({ ...p, attendees: replace ? added : [...p.attendees, ...added], design: addPlaceholders(p.design, kept.map((c) => c.name)) }))
    if (!file) setText('') // text typed before choosing a file is kept
    s.clear()
    setAdding(false)
    setRole('participant')
    s.setStatus(`${count(added.length)} added.${result!.blankRows.length ? ` Empty rows skipped: ${result!.blankRows.length}.` : ''}`)
  }

  // With a list in place, the review table matters more than the import form.
  if (attendees.length && !adding && !result && !file) {
    return (
      <div class="callout">
        <p role="status">{s.status || 'Need to add someone?'}</p>
        <button onClick={() => { setAdding(true); s.setStatus('') }}>Add more names</button>
      </div>
    )
  }
  return (
    <section>
      {!file && (
        <div class="split">
          <label>
            Type or paste the names, one on each line
            <textarea rows={6} placeholder={'Juan Dela Cruz\nMaria Santos'} value={text} onInput={(e) => setText(e.currentTarget.value)} />
          </label>
          <div class="upload">
            <strong>Or use a list from Excel or Google Sheets</strong>
            <DropFile label="Choose a file, or drop it here" hint="Excel (.xlsx) or CSV, up to 20 MB" accept=".csv,.txt,.xlsx" onFile={s.load} />
            <span class="muted">In Google Sheets, choose File, Download, Microsoft Excel first.</span>
          </div>
        </div>
      )}
      <p role="status">{s.status}</p>

      <SheetMapper s={s} />
      {columns.length > 0 && (
        <fieldset>
          <legend>Print anything else from this file?</legend>
          <div class="options">
            {columns.map((c) => (
              <label key={c.column} class="inline">
                <input type="checkbox" checked={ticked[c.column] ?? c.known} onChange={(e) => { const on = e.currentTarget.checked; setTicked((t) => ({ ...t, [c.column]: on })) }} />
                <span>{c.name}</span>
              </label>
            ))}
          </div>
          <p class="muted">Tick what should be on the certificate, such as a rank or a school. Each person gets their own. Anything you do not tick is left behind.</p>
        </fieldset>
      )}

      {result && (
        <>
          <h3>{count(result.attendees.length)} found</h3>
          <p class="muted">This is how they will print. You can still correct any name after adding them.</p>
          <BlankRows rows={result.blankRows} />
          <table>
            <thead><tr><th>Where it was</th><th>As written</th><th>On the certificate</th>{kept.map((c) => <th key={c.column}>{c.name}</th>)}</tr></thead>
            <tbody>
              {result.attendees.slice(0, 10).map((a) => (
                <tr key={a.id}><td>{a.source}</td><td class="pre">{a.original}</td><td>{a.name || <em>no name</em>}</td>{kept.map((c) => <td key={c.column}>{a.extra[c.name] ?? ''}</td>)}</tr>
              ))}
            </tbody>
          </table>
          {result.attendees.length > 10 && <p class="muted">And {result.attendees.length - 10} more. You will see all of them after adding.</p>}
          <div class="row">
            <label>These people are listed as <RoleSelect value={role} onChange={setRole} /></label>
            <button class="primary" disabled={!result.attendees.length} onClick={() => finish(false)}>
              {attendees.length ? `Add to the list below (${result.attendees.length})` : `Add ${count(result.attendees.length)}`}
            </button>
            {attendees.length > 0 && <button disabled={!result.attendees.length} onClick={() => finish(true)}>Replace the list below</button>}
          </div>
        </>
      )}
    </section>
  )
}

const FILTERS = { all: 'All', flagged: 'Please check', changed: 'Corrected', excluded: 'No certificate' }

export function issueText(issue: NameIssue): string {
  switch (issue.kind) {
    case 'missing': return 'There is no name here. Type it, or untick this person'
    case 'garbled': return 'Some letters look wrong. Check ñ and accents'
    case 'lastFirst': return 'The last name seems to come first'
    case 'duplicate': return `Same name as in ${issue.others.slice(0, 3).join(', ')}${issue.others.length > 3 ? ` and ${issue.others.length - 3} more` : ''}. If it is the same person, untick one`
  }
}

function NameTable({ attendees, design, commit }: { attendees: Attendee[]; design: Design; commit: Commit }) {
  const [filter, setFilter] = useState<keyof typeof FILTERS>('all')
  const [limit, setLimit] = useState(PAGE)
  const [query, setQuery] = useState('')
  const issues = useMemo(() => findIssues(attendees), [attendees])
  const numbered = usesNumbers(design)
  const used = usedTokens(design)
  const extras = design.placeholders.filter((p) => used.has(tokenKey(p.name)) || attendees.some((a) => a.extra[p.name]))
  const setExtra = (a: Attendee, name: string, value: string) => {
    const { [name]: _, ...rest } = a.extra
    update(a.id, { extra: value ? { ...rest, [name]: value } : rest })
  }
  const groups: Record<keyof typeof FILTERS, Attendee[]> = {
    all: attendees,
    flagged: attendees.filter((a) => a.include && issues.has(a.id)),
    changed: attendees.filter((a) => a.name !== a.original),
    excluded: attendees.filter((a) => !a.include),
  }
  const wanted = query.trim().toLowerCase()
  const shown = groups[filter].filter((a) => `${a.name}\n${a.original}`.toLowerCase().includes(wanted))
  const flippable = attendees.filter((a) => a.include && suggestFlip(a) !== null)
  const update = (id: number, change: Partial<Attendee>) =>
    commit((p) => ({ ...p, attendees: p.attendees.map((a) => (a.id === id ? { ...a, ...change } : a)) }))
  const flipAll = () => {
    const ids = new Set(flippable.map((a) => a.id))
    commit((p) => ({ ...p, attendees: p.attendees.map((a) => (ids.has(a.id) ? { ...a, name: suggestFlip(a) ?? a.name } : a)) }))
  }

  return (
    <section>
      <div class="section-head">
        <h2>Check the names</h2>
        <input type="search" class="find" placeholder="Find a name" aria-label="Find a name" value={query} onInput={(e) => { setQuery(e.currentTarget.value); setLimit(PAGE) }} />
      </div>
      <p class="muted">Click a name to correct it. Names in ALL CAPITALS or all small letters, and extra spaces, were corrected for you. Untick anyone who should not get a certificate.</p>
      <div class="section-head">
        <div class="segments" role="group" aria-label="Filter names">
        {Object.entries(FILTERS).map(([id, label]) => (
          <button key={id} aria-pressed={filter === id} onClick={() => { setFilter(id as keyof typeof FILTERS); setLimit(PAGE) }}>
            {label} ({groups[id as keyof typeof FILTERS].length})
          </button>
        ))}
        </div>
        {flippable.length > 0 && <button class="slim" onClick={flipAll}>Put first names first ({flippable.length})</button>}
      </div>
      {shown.length === 0 && <p class="muted">{wanted ? `No name here matches "${query.trim()}".` : 'No names here.'}</p>}
      <div class="scroll tall" hidden={!shown.length}>
        <table class="names">
          <thead><tr><th>Gets one</th><th>Where it was</th><th>As written</th><th>Name on certificate</th><th>Role</th>{extras.map((p) => <th key={p.name}>{p.name}</th>)}{numbered && <th>Certificate no.</th>}<th>To check</th></tr></thead>
          <tbody>
            {shown.slice(0, limit).map((a) => {
              const fixed = fixName(a.original)
              return (
                <tr key={a.id} class={a.include ? '' : 'excluded'}>
                  <td data-label="Gets one"><input type="checkbox" checked={a.include} aria-label={`Certificate for ${a.name || a.source}`} onChange={(e) => update(a.id, { include: e.currentTarget.checked })} /></td>
                  <td data-label="Where it was">{a.source}</td>
                  <td data-label="As written" class="pre wide">{a.original}</td>
                  <td data-label="Name on certificate" class="wide">
                    <input class={a.name !== a.original ? 'changed' : ''} value={a.name} aria-label={`Name on certificate, ${a.source}`}
                      onChange={(e) => { const name = cleanSpaces(e.currentTarget.value); e.currentTarget.value = name; update(a.id, { name }) }} />
                  </td>
                  <td data-label="Role"><RoleSelect value={a.role} label={`Role of ${a.name || a.source}`} onChange={(role) => update(a.id, { role })} /></td>
                  {extras.map((p) => (
                    <td key={p.name} data-label={p.name} class="extra">
                      <input value={a.extra[p.name] ?? ''} placeholder={p.value || 'Blank'} aria-label={`${p.name} of ${a.name || a.source}`} onChange={(e) => { const value = cleanSpaces(e.currentTarget.value); e.currentTarget.value = value; setExtra(a, p.name, value) }} />
                    </td>
                  ))}
                  {numbered && <td data-label="Certificate no.">{numberText(design.numbering, a.number) || '-'}</td>}
                  <td class="wide">
                    {(issues.get(a.id) ?? []).map((issue) => (
                      <div key={issue.kind} class="warning">
                        {issueText(issue)}{' '}
                        {issue.kind === 'lastFirst' && <button onClick={() => update(a.id, { name: issue.suggestion })}>Change to "{issue.suggestion}"</button>}
                      </div>
                    ))}
                    {a.name !== a.original && <button onClick={() => update(a.id, { name: a.original })}>{a.original.trim() ? 'Use as written' : 'Make it empty again'}</button>}{' '}
                    {a.name !== fixed && fixed !== a.original && <button onClick={() => update(a.id, { name: fixed })}>Change to "{fixed}"</button>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {shown.length > limit && <button onClick={() => setLimit(limit + PAGE)}>Show more ({shown.length - limit} left)</button>}
    </section>
  )
}
