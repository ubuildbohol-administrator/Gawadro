import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { makeXlsx } from '../helpers'
import { parseFile } from '../../src/worker/parse'

const REG = 'Full Name,Email\nJuan P. dela Cruz,juan@example.com\nMaria Teresa Peña,tess@example.com\nPedro Santos Sr.,pedro@example.com\nAbsent Uy,absent@example.com\n'
const ATT = makeXlsx({ Sheet1: [
  ['Last Name', 'First Name', 'Email'],
  ['DELA CRUZ', 'JUAN', 'JUAN@example.com '], // automatic
  ['PEÑA', 'MA. TERESA', ''], // exact name, no email
  ['Santos', 'Pedro Jr.', 'pedro@example.com'], // shared email, other suffix
  ['Walker', 'Wanda', 'wanda@example.com'], // walk-in
] })
const EVAL = [
  'Timestamp,Email Address,Name,The speaker was clear,The venue was good,Comments',
  '3/25/2026 9:00:00,juan@example.com,Juan dela Cruz,Agree,5,old answer',
  '3/25/2026 10:00:00,juan@example.com,Juan dela Cruz,Strongly Agree,4,=1+1',
  '3/25/2026 10:05:00,wanda@example.com,Wanda Walker,Agree,9,',
  '3/25/2026 10:06:00,nobody@example.com,Nobody Known,Disagree,1,stray',
].join('\n')

async function open(page: Page) {
  const requests: string[] = []
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await page.getByRole('button', { name: '2. Design' }).click()
  await expect(page.locator('svg.preview')).toBeVisible()
  page.on('request', (r) => !/^(blob|data):/.test(r.url()) && requests.push(r.url()))
  await page.getByRole('button', { name: 'Who qualifies', exact: true }).click()
  return { requests, errors }
}
async function add(page: Page, card: string, name: string, data: string | Uint8Array) {
  const group = page.getByRole('group', { name: card, exact: true })
  await group.locator('input[type=file]').setInputFiles({ name, mimeType: '', buffer: Buffer.from(data as string) })
  await group.getByRole('button', { name: /^Use \d+ records/ }).click()
  await expect(group.getByRole('button', { name: 'Remove' })).toBeVisible()
}
const tile = (page: Page, name: string) => page.locator('.tiles').getByRole('button', { name })
async function save(page: Page, button: string) {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button }).click()])
  return { name: d.suggestedFilename(), bytes: new Uint8Array(readFileSync(await d.path())) }
}
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : undefined)

test('three files to eligible certificates, with reviews blocking export', async ({ page }) => {
  const { requests, errors } = await open(page)
  await add(page, 'Registration', 'reg.csv', REG)
  await add(page, 'Attendance', 'att.xlsx', ATT)
  await add(page, 'Evaluation', 'eval.csv', EVAL)

  await expect(tile(page, 'Registered')).toContainText('4')
  await expect(tile(page, 'Attended without')).toContainText('2')
  await expect(tile(page, 'Evaluated without')).toContainText('1')
  await expect(tile(page, 'Needs review')).toContainText('2')
  await shot(page, 'qualify')
  const send = page.getByRole('button', { name: /on the certificate list/ })
  await expect(send).toBeDisabled()
  await page.getByRole('button', { name: '3. Check and export' }).click()
  await expect(page.getByText('Records that still need review: 2')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Go to review' }).click()

  await page.getByRole('button', { name: 'Confirm exact, unique matches (1)' }).click()
  await expect(page.getByText('The email may be shared')).toBeVisible()
  await page.getByRole('button', { name: 'None of these' }).click() // Pedro Jr. is a walk-in
  await expect(tile(page, 'Needs review')).toContainText('0')
  await expect(tile(page, 'Walk-ins')).toContainText('2')
  await tile(page, 'Did not attend').click()
  await expect(page.getByRole('cell', { name: 'Pedro Santos Sr.', exact: true })).toBeVisible()
  await send.click()
  await expect(page.getByText('Added: 4. Taken off: 0.')).toBeVisible()

  await page.getByRole('button', { name: '1. Names' }).click()
  const names = () => page.locator('input[aria-label^="Name on certificate"]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))
  expect(await names()).toEqual(['Juan P. dela Cruz', 'Maria Teresa Peña', 'Pedro Santos Jr.', 'Wanda Walker'])

  // Changing the rule makes the list stale, and export says so.
  await page.getByRole('button', { name: 'Who qualifies', exact: true }).click()
  await page.getByLabel('Attendance and evaluation').check()
  await page.getByRole('button', { name: '3. Check and export' }).click()
  await expect(page.getByText('Who qualifies has changed')).toBeVisible()
  await page.getByRole('button', { name: 'Go to the update button' }).click()
  await send.click()
  await expect(page.getByText('Added: 0. Taken off: 2.')).toBeVisible()
  await page.getByRole('button', { name: '1. Names' }).click()
  expect(await names()).toEqual(['Juan P. dela Cruz', 'Wanda Walker'])

  await page.getByRole('button', { name: 'Who qualifies', exact: true }).click()
  const sheet = await parseFile((await save(page, 'Download attendance sheet (Excel)')).bytes)
  expect(sheet.sheets[0]!.rows.map((r) => [r[0], r[2], r[3], r[4]])).toEqual([
    ['Name', 'Registration', 'Evaluated', 'Certificate'],
    ['Juan P. dela Cruz', 'Registered', 'Yes', 'Eligible'],
    ['Maria Teresa Peña', 'Registered', 'No', 'Not eligible'],
    ['Pedro Jr. Santos', 'Walk-in', 'No', 'Not eligible'],
    ['Wanda Walker', 'Walk-in', 'Yes', 'Eligible'],
  ])

  // Replacing attendance warns, because the certificate list came from it.
  await page.getByRole('group', { name: 'Attendance', exact: true }).getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('dialog')).toContainText('2 names on the certificate list')
  await page.getByRole('button', { name: 'Change file' }).click()
  await expect(tile(page, 'Attended without')).toContainText('N/A')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(tile(page, 'Attended without')).toContainText('2')
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

test('evaluation report: figures, invalid answers, custom ranges, Word and Excel', async ({ page }) => {
  const { requests, errors } = await open(page)
  await add(page, 'Attendance', 'att.xlsx', ATT)
  await add(page, 'Evaluation', 'eval.csv', EVAL)
  await page.getByRole('button', { name: 'Several evaluations (1)' }).click()
  await expect(page.getByLabel(/Row 3, .*counted/)).toBeChecked()

  await page.getByRole('button', { name: 'Evaluation report' }).click()
  await expect(page.getByLabel('Use of Name')).toHaveCount(0) // identity columns are never offered
  await page.getByLabel('Use of The venue was good').selectOption({ index: 1 })
  // Counted: Juan (latest: Strongly Agree, 4) and Wanda (Agree, 9 = invalid)
  const row = (q: string) => page.locator('section').last().getByRole('row', { name: q })
  await expect(row('The speaker was clear')).toContainText('4.50')
  await expect(row('The venue was good')).toContainText('4.00')
  await expect(row('Mean of question means')).toContainText('4.25')
  await expect(page.getByText('"9" in row 4')).toBeVisible()
  await expect(page.getByText('50.00% (2 of 4 attendees)')).toBeVisible()
  await page.getByLabel(/Also count evaluations/).check()
  await expect(row('The speaker was clear')).toContainText('3.67')
  await page.getByRole('button', { name: 'Undo' }).click()
  await shot(page, 'report')

  await page.locator('summary', { hasText: '5-point agreement' }).click()
  await page.getByLabel('Range 2 from').fill('1.85')
  await page.getByLabel('Range 2 from').blur()
  await expect(page.getByText(/There is a gap between 1.80 and 1.85/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Word report' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()

  await expect(page.getByRole('button', { name: 'Word report' })).toBeDisabled() // comments must be read first
  await page.getByLabel(/I read the comments/).check()
  const word = await save(page, 'Word report')
  const xml = strFromU8(unzipSync(word.bytes)['word/document.xml']!)
  expect(xml).toContain('4.50')
  expect(xml).toContain('=1+1')
  expect(xml).not.toMatch(/juan@|Wanda/i)
  const excel = await save(page, 'Excel report')
  expect((await parseFile(excel.bytes)).sheets[1]!.rows[2]).toEqual(['The speaker was clear', '2', '4.5', 'Strongly Agree'])
  if (process.env.SHOTS) {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(`${process.env.SHOTS}/report.docx`, word.bytes)
    writeFileSync(`${process.env.SHOTS}/report.xlsx`, excel.bytes)
  }
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

test('Phase 2 work survives saving and reopening the project', async ({ page }) => {
  await open(page)
  page.on('dialog', (d) => void d.accept()) // the browser's own refresh warning
  await add(page, 'Registration', 'reg.csv', REG)
  await add(page, 'Attendance', 'att.xlsx', ATT)
  await page.getByRole('button', { name: 'Exclude all open records (2)' }).click()
  await page.getByRole('button', { name: 'Exclude them' }).click()
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save project' }).click().then(() => page.getByRole('button', { name: 'Download project' }).click())])
  const saved = readFileSync(await d.path())
  await page.reload()
  await page.locator('input[accept*=".json"]').setInputFiles({ name: 'p.json', mimeType: '', buffer: saved })
  await page.getByRole('button', { name: 'Who qualifies', exact: true }).click()
  await expect(tile(page, 'Excluded by you')).toContainText('2')
  await expect(tile(page, 'Eligible')).toContainText('2')
  await page.getByRole('button', { name: 'Set aside (2)' }).click()
  await page.getByRole('button', { name: 'Bring back' }).first().click()
  await expect(tile(page, 'Needs review')).toContainText('1')
})
