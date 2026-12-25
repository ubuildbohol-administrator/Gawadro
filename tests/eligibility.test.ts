import { describe, expect, test } from 'vitest'
import { bucketRows, decide, emptyCheck, inSync, runCheck, setFile, syncAttendees, type CheckState, type Link } from '../src/core/eligibility'
import { compareNames, emailKey, parseName, similarNames, type FileId } from '../src/core/match'
import { toRecords } from '../src/core/table'

type Row = [name: string, email?: string, time?: string]
const file = (id: FileId, rows: Row[]) =>
  toRecords([['Name', 'Email', 'Timestamp'], ...rows.map((r) => [r[0], r[1] ?? '', r[2] ?? ''])], 1, { name: { mode: 'full', full: 0 }, email: 1, time: 2 }, id, `${id}.csv`).file
const state = (r: Row[] | null, a: Row[] | null, e: Row[] | null = null, rule: CheckState['rule'] = 'attendance'): CheckState => ({
  ...emptyCheck(), rule, files: { r: r && file('r', r), a: a && file('a', a), e: e && file('e', e) },
})
const links = (s: CheckState, kind: Link['kind']) => runCheck(s).links.filter((l) => l.kind === kind)
const brief = (s: CheckState, kind: Link['kind']) => links(s, kind).map((l) => `${l.source.id} ${l.status} ${l.target?.id ?? '-'}`)
const compare = (a: string, b: string) => compareNames(parseName(a), parseName(b))

describe('compatible names', () => {
  test.each([
    ['Dela Cruz, Juan', 'Juan dela Cruz', 'same'],
    ['Ma. Teresa Reyes', 'Maria Teresa Reyes', 'same'],
    ['Niño Peña', 'NINO PENA', 'same'],
    ['Juan P. dela Cruz', 'Juan dela Cruz', 'same'],
    ['Juan P. dela Cruz', 'Juan Perez dela Cruz', 'same'],
    ['Juan Perez Cruz', 'Juan Santos Cruz', 'different'],
    ['Juan Cruz', 'Juan dela Cruz', 'different'], // another surname
    ['Ana Santos', 'Ana Reyes-Santos', 'different'],
    ['Ana Reyes Santos', 'Ana Reyes-Santos', 'same'],
    ['Pedro Santos Jr.', 'Pedro Santos Sr.', 'conflict'],
    ['Pedro Santos Jr.', 'Pedro Santos Junior', 'same'],
    ['Pedro Santos Jr.', 'Pedro Santos', 'suffix'],
    ['Pedro Jr. Santos', 'Pedro Santos Jr.', 'same'], // suffix typed in the first-name column
    ['Pedro Santos II', 'Pedro Santos III', 'conflict'],
    ['Juan V. Cruz', 'Juan Cruz', 'same'],
    ['', 'Ana', 'missing'],
  ])('%j / %j: %s', (a, b, expected) => {
    expect(compare(a, b)).toBe(expected)
    expect(compare(b, a)).toBe(expected)
  })
  test('similar names are typing slips or swapped order', () => {
    const similar = (a: string, b: string) => similarNames(parseName(a), parseName(b))
    expect(similar('Ana Reyes', 'Ana Reyez')).toBe(true)
    expect(similar('Reyes Ana', 'Ana Reyes')).toBe(true)
    expect(similar('Ana Reyes', 'Pedro Santos')).toBe(false)
    expect(similar('Pedro Santos Jr.', 'Pedro Santos Sr.')).toBe(false)
  })
  test('emails are only trimmed and lowercased', () => {
    expect(emailKey(' Ana.Reyes+x@Example.com ')).toBe('ana.reyes+x@example.com')
    expect(emailKey('N/A')).toBe('')
  })
})

describe('matching table', () => {
  test('same email + compatible name: automatic', () => {
    expect(brief(state([['Juan P. dela Cruz', 'j@x.ph']], [['DELA CRUZ, JUAN', ' J@X.PH ']]), 'reg')).toEqual(['a2 auto r2'])
  })
  test('same email, different names: review as a shared email', () => {
    const [link] = links(state([['Ana Reyes', 'family@x.ph']], [['Ben Reyes', 'family@x.ph']]), 'reg')
    expect(link).toMatchObject({ status: 'review', exact: false })
    expect(link!.reason).toMatch(/shared/)
  })
  test('a family sharing one email still matches by name', () => {
    const f: Row[] = [['Ana Reyes', 'family@x.ph'], ['Ben Reyes', 'family@x.ph']]
    expect(brief(state(f, [f[1]!, f[0]!]), 'reg')).toEqual(['a2 auto r3', 'a3 auto r2'])
  })
  test('same name, different or missing email: review', () => {
    expect(links(state([['Ana Reyes', 'ana@x.ph']], [['Ana Reyes', 'aan@x.ph']]), 'reg')[0]).toMatchObject({ status: 'review', exact: false })
    expect(links(state([['Ana Reyes', 'ana@x.ph']], [['Ana Reyes']]), 'reg')[0]).toMatchObject({ status: 'review', exact: true })
  })
  test('similar name only: suggestion, not blocking', () => {
    const s = state([['Ana Reyes', 'ana@x.ph']], [['Ana Reyez', 'other@x.ph']])
    expect(brief(s, 'reg')).toEqual(['a2 suggest -'])
    expect(runCheck(s).open).toBe(0)
  })
  test('several candidates: review, never exact', () => {
    const [link] = links(state([['Ana Reyes', 'a1@x.ph'], ['Ana Reyes', 'a2@x.ph']], [['Ana Reyes']]), 'reg')
    expect(link).toMatchObject({ status: 'review', exact: false })
    expect(link!.candidates.map((c) => c.group.id)).toEqual(['r2', 'r3'])
  })
  test('no candidate: walk-in still qualifies, registrant did not attend', () => {
    const s = state([['Ana Reyes', 'ana@x.ph']], [['Pedro Santos', 'p@x.ph']])
    const check = runCheck(s)
    expect(bucketRows(check, s, 'eligible').map((r) => r.name)).toEqual(['Pedro Santos'])
    expect(bucketRows(check, s, 'walkIn')).toHaveLength(1)
    expect(bucketRows(check, s, 'absent').map((r) => r.name)).toEqual(['Ana Reyes'])
  })
  test('Jr. and Sr. never match without review; one-sided suffix goes to review even with the same email', () => {
    expect(brief(state([['Pedro Santos Sr.', '']], [['Pedro Santos Jr.', '']]), 'reg')).toEqual(['a2 none -'])
    expect(brief(state([['Pedro Santos Sr.', 'p@x.ph']], [['Pedro Santos Jr.', 'p@x.ph']]), 'reg')).toEqual(['a2 review -'])
    expect(brief(state([['Pedro Santos', 'p@x.ph']], [['Pedro Santos Jr.', 'p@x.ph']]), 'reg')).toEqual(['a2 review -'])
    const both: Row[] = [['Pedro Santos Jr.', 'p@x.ph'], ['Pedro Santos Sr.', 'p@x.ph']]
    expect(brief(state(both, [both[1]!, both[0]!]), 'reg')).toEqual(['a2 auto r3', 'a3 auto r2'])
  })
  test('one record is never matched to two people', () => {
    let s = state([['Ana Reyes']], [['Ana Reyes', 'a@x.ph'], ['Ana Reyes', 'b@x.ph']])
    expect(brief(s, 'repeatA')).toEqual(['a3 review -'])
    expect(links(s, 'reg').every((l) => l.status === 'review' && !l.exact)).toBe(true)
    const pick = (kind: Link['kind'], id: string) => links(s, kind).find((l) => l.source.id === id)!
    s = decide(s, pick('repeatA', 'a3'), null)
    s = decide(s, pick('reg', 'a2'), 'r2')
    expect(brief(s, 'reg')).toEqual(['a2 confirmed r2', 'a3 none -'])
    s = decide(s, pick('reg', 'a3'), 'r2') // forced by hand
    expect(brief(s, 'reg')).toEqual(['a2 confirmed r2', 'a3 review -'])
    const all = runCheck(s).people.flatMap((p) => p.r.map((r) => r.id))
    expect(new Set(all).size).toBe(all.length)
  })
  test('results do not depend on row order', () => {
    const r: Row[] = [['Ana Reyes', 'ana@x.ph'], ['Ben Cruz', 'ben@x.ph'], ['Cora Diaz', 'cora@x.ph']]
    const a: Row[] = [['Ana Reyes', 'ana@x.ph'], ['Benn Cruz', 'x@x.ph'], ['Cora Diaz', '']]
    const outcome = (s: CheckState) => links(s, 'reg').map((l) => `${l.source.recs[0]!.name} ${l.status}`).sort()
    expect(outcome(state(r, a))).toEqual(outcome(state([...r].reverse(), [...a].reverse())))
  })
})

test('repeated attendance rows become one person, and can be split', () => {
  let s = state(null, [['Ana Reyes', 'ana@x.ph'], ['ANA REYES', 'ana@x.ph'], ['Ana Reyes']])
  const check = runCheck(s)
  expect(brief(s, 'repeatA')).toEqual(['a3 auto a2', 'a4 review -'])
  expect(check.people).toHaveLength(2)
  s = decide(s, check.links.find((l) => l.source.id === 'a4')!, 'a3') // any row of the group works
  expect(runCheck(s).people.map((p) => p.a.length)).toEqual([3])
  s = decide(s, check.links.find((l) => l.source.id === 'a3')!, null)
  expect(runCheck(s).people.length).toBe(2)
})

test('evaluation: attendance+evaluation rule, repeats, strays, and email-only forms', () => {
  const s = state(
    [['Ana Reyes', 'ana@x.ph'], ['Ben Cruz', 'ben@x.ph'], ['Cora Diaz', 'cora@x.ph']],
    [['Ana Reyes', 'ana@x.ph'], ['Ben Cruz', 'ben@x.ph']],
    [
      ['Ana Reyes', 'ana@x.ph', '2026-03-03 10:00:00'],
      ['Ana Reyes', 'ana@x.ph', '2026-03-03 09:00:00'],
      ['Cora Diaz', 'cora@x.ph'], ['Dan Uy', 'dan@x.ph'], ['', 'ben@x.ph'],
    ],
    'both',
  )
  const check = runCheck(s)
  expect(brief(s, 'eval')).toEqual(['e2 auto a2', 'e3 auto a2', 'e4 auto r4', 'e5 none -', 'e6 review -'])
  expect(check.people[0]).toMatchObject({ evaluation: { id: 'e2' }, eligible: true }) // latest by time, not by row
  expect(check.people[1]).toMatchObject({ pending: true, eligible: false })
  expect(links(s, 'eval')[4]!.exact).toBe(true)
  expect(bucketRows(check, s, 'strayEvaluation').map((r) => r.name)).toEqual(['Cora Diaz', 'Dan Uy'])
  const done = decide(s, links(s, 'eval')[4]!, 'a3')
  expect(bucketRows(runCheck(done), done, 'eligible')).toHaveLength(2)
  expect(runCheck({ ...s, chosen: ['e3'] }).people[0]!.evaluation!.id).toBe('e3')
})

test('an evaluation email finds the person through the registration record', () => {
  let s = state([['Ana Reyes', 'ana@x.ph']], [['Ana Reyes']], [['A. Reyes', 'ana@x.ph']], 'both')
  s = decide(s, links(s, 'reg')[0]!, 'r2')
  expect(links(s, 'eval')[0]).toMatchObject({ status: 'review', target: null })
  expect(links(s, 'eval')[0]!.candidates[0]!.group.id).toBe('a2')
})

test('unclear day/month order falls back to the last row; clear order is used', () => {
  const pick = (t1: string, t2: string, t3 = '') =>
    runCheck(state(null, [['Ana', 'a@x.ph']], [['Ana', 'a@x.ph', t1], ['Ana', 'a@x.ph', t2], ['Zed', 'z@x.ph', t3]])).people[0]!.evaluation!.id
  expect(pick('4/3/2026 10:00', '3/4/2026 10:00')).toBe('e3')
  expect(pick('4/3/2026 10:00', '3/4/2026 10:00', '3/25/2026 1:00')).toBe('e2') // month first
  expect(pick('3/3/2026 1:00 PM', '3/3/2026 11:00 AM', '3/25/2026')).toBe('e2')
})

test('excluding a review record unblocks export and withholds the certificate', () => {
  const s = state([['Ana Reyes', 'ana@x.ph']], [['Ana Reyes']])
  const out = { ...s, excluded: ['a2'] }
  expect(runCheck(s).open).toBe(1)
  expect(runCheck(out).open).toBe(0)
  expect(bucketRows(runCheck(out), out, 'eligible')).toEqual([])
  expect(bucketRows(runCheck(out), out, 'attended')).toHaveLength(1) // still counted as attended
})

test('certificate list: names from registration, keeps edits, and notices changes', () => {
  let s = state([['Juan P. Dela Cruz', 'j@x.ph']], [['juan cruz jr', 'w@x.ph'], ['JUAN DELA CRUZ', 'j@x.ph']])
  const first = syncAttendees([], runCheck(s))
  expect(first.attendees.map((a) => [a.name, a.source, a.link])).toEqual([
    ['Juan Cruz Jr', 'a.csv row 2', 'a2'], ['Juan P. Dela Cruz', 'r.csv row 2', 'a3'],
  ])
  const edited = first.attendees.map((a) => (a.link === 'a2' ? { ...a, name: 'Juan Cruz Jr.' } : a))
  const pasted = { ...edited[0]!, id: 99, link: null, name: 'Guest' }
  expect(inSync(edited, runCheck(s))).toBe(true)
  s = { ...s, excluded: ['a3'] }
  expect(inSync(edited, runCheck(s))).toBe(false)
  const next = syncAttendees([...edited, pasted], runCheck(s))
  expect(next).toMatchObject({ added: 0, removed: 1 })
  expect(next.attendees.map((a) => a.name)).toEqual(['Juan Cruz Jr.', 'Guest'])
})

test('replacing a file drops only the decisions about it', () => {
  let s = state([['Ana Reyes', 'x@x.ph']], [['Ana Reyes'], ['Ana Reyes', 'b@x.ph']])
  s = { ...s, decisions: { 'a3:repeatA': null, 'a2:reg': 'r2', 'a3:reg': null }, excluded: ['a3'] }
  expect(setFile(s, 'r', null)).toMatchObject({ decisions: { 'a3:repeatA': null }, excluded: ['a3'] })
  expect(Object.keys(setFile(s, 'r', null).decisions)).toHaveLength(1)
  expect(setFile(s, 'a', null)).toMatchObject({ decisions: {}, excluded: [] })
})

test('1000 unrelated records per file are matched quickly', () => {
  const people = (tag: string): Row[] => Array.from({ length: 1000 }, (_, i) => [`${tag}${i.toString(36)} Fake${(i * 7919).toString(36)}`, `${tag}${i}@x.ph`])
  const started = performance.now()
  runCheck(state(people('ana'), people('ben'), people('cora')))
  const ms = performance.now() - started
  console.log(`3 x 1000 unrelated records: ${Math.round(ms)} ms`)
  expect(ms).toBeLessThan(1500)
})
