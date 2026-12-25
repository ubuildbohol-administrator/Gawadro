// Turns results into plain rows for Excel. No names or emails ever enter the report sheets.
import type { Check, CheckState } from './eligibility'
import { sourceText } from './eligibility'
import { show, type Report } from './report'

export type CellValue = string | number | { mean: number } | null // mean in hundredths
export interface SheetModel {
  name: string
  widths: number[]
  /** Row numbers to print in bold, from 0. */
  bold: number[]
  rows: CellValue[][]
}
export interface ReportInfo {
  title: string
  date: string
}

const mean = (hundredths: number | null): CellValue => (hundredths === null ? 'N/A' : { mean: hundredths })

export const COMMENT_NOTICE = 'Comments are shown as written and may still identify someone. Read them before sharing. They are sorted alphabetically, not by respondent.'

/** Facts a reader needs to judge the figures, including everything that was left out. */
export function responseLines(r: Report): [string, string][] {
  const lines: [string, string][] = [['Evaluations counted', String(r.counted)]]
  lines.push(['Response rate', r.response
    ? `${show(r.response.percent)}${r.response.percent === null ? '' : '%'} (${r.response.evaluated} of ${r.response.attended} attendees)`
    : 'N/A'])
  const left: [string, number][] = [
    ['Not counted: earlier or repeated evaluations', r.repeats],
    ['Not counted: not matched to an attendee', r.unmatched],
    ['Not counted: match still under review', r.pending],
    ['Not counted: set aside by the organizer', r.setAside],
  ]
  return [...lines, ...left.filter(([, n]) => n > 0).map(([label, n]): [string, string] => [label, String(n)])]
}

export function reportSheets(report: Report, info: ReportInfo): SheetModel[] {
  const head: CellValue[][] = [['Evaluation report'], [info.title], [info.date]]
  const results: CellValue[][] = []
  const counts: CellValue[][] = []
  const resultBold: number[] = []
  const countBold: number[] = []
  for (const { scale, questions, overall, overallInterpretation } of report.scales) {
    resultBold.push(results.length, results.length + 1, results.length + 2 + questions.length)
    results.push(
      [`Scale: ${scale.name} (${scale.min} to ${scale.max})`],
      ['Question', 'Valid answers', 'Mean', 'Interpretation'],
      ...questions.map((q): CellValue[] => [q.question, q.valid, mean(q.mean), q.interpretation]),
      ['Mean of question means', null, mean(overall), overallInterpretation],
      [],
      ...[...scale.ranges].sort((a, b) => b.from - a.from).map((r): CellValue[] => [`${show(r.from)} to ${show(r.to)}`, null, null, r.label]),
      [],
    )
    countBold.push(counts.length, counts.length + 1)
    counts.push(
      [`Scale: ${scale.name}`],
      ['Question', ...questions[0]!.counts.map((_, i) => String(scale.min + i)), 'Valid answers', 'Blank', 'Invalid, not counted'],
      ...questions.map((q): CellValue[] => [q.question, ...q.counts, q.valid, q.blank, q.invalid.length]),
      [],
    )
  }
  const sheets: SheetModel[] = [
    { name: 'Summary', widths: [50, 40], bold: [0], rows: [...head, [], ...responseLines(report)] },
    { name: 'Ratings', widths: [60, 14, 10, 28], bold: resultBold, rows: results },
    { name: 'Frequency', widths: [60], bold: countBold, rows: counts },
  ]
  if (report.comments.length) {
    const rows: CellValue[][] = [[COMMENT_NOTICE], []]
    const bold: number[] = []
    for (const c of report.comments) {
      bold.push(rows.length)
      // Excel allows 32,767 characters per cell; longer answers continue in the next row.
      rows.push([c.question], ...c.answers.flatMap((a) => (a.match(/[\s\S]{1,32000}/g) ?? []).map((part) => [part])), [])
    }
    sheets.push({ name: 'Comments', widths: [110], bold, rows })
  }
  return sheets.filter((s) => s.rows.length)
}

export function attendanceSheets(check: Check, state: CheckState): SheetModel[] {
  const { files } = state
  const attended = check.people.filter((p) => p.a.length)
  const absent = check.people.filter((p) => !p.a.length)
  const evaluations = files.e && !check.anonymous
  const status = (p: (typeof attended)[number]) => (p.excluded ? 'Excluded by organizer' : p.pending ? 'Needs review' : p.eligible ? 'Eligible' : 'Not eligible')
  const sheets: SheetModel[] = [{
    name: 'Attended', widths: [38, 34, 16, 14, 24, 40], bold: [0],
    rows: [
      ['Name', 'Email', 'Registration', 'Evaluated', 'Certificate', 'Attendance rows'],
      ...attended.map((p): CellValue[] => [
        p.name, p.email, files.r ? (p.r.length ? 'Registered' : 'Walk-in') : 'N/A', evaluations ? (p.e.length ? 'Yes' : 'No') : 'N/A', status(p),
        p.a.map((r) => sourceText(files, r)).join('; '),
      ]),
    ],
  }]
  if (absent.length) {
    sheets.push({ name: 'Did not attend', widths: [38, 34], bold: [0], rows: [['Name', 'Email'], ...absent.map((p): CellValue[] => [p.name, p.email])] })
  }
  return sheets
}
