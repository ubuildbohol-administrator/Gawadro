import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { checkText, fitNames } from '../core/check'
import { artHeight, assignNumbers, eventText, layersOf, pageSize, recipientOf, shownFields, tokensIn, usesNumbers, type Recipient } from '../core/design'
import { inSync, type Check } from '../core/eligibility'
import { safeFileName } from '../core/filenames'
import { findIssues, ROLES } from '../core/names'
import type { Project } from '../core/project'
import type { ExportMode } from '../pdf/build'
import { runJob, type Job } from '../worker/client'
import { QUALIFY, type Commit } from './app'
import { download, fontsFor, useBackgroundUrl, type LoadedFonts } from './assets'
import { filledLabel, itemNames } from './labels'
import { ROLE_LABELS } from './names'
import { PageHead } from './parts'
import { Preview } from './preview'

export function ExportStep({ project, check, commit, fonts, goTo }: { project: Project; check: Check; commit: Commit; fonts: LoadedFonts | null; goTo: (step: number) => void }) {
  const { attendees, design } = project
  const background = useBackgroundUrl(design.background)
  const [accepted, setAccepted] = useState('')
  const [previewId, setPreviewId] = useState<number | null>(null)

  const fits = useMemo(() => fonts && fitNames(design, attendees, fonts.metrics), [design, attendees, fonts])
  const issues = useMemo(() => findIssues(attendees), [attendees])
  const textChecks = useMemo(() => {
    if (!fonts) return []
    const people = attendees.filter((a) => a.include).map((a) => recipientOf(design, a))
    const roles = ROLES.filter((r) => people.some((p) => p.role === r))
    return shownFields(design).filter((f) => f.kind !== 'name').flatMap((field) => {
      // Roles that share the participant wording are covered by one message.
      const own = roles.filter((r) => field.kind !== 'number' && field.byRole[r] !== undefined)
      const groups = [{ role: null, who: people.filter((p) => !own.includes(p.role)) }, ...own.map((role) => ({ role, who: people.filter((p) => p.role === role) }))]
      return groups.filter((g) => g.who.length).map(({ role, who }) => ({ field, role, total: who.length, check: checkText(design, field, who, fonts.metrics[field.font]) }))
    })
  }, [design, attendees, fonts])
  if (!fonts || !fits) return <p>Loading fonts...</p>

  const included = attendees.filter((a) => a.include)
  const count = (kind: string) => included.filter((a) => issues.get(a.id)?.some((i) => i.kind === kind)).length
  const list = (names: string[]) => `${names.slice(0, 5).join('; ')}${names.length > 5 ? `; and ${names.length - 5} more` : ''}`

  const linked = attendees.some((a) => a.link !== null)
  const blockers: { text: string; step: number; go: string }[] = []
  const block = (text: string, step = 0, go = 'Go to names') => blockers.push({ text, step, go })
  if (check.open) block(`Records that still need review: ${check.open}. Decide each one, or exclude them.`, QUALIFY, 'Go to review')
  else if (linked && !inSync(attendees, check)) block('Who qualifies has changed since the certificate list was made. Update the list first.', QUALIFY, 'Go to the update button')
  if (!included.length) block('No names are included.')
  if (count('missing')) block(`Records with no name: ${count('missing')}. Fill them in or exclude them.`)

  const numbered = usesNumbers(design)
  const unnumbered = numbered ? included.filter((a) => a.number === null).length : 0

  const warnings: string[] = []
  const warnNames = (title: string, names: string[]) => names.length && warnings.push(`${title} (${names.length}): ${list(names)}`)
  warnNames('Too long, even at the smallest size', fits.filter((f) => f.layout.overflow).map((f) => f.attendee.name))
  warnNames('Has characters this font cannot print', fits.filter((f) => f.missing.length).map((f) => `${f.attendee.name} [${f.missing.join(' ')}]`))
  warnNames('Runs off the page', fits.filter((f) => f.offPage).map((f) => f.attendee.name))
  if (project.check.files.a && !linked) warnings.push('An attendance file is loaded, but these names did not come from the eligibility check.')
  if (linked && attendees.some((a) => a.include && a.link === null)) warnings.push(`Names added by hand, not from the eligibility check: ${included.filter((a) => a.link === null).length}.`)
  if (count('duplicate')) warnings.push(`Records that share a name with another: ${count('duplicate')}. Each will get its own certificate.`)
  if (count('lastFirst')) warnings.push(`Names that seem to have the last name first: ${count('lastFirst')}.`)
  if (count('garbled')) warnings.push(`Names with letters that look wrong: ${count('garbled')}.`)
  const roles = ROLES.filter((r) => included.some((a) => a.role === r))
  const samples: string[] = []
  const gaps: string[] = []
  const blanks = new Map<string, Map<Recipient, true>>()
  const { width, height } = pageSize(design.page)
  const visible = layersOf(design).filter((l) => !l.hidden)
  const shownIds = new Set(visible.map((l) => l.id))
  const itemName = itemNames(design)
  const names = (people: Recipient[]) => people.map((p) => p.name)
  for (const { field, role, check: c, total } of textChecks) {
    const label = `${itemName.get(field.id)}${role ? ` (${ROLE_LABELS[role]})` : ''}`
    // Names are only listed when the problem is not the same for everyone.
    const warn = (text: string, people: Recipient[]) => people.length && (people.length < total || c.versions > 1 ? warnNames(`${label} ${text}`, names(people)) : warnings.push(`${label} ${text}.`))
    // Text left empty by a blank placeholder is covered by the message about that placeholder.
    const blank = new Set(c.blank.flatMap((b) => b.people))
    const empty = c.empty.filter((p) => !blank.has(p))
    if (field.kind !== 'number' && empty.length) {
      if (empty.length === total) warnings.push(`${label} is empty, so nothing will print there.`)
      else warnNames(`${label} is empty`, names(empty))
    }
    if (c.sample) samples.push(label)
    warn('is too long for its box', c.overflow)
    warn('runs off the page', c.offPage)
    if (c.missing.length) warnings.push(`${label} has characters its font cannot print: ${c.missing.join(' ')}`)
    for (const name of c.unknown) warnings.push(`${label} has {${name}} in it, which the app cannot fill in, so it prints exactly like that.`)
    for (const { name, people } of c.blank) if (name !== 'Number') blanks.set(name, new Map([...(blanks.get(name) ?? []), ...people.map((p) => [p, true] as const)]))
  }
  for (const [name, people] of blanks) {
    if (people.size === included.length) gaps.push(filledLabel(name))
    else warnNames(`${name} is not filled in for some people, so their certificate has a gap there`, names([...people.keys()]))
  }
  if (gaps.length) warnings.push(`Not filled in yet: ${gaps.join(', ')}. The certificate has a gap there. Type ${gaps.length > 1 ? 'them' : 'it'} under Design, Fields.`)
  if (samples.length) warnings.push(`Still the sample wording: ${samples.join(', ')}. Type the real one under Design, or remove it.`)
  if (!visible.some((l) => design.fields.some((f) => f.id === l.id && (f.kind === 'name' || tokensIn(f.text).includes('name'))))) warnings.push('The attendee name is hidden, so certificates will not say who they are for.')
  const slots = design.art.filter((a) => a.kind === 'slot' && shownIds.has(a.id))
  if (slots.length) warnings.push(`No picture added yet, so nothing prints there: ${slots.map((a) => itemName.get(a.id)).join(', ')}.`)
  for (const role of roles) {
    if (role !== 'participant' && !design.fields.some((f) => f.byRole[role] !== undefined)) warnings.push(`${ROLE_LABELS[role]} certificates use the participant wording.`)
  }
  for (const [label, { x, y, w }, h] of [
    ...design.signatures.filter((s) => shownIds.has(s.id)).map((s) => [`Picture "${s.fileName}"`, s, (s.w * s.height) / s.width] as const),
    ...design.art.filter((a) => shownIds.has(a.id)).map((a) => [itemName.get(a.id)!, a, artHeight(a)] as const),
  ]) {
    if (x < 0 || y < 0 || x + w > width || y + h > height) warnings.push(`${label} runs off the page.`)
  }
  // Tied to the exact warnings: any new problem needs a new confirmation.
  const signature = JSON.stringify(warnings)
  const ready = !blockers.length && !unnumbered && (!warnings.length || accepted === signature)
  const shown = fits.find((f) => f.attendee.id === previewId) ?? fits[0]

  if (!attendees.length) {
    return (
      <section class="empty">
        <h1>No certificates to export yet</h1>
        <p>{check.open ? blockers[0]!.text : project.check.files.a ? 'Put the eligible people on the certificate list first.' : 'Add the people who get one, then come back here to check and download them.'}</p>
        <button class="large primary" onClick={() => goTo(project.check.files.a || check.open ? QUALIFY : 0)}>{check.open ? 'Go to review' : project.check.files.a ? 'Go to the eligible list' : 'Add names'}</button>
      </section>
    )
  }

  return (
    <>
      <PageHead title="Check and export" text="Look at the longest names first. If they fit, the rest will too." />
      <div class="designer">
        <div class="stack">
          {shown && <Preview design={design} who={recipientOf(design, shown.attendee)} fonts={fonts} backgroundUrl={background.url} />}
          <section>
            <h2>Longest names</h2>
            <p class="muted">Select one to preview it.</p>
            <table>
              <thead><tr><th>Name</th><th>Prints at</th><th>Fit</th></tr></thead>
              <tbody>
                {fits.slice(0, 10).map((f) => (
                  <tr key={f.attendee.id}>
                    <td><button class="quiet" aria-pressed={f === shown} onClick={() => setPreviewId(f.attendee.id)}>{f.attendee.name || '(missing)'}</button></td>
                    <td>{f.layout.size} pt</td>
                    <td>{f.layout.overflow ? <span class="warning">Too long</span> : f.layout.shrunk ? 'Shrunk to fit' : 'Full size'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        <div class="panel sticky">
          <div>
            <p class="figure">{included.length}</p>
            <h2>{included.length === 1 ? 'certificate' : 'certificates'} to export</h2>
          </div>
          {included.length > 0 && <p class="muted">{roles.map((r) => `${ROLE_LABELS[r]}: ${included.filter((a) => a.role === r).length}`).join(', ')}{attendees.length > included.length && `. No certificate: ${attendees.length - included.length}`}</p>}
          {blockers.map((b) => <div key={b.text} role="alert" class="callout error"><span>{b.text}</span> <button onClick={() => goTo(b.step)}>{b.go}</button></div>)}
          {unnumbered > 0 && (
            <div role="alert" class="callout warning">
              <span>Certificates with no number yet: {unnumbered}.</span>{' '}
              <button disabled={blockers.length > 0} onClick={() => commit(assignNumbers)}>Give out numbers</button>
            </div>
          )}
          {warnings.length > 0 && (
            <div class="checks">
              <h3>Check these first</h3>
              <ul>{[...new Set(warnings)].map((w) => <li key={w}>{w}</li>)}</ul>
              <label class="inline">
                <input type="checkbox" checked={accepted === signature} onChange={(e) => setAccepted(e.currentTarget.checked ? signature : '')} />
                I checked these. Export anyway.
              </label>
            </div>
          )}
          <Exporter project={project} fonts={fonts} ready={ready} />
        </div>
      </div>
    </>
  )
}

/** Separate, so a progress update redraws only this part and not every measured text on the page. */
function Exporter({ project, fonts, ready }: { project: Project; fonts: LoadedFonts; ready: boolean }) {
  const { design } = project
  const [mode, setMode] = useState<ExportMode>('zip')
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [status, setStatus] = useState('')
  const job = useRef<Job<Blob> | null>(null)
  useEffect(() => () => job.current?.cancel(), [])

  const start = async () => {
    const included = project.attendees.filter((a) => a.include)
    setStatus('')
    setProgress([0, included.length])
    try {
      job.current = runJob('exportCertificates', [design, included.map((a) => recipientOf(design, a)), mode, fontsFor(design, fonts.bytes)], (d, t) => setProgress([d, t]))
      const blob = await job.current.result
      const event = eventText(design, 'event')
      const fileName = `${event.trim() ? safeFileName(event) : 'certificates'}.${mode === 'zip' ? 'zip' : 'pdf'}`
      download(blob, fileName)
      setStatus(`Done: ${included.length} certificates in "${fileName}" (${(blob.size / 1e6).toFixed(1)} MB). Check your downloads folder.${usesNumbers(design) ? ' Save the project too, so everyone keeps the same number.' : ''}`)
    } catch (e) {
      setStatus((e as Error).message)
    } finally {
      setProgress(null)
    }
  }

  return (
    <>
      <fieldset>
        <legend>Format</legend>
        <label class="inline"><input type="radio" name="mode" checked={mode === 'zip'} onChange={() => setMode('zip')} /><span>ZIP of separate PDFs<small>One file per person, named after them.</small></span></label>
        <label class="inline"><input type="radio" name="mode" checked={mode === 'combined'} onChange={() => setMode('combined')} /><span>One combined PDF<small>One page per person, ready to print.</small></span></label>
        <label class="inline"><input type="radio" name="mode" checked={mode === 'two'} onChange={() => setMode('two')} /><span>Two certificates per A4 page<small>Half size, to cut in half. Saves paper.</small></span></label>
      </fieldset>
      <div class="row">
        <button class="large primary" disabled={!ready || !!progress} onClick={start}>Export</button>
        {progress && <button onClick={() => job.current?.cancel()}>Cancel</button>}
      </div>
      {progress && <label>Certificate {progress[0]} of {progress[1]} <progress value={progress[0]} max={progress[1]} /></label>}
      <p role="status">{status}</p>
    </>
  )
}
