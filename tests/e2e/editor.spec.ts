// The certificate editor: templates, and things dropped straight onto the certificate.
import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { readPdf, TINY_PNG } from '../helpers'

const tool = (page: Page, name: string) => page.getByRole('group', { name: 'Design tools' }).getByRole('button', { name }).click()
const shot = (page: Page, name: string) => process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null
const middle = async (l: Locator) => {
  const b = (await l.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}
/** Drags with the mouse to a spot on the certificate, given as shares of its width and height. */
async function dragTo(page: Page, from: Locator, x: number, y: number, during?: () => Promise<unknown>) {
  await from.scrollIntoViewIfNeeded()
  const a = await middle(from)
  const sheet = (await page.locator('svg.preview').boundingBox())!
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(sheet.x + sheet.width * x, sheet.y + sheet.height * y, { steps: 6 })
  await during?.()
  await page.mouse.up()
}

test('templates and items are clicked or dragged onto the certificate', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await page.getByLabel('Type or paste the names').fill('Niño Peña')
  await page.getByRole('button', { name: /^Add \d+ name/ }).click()
  await page.getByRole('button', { name: '2. Design' }).click()
  const sheet = page.locator('svg.preview')
  const item = (name: string) => sheet.getByRole('button', { name, exact: true })

  // Click one template, drag another. One Undo takes back one template.
  const templates = page.getByRole('group', { name: 'Templates' })
  const categories = page.getByRole('group', { name: 'Category' })
  await page.getByRole('button', { name: 'Style only' }).click()
  await expect(categories.getByRole('button', { name: 'Seminars' })).toHaveAttribute('aria-pressed', 'true')
  await categories.getByRole('button', { name: 'Sports' }).click()
  await expect(templates.getByRole('button', { name: 'Running track' })).toBeVisible()
  await expect(templates.getByRole('button', { name: 'Waves' })).toHaveCount(0)
  await categories.getByRole('button', { name: 'All' }).click()
  await expect(templates.getByRole('button')).toHaveCount(32)
  await expect(item('Event title')).toContainText('Event title') // an empty box says what goes in it
  await templates.getByRole('button', { name: 'Waves' }).click()
  await expect(templates.getByRole('button', { name: 'Waves' })).toHaveAttribute('aria-pressed', 'true')
  await dragTo(page, templates.getByRole('button', { name: 'Color header' }), 0.5, 0.5, () => expect(sheet).toHaveClass(/drop-target/))
  await expect(templates.getByRole('button', { name: 'Color header' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(templates.getByRole('button', { name: 'Waves' })).toHaveAttribute('aria-pressed', 'true')
  // Dropped outside the certificate: nothing happens.
  await dragTo(page, templates.getByRole('button', { name: 'Color header' }), 0.5, -0.2)
  await expect(templates.getByRole('button', { name: 'Waves' })).toHaveAttribute('aria-pressed', 'true')

  // A seal lands where it is dropped.
  await tool(page, 'Elements')
  await dragTo(page, page.getByRole('button', { name: 'Seal', exact: true }), 0.8, 0.3, async () => shot(page, 'editor-drag'))
  const box = (await sheet.boundingBox())!
  const seal = await middle(item('Seal'))
  expect(seal.x).toBeCloseTo(box.x + box.width * 0.8, -1)
  expect(seal.y).toBeCloseTo(box.y + box.height * 0.3, -1)

  // The handle resizes it, arrow keys move it, Delete removes it.
  const width = async () => (await item('Seal').boundingBox())!.width
  const small = await width()
  const handle = await middle(sheet.locator('.handle').last())
  await page.mouse.move(handle.x, handle.y)
  await page.mouse.down()
  await page.mouse.move(handle.x + 40, handle.y, { steps: 4 })
  await page.mouse.up()
  expect(await width()).toBeCloseTo(small + 40, -1)
  await item('Seal').focus()
  const at = (await item('Seal').boundingBox())!.x
  await page.keyboard.press('Shift+ArrowLeft')
  expect((await item('Seal').boundingBox())!.x).toBeLessThan(at - 5)
  await page.keyboard.press('Delete')
  await expect(item('Seal')).toHaveCount(0)
  await item('Attendee name').focus()
  await page.keyboard.press('Delete')
  await expect(item('Attendee name')).toHaveCount(1)

  // A signature line opens ready to type over.
  await page.getByRole('button', { name: 'Signature line' }).click()
  await expect(page.getByRole('textbox', { name: /^Text/ })).toBeFocused()
  await page.keyboard.type('Dr. Liza Ramos\nSeminar Chair')
  await expect(sheet).toContainText('Dr. Liza Ramos')
  await tool(page, 'Elements')
  await page.getByRole('button', { name: 'Signature line' }).click()

  // A picture file dropped on the certificate.
  const files = await page.evaluateHandle((bytes) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], 'logo.png', { type: 'image/png' }))
    return data
  }, [...TINY_PNG])
  await sheet.dispatchEvent('drop', { dataTransfer: files, clientX: box.x + box.width / 2, clientY: box.y + 60 })
  await expect(item('logo.png')).toHaveCount(1)
  expect((await middle(item('logo.png'))).x).toBeCloseTo(box.x + box.width / 2, -1)

  // Double click opens the words of any item.
  await item('Event title').dblclick()
  await expect(page.getByRole('textbox', { name: 'Event title' })).toBeFocused()
  await page.keyboard.type('Pagsasanay sa Peñafrancia')
  await tool(page, 'Elements')
  await page.getByRole('button', { name: 'Laurel' }).click()
  await shot(page, 'editor-add')

  await page.getByRole('button', { name: '3. Check and export' }).click()
  await expect(page.getByText(/^Still the sample wording: Signer/)).toBeVisible()
  await page.getByLabel(/I checked these/).check()
  await page.getByLabel(/One combined PDF/).check()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()])
  const [text] = await readPdf(new Uint8Array(readFileSync(await download.path())))
  for (const words of ['Niño Peña', 'Dr. Liza Ramos', 'Seminar Chair', 'Pagsasanay sa Peñafrancia']) expect(text).toContain(words)
  expect(errors).toEqual([])
})

test('guides, undo, redo, copy and paste work like a design program', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '2. Design' }).click()
  const sheet = page.locator('svg.preview')
  const item = (name: string) => sheet.getByRole('button', { name, exact: true })
  // Without the outline, which gets thicker with keyboard focus.
  const left = (name: string) => item(name).locator('.box').evaluate((box) => {
    const { a, e } = (box as SVGRectElement).getScreenCTM()!
    return { x: e + a * Number(box.getAttribute('x')), width: a * Number(box.getAttribute('width')) }
  })
  await tool(page, 'Elements')
  await page.getByRole('button', { name: 'Seal', exact: true }).click()
  await page.getByRole('button', { name: 'Star', exact: true }).click()
  await expect(item('Star')).toBeFocused()

  // Dragged near the left edge of the seal, the star lines up with it.
  const drag = async (name: string, dx: number, dy: number, during?: () => Promise<void>) => {
    const from = await middle(item(name))
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 })
    await during?.()
    await page.mouse.up()
  }
  await drag('Seal', -200, 20)
  const [seal, star] = [await left('Seal'), await left('Star')]
  await drag('Star', seal.x - star.x + 4, -40, async () => {
    await expect(sheet.locator('.guide')).not.toHaveCount(0)
    await shot(page, 'editor-guides')
  })
  expect((await left('Star')).x).toBeCloseTo(seal.x, 0)
  await expect(sheet.locator('.guide')).toHaveCount(0)
  // Alt turns the guides off.
  await page.keyboard.down('Alt')
  await drag('Star', 5, 0)
  await page.keyboard.up('Alt')
  expect((await left('Star')).x).toBeCloseTo(seal.x + 5, 0)

  // Two drags are two steps. Escape cancels a drag.
  await page.keyboard.press('Control+z')
  expect((await left('Star')).x).toBeCloseTo(seal.x, 0)
  await page.keyboard.press('Control+z')
  expect((await left('Star')).x).toBeCloseTo(star.x, 0)
  await page.keyboard.press('Control+y')
  expect((await left('Star')).x).toBeCloseTo(seal.x, 0)
  await page.keyboard.press('Control+Shift+z')
  expect((await left('Star')).x).toBeCloseTo(seal.x + 5, 0)
  await expect(page.getByRole('button', { name: 'Redo' })).toBeDisabled()
  await drag('Star', 90, -90, () => page.keyboard.press('Escape'))
  expect((await left('Star')).x).toBeCloseTo(seal.x + 5, 0)

  // The left handle keeps the right side still.
  await item('Star').focus()
  const before = await left('Star')
  const handle = await middle(sheet.locator('.handle').first())
  await page.mouse.move(handle.x, handle.y)
  await page.mouse.down()
  await page.mouse.move(handle.x - 30, handle.y, { steps: 4 })
  await page.mouse.up()
  const after = await left('Star')
  expect(after.x + after.width).toBeCloseTo(before.x + before.width, 0)
  expect(after.width).toBeGreaterThan(before.width + 20)

  // Copy, paste, duplicate, cut. Several of one kind are numbered.
  const stars = sheet.getByRole('button', { name: /^Star/ })
  await item('Star').focus()
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await expect(stars).toHaveCount(2)
  await page.keyboard.press('Control+d')
  await expect(stars).toHaveCount(3)
  await page.keyboard.press('Control+x')
  await expect(stars).toHaveCount(2)
  await page.keyboard.press('Control+v')
  await expect(stars).toHaveCount(3)
  await item('Attendee name').focus()
  await page.keyboard.press('Control+d')
  await expect(page.getByText('Attendee name can only be on the certificate once.')).toBeVisible()

  // In the wording box the same keys undo the design; other boxes keep their own undo.
  await item('Event title').dblclick()
  await page.keyboard.type('Ignite')
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('textbox', { name: 'Event title' })).toHaveValue('')
  await page.keyboard.press('Control+y')
  await expect(sheet).toContainText('Ignite')
  await page.getByRole('button', { name: '1. Names' }).click()
  await page.getByLabel('Type or paste the names').click()
  await page.keyboard.type('Ana')
  await page.keyboard.press('Control+z')
  await page.getByRole('button', { name: '2. Design' }).click()
  await expect(sheet).toContainText('Ignite')
})

test('ready-made certificate, fields from a spreadsheet, layers and a picture placeholder', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await page.getByRole('button', { name: '2. Design' }).click()
  const sheet = page.locator('svg.preview')
  const item = (name: string) => sheet.getByRole('button', { name, exact: true })
  const templates = page.getByRole('group', { name: 'Templates' })
  await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: 'All' }).click()
  await expect(templates.getByRole('button')).toHaveCount(16)
  await shot(page, 'v7-templates')
  await templates.getByRole('button', { name: 'Contest winner' }).click()

  // Details typed once appear in the wording. Blanks are shown until then.
  await expect(sheet).toContainText('{Place}')
  await page.getByLabel('Event title').fill('Fake Division Quiz Bee')
  await page.getByLabel('Date', { exact: true }).fill('March 25, 2026')
  await page.getByLabel('Category', { exact: true }).fill('Science')
  await expect(sheet).toContainText('for winning in Science at the Fake Division Quiz Bee')
  await shot(page, 'v7-fields')

  // Columns with the same name as a field are kept without asking; the others wait for a tick.
  await page.getByRole('button', { name: '1. Names' }).click()
  await page.locator('input[accept=".csv,.txt,.xlsx"]').first().setInputFiles({ name: 'winners.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Place,School,Shirt size\nNiño Peña,First Place,Fake Science High School,M\nAna Reyes,Second Place,,L\n') })
  await expect(page.getByRole('checkbox', { name: 'Place' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Shirt size' })).not.toBeChecked()
  await shot(page, 'v7-import')
  await page.getByRole('button', { name: /^Add \d+ name/ }).click()
  await expect(page.getByLabel('Place of Niño Peña')).toHaveValue('First Place')
  await shot(page, 'v7-names')

  // A field that is empty for one person is named before export.
  await page.getByRole('button', { name: '3. Check and export' }).click()
  await expect(page.getByText(/School is not filled in for some people.*\(1\): Ana Reyes/)).toBeVisible()
  await expect(page.getByText(/No picture added yet.*Signature 1, Signature 2/)).toBeVisible()
  await shot(page, 'v7-export')
  await page.getByRole('button', { name: '1. Names' }).click()
  await page.getByLabel('School of Ana Reyes').fill('Fake National High School')
  await page.getByLabel('School of Ana Reyes').blur()
  await page.getByRole('button', { name: '3. Check and export' }).click()
  await expect(page.getByText(/School is not filled in/)).toHaveCount(0)

  // Layers: drag the front one down, hide, lock, rename.
  await page.getByRole('button', { name: '2. Design' }).click()
  await tool(page, 'Elements')
  await page.getByPlaceholder('Find an element').fill('rect')
  await page.getByRole('button', { name: 'Rectangle' }).click()
  await shot(page, 'v7-elements')
  await tool(page, 'Layers')
  const rows = page.locator('.layers li[data-row]')
  await expect(rows.first()).toContainText('Rectangle')
  const [from, to] = [await middle(rows.nth(0)), await middle(rows.nth(3))]
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y + 4, { steps: 5 })
  await shot(page, 'v7-layers')
  await page.mouse.up()
  await expect(rows.nth(3)).toContainText('Rectangle')
  await page.getByRole('button', { name: 'To back' }).click()
  await expect(rows.last()).toContainText('Rectangle')
  await expect(sheet.locator('.field').first()).toHaveAttribute('aria-label', 'Rectangle')
  await rows.last().locator('.name').dblclick()
  await page.keyboard.type('Panel')
  await page.keyboard.press('Enter')
  await expect(item('Panel')).toHaveCount(1)
  await page.getByRole('button', { name: 'Lock Panel' }).click()
  const place = await item('Panel').locator('.box').getAttribute('x')
  await item('Panel').focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Delete')
  expect(await item('Panel').locator('.box').getAttribute('x')).toBe(place)
  await page.getByRole('button', { name: 'Hide Panel' }).click()
  await expect(item('Panel')).toHaveCount(0)

  // A picture dropped on a placeholder fills it.
  const files = await page.evaluateHandle((bytes) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], 'sign.png', { type: 'image/png' }))
    return data
  }, [...TINY_PNG])
  const slot = await middle(item('Signature 1'))
  await sheet.dispatchEvent('drop', { dataTransfer: files, clientX: slot.x, clientY: slot.y })
  await expect(sheet.locator('image')).toHaveCount(1)
  await expect(item('Signature 1')).toHaveCount(1)

  // An unknown word in braces can be made into a field.
  await item('“proudly awarded to”').dblclick()
  await page.keyboard.type('Room {Room}, ')
  await page.getByRole('group', { name: 'Insert a field' }).getByRole('button', { name: 'Place', exact: true }).click()
  await expect(page.getByRole('textbox', { name: /^Text/ })).toHaveValue('Room {Room}, {Place}')
  await page.getByRole('button', { name: 'Let me fill it in' }).click()
  await shot(page, 'v7-edit')
  await tool(page, 'Fields')
  await page.getByLabel('Room', { exact: true }).fill('12')

  await page.getByRole('button', { name: '3. Check and export' }).click()
  await page.getByLabel(/I checked these/).check()
  await page.getByLabel(/One combined PDF/).check()
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()])
  const pages = await readPdf(new Uint8Array(readFileSync(await download.path())))
  for (const words of ['First Place', 'Niño Peña', 'Fake Science High School', 'Room 12, First Place']) expect(pages[0]).toContain(words)
  for (const words of ['Second Place', 'Ana Reyes', 'Fake National High School', 'Room 12, Second Place']) expect(pages[1]).toContain(words)
  expect(errors).toEqual([])
})

test('the right-click menu cuts, pastes, deletes and changes the layer', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await page.getByRole('button', { name: '2. Design' }).click()
  const sheet = page.locator('svg.preview')
  const item = (name: string) => sheet.getByRole('button', { name, exact: true })
  const menu = page.getByRole('menu')
  const choose = (name: string) => menu.getByRole('menuitem', { name }).click()
  const order = () => sheet.locator('[data-id]').evaluateAll((all) => all.map((g) => g.getAttribute('aria-label')))
  await tool(page, 'Elements')
  await page.getByRole('button', { name: 'Seal', exact: true }).click()
  expect((await order()).at(-1)).toBe('Seal')

  // Layers: one step, all the way, or a chosen place. Undo takes it back.
  await item('Seal').click({ button: 'right' })
  await shot(page, 'menu-main')
  await expect(menu.getByRole('menuitem', { name: 'Bring to front' })).toBeDisabled()
  await choose('Send to back')
  expect((await order())[0]).toBe('Seal')
  await page.keyboard.press('Control+z')
  await item('Seal').click({ button: 'right' })
  await choose('Choose its layer')
  await shot(page, 'menu-layers')
  await choose('Attendee name')
  const now = await order()
  expect(now.indexOf('Attendee name')).toBe(now.indexOf('Seal') + 1)

  // Cut, then paste on an empty spot, where the pointer is.
  await page.keyboard.press('Control+z')
  await item('Seal').click({ button: 'right' })
  await choose('Cut')
  await expect(item('Seal')).toHaveCount(0)
  const box = (await sheet.boundingBox())!
  await page.mouse.click(box.x + 6, box.y + 6, { button: 'right' })
  await choose('Paste here')
  const seal = await middle(item('Seal'))
  expect(seal.x).toBeCloseTo(box.x + 6, -1)

  await item('Seal').click({ button: 'right', position: { x: 45, y: 45 } })
  await choose('Duplicate')
  await expect(item('Seal 2')).toHaveCount(1)
  await item('Seal 2').click({ button: 'right' })
  await choose('Delete')
  await expect(item('Seal')).toHaveCount(1)

  // The name stays, and the menu says why. Escape closes it.
  await item('Attendee name').click({ button: 'right' })
  await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeDisabled()
  await expect(menu).toContainText('Every certificate needs this one')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  // The same menu in Layers.
  await tool(page, 'Layers')
  await page.locator('.layers').getByRole('button', { name: 'Seal', exact: true }).click({ button: 'right' })
  await choose('Hide')
  await expect(item('Seal')).toHaveCount(0)
  await expect(page.getByText(/Seal is hidden/)).toBeVisible()
  await page.locator('.layers').getByRole('button', { name: 'Seal', exact: true }).click({ button: 'right' })
  await choose('Show')
  await expect(item('Seal')).toHaveCount(1)
  expect(errors).toEqual([])
})
