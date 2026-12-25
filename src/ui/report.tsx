import { useMemo, useState } from 'preact/hooks'
import type { Check } from '../core/eligibility'
import { safeFileName } from '../core/filenames'
import type { Project } from '../core/project'
import { buildReport, defaultRanges, defaultScale, scaleProblems, show, toHundredths, type ReportConfig, type Scale } from '../core/report'
import { COMMENT_NOTICE, reportSheets, responseLines } from '../core/sheets'
import { runJob } from '../worker/client'
import { QUALIFY, type Commit } from './app'
import { download } from './assets'
import { PageHead } from './parts'

export function ReportStep({ project, check, commit, goTo }: { project: Project; check: Check; commit: Commit; goTo: (step: number) => void }) {
  const { check: state, report: config } = project
  const file = state.files.e
  const [read, setRead] = useState(false)
  const [status, setStatus] = useState('')
  const setConfig = (change: (c: ReportConfig) => ReportConfig, key?: string) => commit((p) => ({ ...p, report: change(p.report) }), key)
  const setScale = (id: string, change: Partial<Scale>) =>
    setConfig((c) => ({ ...c, scales: c.scales.map((s) => (s.id === id ? { ...s, ...change } : s)) }))
  const used = new Set(Object.values(config.columns).flatMap((c) => (c.use === 'rating' ? [c.scale] : [])))
  const problems = config.scales.filter((s) => used.has(s.id)).flatMap((s) => scaleProblems(s).map((p) => `${s.name}: ${p}`))
  const report = useMemo(() => (problems.length ? null : buildReport(state, config, check)), [state, config, check])

  if (!file) {
    return (
      <section class="empty">
        <h1>No evaluation file yet</h1>
        <p>Add the answers from your evaluation form to get means, interpretations, and a Word or Excel report.</p>
        <button class="large primary" onClick={() => goTo(QUALIFY)}>Add files</button>
      </section>
    )
  }
  const setUse = (column: number, value: string) => setConfig((c) => {
    const columns = { ...c.columns }
    delete columns[column]
    if (value === 'comment') columns[column] = { use: 'comment' }
    else if (value) columns[column] = { use: 'rating', scale: value }
    return { ...c, columns }
  })
  const text = (kind: string) => project.design.fields.find((f) => f.kind === kind)?.text ?? ''
  const info = { title: text('event'), date: text('date') }
  const hasComments = !!report?.comments.length
  const save = async (kind: 'Word' | 'Excel') => {
    setStatus('Preparing the file...')
    try {
      const blob = await (kind === 'Word' ? runJob('buildWord', [report!, info]) : runJob('buildExcel', [reportSheets(report!, info)])).result
      const name = `${info.title.trim() ? safeFileName(info.title) : 'seminar'} - evaluation report.${kind === 'Word' ? 'docx' : 'xlsx'}`
      download(blob, name)
      setStatus(`Downloaded "${name}".`)
    } catch (e) {
      setStatus((e as Error).message)
    }
  }
  const ready = report && Object.keys(config.columns).length > 0 && (!hasComments || read)

  return (
    <>
      <PageHead title="Evaluation report" text="Choose the questions, check the figures, then download an editable report without names or emails." />
      <section>
        <h2>Questions</h2>
        <p class="muted">Choose how to use each column. Name, email and time columns are never part of the report. Leave out any other column that identifies people.</p>
        <div class="scroll">
          <table>
            <thead><tr><th>Column</th><th>Example answers</th><th>Use as</th></tr></thead>
            <tbody>
              {file.columns.map((title, c) => {
                if (file.identity.includes(c)) return null
                const use = config.columns[c]
                return (
                  <tr key={c}>
                    <td>{title}</td>
                    <td class="muted">{[...new Set(file.records.map((r) => r.cells[c]!.trim()).filter(Boolean))].slice(0, 3).map((v) => v.slice(0, 60)).join(' | ') || '(empty)'}</td>
                    <td>
                      <select aria-label={`Use of ${title}`} value={!use ? '' : use.use === 'comment' ? 'comment' : use.scale} onChange={(e) => setUse(c, e.currentTarget.value)}>
                        <option value="">Leave out</option>
                        {config.scales.map((s) => <option key={s.id} value={s.id}>Rating: {s.name}</option>)}
                        <option value="comment">Comment</option>
                      </select>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>Rating scales</h2>
        {config.scales.map((s) => (
          <ScaleEditor key={s.id} scale={s} onChange={(c) => setScale(s.id, c)}
            onRemove={config.scales.length > 1 && !used.has(s.id) ? () => setConfig((c) => ({ ...c, scales: c.scales.filter((x) => x.id !== s.id) })) : undefined} />
        ))}
        <button onClick={() => setConfig((c) => ({ ...c, scales: [...c.scales, defaultScale(`scale-${Date.now()}`, `Scale ${c.scales.length + 1}`)] }))}>Add another scale</button>
        {problems.map((p) => <p key={p} role="alert" class="error">{p}</p>)}
      </section>

      {report && (
        <section>
          <h2>Results</h2>
          <table class="facts"><tbody>{responseLines(report).map(([label, value]) => <tr key={label}><td>{label}</td><td>{value}</td></tr>)}</tbody></table>
          {state.files.a && !check.anonymous && (
            <label class="inline">
              <input type="checkbox" checked={config.includeUnmatched} onChange={(e) => { const includeUnmatched = e.currentTarget.checked; setConfig((c) => ({ ...c, includeUnmatched })) }} />{' '}
              Also count evaluations not matched to an attendee
            </label>
          )}
          {check.pendingEvaluations.length > 0 && <p class="warning">Some evaluations still need review and are not counted. <button onClick={() => goTo(QUALIFY)}>Go to review</button></p>}

          {report.scales.map(({ scale, questions, overall, overallInterpretation }) => (
            <div key={scale.id}>
              <h3>{scale.name} ({scale.min} to {scale.max})</h3>
              <div class="scroll">
                <table>
                  <thead><tr><th>Question</th>{questions[0]!.counts.map((_, i) => <th key={i} class="num">{scale.min + i}</th>)}<th class="num">Valid</th><th class="num">Blank</th><th class="num">Mean</th><th>Interpretation</th></tr></thead>
                  <tbody>
                    {questions.map((q) => (
                      <tr key={q.column}><td>{q.question}</td>{q.counts.map((n, i) => <td key={i} class="num">{n}</td>)}<td class="num">{q.valid}</td><td class="num">{q.blank}</td><td class="num"><strong>{show(q.mean)}</strong></td><td>{q.interpretation}</td></tr>
                    ))}
                    <tr><th>Mean of question means</th><td colSpan={questions[0]!.counts.length + 2} /><th class="num">{show(overall)}</th><th>{overallInterpretation}</th></tr>
                  </tbody>
                </table>
              </div>
              {questions.filter((q) => q.invalid.length).map((q) => (
                <Invalid key={q.column} title={q.question} invalid={q.invalid} scale={scale} onMap={(word, value) => setScale(scale.id, { words: [...scale.words, { text: word, value }] })} />
              ))}
            </div>
          ))}
          {report.comments.map((c) => (
            <details key={c.question}><summary>{c.question} ({c.answers.length})</summary><ul>{c.answers.map((a, i) => <li key={i} class="pre">{a}</li>)}</ul></details>
          ))}

          <h3>Download</h3>
          <p class="muted">The report leaves out names and emails. It uses the event title and date from the Design page.</p>
          {!Object.keys(config.columns).length && <p class="error">Choose at least one question above.</p>}
          {hasComments && (
            <label class="inline">
              <input type="checkbox" checked={read} onChange={(e) => setRead(e.currentTarget.checked)} /> I read the comments. {COMMENT_NOTICE}
            </label>
          )}
          <div class="row">
            <button class="primary" disabled={!ready} onClick={() => save('Word')}>Word report</button>
            <button disabled={!ready} onClick={() => save('Excel')}>Excel report</button>
          </div>
          <p role="status">{status}</p>
        </section>
      )}
    </>
  )
}

function Invalid({ title, invalid, scale, onMap }: { title: string; invalid: { rec: { row: number }; value: string }[]; scale: Scale; onMap: (word: string, value: number) => void }) {
  const groups = new Map<string, number[]>()
  for (const { rec, value } of invalid) groups.set(value, [...(groups.get(value) ?? []), rec.row])
  return (
    <div class="warning">
      Not counted in "{title}":
      <ul>
        {[...groups].slice(0, 20).map(([value, rows]) => (
          <li key={value}>
            "{value.slice(0, 80)}" in {rows.length === 1 ? 'row' : 'rows'} {rows.slice(0, 10).join(', ')}{rows.length > 10 ? '...' : ''}{' '}
            {/* A plain number outside the scale is an error, not a wording to translate. */}
            {!/^-?[\d.]+$/.test(value) && (
              <select aria-label={`Value for "${value}"`} value="" onChange={(e) => e.currentTarget.value && onMap(value, Number(e.currentTarget.value))}>
                <option value="">Counts as...</option>
                {Array.from({ length: scale.max - scale.min + 1 }, (_, i) => <option key={i} value={scale.min + i}>{scale.min + i}</option>)}
              </select>
            )}
          </li>
        ))}
      </ul>
      {groups.size > 20 && <p>And {groups.size - 20} more different values.</p>}
    </div>
  )
}

function ScaleEditor({ scale, onChange, onRemove }: { scale: Scale; onChange: (c: Partial<Scale>) => void; onRemove?: () => void }) {
  const whole = (value: number, set: (n: number) => void, label: string) => (
    <input type="number" step={1} min={0} max={100} value={value} aria-label={label}
      onChange={(e) => { const n = e.currentTarget.valueAsNumber; if (Number.isInteger(n) && n >= 0 && n <= 100) set(n); else e.currentTarget.value = String(value) }} />
  )
  const limits = (min: number, max: number) =>
    onChange({ min, max, ranges: max > min && max - min <= 20 ? defaultRanges(min, max) : scale.ranges })
  const setWord = (i: number, change: Partial<Scale['words'][number]>) => onChange({ words: scale.words.map((w, j) => (j === i ? { ...w, ...change } : w)) })
  const setRange = (i: number, change: Partial<Scale['ranges'][number]>) => onChange({ ranges: scale.ranges.map((r, j) => (j === i ? { ...r, ...change } : r)) })
  const bound = (i: number, end: 'from' | 'to') => (
    <input value={show(scale.ranges[i]![end])} inputMode="decimal" aria-label={`Range ${i + 1} ${end}`}
      onChange={(e) => { const n = toHundredths(e.currentTarget.value); if (n !== null) setRange(i, { [end]: n }); e.currentTarget.value = show(n ?? scale.ranges[i]![end]) }} />
  )
  return (
    <details class="scale">
      <summary>{scale.name} ({scale.min} to {scale.max})</summary>
      <div class="row">
        <label>Name <input value={scale.name} onChange={(e) => onChange({ name: e.currentTarget.value.trim() || scale.name })} /></label>
        <label>Lowest {whole(scale.min, (n) => limits(n, scale.max), 'Lowest rating')}</label>
        <label>Highest {whole(scale.max, (n) => limits(scale.min, n), 'Highest rating')}</label>
        {onRemove && <button onClick={onRemove}>Remove this scale</button>}
      </div>
      <p class="muted">Changing the lowest or highest rating resets the ranges below. Ratings are whole numbers; anything else is flagged.</p>
      <div class="split">
        <div class="lines">
          <h3>Text answers</h3>
          {scale.words.map((w, i) => (
            <div key={i} class="row nowrap">
              <input value={w.text} aria-label={`Text answer ${i + 1}`} onChange={(e) => setWord(i, { text: e.currentTarget.value })} />
              {whole(w.value, (value) => setWord(i, { value }), `Value of text answer ${i + 1}`)}
              <button class="slim" aria-label={`Remove ${w.text}`} onClick={() => onChange({ words: scale.words.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          ))}
          <button onClick={() => onChange({ words: [...scale.words, { text: 'New answer', value: scale.min }] })}>Add text answer</button>
        </div>
        <div class="lines">
          <h3>Interpretation of the mean</h3>
          {scale.ranges.map((r, i) => (
            <div key={i} class="row nowrap">
              {bound(i, 'from')} {bound(i, 'to')}
              <input value={r.label} aria-label={`Range ${i + 1} label`} onChange={(e) => setRange(i, { label: e.currentTarget.value })} />
              <button class="slim" aria-label={`Remove range ${i + 1}`} onClick={() => onChange({ ranges: scale.ranges.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          ))}
          <button onClick={() => onChange({ ranges: [...scale.ranges, { from: scale.max * 100, to: scale.max * 100, label: 'New range' }] })}>Add range</button>
        </div>
      </div>
    </details>
  )
}
