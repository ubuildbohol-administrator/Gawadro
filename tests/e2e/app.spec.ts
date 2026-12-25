import { readFileSync, writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { makeXlsx, readPdf } from '../helpers'

/** Fails the test on any page error, and records every request that leaves the page. */
async function open(page: Page) {
  const requests: string[] = []
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Who gets a certificate?' })).toBeVisible()
  await page.getByRole('button', { name: '2. Design' }).click()
  await expect(page.locator('svg.preview')).toBeVisible() // fonts loaded
  await page.getByRole('button', { name: '1. Names' }).click()
  page.on('request', (r) => !r.url().startsWith('blob:') && !r.url().startsWith('data:') && requests.push(r.url()))
  return { requests, errors }
}
const paste = async (page: Page, names: string) => {
  await page.getByLabel('Type or paste the names').fill(names)
  await page.getByRole('button', { name: /^Add \d+ name/ }).click()
}
const setEvent = async (page: Page) => {
  await page.getByRole('button', { name: '2. Design' }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('textbox', { name: 'Event title' }).fill('Pagsasanay sa Peñafrancia')
  await page.getByLabel('What do you want to change?').selectOption({ label: 'Date' })
  await page.locator('.designer textarea').fill('March 3, 2026')
}
const exportFile = async (page: Page) => {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()])
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(await download.path())) }
}

test('spreadsheet to ZIP, with flags, edits, undo and no network use', async ({ page }) => {
  const { requests, errors } = await open(page)
  const file = makeXlsx({
    Info: [['Fake data']],
    People: [['Last Name', 'First Name'], ['DELA CRUZ', 'JUAN'], ['', ''], ['Reyes', 'Ana'], ['REYES', 'ANA'], ['PEÑA', 'NIÑO']],
  })
  await page.locator('input[accept*=".xlsx"]').first().setInputFiles({ name: 'people.xlsx', mimeType: '', buffer: Buffer.from(file) })
  await page.getByLabel('Which sheet?').selectOption('1')
  await expect(page.getByText('1 empty row will be skipped: row 3')).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Juan dela Cruz', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add 4 names' }).click()

  const juan = page.getByLabel('Name on certificate, people.xlsx / People row 2')
  await expect(juan).toHaveValue('Juan dela Cruz')
  await page.getByRole('button', { name: 'Use as written' }).first().click()
  await expect(juan).toHaveValue('JUAN DELA CRUZ')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(juan).toHaveValue('Juan dela Cruz')
  await juan.fill('Juan P. dela Cruz')
  await page.getByRole('button', { name: 'Please check (2)' }).click()
  await expect(page.getByText(/If it is the same person/)).toHaveCount(2)

  await setEvent(page)
  await page.getByRole('button', { name: '3. Check' }).click()
  const button = page.getByRole('button', { name: 'Export', exact: true })
  await expect(button).toBeDisabled() // duplicates must be acknowledged
  await page.getByLabel(/I checked these/).check()
  const { name, bytes } = await exportFile(page)
  expect(name).toBe('Pagsasanay sa Peñafrancia.zip')
  const zip = unzipSync(bytes)
  expect(Object.keys(zip)).toEqual(['Juan P. dela Cruz.pdf', 'Ana Reyes.pdf', 'Ana Reyes (2).pdf', 'Niño Peña.pdf'])
  expect((await readPdf(zip['Niño Peña.pdf']!))[0]).toContain('Niño Peña')

  expect(requests).toEqual([])
  expect(errors).toEqual([])
  expect(await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length])).toEqual([0, 0, 0])
})

test('the security policy blocks network use from the page and from its workers', async ({ page }) => {
  await open(page)
  const probe = `fetch(new URL('/', ORIGIN)).then(() => 'sent', () => 'blocked')`
  const result = await page.evaluate(async (code) => {
    const src = code.replace('ORIGIN', JSON.stringify(location.origin))
    const worker = new Worker(URL.createObjectURL(new Blob([`${src}.then(postMessage)`])))
    return [
      await fetch('/').then(() => 'sent', () => 'blocked'),
      await fetch('https://example.com').then(() => 'sent', () => 'blocked'),
      await new Promise((resolve) => (worker.onmessage = (e) => resolve(e.data))),
    ]
  }, probe)
  expect(result).toEqual(['blocked', 'blocked', 'blocked'])
})

test('500 certificates @timing export without freezing the page', async ({ page }) => {
  const { requests, errors } = await open(page)
  await paste(page, Array.from({ length: 500 }, (_, i) => `Fake Attendee Peña ${i}`).join('\n'))
  await setEvent(page)
  await page.getByRole('button', { name: '3. Check' }).click()
  await page.evaluate(() => {
    const w = window as unknown as { gap: number }
    let last = performance.now()
    w.gap = 0
    setInterval(() => { const now = performance.now(); w.gap = Math.max(w.gap, now - last); last = now }, 10)
  })
  const started = Date.now()
  const { bytes } = await exportFile(page)
  const gap = await page.evaluate(() => (window as unknown as { gap: number }).gap)
  console.log(`500 exported in ${Date.now() - started} ms; longest main-thread stall ${Math.round(gap)} ms`)
  expect(Object.keys(unzipSync(bytes))).toHaveLength(500)
  expect(gap).toBeLessThan(300)
  expect(requests).toEqual([])
  expect(errors).toEqual([])
})

test('project file: round trip, corrupted file, and unsaved-work warning', async ({ page }) => {
  await open(page)
  const dialogs: string[] = []
  page.on('dialog', (d) => { dialogs.push(`${d.type()}: ${d.message()}`); void d.accept() })
  await paste(page, 'NIÑO PEÑA\nCruz, Ana')
  await page.getByRole('button', { name: 'Put first names first (1)' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save project' }).click().then(async () => {
      await expect(page.getByRole('dialog')).toContainText('personal data')
      await page.getByRole('button', { name: 'Download project' }).click()
    }),
  ])
  const saved = readFileSync(await download.path())
  await expect(page.getByText('Unsaved', { exact: true })).toBeHidden()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()
  const input = page.locator('input[accept*=".json"]')
  await input.setInputFiles({ name: 'bad.json', mimeType: '', buffer: saved.subarray(0, 200) })
  await expect(page.getByText(/damaged/)).toBeVisible()
  await expect(page.getByLabel('Name on certificate, pasted line 2')).toHaveValue('Cruz, Ana') // untouched

  await page.reload()
  expect(dialogs.at(-1)).toMatch(/^beforeunload/)
  await expect(page.getByRole('heading', { name: 'Check the names' })).toBeHidden()
  await page.locator('input[accept*=".json"]').setInputFiles({ name: 'ok.json', mimeType: '', buffer: saved })
  await expect(page.getByLabel('Name on certificate, pasted line 1')).toHaveValue('Niño Peña')
  await expect(page.getByLabel('Name on certificate, pasted line 2')).toHaveValue('Ana Cruz')
})

test('dragging moves a field, and a PDF background previews and exports', async ({ page }) => {
  const { errors } = await open(page)
  await paste(page, 'Ana Reyes')
  await setEvent(page)
  await page.getByLabel('What do you want to change?').selectOption({ label: 'Attendee name' })
  const before = Number(await page.getByLabel(/^From the top/).inputValue())
  const box = (await page.locator('.selection').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 30, { steps: 5 })
  await page.mouse.up()
  expect(Number(await page.getByLabel(/^From the top/).inputValue())).toBeGreaterThan(before + 5)
  await page.getByRole('button', { name: 'Undo' }).click() // the whole drag is one step
  expect(Number(await page.getByLabel(/^From the top/).inputValue())).toBe(before)

  await page.getByRole('button', { name: '3. Check' }).click()
  await page.getByLabel('One combined PDF').check()
  const first = await exportFile(page)
  await page.getByRole('button', { name: '2. Design' }).click()
  if (process.env.SHOTS) await page.locator('svg.preview').screenshot({ path: `${process.env.SHOTS}/preview.png` })
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/export.pdf`, first.bytes)
  await page.getByRole('button', { name: 'Templates', exact: true }).click()
  await page.locator('input[accept*=".pdf"]').setInputFiles({ name: 'bg.pdf', mimeType: '', buffer: Buffer.from(first.bytes) })
  await expect(page.locator('svg.preview image')).toBeVisible({ timeout: 20_000 }) // draws a whole PDF, slow on a busy machine
  if (process.env.SHOTS) {
    await page.evaluate(() => document.querySelectorAll<SVGElement>('.preview .field').forEach((g) => (g.style.display = 'none')))
    await page.locator('svg.preview').screenshot({ path: `${process.env.SHOTS}/pdf-as-background.png` })
  }
  await page.getByRole('button', { name: '3. Check' }).click()
  const second = await exportFile(page)
  expect((await readPdf(second.bytes))[0]).toContain('Peñafrancia')
  expect(errors).toEqual([])
})

test('pasted names survive a step change and trigger the refresh warning before import', async ({ page }) => {
  await open(page)
  const dialogs: string[] = []
  page.on('dialog', (d) => { dialogs.push(d.type()); void d.accept() })
  await page.getByLabel('Type or paste the names').fill('Ana Reyes')
  const step = page.getByRole('button', { name: '2. Design' })
  await step.click() // the pointer is still on it, so this also checks hover contrast
  await expect(step).toHaveAttribute('aria-current', 'step')
  await page.waitForTimeout(200) // colour transition
  const contrast = await step.evaluate((b) => {
    const luminance = (colour: string) => {
      const c = document.createElement('canvas').getContext('2d')!
      c.fillStyle = colour
      c.fillRect(0, 0, 1, 1)
      const [r, g, bl] = [...c.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!
    }
    const [x, y] = [luminance(getComputedStyle(b).color), luminance(getComputedStyle(b).backgroundColor)]
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  })
  expect(contrast).toBeGreaterThan(4.5)
  await page.getByRole('button', { name: '1. Names' }).click()
  await expect(page.getByLabel('Type or paste the names')).toHaveValue('Ana Reyes')
  await page.reload()
  expect(dialogs).toEqual(['beforeunload'])
})

test('a sideways phone JPG is turned upright, sets the orientation, and exports', async ({ page }) => {
  const { errors } = await open(page)
  await paste(page, 'Ana Reyes')
  await setEvent(page)
  const dataUrl = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 400
    c.height = 200
    const g = c.getContext('2d')!
    g.fillStyle = '#fc0'
    g.fillRect(0, 0, 400, 200)
    return c.toDataURL('image/jpeg')
  })
  const aspect = () => page.locator('svg.preview').evaluate((s) => (s as SVGSVGElement).viewBox.baseVal.width / (s as SVGSVGElement).viewBox.baseVal.height)
  const plain = Buffer.from(dataUrl.split(',')[1]!, 'base64')
  // Metadata block that says "rotate a quarter turn" (orientation 6)
  const exif = Buffer.from('ffe100204578696600004d4d002a0000000800010112000300000001000600000000', 'hex')
  const rotated = Buffer.concat([plain.subarray(0, 2), exif, plain.subarray(2)])
  await page.getByRole('button', { name: 'Templates', exact: true }).click()
  const input = page.locator('input[accept=".png,.jpg,.jpeg,.pdf"]')
  await input.setInputFiles({ name: 'flat.jpg', mimeType: '', buffer: plain })
  await expect(page.getByText('Background: flat.jpg')).toBeVisible()
  await expect.poll(aspect).toBeGreaterThan(1)
  await input.setInputFiles({ name: 'phone.jpg', mimeType: '', buffer: rotated })
  await expect(page.getByText('Background: phone.jpg')).toBeVisible()
  await expect.poll(aspect).toBeLessThan(1)
  await page.getByRole('button', { name: '3. Check' }).click()
  const { bytes } = await exportFile(page)
  expect(Object.keys(unzipSync(bytes))).toEqual(['Ana Reyes.pdf'])
  expect(errors).toEqual([])
})

test('F5 with unsaved work asks in the app itself', async ({ page }) => {
  await open(page)
  const native: string[] = []
  page.on('dialog', (d) => { native.push(d.type()); void d.accept() })
  await paste(page, 'Ana Reyes')
  await page.keyboard.press('F5')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByLabel(/^Name on certificate/)).toHaveValue('Ana Reyes')
  await page.keyboard.press('Control+r')
  await page.getByRole('dialog').getByRole('button', { name: 'Reload anyway' }).click()
  await expect(page.getByLabel(/^Name on certificate/)).toHaveCount(0)
  expect(native).toEqual([])
})
