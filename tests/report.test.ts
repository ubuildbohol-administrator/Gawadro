import { expect, test } from 'vitest'
import { emptyCheck, type CheckState } from '../src/core/eligibility'
import { buildReport, defaultRanges, defaultReport, defaultScale, guessColumns, readRating, scaleProblems, show, toHundredths, type ReportConfig } from '../src/core/report'
import { toRecords } from '../src/core/table'

const evaluation = (header: string[], rows: string[][], named = false): CheckState => ({
  ...emptyCheck(),
  files: { r: null, a: null, e: toRecords([header, ...rows], 1, { name: named ? { mode: 'full', full: 0 } : null, email: -1, time: -1 }, 'e', 'e.csv').file },
})
const rating = { use: 'rating' as const, scale: 'scale-1' }
const one = (values: (string | number)[]) => {
  const r = buildReport(evaluation(['Q'], values.map((v) => [String(v), 'x'])), { ...defaultReport(), columns: { 0: rating } })
  return r.scales[0]!.questions[0]!
}
const times = (n: number, v: number) => Array.from({ length: n }, () => v)

test('default ranges', () => {
  expect(defaultRanges(1, 5).map((r) => `${show(r.from)}-${show(r.to)}`)).toEqual(['1.00-1.80', '1.81-2.60', '2.61-3.40', '3.41-4.20', '4.21-5.00'])
  for (const [a, b] of [[1, 4], [1, 7], [0, 10], [1, 3]] as const) {
    expect(scaleProblems({ ...defaultScale(), min: a, max: b, words: [], ranges: defaultRanges(a, b) })).toEqual([])
  }
})

test('means on a range boundary are rounded half up, then looked up', () => {
  expect(one([...times(4, 4), 5])).toMatchObject({ mean: 420, interpretation: 'Agree' })
  // 4.205 exactly: 159 fours + 41 fives = 841 / 200. Floating point would give 4.20.
  expect(one([...times(159, 4), ...times(41, 5)])).toMatchObject({ mean: 421, interpretation: 'Strongly Agree' })
  // 4.204...
  expect(one([...times(160, 4), ...times(41, 5)])).toMatchObject({ mean: 420, interpretation: 'Agree' })
  // 1.005 exactly
  expect(one([...times(199, 1), 2])).toMatchObject({ mean: 101 })
  expect(one([5, 5])).toMatchObject({ mean: 500, interpretation: 'Strongly Agree' })
  expect(one([1])).toMatchObject({ mean: 100, interpretation: 'Strongly Disagree' })
})

test('blank and invalid ratings are excluded, and invalid ones are listed', () => {
  const q = one(['5', ' strongly  AGREE ', '', '  ', '6', '0', '4.5', 'yes', '3.0'])
  expect(q).toMatchObject({ valid: 3, blank: 2, counts: [0, 0, 1, 0, 2], mean: 433 })
  expect(q.invalid.map((i) => [i.rec.row, i.value])).toEqual([[6, '6'], [7, '0'], [8, '4.5'], [9, 'yes']])
  expect(readRating('-3', defaultScale())).toBe('invalid')
})

test('a question with no valid answers shows N/A and does not pull the overall down', () => {
  const s = evaluation(['A', 'B'], [['5', ''], ['4', 'x']])
  const r = buildReport(s, { ...defaultReport(), columns: { 0: rating, 1: rating } })
  const [a, b] = r.scales[0]!.questions
  expect(a!.mean).toBe(450)
  expect(b).toMatchObject({ mean: null, interpretation: 'N/A', valid: 0 })
  expect(show(b!.mean)).toBe('N/A')
  expect(r.scales[0]!.overall).toBe(450)
})

test('overall is the mean of unrounded question means, kept apart per scale', () => {
  const ten = { ...defaultScale('ten', '1 to 10'), max: 10, words: [], ranges: defaultRanges(1, 10) }
  const config: ReportConfig = { ...defaultReport(), scales: [defaultScale(), ten], columns: { 0: rating, 1: rating, 2: { use: 'rating', scale: 'ten' } } }
  // Means 4.333.. and 4.5 -> 4.41666.. = 4.42. Pooling all answers would give 4.40.
  const r = buildReport(evaluation(['A', 'B', 'C'], [['4', '4', '10'], ['4', '5', '8'], ['5', '', '9']]), config)
  expect(r.scales.map((s) => [s.scale.name, s.overall])).toEqual([['5-point agreement', 442], ['1 to 10', 900]])
})

test('range problems are reported', () => {
  const s = defaultScale()
  const change = (i: number, c: object) => ({ ...s, ranges: s.ranges.map((r, j) => (j === i ? { ...r, ...c } : r)) })
  expect(scaleProblems(s)).toEqual([])
  expect(scaleProblems(change(1, { from: 182 })).join()).toMatch(/gap between 1.80 and 1.82/)
  expect(scaleProblems(change(1, { from: 180 })).join()).toMatch(/overlap/)
  expect(scaleProblems(change(4, { to: 499 })).join()).toMatch(/end at 5.00/)
  expect(scaleProblems(change(0, { from: 101 })).join()).toMatch(/start at 1.00/)
  expect(scaleProblems(change(2, { label: ' ' })).join()).toMatch(/label/)
  expect(scaleProblems({ ...s, words: [{ text: 'Yes', value: 9 }] }).join()).toMatch(/"Yes"/)
  expect([toHundredths('4.2'), toHundredths('4.215'), toHundredths('x')]).toEqual([420, null, null])
})

test('only one evaluation per attendee counts; others are excluded and counted', () => {
  const map = { name: { mode: 'full' as const, full: 0 }, email: 1, time: -1 }
  const s: CheckState = {
    ...emptyCheck(),
    files: {
      r: null,
      a: toRecords([['Ana Reyes', 'a@x.ph'], ['Ben Cruz', 'b@x.ph'], ['Cora Diaz', 'c@x.ph']], 0, map, 'a', 'a').file,
      e: toRecords([['N', 'E', 'Q', 'Comments'], ['Ana Reyes', 'a@x.ph', '1', 'old'], ['Ana Reyes', 'a@x.ph', '5', 'z new'], ['Ben Cruz', 'b@x.ph', '4', 'a fine'], ['Zed Uy', 'z@x.ph', '2', '']], 1, map, 'e', 'e').file,
    },
  }
  const config: ReportConfig = { ...defaultReport(), columns: { 2: rating, 3: { use: 'comment' } } }
  const r = buildReport(s, config)
  expect(r).toMatchObject({ counted: 2, repeats: 1, unmatched: 1, response: { evaluated: 2, attended: 3, percent: 6667 } })
  expect(r.scales[0]!.questions[0]!.mean).toBe(450)
  expect(r.comments).toEqual([{ question: 'Comments', answers: ['a fine', 'z new'] }])
  expect(buildReport(s, { ...config, includeUnmatched: true })).toMatchObject({ counted: 3, unmatched: 0 })
})

test('anonymous evaluations: every row counts, no response rate', () => {
  const r = buildReport(evaluation(['Q'], [['5'], ['5']]), { ...defaultReport(), columns: { 0: rating } })
  expect(r).toMatchObject({ counted: 2, response: null })
})

test('column guesses', () => {
  const s = evaluation(['Name', 'The speaker was clear', 'Suggestions', 'School'], [['Ana', 'Agree', 'none', 'Fake HS'], ['Ben', '5', '', 'Fake HS']], true)
  expect(guessColumns(s.files.e!.columns, s.files.e!.records, [0], defaultScale())).toEqual({ 1: rating, 2: { use: 'comment' } })
})
