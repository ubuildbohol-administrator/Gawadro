import { useEffect, useMemo, useState } from 'preact/hooks'
import {
  bucketRows, clearDecision, decide, inSync, pickEvaluation, setFile, sourceText, syncAttendees, whyText,
  type Bucket, type Check, type CheckState, type Group, type Link, type SourceFile,
} from '../core/eligibility'
import type { FileId, Rec } from '../core/match'
import type { Project } from '../core/project'
import { guessColumns } from '../core/report'
import { attendanceSheets } from '../core/sheets'
import { toRecords } from '../core/table'
import { runJob } from '../worker/client'
import type { Commit } from './app'
import { download } from './assets'
import { ask, DropFile, PageHead } from './parts'
import { BlankRows, SheetMapper, useSheet } from './sheet'

const PAGE = 50
const FILES: [FileId, string, string][] = [
  ['r', 'Registration', 'Optional. Gives the certificate spelling of each name.'],
  ['a', 'Attendance', 'Needed for eligibility. Every row counts as someone who attended, so remove rows marked absent first.'],
  ['e', 'Evaluation', 'Optional. Used for eligibility and for the report.'],
]

interface Props {
  project: Project
  check: Check
  commit: Commit
  onImporting: (busy: boolean) => void
  goTo: (step: number) => void
}

export function QualifyStep({ project, check, commit, onImporting, goTo }: Props) {
  const state = project.check
  const { files } = state
  const [busy, setBusy] = useState<Partial<Record<FileId, boolean>>>({})
  const [bucket, setBucket] = useState<Exclude<Bucket, 'review'>>('eligible')
  const [tab, setTab] = useState<Tab>('review')
  const [status, setStatus] = useState('')
  const importing = Object.values(busy).some(Boolean)
  useEffect(() => onImporting(importing), [importing])
  const setCheck = (change: (c: CheckState) => CheckState) => commit((p) => ({ ...p, check: change(p.check) }))

  const replaceFile = async (id: FileId, file: SourceFile | null) => {
    // Row numbers from the old attendance file mean nothing in a new one.
    const linked = id === 'a' ? project.attendees.filter((a) => a.link !== null).length : 0
    if (linked && !(await ask('Change the attendance file?', `${linked} names on the certificate list came from the current attendance file. They will be taken off the list, including your edits to them. You can undo this.`, 'Change file'))) return false
    commit((p) => ({
      ...p,
      attendees: linked ? p.attendees.filter((a) => a.link === null) : p.attendees,
      check: setFile(p.check, id, file),
      report: id !== 'e' ? p.report : { ...p.report, columns: file ? guessColumns(file.columns, file.records, file.identity, p.report.scales[0]!) : {} },
    }))
    return true
  }

  const synced = inSync(project.attendees, check)
  const send = () => {
    const { attendees, added, removed, renamed } = syncAttendees(project.attendees, check)
    commit((p) => ({ ...p, attendees }))
    setStatus(`Certificate list updated. Added: ${added}. Taken off: ${removed}. Name changed in the source: ${renamed}.`)
  }
  const saveAttendance = async () => {
    try {
      download(await runJob('buildExcel', [attendanceSheets(check, state)]).result, 'attendance.xlsx')
      setStatus('Attendance sheet downloaded. It contains names and emails, so keep it private.')
    } catch (e) {
      setStatus((e as Error).message)
    }
  }
  const eligible = check.people.filter((p) => p.eligible).length

  return (
    <>
      <PageHead title="Who qualifies?" text="Compare who registered, attended and evaluated. Skip this if you already have a final list of names." />
        <div class="files">
          {FILES.map(([id, title, hint]) => (
            <FileCard key={id} id={id} title={title} hint={hint} file={files[id]} onFile={(f) => replaceFile(id, f)}
              onBusy={(b) => setBusy((all) => ({ ...all, [id]: b }))} />
          ))}
        </div>
      <section>
        {check.anonymous && <p class="warning">The evaluation file has no names or emails, so it cannot show who evaluated. It can still be used for the report.</p>}
        <fieldset class="rule">
          <legend>A person qualifies with</legend>
          <div class="options">
            <label class="inline"><input type="radio" name="rule" checked={state.rule === 'attendance'} onChange={() => setCheck((c) => ({ ...c, rule: 'attendance' }))} /> Attendance only</label>
            <label class="inline"><input type="radio" name="rule" checked={state.rule === 'both'} onChange={() => setCheck((c) => ({ ...c, rule: 'both' }))} /> Attendance and evaluation</label>
          </div>
        </fieldset>
        {state.rule === 'both' && (!files.e || check.anonymous) && <p class="error">Nobody can qualify by evaluation until you add an evaluation file with names or emails.</p>}
      </section>

      {(files.r || files.a || files.e) && (
        <Summary {...{ check, state, bucket }} onPick={(b) => (b === 'review' ? setTab('review') : setBucket(b))} />
      )}
      {(files.a || files.e) && !check.anonymous && <Review {...{ check, state, tab, setTab, setCheck }} />}
      {files.a && (
        <section>
          <h2>Certificates</h2>
          {check.open > 0 && <p class="warning">Certificates cannot be exported while {check.open} {check.open === 1 ? 'record needs' : 'records need'} review.</p>}
          <div class="row">
            <button class="primary" disabled={check.open > 0 || synced} onClick={send}>Put eligible people on the certificate list ({eligible})</button>
            <button onClick={saveAttendance}>Download attendance sheet (Excel)</button>
            {synced && project.attendees.some((a) => a.link !== null) && <button onClick={() => goTo(0)}>See the certificate list</button>}
          </div>
          <p role="status">{status}</p>
        </section>
      )}
    </>
  )
}

function FileCard({ id, title, hint, file, onFile, onBusy }: { id: FileId; title: string; hint: string; file: SourceFile | null; onFile: (f: SourceFile | null) => Promise<boolean>; onBusy: (b: boolean) => void }) {
  const s = useSheet(true)
  const { rows, headerRow, mapping, extra, label } = s
  const result = useMemo(() => (rows ? toRecords(rows, headerRow, { name: mapping, ...extra }, id, label!) : null), [rows, headerRow, mapping, extra, label])
  const busy = result !== null
  useEffect(() => onBusy(busy), [busy])
  const anonymous = !mapping && extra.email < 0
  const count = result?.file.records.length ?? 0

  return (
    <div class={s.file ? 'panel mapping' : 'panel'} role="group" aria-label={title}>
      <h3>{title}</h3>
      <p class="muted">{hint}</p>
      {file && !s.file && <p><strong>{file.fileName}</strong><br />{file.records.length} records</p>}
      {!s.file && !file && <DropFile label="Choose or drop a file" hint="CSV or XLSX" accept=".csv,.txt,.xlsx" onFile={s.load} />}
      {!s.file && file && (
        <div class="row">
          <label class="button">
            Replace file
            <input type="file" accept=".csv,.txt,.xlsx" onChange={(e) => s.load(e.currentTarget)} />
          </label>
          <button onClick={() => onFile(null)}>Remove</button>
        </div>
      )}
      <p role="status">{s.status}</p>
      <SheetMapper s={s} />
      {result && (
        <>
          <BlankRows rows={result.blankRows} />
          <div class="scroll"><table>
            <thead><tr><th>Row</th><th>Name</th><th>Email</th></tr></thead>
            <tbody>{result.file.records.slice(0, 5).map((r) => <tr key={r.id}><td>{r.row}</td><td>{r.name || '-'}</td><td>{r.email || '-'}</td></tr>)}</tbody>
          </table></div>
          {anonymous && <p class="warning">{id === 'e' ? 'Without a name or email column, evaluations can only be used for the report.' : 'Choose a name or email column.'}</p>}
          <button class="primary" disabled={!count || (anonymous && id !== 'e')} onClick={async () => { if (await onFile(result.file)) s.clear() }}>Use {count} records</button>
        </>
      )}
    </div>
  )
}

const BUCKETS: [Bucket, string, FileId[]][] = [
  ['registered', 'Registered', ['r']],
  ['attended', 'Attended', ['a']],
  ['evaluated', 'Evaluated', ['e']],
  ['eligible', 'Eligible', ['a']],
  ['noEvaluation', 'Attended without evaluation', ['a', 'e']],
  ['strayEvaluation', 'Evaluated without attendance', ['a', 'e']],
  ['absent', 'Did not attend', ['r', 'a']],
  ['walkIn', 'Walk-ins', ['r', 'a']],
  ['excluded', 'Excluded by you', ['a']],
]

function Summary({ check, state, bucket, onPick }: { check: Check; state: CheckState; bucket: Exclude<Bucket, 'review'>; onPick: (b: Bucket) => void }) {
  const [limit, setLimit] = useState(PAGE)
  const known = (needs: FileId[]) => needs.every((f) => state.files[f] && !(f === 'e' && check.anonymous))
  const rows = Object.fromEntries(BUCKETS.map(([b]) => [b, bucketRows(check, state, b as typeof bucket)]))
  const [, title, needs] = BUCKETS.find(([b]) => b === bucket)!
  const shown = known(needs) ? rows[bucket]! : []
  return (
    <section>
      <h2>Summary</h2>
      {check.open > 0 && <p class="muted">These numbers can change as you review records.</p>}
      <div class="tiles">
        {BUCKETS.map(([b, label, files]) => (
          <button key={b} aria-pressed={b === bucket} disabled={!known(files)} onClick={() => { onPick(b); setLimit(PAGE) }}>
            <strong>{known(files) ? rows[b]!.length : 'N/A'}</strong> {label}
          </button>
        ))}
        <button onClick={() => { onPick('review'); document.getElementById('review')?.scrollIntoView() }}><strong>{check.open}</strong> Needs review</button>
      </div>
      {known(needs) && (
        <>
          <h3>{title} ({shown.length})</h3>
          <div class="scroll">
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>Found in</th><th>Notes</th></tr></thead>
              <tbody>{shown.slice(0, limit).map((r) => <tr key={r.id}><td>{r.name || <em>missing name</em>}</td><td>{r.email || '-'}</td><td>{r.rows}</td><td>{r.note}</td></tr>)}</tbody>
            </table>
          </div>
          {shown.length > limit && <button onClick={() => setLimit(limit + PAGE * 4)}>Show more ({shown.length - limit} left)</button>}
        </>
      )}
    </section>
  )
}

const TABS = { review: 'Needs review', suggest: 'Suggestions', matched: 'Matched', unmatched: 'No match', repeats: 'Several evaluations', aside: 'Set aside' }
type Tab = keyof typeof TABS
const tabOf = (l: Link): Tab =>
  l.status === 'review' ? 'review' : l.status === 'suggest' ? 'suggest' : l.status === 'excluded' ? 'aside' : l.target ? 'matched' : 'unmatched'

interface ReviewProps {
  check: Check
  state: CheckState
  tab: Tab
  setTab: (t: Tab) => void
  setCheck: (change: (c: CheckState) => CheckState) => void
}

function Review({ check, state, tab, setTab, setCheck }: ReviewProps) {
  const [limit, setLimit] = useState(PAGE)
  const byTab = Object.fromEntries(Object.keys(TABS).map((t) => [t, [] as Link[]])) as Record<Tab, Link[]>
  for (const l of check.links) byTab[tabOf(l)].push(l)
  const repeats = [...check.people.map((p) => p.e), ...check.strayEvaluations.map((g) => g.recs)].filter((e) => e.length > 1)
  const exact = byTab.review.filter((l) => l.exact)
  const count = (t: Tab) => (t === 'repeats' ? repeats.length : byTab[t].length)
  const list = byTab[tab]

  return (
    <section id="review">
      <h2>Matches</h2>
      <div class="segments" role="group" aria-label="Filter matches">
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => { setTab(t); setLimit(PAGE) }}>{TABS[t]} ({count(t)})</button>
        ))}
      </div>
      {tab === 'review' && list.length > 0 && (
        <div class="row">
          {exact.length > 0 && (
            <button onClick={() => setCheck((c) => exact.reduce((next, l) => decide(next, l, l.candidates[0]!.group.id), c))}>
              Confirm exact, unique matches ({exact.length})
            </button>
          )}
          <button onClick={async () => {
            if (await ask(`Exclude all ${list.length} open records?`, 'The people in them get no certificate, and the evaluations in them are not used. You can undo this.', 'Exclude them')) {
              setCheck((c) => ({ ...c, excluded: [...new Set([...c.excluded, ...list.flatMap((l) => l.source.recs.map((r) => r.id))])] }))
            }
          }}>Exclude all open records ({list.length})</button>
          {exact.length > 0 && <span class="muted">Exact means nobody else fits, and either the full names are identical with an email missing, or the emails are identical with a name missing.</span>}
        </div>
      )}
      {tab === 'suggest' && list.length > 0 && <p class="muted">These do not block export. Check them for typing mistakes: a missed match can hide someone's evaluation.</p>}
      {tab === 'repeats' && repeats.length > 0 && <p class="muted">Only one evaluation counts per person. The latest is chosen by submission time, or the last row when times are missing or unclear.</p>}
      {count(tab) === 0 && <p>Nothing here.</p>}

      {tab === 'repeats'
        ? repeats.slice(0, limit).map((recs) => <Repeat key={recs[0]!.id} {...{ recs, state, setCheck }} />)
        : list.slice(0, limit).map((l) => <Match key={`${l.kind}${l.source.id}`} {...{ l, check, state, setCheck }} />)}
      {count(tab) > limit && <button onClick={() => setLimit(limit + PAGE)}>Show more ({count(tab) - limit} left)</button>}
    </section>
  )
}

function Record({ recs, state }: { recs: Rec[]; state: CheckState }) {
  const r = recs[0]!
  return <span><strong>{r.name || '(no name)'}</strong> {r.email || '(no email)'} <span class="muted">{recs.map((x) => sourceText(state.files, x)).join('; ')}</span></span>
}

const QUESTION: Record<Link['kind'], string> = {
  repeatR: 'Same registrant as',
  repeatA: 'Same person as',
  reg: 'Registered as',
  eval: 'Evaluation by',
}

function Match({ l, check, state, setCheck }: { l: Link; check: Check; state: CheckState; setCheck: ReviewProps['setCheck'] }) {
  const [manual, setManual] = useState(false)
  const pick = (target: string | null) => { setCheck((c) => decide(c, l, target)); setManual(false) }
  const ids = l.source.recs.map((r) => r.id)
  const decided = ids.some((id) => `${id}:${l.kind}` in state.decisions)
  const canMatchByHand = !l.target && l.status !== 'excluded' && (l.kind === 'reg' || l.kind === 'eval')
  const options: Group[] = !manual ? [] : check.people
    .filter((p) => l.kind === 'eval' || (p.r.length && !p.a.length)) // a registration already in use is not offered
    .map((p) => (l.kind === 'reg' ? { id: p.r[0]!.id, recs: p.r } : { id: p.id, recs: [...p.a, ...p.r] }))
    .sort((a, b) => a.recs[0]!.name.localeCompare(b.recs[0]!.name))

  return (
    <div class="match">
      <div><Record recs={l.kind === 'reg' ? l.source.recs : l.source.recs.slice(0, 1)} state={state} /></div>
      <div class={l.status === 'review' ? 'warning' : 'muted'}>{l.reason}{l.status === 'auto' ? '. Matched automatically' : ''}</div>
      {l.target && <div>{QUESTION[l.kind]} <Record recs={l.target.recs.filter((r) => !ids.includes(r.id))} state={state} /></div>}
      {!l.target && l.status !== 'excluded' && l.candidates.map(({ group, why }) => (
        <div key={group.id} class="candidate">
          <span>{QUESTION[l.kind]} <Record recs={group.recs.filter((r) => !ids.includes(r.id))} state={state} />{l.candidates.length > 1 && <span class="muted"> ({whyText(why)})</span>}</span>
          <button class="soft" onClick={() => pick(group.id)}>Match</button>
        </div>
      ))}
      <div class="row">
        {(l.status === 'review' || l.status === 'suggest') && <button onClick={() => pick(null)}>{l.kind === 'repeatA' || l.kind === 'repeatR' ? 'Different person' : 'None of these'}</button>}
        {l.target && <button onClick={() => pick(null)}>Not a match</button>}
        {decided && <button onClick={() => setCheck((c) => clearDecision(c, l))}>Undo my decision</button>}
        {canMatchByHand && !manual && <button onClick={() => setManual(true)}>Match by hand</button>}
        {l.status === 'review' && (
          <button onClick={() => setCheck((c) => ({ ...c, excluded: [...c.excluded, ...ids] }))}>{l.kind === 'eval' ? 'Do not use this evaluation' : 'Exclude from certificates'}</button>
        )}
        {l.status === 'excluded' && <button onClick={() => setCheck((c) => ({ ...c, excluded: c.excluded.filter((id) => !ids.includes(id)) }))}>Bring back</button>}
        {manual && (
          <label>
            {QUESTION[l.kind]}
            <select value="" onChange={(e) => e.currentTarget.value && pick(e.currentTarget.value)}>
              <option value="">Choose a record</option>
              {options.map((g) => <option key={g.id} value={g.id}>{g.recs[0]!.name || '(no name)'} {g.recs[0]!.email} (row {g.recs[0]!.row})</option>)}
            </select>
          </label>
        )}
      </div>
    </div>
  )
}

function Repeat({ recs, state, setCheck }: { recs: Rec[]; state: CheckState; setCheck: ReviewProps['setCheck'] }) {
  const counted = pickEvaluation(recs, state)
  const ids = recs.map((r) => r.id)
  return (
    <fieldset>
      <legend>{recs[0]!.name || recs[0]!.email}</legend>
      {recs.map((r) => (
        <label key={r.id} class="inline">
          <input type="radio" name={`repeat-${recs[0]!.id}`} checked={r === counted}
            onChange={() => setCheck((c) => ({ ...c, chosen: [...c.chosen.filter((id) => !ids.includes(id)), r.id] }))} />{' '}
          Row {r.row}{r.time ? `, ${r.time}` : ', no time'}{r === counted ? ' (counted)' : ''}
        </label>
      ))}
    </fieldset>
  )
}
