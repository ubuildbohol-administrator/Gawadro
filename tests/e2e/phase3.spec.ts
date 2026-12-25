import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readPdf, TINY_PNG } from '../helpers'

const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : undefined)
const step = (page: Page, name: string) => page.getByRole('button', { name }).click()
async function paste(page: Page, names: string, role: string) {
  await step(page, '1. Names')
  const more = page.getByRole('button', { name: 'Add more names' })
  if (await more.isVisible()) await more.click()
  await page.getByLabel('Type or paste the names').fill(names)
  await page.getByLabel('These people are listed as').selectOption(role)
  await page.getByRole('button', { name: /^Add (\d+ name|to the list)/ }).click()
}
async function exportFile(page: Page) {
  const accept = page.getByLabel(/I checked these/)
  if (await accept.count()) await accept.check()
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()])
  return new Uint8Array(readFileSync(await d.path()))
}

const tool = (page: Page, name: string) => page.getByRole('group', { name: 'Design tools' }).getByRole('button', { name }).click()

test('roles, numbers, signatures and two per page', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await paste(page, 'Ana Reyes\nJuan dela Cruz', 'participant')
  await paste(page, 'Niño Peña', 'speaker')

  await step(page, '2. Design')
  await tool(page, 'Edit')
  await page.getByLabel('What do you want to change?').selectOption('event')
  await page.getByRole('textbox', { name: 'Event title' }).fill('Pagsasanay sa Peñafrancia')
  await page.getByLabel('What do you want to change?').selectOption('date')
  await page.getByRole('textbox', { name: /^Date/ }).fill('March 25, 2026')
  await tool(page, 'Page')
  await page.getByRole('button', { name: 'Print a certificate number' }).click()
  await tool(page, 'Page')
  await page.getByLabel('Prefix').fill('SEM-')
  await tool(page, 'Elements')
  for (const n of [1, 2]) {
    await page.getByLabel('Signature image').setInputFiles({ name: `sign${n}.png`, mimeType: 'image/png', buffer: Buffer.from(TINY_PNG) })
    await expect(page.locator('svg.preview image')).toHaveCount(n)
  }
  // Dragging a signature moves it.
  await page.locator('svg.preview image').first().scrollIntoViewIfNeeded()
  const before = await page.locator('svg.preview image').first().boundingBox()
  await page.mouse.move(before!.x + 10, before!.y + 10)
  await page.mouse.down()
  await page.mouse.move(before!.x + 40, before!.y + 10, { steps: 3 })
  await page.mouse.up()
  expect((await page.locator('svg.preview image').first().boundingBox())!.x).toBeCloseTo(before!.x + 30, -1)

  await page.getByLabel('Show wording for').selectOption('speaker')
  await expect(page.locator('svg.preview')).toContainText('Certificate of Appreciation')
  await expect(page.locator('svg.preview')).toContainText('SEM-0001')
  await tool(page, 'Edit')
  await page.locator('label', { hasText: 'What do you want to change?' }).locator('select').selectOption({ label: '“Certificate of Participation”' })
  await page.getByLabel('Text for this role: Speaker').fill('Certificate for Speaker')
  await expect(page.locator('svg.preview')).toContainText('Certificate for Speaker')
  await shot(page, 'phase3-design')

  await step(page, '3. Check and export')
  await expect(page.getByText('Participant: 2, Speaker: 1')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Give out numbers' }).click()
  await shot(page, 'phase3-export')
  const zip = unzipSync(await exportFile(page))
  const speaker = (await readPdf(zip['Niño Peña.pdf']!))[0]
  expect(speaker).toContain('Certificate for Speaker')
  expect(speaker).toContain('SEM-0003')
  expect((await readPdf(zip['Ana Reyes.pdf']!))[0]).toContain('Certificate of Participation')
  await expect(page.getByText(/Save the project too/)).toBeVisible()

  await page.getByLabel(/Two certificates per A4 page/).check()
  const two = await exportFile(page)
  if (process.env.SHOTS) (await import('node:fs')).writeFileSync(`${process.env.SHOTS}/two.pdf`, two)
  expect(await readPdf(two)).toHaveLength(2)

  // Excluding someone does not renumber the rest, and a newcomer gets a fresh number.
  await step(page, '1. Names')
  await page.getByLabel('Certificate for Ana Reyes').uncheck()
  await paste(page, 'Bea Lim', 'winner')
  await step(page, '3. Check and export')
  await page.getByRole('button', { name: 'Give out numbers' }).click()
  await step(page, '1. Names')
  await expect(page.getByRole('row', { name: /Bea Lim/ })).toContainText('SEM-0004')
  await expect(page.getByRole('row', { name: /Juan dela Cruz/ })).toContainText('SEM-0002')
  expect(errors).toEqual([])
})

test('works offline after the first load, and stores only the app files', async ({ page, context, baseURL }) => {
  await page.goto('/')
  await expect(page.getByText('Ready to use offline')).toBeVisible()
  const outside: string[] = []
  context.on('request', (r) => { if (/^(http|ws)s?:/.test(r.url()) && !r.url().startsWith(baseURL!)) outside.push(r.url()) })
  await context.setOffline(true)
  await page.reload()
  await paste(page, 'Niño Peña', 'participant')
  await step(page, '2. Design')
  await expect(page.locator('svg.preview')).toBeVisible()
  await step(page, '3. Check and export')
  const zip = unzipSync(await exportFile(page))
  expect((await readPdf(zip['Niño Peña.pdf']!))[0]).toContain('Niño Peña')

  const stored = await page.evaluate(async () => {
    const urls: string[] = []
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(new URL(r.url).pathname)
    return { urls: urls.sort(), other: [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length] }
  })
  const built = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `/${f.parentPath}/${f.name}`.replace(/\\/g, '/').replace('/dist/', '/'))
  expect(stored.urls).toEqual(built.filter((f) => f !== '/sw.js').map((f) => (f === '/index.html' ? '/' : f)).sort())
  expect(stored.other).toEqual([0, 0, 0])
  expect(outside).toEqual([])
})

test('offers a new version, and protects unsaved work and other tabs', async ({ page, context }) => {
  // Serves the built app, and a changed copy of it once `next` is on.
  let next = false
  const types: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' }
  const server = createServer((req, res) => {
    const file = req.url === '/' ? 'index.html' : req.url!.slice(1)
    try {
      let body: string | Buffer = readFileSync(`dist/${file}`)
      if (next && file === 'index.html') body = String(body).replace(/<title>.*<\/title>/, '<title>Next version</title>')
      if (next && file === 'sw.js') body = String(body).replace(/VERSION = '.*'/, "VERSION = 'next'")
      res.writeHead(200, { 'content-type': types[file.split('.').pop()!] ?? 'text/plain' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((done) => server.listen(0, 'localhost', done))
  try {
    const url = `http://localhost:${(server.address() as AddressInfo).port}/`
    const button = page.getByRole('button', { name: 'Update now' })
    await page.goto(url)
    await expect(page.getByText('Ready to use offline')).toBeVisible()
    await expect(button).toHaveCount(0)
    await page.reload() // from here on the page runs on its saved copy
    const other = await context.newPage()
    await other.goto(url)

    // Coming back to an open tab is enough to notice the new version.
    next = true
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(button).toBeVisible()
    await shot(page, 'update')
    await button.click()
    await expect(page.getByText('open in another tab')).toBeVisible()
    await shot(page, 'update-tabs')
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.getByText('open in another tab')).toHaveCount(0)
    await other.close()

    await paste(page, 'Ana Reyes', 'participant')
    await button.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByLabel('Name of Ana Reyes').or(page.getByRole('row', { name: /Ana Reyes/ })).first()).toBeVisible()
    await expect(page).not.toHaveTitle('Next version')

    const native: string[] = []
    page.on('dialog', (d) => { native.push(d.type()); void d.accept() })
    await button.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Update anyway' }).click()
    await expect(page).toHaveTitle('Next version')
    await expect(page.getByText('Update done')).toBeVisible()
    await shot(page, 'update-done')
    await expect(page).toHaveURL(url)
    await expect(page.getByText('Update done')).toHaveCount(0, { timeout: 10_000 })
    await expect(button).toHaveCount(0)
    expect(native).toEqual([]) // asked once, not twice
    expect(await page.evaluate(() => caches.keys())).toEqual(['seminar-certificates-next'])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
