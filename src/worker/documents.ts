import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx'
import writeWorkbook from 'write-excel-file/universal-single-thread'
import { show, type Report } from '../core/report'
import { COMMENT_NOTICE, responseLines, type CellValue, type ReportInfo, type SheetModel } from '../core/sheets'

/** Removes characters that XML forbids and that would make Office call the file damaged. */
const xmlSafe = (s: string) => s.toWellFormed().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')

/** Text always goes in as a text cell, so "=1+1" stays the characters "=1+1". */
export async function buildExcel(sheets: SheetModel[]): Promise<Blob> {
  const cell = (v: CellValue, bold: boolean) => {
    const fontWeight = bold ? ('bold' as const) : undefined
    if (v === null || v === '') return null
    if (typeof v === 'object') return { type: Number, value: v.mean / 100, format: '0.00', fontWeight }
    if (typeof v === 'number') return { type: Number, value: v, fontWeight }
    return { type: String, value: xmlSafe(v), fontWeight }
  }
  return writeWorkbook(sheets.map((s) => ({
    sheet: s.name,
    columns: s.widths.map((width) => ({ width })),
    data: s.rows.map((row, i) => row.map((v) => cell(v, s.bold.includes(i)))),
  }))).toBlob() as Promise<Blob>
}

type Text = string | number
const paragraph = (value: Text, bold = false, right = false) =>
  new Paragraph({ alignment: right ? AlignmentType.RIGHT : undefined, children: [new TextRun({ text: xmlSafe(String(value)), bold })] })

/** The first column is wide text; the others are narrow. */
function table(rows: Text[][], options: { header?: boolean; boldLast?: boolean; firstWidth: number }) {
  const others = rows[0]!.length - 1
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map((row, y) => new TableRow({
      tableHeader: options.header && y === 0,
      cantSplit: true,
      children: row.map((value, x) => new TableCell({
        width: { size: x ? (100 - options.firstWidth) / others : options.firstWidth, type: WidthType.PERCENTAGE },
        margins: { top: 40, bottom: 40, left: 80, right: 80 },
        children: [paragraph(value, (options.header && y === 0) || (options.boldLast && y === rows.length - 1), typeof value === 'number')],
      })),
    })),
  })
}

export async function buildWord(report: Report, info: ReportInfo): Promise<Blob> {
  const heading = (text: string, level: (typeof HeadingLevel)[keyof typeof HeadingLevel]) => new Paragraph({ text: xmlSafe(text), heading: level, spacing: { before: 280, after: 120 }, keepNext: true })
  const gap = () => new Paragraph('')
  const children: (Paragraph | Table)[] = [new Paragraph({ text: 'Evaluation report', heading: HeadingLevel.TITLE })]
  if (info.title.trim()) children.push(...info.title.split('\n').map((l) => paragraph(l, true)))
  if (info.date.trim()) children.push(paragraph(info.date))
  children.push(heading('Responses', HeadingLevel.HEADING_1), table(responseLines(report), { firstWidth: 60 }))

  for (const { scale, questions, overall, overallInterpretation } of report.scales) {
    children.push(
      heading(`Ratings: ${scale.name} (${scale.min} to ${scale.max})`, HeadingLevel.HEADING_1),
      table([
        ['Question', 'Valid answers', 'Mean', 'Interpretation'],
        ...questions.map((q) => [q.question, q.valid, show(q.mean), q.interpretation]),
        ['Mean of question means', '', show(overall), overallInterpretation],
      ], { header: true, boldLast: true, firstWidth: 49 }),
      paragraph('Mean = sum of (rating x number of answers) / number of valid answers, rounded half up to 2 decimals. The mean of question means uses the unrounded question means.'),
      heading('Number of answers per rating', HeadingLevel.HEADING_2),
      table([
        ['Question', ...questions[0]!.counts.map((_, i) => String(scale.min + i)), 'Blank', 'Invalid'],
        ...questions.map((q) => [q.question, ...q.counts, q.blank, q.invalid.length]),
      ], { header: true, firstWidth: 40 }),
      gap(),
      heading('Interpretation ranges', HeadingLevel.HEADING_2),
      table([['Mean', 'Interpretation'], ...[...scale.ranges].sort((a, b) => b.from - a.from).map((r) => [`${show(r.from)} to ${show(r.to)}`, r.label])], { header: true, firstWidth: 40 }),
    )
  }
  if (report.comments.length) {
    children.push(heading('Comments', HeadingLevel.HEADING_1), paragraph(COMMENT_NOTICE))
    for (const c of report.comments) {
      children.push(heading(c.question, HeadingLevel.HEADING_2))
      if (!c.answers.length) children.push(paragraph('No comments.'))
      for (const a of c.answers) {
        const runs = a.split(/\r\n|\r|\n/).map((line, i) => new TextRun({ text: xmlSafe(line), break: i ? 1 : 0 }))
        children.push(new Paragraph({ bullet: { level: 0 }, children: runs }))
      }
    }
  }
  const doc = new Document({ title: 'Evaluation report', creator: '', lastModifiedBy: '', sections: [{ children }] })
  return Packer.toBlob(doc)
}
