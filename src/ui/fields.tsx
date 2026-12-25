import { useState } from 'preact/hooks'
import { addPlaceholders, BUILT_IN, placeholderName, tokenKey, usedTokens, type Design, type Field } from '../core/design'
import type { Attendee } from '../core/names'
import type { Commit } from './app'
import { filledLabel } from './labels'
import { DragButton } from './parts'

const IDEAS = ['Venue', 'Organizer', 'Hours', 'Topic', 'Award', 'Place', 'Position', 'School', 'Section', 'Team']
const HINTS: Record<string, string> = { Name: 'From your list of names', Event: 'Typed above', Date: 'Typed above', Role: 'Participant, Speaker and so on', Number: 'Given on the export page' }

/** Everything that fills itself in: details typed once, and values that differ per person. */
export function Fields({ design, attendees, commit, setField, onAdd, goToNames }: {
  design: Design
  attendees: Attendee[]
  commit: Commit
  setField: (f: Field, text: string) => void
  onAdd: (token: string, at?: { x: number; y: number }) => void
  goToNames: () => void
}) {
  const [name, setName] = useState('')
  const used = usedTokens(design)
  const isUsed = (n: string) => used.has(tokenKey(n))
  const setDesign = (change: (d: Design) => Design, key?: string) => commit((p) => ({ ...p, design: change(p.design) }), key)
  const create = (wanted: string) => {
    if (!wanted.trim()) return
    setDesign((d) => addPlaceholders(d, [placeholderName(wanted, d.placeholders.map((p) => p.name))]))
    setName('')
  }
  const remove = (gone: string) => commit((p) => ({
    ...p,
    design: { ...p.design, placeholders: p.design.placeholders.filter((x) => x.name !== gone) },
    attendees: p.attendees.map((a) => {
      if (!Object.hasOwn(a.extra, gone)) return a
      const { [gone]: _, ...extra } = a.extra
      return { ...a, extra }
    }),
  }))
  const people = attendees.filter((a) => a.include)
  const own = (n: string) => people.filter((a) => a.extra[n]).length
  const chip = (n: string, label: string) => <DragButton key={n} class="token" onPick={(at) => onAdd(n, at)}>{label}</DragButton>

  return (
    <>
      <section>
        <h2>Fill in the details</h2>
        <p class="muted">Type each one once. It fills in everywhere the certificate mentions it.</p>
        {(['event', 'date'] as const).map((kind) => {
          const f = design.fields.find((x) => x.kind === kind)!
          return (
            <label key={kind}>
              {kind === 'event' ? 'Event title' : 'Date'}
              <textarea class="short" rows={1} value={f.text} placeholder={kind === 'event' ? 'Community Leadership Seminar' : 'March 3 to 5, 2026'} onInput={(e) => setField(f, e.currentTarget.value)} />
            </label>
          )
        })}
        {[...design.placeholders].sort((a, b) => Number(isUsed(b.name)) - Number(isUsed(a.name))).map((p) => (
          <div key={p.name} class="blank">
            <label>
              {p.name}
              <input class="word" value={p.value} placeholder={own(p.name) ? 'For anyone without their own' : 'Same for everyone'}
                onInput={(e) => { const value = e.currentTarget.value; setDesign((d) => ({ ...d, placeholders: d.placeholders.map((x) => (x.name === p.name ? { ...x, value } : x)) }), `placeholder.${p.name}`) }} />
            </label>
            <div class="row mid">
              {chip(p.name, 'Add to certificate')}
              <span class="muted">{!isUsed(p.name) ? 'Not on the certificate yet' : own(p.name) ? `${own(p.name)} of ${people.length} people have their own` : ''}</span>
              <button class="link" aria-label={`Remove the field ${p.name}`} onClick={() => remove(p.name)}>Remove</button>
            </div>
          </div>
        ))}
        {design.placeholders.length > 0 && <p class="muted">Different for each person, like an award or a school? <button class="link" onClick={goToNames}>Set it on the Names page</button>, or keep that column when you import a spreadsheet.</p>}
      </section>
      <section>
        <h2>Add your own field</h2>
        <p class="muted">A field is a blank the app fills in, such as the venue or an award.</p>
        <form class="row nowrap" onSubmit={(e) => { e.preventDefault(); create(name) }}>
          <input aria-label="Name of the new field" placeholder="Field name" maxLength={40} value={name} onInput={(e) => setName(e.currentTarget.value)} />
          <button disabled={!name.trim()}>Create</button>
        </form>
        <div class="chips" role="group" aria-label="Field ideas">
          {IDEAS.filter((i) => !design.placeholders.some((p) => tokenKey(p.name) === tokenKey(i))).map((i) => <button key={i} onClick={() => create(i)}>{i}</button>)}
        </div>
      </section>
      <section>
        <h2>Put a field on the certificate</h2>
        <p class="muted">Click one to add it, or drag it to the exact spot.</p>
        <ul class="tokens">{BUILT_IN.map((n) => <li key={n}>{chip(n, filledLabel(n))} <span class="muted">{HINTS[n]}</span></li>)}</ul>
      </section>
    </>
  )
}
