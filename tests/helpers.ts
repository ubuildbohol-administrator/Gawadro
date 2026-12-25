import { strToU8, zipSync } from 'fflate'
import { FONT_IDS } from '../src/core/design'
import { loadFontBytes } from '../src/pdf/fonts'
import type { FontBytes } from '../src/pdf/build'

/** Smallest workbook Excel would accept. Keeps binary fixtures out of the repository. */
export function makeXlsx(sheets: Record<string, string[][]>): Uint8Array {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const names = Object.keys(sheets)
  const ns = 'http://schemas.openxmlformats.org'
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${ns}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
  }
  names.forEach((n, i) => {
    const rows = sheets[n]!.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => (c ? `<c r="${String.fromCharCode(65 + x)}${y + 1}" t="inlineStr"><is><t xml:space="preserve">${esc(c)}</t></is></c>` : '')).join('')}</row>`)
    files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet xmlns="${ns}/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`
  })
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8('<?xml version="1.0" encoding="UTF-8"?>' + v)])))
}

export async function allFonts(): Promise<Required<FontBytes>> {
  return Object.fromEntries(await Promise.all(FONT_IDS.map(async (id) => [id, await loadFontBytes(id)]))) as Required<FontBytes>
}

export async function readPdf(bytes: Uint8Array): Promise<string[]> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: bytes.slice(), verbosity: 0 })
  const doc = await task.promise
  const pages: string[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const { items } = await (await doc.getPage(i)).getTextContent()
    pages.push(items.map((t) => ('str' in t ? t.str : '')).filter((s) => s.trim()).join('|'))
  }
  await task.destroy()
  return pages
}

/** 2x1 pixel PNG. */
export const TINY_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGM4wcDwn4HhxH8ADdMDj9tvgBwAAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0),
)
