// Evaluation figures. All arithmetic uses whole numbers, so nothing is lost to floating point.
import { runCheck, pickEvaluation, type Check, type CheckState } from './eligibility'
import type { Rec } from './match'

/** from and to are in hundredths: 421 means 4.21. */
export interface Range {
  from: number
  to: number
  label: string
}
export interface Scale {
  id: string
  name: string
  min: number
  max: number
  /** Text answers and their value. Compared ignoring case and extra spaces. */
  words: { text: string; value: number }[]
  ranges: Range[]
}
export interface ReportConfig {
  /** Column number -> how to use it. Columns not listed are ignored. */
  columns: Record<number, { use: 'comment' } | { use: 'rating'; scale: string }>
  scales: Scale[]
  /** Also count evaluations that could not be tied to an attendee. */
  includeUnmatched: boolean
}

const AGREE = ['Strongly Disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly Agree']

/** Equal-width ranges. For 1 to 5 this gives 1.00-1.80, 1.81-2.60, 2.61-3.40, 3.41-4.20, 4.21-5.00. */
export function defaultRanges(min: number, max: number): Range[] {
  const points = max - min + 1
  let from = min * 100
  return Array.from({ length: points }, (_, i) => {
    const to = min * 100 + Math.round(((i + 1) * (max - min) * 100) / points)
    const range = { from, to, label: min === 1 && max === 5 ? AGREE[i]! : `Level ${min + i}` }
    from = to + 1
    return range
  })
}
export const defaultScale = (id = 'scale-1', name = '5-point agreement'): Scale => ({
  id, name, min: 1, max: 5, words: AGREE.map((text, i) => ({ text, value: i + 1 })), ranges: defaultRanges(1, 5),
})
export const defaultReport = (): ReportConfig => ({ columns: {}, scales: [defaultScale()], includeUnmatched: false })

export const show = (hundredths: number | null) =>
  hundredths === null ? 'N/A' : `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(2, '0')}`

/** "4.2" -> 420. Null when it is not a number with at most 2 decimals. */
export function toHundredths(text: string): number | null {
  const m = /^\s*(\d{1,4})(?:\.(\d{1,2}))?\s*$/.exec(text)
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null
}

/** Problems that would make an interpretation wrong or missing. Empty means the scale is usable. */
export function scaleProblems(scale: Scale): string[] {
  const { min, max } = scale
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max <= min || max - min > 20) {
    return ['The scale needs whole numbers, with the highest above the lowest and at most 21 points.']
  }
  const problems: string[] = []
  const ranges = [...scale.ranges].sort((a, b) => a.from - b.from)
  if (!ranges.length) return ['Add at least one range.']
  for (const r of ranges) {
    if (r.from > r.to) problems.push(`Range ${show(r.from)} to ${show(r.to)} is backwards.`)
    if (!r.label.trim()) problems.push(`Range ${show(r.from)} to ${show(r.to)} needs a label.`)
  }
  if (ranges[0]!.from !== min * 100) problems.push(`The lowest range must start at ${show(min * 100)}.`)
  if (ranges.at(-1)!.to !== max * 100) problems.push(`The highest range must end at ${show(max * 100)}.`)
  ranges.slice(1).forEach((r, i) => {
    const before = ranges[i]!
    if (r.from <= before.to) problems.push(`Ranges overlap between ${show(r.from)} and ${show(before.to)}.`)
    if (r.from > before.to + 1) problems.push(`There is a gap between ${show(before.to)} and ${show(r.from)}.`)
  })
  const seen = new Set<string>()
  for (const w of scale.words) {
    const key = wordKey(w.text)
    if (!key) problems.push('A text answer is empty.')
    else if (seen.has(key)) problems.push(`"${w.text}" is listed twice.`)
    seen.add(key)
    if (!Number.isInteger(w.value) || w.value < min || w.value > max) problems.push(`"${w.text}" needs a whole number from ${min} to ${max}.`)
  }
  return problems
}

const wordKey = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()

/** null = blank, 'invalid' = not on the scale. Ratings are whole scale points. */
export function readRating(cell: string, scale: Scale): number | null | 'invalid' {
  const key = wordKey(cell)
  if (!key) return null
  const word = scale.words.find((w) => wordKey(w.text) === key)
  const value = word ? word.value : /^\d+(\.0+)?$/.test(key) ? Number(key) : NaN
  return Number.isInteger(value) && value >= scale.min && value <= scale.max ? value : 'invalid'
}

/** top / bottom in hundredths, rounded half up. */
const ratio = (top: bigint, bottom: bigint) => Number((top * 200n + bottom) / (bottom * 2n))

export interface QuestionResult {
  column: number
  question: string
  /** One entry per scale point, lowest first. */
  counts: number[]
  valid: number
  blank: number
  invalid: { rec: Rec; value: string }[]
  mean: number | null
  interpretation: string
}
export interface ScaleResult {
  scale: Scale
  questions: QuestionResult[]
  /** Mean of the unrounded question means. Questions without answers are left out. */
  overall: number | null
  overallInterpretation: string
}
export interface Report {
  scales: ScaleResult[]
  comments: { question: string; answers: string[] }[]
  counted: number
  /** Evaluations left out, by reason. */
  repeats: number
  unmatched: number
  pending: number
  setAside: number
  response: { evaluated: number; attended: number; percent: number | null } | null
}

const interpret = (mean: number | null, scale: Scale) =>
  mean === null ? 'N/A' : (scale.ranges.find((r) => mean >= r.from && mean <= r.to)?.label ?? 'N/A')

/** Which evaluations count: one per person, and only attendees unless the user says otherwise. */
export function selectEvaluations(state: CheckState, check: Check, includeUnmatched: boolean) {
  const all = state.files.e?.records ?? []
  const pending = check.pendingEvaluations.length
  if (check.anonymous) return { recs: all, repeats: 0, unmatched: 0, pending: 0, setAside: 0 }
  const attended = check.people.filter((p) => p.a.length && p.evaluation)
  const strays = [
    ...check.people.filter((p) => !p.a.length && p.e.length).map((p) => p.e),
    ...check.strayEvaluations.map((g) => g.recs),
  ]
  const useStrays = includeUnmatched || !state.files.a // without attendance there is nobody to match
  const recs = [...attended.map((p) => p.evaluation!), ...(useStrays ? strays.map((g) => pickEvaluation(g, state)!) : [])]
  const groups = [...attended.map((p) => p.e), ...strays]
  return {
    recs: recs.sort((a, b) => a.row - b.row),
    repeats: groups.reduce((n, g) => n + g.length - 1, 0),
    unmatched: useStrays ? 0 : strays.length,
    pending,
    setAside: check.links.filter((l) => l.kind === 'eval' && l.status === 'excluded').length,
  }
}

export function buildReport(state: CheckState, config: ReportConfig, check: Check = runCheck(state)): Report {
  const { recs, ...left } = selectEvaluations(state, check, config.includeUnmatched)
  const titles = state.files.e?.columns ?? []
  const columns = Object.entries(config.columns).map(([c, use]) => ({ column: Number(c), use })).sort((a, b) => a.column - b.column)

  const scales = config.scales.flatMap((scale): ScaleResult[] => {
    const questions = columns.flatMap(({ column, use }) => (use.use === 'rating' && use.scale === scale.id ? [question(recs, column, titles[column] ?? '', scale)] : []))
    if (!questions.length) return []
    // Exact fractions: a/b + c/d, then divided by the number of questions.
    let [top, bottom, n] = [0n, 1n, 0n]
    for (const q of questions) {
      if (!q.valid) continue
      const sum = BigInt(q.counts.reduce((s, count, i) => s + count * (scale.min + i), 0))
      top = top * BigInt(q.valid) + sum * bottom
      bottom *= BigInt(q.valid)
      n++
    }
    const overall = n ? ratio(top, bottom * n) : null
    return [{ scale, questions, overall, overallInterpretation: interpret(overall, scale) }]
  })

  const attended = check.people.filter((p) => p.a.length).length
  const evaluated = check.people.filter((p) => p.a.length && p.e.length).length
  return {
    ...left, scales,
    counted: recs.length,
    // Sorted, so the order of answers does not show who wrote them or link answers across questions.
    comments: columns.flatMap(({ column, use }) =>
      use.use === 'comment'
        ? [{ question: titles[column] ?? '', answers: recs.map((r) => (r.cells[column] ?? '').trim()).filter(Boolean).sort((a, b) => a.localeCompare(b)) }]
        : []),
    response: state.files.a && !check.anonymous
      ? { evaluated, attended, percent: attended ? ratio(BigInt(evaluated) * 100n, BigInt(attended)) : null }
      : null,
  }
}

function question(recs: Rec[], column: number, title: string, scale: Scale): QuestionResult {
  const counts = Array.from({ length: scale.max - scale.min + 1 }, () => 0)
  const invalid: QuestionResult['invalid'] = []
  let blank = 0
  for (const rec of recs) {
    const value = readRating(rec.cells[column] ?? '', scale)
    if (value === null) blank++
    else if (value === 'invalid') invalid.push({ rec, value: rec.cells[column]!.trim() })
    else counts[value - scale.min]!++
  }
  const valid = counts.reduce((a, b) => a + b, 0)
  const sum = counts.reduce((s, count, i) => s + count * (scale.min + i), 0)
  const mean = valid ? ratio(BigInt(sum), BigInt(valid)) : null
  return { column, question: title, counts, valid, blank, invalid, mean, interpretation: interpret(mean, scale) }
}

/** Starting point only. The user sees and can change every column. */
export function guessColumns(columns: string[], recs: Rec[], skip: number[], scale: Scale): ReportConfig['columns'] {
  const result: ReportConfig['columns'] = {}
  columns.forEach((title, c) => {
    if (skip.includes(c)) return
    const cells = recs.map((r) => r.cells[c] ?? '').filter((v) => v.trim())
    const rated = cells.filter((v) => typeof readRating(v, scale) === 'number').length
    if (cells.length && rated / cells.length >= 0.8) result[c] = { use: 'rating', scale: scale.id }
    else if (/comment|suggest|feedback|remark|improve/i.test(title)) result[c] = { use: 'comment' }
  })
  return result
}
