// Who attended, who evaluated, who qualifies. A pure function of the files and the user's decisions.
import { compareNames, info, similarNames, whyMatch, type FileId, type Rec, type Why } from './match'
import { makeAttendee, type Attendee, fixName } from './names'
import { latest, parseTimes } from './times'

export interface SourceFile {
  fileName: string
  columns: string[]
  /** Columns holding the name, email or time. Never offered as report questions. */
  identity: number[]
  records: Rec[]
}
export type Kind = 'repeatR' | 'repeatA' | 'reg' | 'eval'
export interface CheckState {
  files: Record<FileId, SourceFile | null>
  rule: 'attendance' | 'both'
  /** "a5:reg" -> id of a record in the matched group, or null for "none of these". */
  decisions: Record<string, string | null>
  /** Record ids the user set aside: no certificate (attendance) or not used (evaluation). */
  excluded: string[]
  /** Evaluations picked by the user over the latest one. */
  chosen: string[]
}
export const emptyCheck = (): CheckState => ({ files: { r: null, a: null, e: null }, rule: 'attendance', decisions: {}, excluded: [], chosen: [] })

export type Status = 'auto' | 'confirmed' | 'rejected' | 'review' | 'suggest' | 'none' | 'excluded'
export interface Group {
  id: string
  recs: Rec[]
}
export interface Link {
  kind: Kind
  source: Group
  status: Status
  target: Group | null
  candidates: { group: Group; why: Why }[]
  reason: string
  /** One exact candidate that nobody else wants. Safe to offer in the bulk button, still never automatic. */
  exact: boolean
}
export interface Person {
  id: string
  r: Rec[]
  a: Rec[]
  e: Rec[]
  /** The one evaluation that counts. */
  evaluation: Rec | null
  name: string
  email: string
  nameFrom: string
  excluded: boolean
  pending: boolean
  eligible: boolean
}
export interface Check {
  links: Link[]
  people: Person[]
  /** Evaluations that belong to nobody on the other lists, one group per person. */
  strayEvaluations: Group[]
  pendingEvaluations: Rec[]
  /** The evaluation file has no usable name or email, so it cannot be tied to people. */
  anonymous: boolean
  open: number
}

const WHY: Record<Why, string> = {
  emailName: 'Same email and compatible name',
  suffix: 'Same email, but only one record has a suffix such as Jr.',
  noName: 'Same email, but one record has no name',
  sharedEmail: 'Same email, but different names. The email may be shared',
  sameName: 'Same name, but the email is different or missing',
  nameSuffix: 'Same name, but only one has a suffix, and the email is different or missing',
  similar: 'Similar name only',
}
export const whyText = (why: Why) => WHY[why]

const decisionFor = (source: Group, kind: Kind, decisions: CheckState['decisions']) => {
  const rec = source.recs.find((r) => `${r.id}:${kind}` in decisions)
  return rec && { target: decisions[`${rec.id}:${kind}`]! }
}
const holds = (g: Group, id: string) => g.recs.some((r) => r.id === id)

/** Finds groups by email or by first name + surname without comparing everyone with everyone. */
class Index {
  private map = new Map<string, Group[]>()
  constructor(groups: Group[] = []) {
    groups.forEach((g) => this.add(g, g.recs))
  }
  private keys(rec: Rec) {
    const { email, name } = info(rec)
    return [email && `@${email}`, name && `${name.first}|${name.last}`, name && `=${name.key}`].filter(Boolean) as string[]
  }
  add(group: Group, recs: Rec[]) {
    for (const key of recs.flatMap((r) => this.keys(r))) {
      const list = this.map.get(key)
      if (!list) this.map.set(key, [group])
      else if (!list.includes(group)) list.push(group)
    }
  }
  candidates(source: Group): Link['candidates'] {
    const found = new Set(source.recs.flatMap((r) => this.keys(r)).flatMap((k) => this.map.get(k) ?? []))
    return [...found].flatMap((group) => {
      const why = whyMatch(source.recs, group.recs)
      return why ? [{ group, why }] : []
    })
  }
}

const review = (kind: Kind, source: Group, candidates: Link['candidates'], reason?: string): Link => ({
  kind, source, status: 'review', target: null, candidates, exact: false,
  reason: reason ?? (candidates.length > 1 ? `${candidates.length} possible matches` : WHY[candidates[0]!.why]),
})

/** Joins repeated rows of one file. Later rows look for an earlier group. */
function findRepeats(kind: 'repeatR' | 'repeatA', records: Rec[], decisions: CheckState['decisions']): { groups: Group[]; links: Link[] } {
  const groups: Group[] = []
  const links: Link[] = []
  const index = new Index()
  for (const rec of records) {
    const source: Group = { id: rec.id, recs: [rec] }
    const decided = decisionFor(source, kind, decisions)
    // Different names on one list are different people, even with a shared email.
    const candidates = index.candidates(source).filter((c) => c.why !== 'sharedEmail')
    const same = candidates.filter((c) => c.why === 'emailName')
    const chosen = decided?.target ? groups.find((g) => holds(g, decided.target!)) : undefined
    const target = chosen ?? (!decided && same.length === 1 ? same[0]!.group : undefined)
    if (target) {
      links.push({ kind, source, status: chosen ? 'confirmed' : 'auto', target, candidates, exact: false, reason: chosen ? 'You matched these rows' : `Repeated row: ${WHY.emailName.toLowerCase()}` })
      target.recs.push(rec)
      index.add(target, [rec])
      continue
    }
    if (decided) links.push({ kind, source, status: 'rejected', target: null, candidates, exact: false, reason: 'You marked this as a separate person' })
    else if (candidates.length) {
      // Two registrations with one name only matter if someone attended, and that is reviewed later.
      const link = review(kind, source, candidates)
      links.push(kind === 'repeatR' ? { ...link, status: 'suggest' } : link)
    }
    groups.push(source)
    index.add(source, [rec])
  }
  return { groups, links }
}

/** Matches each source to at most one target. With shared=false a target can be used only once. */
function assign(kind: 'reg' | 'eval', sources: Group[], targets: Group[], decisions: CheckState['decisions'], shared: boolean): Link[] {
  const index = new Index(targets)
  const byId = new Map(targets.flatMap((t) => t.recs.map((r) => [r.id, t] as const)))
  const taken = new Set<Group>()
  const links = new Map<Group, Link>()
  const base = { kind, exact: false }

  // 1. The user's decisions come first.
  for (const source of sources) {
    const decided = decisionFor(source, kind, decisions)
    if (!decided) continue
    const target = decided.target === null ? null : byId.get(decided.target)
    if (target === undefined) continue
    if (target && !shared && taken.has(target)) {
      links.set(source, review(kind, source, [], 'You matched this to a record that is already matched to someone else'))
    } else if (target) {
      taken.add(target)
      links.set(source, { ...base, source, status: 'confirmed', target, candidates: [], reason: 'You matched these' })
    } else links.set(source, { ...base, source, status: 'rejected', target: null, candidates: index.candidates(source), reason: 'You said none of these match' })
  }
  const free = (source: Group) => index.candidates(source).filter((c) => shared || !taken.has(c.group))

  // 2. Same email and compatible name, with exactly one such record on both sides.
  const claims = new Map<Group, Group[]>()
  for (const source of sources) {
    if (links.has(source)) continue
    const strong = free(source).filter((c) => c.why === 'emailName')
    if (strong.length === 1) claims.set(strong[0]!.group, [...(claims.get(strong[0]!.group) ?? []), source])
  }
  for (const [target, claimants] of claims) {
    if (!shared && claimants.length > 1) {
      claimants.forEach((s) => links.set(s, review(kind, s, free(s), 'Several records match the same person')))
      continue
    }
    claimants.forEach((source) => links.set(source, { ...base, source, status: 'auto', target, candidates: [], reason: WHY.emailName }))
  }
  // Only after every claim is known, so the result does not depend on row order.
  for (const l of links.values()) if (l.status === 'auto') taken.add(l.target!)

  // 3. Everything else goes to review, a suggestion, or the exception list.
  const names = targets.map((t) => t.recs.map((r) => info(r).name))
  const wanted = new Map<Group, number>()
  for (const source of sources) {
    if (links.has(source)) continue
    const candidates = free(source)
    if (candidates.length) {
      links.set(source, review(kind, source, candidates))
      candidates.forEach((c) => wanted.set(c.group, (wanted.get(c.group) ?? 0) + 1))
      continue
    }
    const near = targets
      .filter((t, i) => (shared || !taken.has(t)) && source.recs.some((s) => names[i]!.some((n) => similarNames(info(s).name, n))))
      .slice(0, 10)
    links.set(source, {
      ...base, source, target: null, status: near.length ? 'suggest' : 'none',
      candidates: near.map((group) => ({ group, why: 'similar' })),
      reason: near.length ? WHY.similar : 'No matching record',
    })
  }
  for (const link of links.values()) {
    const only = link.candidates[0]
    if (link.status !== 'review' || link.candidates.length !== 1 || wanted.get(only!.group) !== 1) continue
    link.exact = only!.why === 'noName' || (only!.why === 'sameName' && isExact(link.source.recs, only!.group.recs))
  }
  return sources.map((s) => links.get(s)!)
}

/** Identical name after normalizing, and no contradicting emails. */
function isExact(as: Rec[], bs: Rec[]): boolean {
  const emails = (recs: Rec[]) => recs.some((r) => info(r).email)
  return !(emails(as) && emails(bs)) && as.some((a) => bs.some((b) => info(a).name?.key === info(b).name?.key && compareNames(info(a).name, info(b).name) === 'same'))
}

export function runCheck(state: CheckState): Check {
  const { files, decisions } = state
  const excluded = new Set(state.excluded)
  const has = (recs: Rec[]) => recs.some((r) => excluded.has(r.id))
  const reg = findRepeats('repeatR', files.r?.records ?? [], decisions)
  const att = findRepeats('repeatA', files.a?.records ?? [], decisions)
  const regLinks = files.r ? assign('reg', att.groups, reg.groups, decisions, false) : []

  const drafts = att.groups.map((g, i) => ({ id: g.id, a: g.recs, r: regLinks[i]?.target?.recs ?? [], e: [] as Rec[] }))
  const used = new Set(regLinks.map((l) => l.target))
  for (const g of reg.groups) if (!used.has(g)) drafts.push({ id: g.id, a: [], r: g.recs, e: [] })

  const evaluations = files.e?.records ?? []
  const anonymous = evaluations.length > 0 && evaluations.every((r) => !info(r).name && !info(r).email)
  const personGroups = drafts.map((d) => ({ id: d.id, recs: [...d.a, ...d.r] }))
  const active = anonymous ? [] : evaluations.filter((r) => !excluded.has(r.id))
  const evalLinks = assign('eval', active.map((r) => ({ id: r.id, recs: [r] })), personGroups, decisions, true)
  const draftOf = new Map(personGroups.map((g, i) => [g, drafts[i]!]))
  for (const l of evalLinks) if (l.target) draftOf.get(l.target)!.e.push(l.source.recs[0]!)

  const links = [...reg.links, ...att.links, ...regLinks, ...evalLinks]
  for (const r of anonymous ? [] : evaluations.filter((e) => excluded.has(e.id))) {
    links.push({ kind: 'eval', source: { id: r.id, recs: [r] }, status: 'excluded', target: null, candidates: [], reason: 'You set this evaluation aside', exact: false })
  }
  for (const l of links) if (l.status === 'review' && has(l.source.recs)) l.status = 'excluded'

  const pendingIds = new Set<string>()
  for (const l of links) {
    if (l.status !== 'review') continue
    if (l.kind !== 'eval') l.source.recs.forEach((r) => pendingIds.add(r.id))
    else if (state.rule === 'both') l.candidates.forEach((c) => c.group.recs.forEach((r) => pendingIds.add(r.id)))
  }

  const times = parseTimes(evaluations)
  const chosen = new Set(state.chosen)
  const people = drafts.map((d): Person => {
    const named = d.r.find((r) => r.name.trim()) ?? d.a.find((r) => r.name.trim()) ?? d.a[0] ?? d.r[0]!
    const evaluation = d.e.find((r) => chosen.has(r.id)) ?? latest(d.e, times)
    const isExcluded = has(d.a)
    const pending = [...d.a, ...d.r].some((r) => pendingIds.has(r.id))
    return {
      ...d, evaluation, pending, excluded: isExcluded,
      name: named.name,
      email: [...d.r, ...d.a].find((r) => r.email.trim())?.email ?? '',
      nameFrom: sourceText(files, named),
      eligible: d.a.length > 0 && !isExcluded && !pending && (state.rule === 'attendance' || evaluation !== null),
    }
  })

  const unplaced = evalLinks.filter((l) => !l.target && l.status !== 'review').flatMap((l) => l.source.recs)
  return {
    links, people, anonymous,
    strayEvaluations: findRepeats('repeatR', unplaced, {}).groups,
    pendingEvaluations: evalLinks.filter((l) => l.status === 'review').flatMap((l) => l.source.recs),
    open: links.filter((l) => l.status === 'review').length,
  }
}

export const sourceText = (files: CheckState['files'], rec: Rec) => `${files[rec.id[0] as FileId]?.fileName ?? ''} row ${rec.row}`.trim()

/** The evaluation that counts for a group of repeats. */
export const pickEvaluation = (recs: Rec[], state: CheckState): Rec | null =>
  recs.find((r) => state.chosen.includes(r.id)) ?? latest(recs, parseTimes(state.files.e?.records ?? []))

export const decide = (state: CheckState, link: Link, target: string | null): CheckState => ({
  ...state,
  decisions: { ...clearDecision(state, link).decisions, [`${link.source.recs[0]!.id}:${link.kind}`]: target },
})
export function clearDecision(state: CheckState, link: Link): CheckState {
  const decisions = { ...state.decisions }
  for (const r of link.source.recs) delete decisions[`${r.id}:${link.kind}`]
  return { ...state, decisions }
}

/** Replacing or removing a file drops only the decisions that mention it. */
export function setFile(state: CheckState, id: FileId, file: SourceFile | null): CheckState {
  const keep = (rec: string | null) => rec === null || rec[0] !== id
  return {
    ...state,
    files: { ...state.files, [id]: file },
    decisions: Object.fromEntries(Object.entries(state.decisions).filter(([k, v]) => {
      // "None of these" was an answer about the old file, so it has to be asked again.
      const about = k.endsWith(':reg') ? 'r' : k.endsWith(':eval') ? 'ar' : k[0]!
      return keep(k) && keep(v) && !(v === null && about.includes(id))
    })),
    excluded: state.excluded.filter(keep),
    chosen: state.chosen.filter(keep),
  }
}

export type Bucket = 'registered' | 'attended' | 'evaluated' | 'eligible' | 'noEvaluation' | 'strayEvaluation' | 'absent' | 'walkIn' | 'excluded' | 'review'
export interface BucketRow {
  id: string
  name: string
  email: string
  rows: string
  note: string
}

export function bucketRows(check: Check, state: CheckState, bucket: Exclude<Bucket, 'review'>): BucketRow[] {
  const { files } = state
  const row = (p: Person): BucketRow => ({
    id: p.id, name: p.name, email: p.email,
    rows: [...p.r, ...p.a, ...p.e].map((r) => sourceText(files, r)).join('; '),
    note: [
      p.a.length > 0 && p.r.length === 0 && files.r && 'Walk-in',
      p.a.length > 1 && `${p.a.length} attendance rows`,
      p.e.length > 1 && `${p.e.length} evaluations, one counted`,
      p.pending && 'Needs review',
      p.excluded && 'Excluded by you',
    ].filter(Boolean).join('. '),
  })
  const loose = (g: Group, note: string): BucketRow => ({
    id: g.id, name: g.recs[0]!.name, email: g.recs[0]!.email, rows: g.recs.map((r) => sourceText(files, r)).join('; '), note,
  })
  const people = (test: (p: Person) => unknown) => check.people.filter(test).map(row)
  const stray = () => [
    ...people((p) => p.e.length && !p.a.length),
    ...check.strayEvaluations.map((g) => loose(g, 'Not found in the other files')),
  ]
  switch (bucket) {
    case 'registered': return people((p) => p.r.length)
    case 'attended': return people((p) => p.a.length)
    case 'evaluated': return [...people((p) => p.e.length && p.a.length), ...stray(), ...check.pendingEvaluations.map((r) => loose({ id: r.id, recs: [r] }, 'Needs review'))]
    case 'eligible': return people((p) => p.eligible)
    case 'noEvaluation': return people((p) => p.a.length && !p.e.length)
    case 'strayEvaluation': return stray()
    case 'absent': return people((p) => !p.a.length)
    case 'walkIn': return people((p) => p.a.length && !p.r.length)
    case 'excluded': return people((p) => p.excluded)
  }
}

/** True when the certificate list holds exactly the eligible people. */
export function inSync(attendees: Attendee[], check: Check): boolean {
  const { attendees: next, added, removed, renamed } = syncAttendees(attendees, check)
  return next.length === attendees.length && !added && !removed && !renamed
}

/** Puts eligible people on the certificate list. Keeps pasted names, edited names, and "include" ticks. */
export function syncAttendees(attendees: Attendee[], check: Check) {
  const eligible = check.people.filter((p) => p.eligible)
  const owner = new Map(eligible.flatMap((p) => p.a.map((r) => [r.id, p] as const)))
  const placed = new Set<Person>()
  let removed = 0
  let renamed = 0
  const kept = attendees.flatMap((a) => {
    if (a.link === null) return [a]
    const p = owner.get(a.link)
    if (!p || placed.has(p)) {
      removed++
      return []
    }
    placed.add(p)
    if (a.original === p.name) return [a]
    renamed++
    const edited = a.name !== fixName(a.original)
    return [{ ...a, original: p.name, source: p.nameFrom, name: edited ? a.name : fixName(p.name) }]
  })
  let id = attendees.reduce((max, a) => Math.max(max, a.id), 0)
  const fresh = eligible.filter((p) => !placed.has(p)).map((p) => ({ ...makeAttendee(++id, p.name, p.nameFrom), link: p.a[0]!.id }))
  return { attendees: [...kept, ...fresh], added: fresh.length, removed, renamed }
}
