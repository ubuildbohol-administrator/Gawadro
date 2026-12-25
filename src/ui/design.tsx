import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { addCopy, addItem, addPlaceholders, ART_RATIO, artHeight, BUILT_IN, changePage, containRect, defaultDesign, fillSlot, FONT_IDS, layersOf, moveLayer, pageSize, patchItem, patchLayer, recipientOf, removable, removeItem, STRETCHY, TEMPLATE_IDS, tokenKey, tokenNames, usesNumbers, type Art, type ArtKind, type ItemChange, type Design, type Field, type Numbering, type Page, type Recipient, type Signature, type TemplateId } from '../core/design'
import { fitField, fitNames } from '../core/check'
import type { Role } from '../core/names'
import type { Project } from '../core/project'
import { applyExample, EXAMPLE_IDS, EXAMPLES, exampleSample, type ExampleId } from '../pdf/examples'
import { FONT_LABELS } from '../pdf/fonts'
import { addLogo, applyTemplate, ART_GROUPS, ART_LABELS, artShapes, CATEGORIES, TEMPLATES, turnPage, type Category } from '../pdf/templates'
import { runJob } from '../worker/client'
import type { Commit } from './app'
import { Menu, type Choice } from './menu'
import { readUpload, uprightJpeg, useBackgroundUrl, type LoadedFonts } from './assets'
import { Fields } from './fields'
import { filledLabel, GROUPS, nameItems, onlyToken } from './labels'
import { Layers } from './layers'
import { ROLE_LABELS, RoleSelect } from './names'
import { ask, DragButton, keysTaken, PageHead } from './parts'
import { pagePoint, paths, Preview } from './preview'

const MM = 72 / 25.4
const SAMPLE = 'Juan Miguel dela Cruz'
const TABS = {
  Templates: 'M3 4h18v7H3zM3 14h8v6H3zM14 14h7v6h-7z',
  Elements: 'M4 4h7v7H4zM17.5 3.5l4 7h-8zM7.5 13.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM14 14h7v6h-7z',
  Fields: 'M8 4c-3 0-1 7-4 8 3 1 1 8 4 8M16 4c3 0 1 7 4 8-3 1-1 8-4 8M10 12h4',
  Layers: 'M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5',
  Edit: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5',
  Page: 'M6 3h9l4 4v14H6zM14.5 3v5H19',
}
const ART_SIZE: Partial<Record<ArtKind, number>> = { seal: 80, ribbon: 72, laurel: 110, star: 36, line: 220, divider: 200, stars: 120, banner: 260, rays: 100, flourish: 190, sprig: 110, badge: 90, shield: 70, box: 200, round: 200, oval: 160, dots: 140, slot: 90 }
const SHORTCUTS = [
  ['Right-click', 'Everything you can do with a thing'], ['Ctrl+Z', 'Undo'], ['Ctrl+Y', 'Redo'], ['Ctrl+C, X, V', 'Copy, cut, paste. Pictures from other programs too'], ['Ctrl+D', 'Duplicate'],
  ['Ctrl+] and [', 'Move in front of or behind other things'], ['Arrow keys', 'Move a little. With Shift, move more'], ['Delete', 'Remove'], ['Enter', 'Edit the words'],
  ['Shift while dragging', 'Keep to one direction'], ['Alt while dragging', 'Turn off the lines that help you line things up'], ['Esc while dragging', 'Cancel'], ['Ctrl+S', 'Save the project'],
]
type At = { x: number; y: number }

interface MenuAt { x: number; y: number; onItem: boolean; page?: At }

export function DesignStep({ project, commit, fonts, goTo, undo }: { project: Project; commit: Commit; fonts: LoadedFonts | null; goTo: (step: number) => void; undo: () => void }) {
  const { design, attendees } = project
  const [selected, setSelected] = useState('event')
  const [sample, setSample] = useState<'longest' | 'typical'>('longest')
  const [role, setRole] = useState<Role>('participant')
  const [tab, setTab] = useState<keyof typeof TABS>('Templates')
  const textBox = useRef<HTMLTextAreaElement>(null)
  const pictureInput = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState('')
  const [menu, setMenu] = useState<MenuAt | null>(null)
  const copied = useRef<Field | Signature | Art | null>(null)
  const copiedAs = useRef('') // a later copy from another program wins
  const shortcut = useRef<(e: Event) => void>(() => {})
  useEffect(() => {
    const run = (e: Event) => shortcut.current(e)
    const events = ['copy', 'cut', 'paste', 'keydown']
    events.forEach((name) => addEventListener(name, run))
    return () => events.forEach((name) => removeEventListener(name, run))
  }, [])
  const background = useBackgroundUrl(design.background)
  const longest = useMemo(() => fonts && fitNames(design, attendees, fonts.metrics), [design, attendees, fonts])
  const setDesign = (change: (d: Design) => Design, key?: string) => commit((p) => ({ ...p, design: change(p.design) }), key)
  const setItem = (id: string, change: ItemChange, key = Object.keys(change).join()) => setDesign((d) => patchItem(d, id, change), `${id}.${key}`)

  if (!fonts || !longest) return <p>Loading fonts...</p>
  const picked = longest[sample === 'longest' ? 0 : Math.floor(longest.length / 2)]
  const sampled = recipientOf(design, { name: picked?.attendee.name || SAMPLE, role, extra: picked?.attendee.extra ?? {}, number: picked?.attendee.number ?? design.numbering.next }) // the next number stands in until numbers are given
  // Blanks show as {Venue} here, so it is clear what is still to be filled in.
  const named = nameItems(design)
  const nameOf = (id: string) => named.find((i) => i.id === id)!.name
  const names = [...BUILT_IN, ...design.placeholders.map((p) => p.name)]
  const who: Recipient = { ...sampled, values: Object.fromEntries(Object.entries(sampled.values!).map(([key, value]) => [key, value.trim() ? value : `{${names.find((n) => tokenKey(n) === key)}}`])) }
  const picture = design.signatures.find((s) => s.id === selected)
  const art = design.art.find((a) => a.id === selected)
  const field = picture || art ? null : (design.fields.find((f) => f.id === selected) ?? design.fields[0]!)
  const item = (picture ?? art ?? field)!
  const layer = layersOf(design).find((l) => l.id === item.id)!
  const slot = art?.kind === 'slot' ? art : null
  const fit = field && fitField(design, field, who, fonts.metrics[field.font])
  const page = pageSize(design.page)

  const upload = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    if (!file) return
    setStatus(`Reading "${file.name}"...`)
    try {
      const bytes = await uprightJpeg(await readUpload(file, 25))
      const info = await runJob('inspectBackground', [bytes]).result
      setDesign((d) => ({
        ...changePage(d, { ...d.page, landscape: info.width >= info.height }),
        background: { ...info, bytes, fileName: file.name },
      }))
      setStatus('')
    } catch (e) {
      setStatus((e as Error).message)
    } finally {
      input.value = ''
    }
  }
  const setPage = (change: Partial<Page>) => setDesign((d) => turnPage(d, { ...d.page, ...change }))
  /** Signatures sit low on the page and logos in a row at the top, unless dropped somewhere. */
  const addPicture = async (file: File | undefined, place: 'signature' | 'logo' | At | { into: string }) => {
    if (!file) return
    setStatus(`Reading "${file.name}"...`)
    try {
      const bytes = await uprightJpeg(await readUpload(file, 5))
      const { type, width, height } = await runJob('inspectBackground', [bytes]).result
      if (type === 'pdf') throw new Error('Use a PNG or JPG image here. A PDF can only be the background.')
      if (typeof place === 'object' && 'into' in place) {
        setDesign((d) => fillSlot(d, place.into, { type, fileName: file.name, bytes, width, height }))
        pick(place.into)
        return setStatus('')
      }
      const tall = place === 'signature' ? 45 : place === 'logo' ? 52 : 70
      const w = Math.min(tall * 2.5, (tall * width) / height)
      const id = `picture-${Date.now()}`
      setDesign((d) => {
        if (place === 'logo') return addLogo(d, { id, type, fileName: file.name, bytes, width, height, w, x: 0, y: 0 })
        const at = place === 'signature' ? { x: page.width * (0.25 + 0.25 * (d.signatures.length % 3)), y: page.height * 0.8 - (w * height) / width / 2 } : place
        return addItem(d, { id, type, fileName: file.name, bytes, width, height, w, x: at.x - w / 2, y: at.y - (w * height) / width / 2 })
      })
      pick(id)
      setStatus('')
    } catch (e) {
      setStatus((e as Error).message)
    }
  }
  const setNumbering = (change: Partial<Numbering>) => setDesign((d) => ({ ...d, numbering: { ...d.numbering, ...change } }), `numbering.${Object.keys(change).join()}`)
  const highest = attendees.reduce((max, a) => Math.max(max, a.number ?? 0), 0)
  const clearNumbers = async () => {
    if (!(await ask('Clear every certificate number?', 'Certificates you already gave out may no longer match this list. You can undo this.', 'Clear numbers'))) return
    commit((p) => ({ ...p, attendees: p.attendees.map((a) => ({ ...a, number: null })), design: { ...p.design, numbering: { ...p.design.numbering, next: 1 } } }))
  }
  const look = design.background.type === 'template' ? TEMPLATES[design.background.id] : null
  const addField = (what: 'text' | 'paragraph' | 'given' | 'signer' | 'number' | 'token', at?: At, token = '') => {
    const id = `${what}-${design.fields.length}-${Date.now()}`
    const area = design.fields.find((f) => f.kind === 'name')! // the main column, which keeps clear of the artwork
    const signers = design.fields.filter((f) => f.rule && f.kind === 'text').length
    const place = {
      text: { text: 'New text', x: 0.5, y: 0.78, width: area.width / 2, size: 14 },
      paragraph: { text: 'for taking part in {Event}, held on {Date}.', x: 0.5, y: 0.7, width: area.width * 0.8, size: 14 },
      given: { text: 'Given on {Date} at {Venue}', x: 0.5, y: 0.74, width: area.width * 0.6, size: 13 },
      token: { text: `{${token}}`, x: 0.5, y: 0.78, width: area.width / 2, size: 18 },
      signer: { text: 'Name of signer\nPosition', x: [0.2, 0.8, 0.5][signers % 3]!, y: 0.845, width: Math.min(170, area.width * 0.42), size: 12 },
      number: { text: '', x: 0.5, y: 0.905, width: area.width / 3, size: 10 },
    }[what]
    const { x, y } = at ?? { x: area.x + area.width * place.x, y: page.height * place.y }
    setDesign((d) => addItem(what === 'given' ? addPlaceholders(d, ['Venue']) : d, {
        id, kind: what === 'number' ? 'number' : 'text', text: place.text, byRole: {}, rule: what === 'signer', stacked: false, wrap: what === 'paragraph' ? 4 : 0, x: x - place.width / 2, y, width: place.width,
        size: place.size, minSize: 7, font: look?.fonts.body ?? 'serif', color: look?.body ?? '#444444', align: 'center',
    }))
    open(id)
  }
  const addArt = (kind: ArtKind, at?: At) => {
    const id = `${kind}-${design.art.length}-${Date.now()}`
    const around = kind === 'frame' || kind === 'double' || kind === 'corners'
    const w = around ? page.width - 72 : (ART_SIZE[kind] ?? 60)
    const h = around ? page.height - 72 : w * ART_RATIO[kind]
    const shift = (design.art.length % 5) * 14 // so a second one does not hide the first
    const column = design.fields.find((f) => f.kind === 'name')!
    const { x, y } = around ? { x: page.width / 2, y: page.height / 2 } : at ?? { x: column.x + column.width / 2 + shift, y: page.height * 0.8 + shift }
    setDesign((d) => addItem(d, { id, kind, x: x - w / 2, y: y - h / 2, w, ...(STRETCHY.has(kind) && { h }), color: look?.accent ?? '#1f3a4d' }))
    pick(id)
  }
  /** Selects a new item and gives it the keyboard, so arrow keys and Delete work on it at once. */
  const pick = (id: string) => {
    setSelected(id)
    setTimeout(() => document.querySelector<SVGElement>(`.preview [data-id="${id}"]`)?.focus({ preventScroll: true }))
  }
  const place = (from: Field | Signature | Art) => {
    const id = `copy-${Date.now()}-${design.fields.length + design.signatures.length + design.art.length}`
    setDesign((d) => addCopy(d, from, id))
    copied.current = { ...from, x: from.x + 12, y: from.y + 12 } // the next one lands beside this one
    setStatus('')
    pick(id)
  }
  shortcut.current = (e) => {
    if (keysTaken()) return
    const single = field && field.kind !== 'text'
    const refuse = () => setStatus(`${nameOf(field!.id)} can only be on the certificate once.`)
    if (e instanceof KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || !['d', '[', ']'].includes(e.key.toLowerCase())) return
      e.preventDefault()
      if (e.key !== 'd' && e.key !== 'D') return setDesign((d) => moveLayer(d, item.id, layersOf(d).findIndex((l) => l.id === item.id) + (e.key === ']' ? 1 : -1)))
      return single ? refuse() : place(item)
    }
    const { clipboardData } = e as ClipboardEvent
    if (!clipboardData) return
    const label = field ? field.text : picture ? picture.fileName : ART_LABELS[art!.kind]
    if (e.type === 'paste') {
      const file = clipboardData.files[0]
      if (file) void addPicture(file, slot ? { into: slot.id } : { x: page.width / 2, y: page.height / 2 })
      else if (copied.current && clipboardData.getData('text/plain') === copiedAs.current) place(copied.current)
      else return
      return e.preventDefault()
    }
    // Text selected elsewhere on the page is copied as usual.
    if (!document.activeElement?.closest('svg.preview') && String(getSelection())) return
    e.preventDefault()
    if (single) return refuse()
    clipboardData.setData('text/plain', label)
    copied.current = item
    copiedAs.current = clipboardData.getData('text/plain')
    if (e.type === 'cut' && !layer.locked) setDesign((d) => removeItem(d, item.id))
  }
  const openMenu = (id: string, e: MouseEvent) => {
    if (id) setSelected(id)
    const svg = document.querySelector<SVGSVGElement>('svg.preview')!
    setMenu({ x: e.clientX, y: e.clientY, onItem: !!id, ...(!id && { page: pagePoint(svg, e) }) })
  }
  /** Runs the same code as the keyboard shortcut. */
  const clip = (what: 'copy' | 'cut') => {
    document.querySelector<SVGElement>(`.preview [data-id="${item.id}"]`)?.focus({ preventScroll: true })
    document.execCommand(what)
  }
  // shortcut: a web page may not read the clipboard from a menu without asking, so pictures from other programs need Ctrl+V.
  const paste = (at?: At) => {
    const from = copied.current
    if (!from) return setStatus('Nothing is copied here yet. For a picture from another program, press Ctrl+V.')
    place(at ? { ...from, x: at.x - ('text' in from ? from.width : from.w) / 2 - 12, y: at.y - 12 } : from)
  }
  const menuGroups = (): Choice[][] => {
    if (!menu!.onItem) return [[
      { label: 'Paste here', keys: 'Ctrl+V', run: () => paste(menu!.page) },
      { label: 'Add text here', run: () => addField('text', menu!.page) },
    ]]
    const once = !!field && field.kind !== 'text'
    const setLayer = (change: Parameters<typeof patchLayer>[2]) => setDesign((d) => patchLayer(d, item.id, change))
    return [
      [
        field ? { label: 'Edit', keys: 'Enter', run: () => open(item.id) } : { label: slot ? 'Choose picture' : picture ? 'Replace picture' : 'Edit', run: () => (slot || picture ? pictureInput.current?.click() : open(item.id)) },
        { label: 'Cut', keys: 'Ctrl+X', off: once || layer.locked, run: () => clip('cut') },
        { label: 'Copy', keys: 'Ctrl+C', off: once, run: () => clip('copy') },
        { label: 'Paste', keys: 'Ctrl+V', run: () => paste() },
        { label: 'Duplicate', keys: 'Ctrl+D', off: once, run: () => place(item) },
        { label: 'Delete', keys: 'Delete', off: layer.locked || (!!field && !removable(field)), run: () => setDesign((d) => removeItem(d, item.id)) },
      ],
      [
        { label: 'Center on page', off: layer.locked, run: center },
        { label: layer.locked ? 'Unlock' : 'Lock in place', run: () => setLayer({ locked: !layer.locked }) },
        { label: layer.hidden ? 'Show' : 'Hide', run: () => {
          setLayer({ hidden: !layer.hidden })
          setStatus(layer.hidden ? '' : `${nameOf(item.id)} is hidden and will not print. To show it again, click its eye under Layers.`)
        } },
      ],
    ]
  }
  const menuNote = !menu?.onItem ? '' : layer.locked ? 'This is locked. Unlock it to move, cut or delete it.'
    : field && !removable(field) ? 'Every certificate needs this one, so it cannot be cut, copied or deleted. You can hide it.'
    : field?.kind === 'number' ? 'A certificate has only one number, so this cannot be copied.' : ''
  const stack = layersOf(design).reverse()
  /** Shows the settings, with the text ready to type over. */
  const open = (id: string) => {
    setSelected(id)
    if (design.art.some((a) => a.id === id && a.kind === 'slot')) return pictureInput.current?.click()
    setTab('Edit')
    setTimeout(() => textBox.current?.select())
  }
  const center = () => setItem(item.id, { x: (page.width - (field?.width ?? (picture ?? art)!.w)) / 2 })
  const number = (label: string, value: number, set: (n: number) => void, unit: string, min: number, max: number) => (
    <label>
      {label} {unit && `(${unit})`}
      <input type="number" step="0.5" min={min} max={max} value={Math.round(value * 10) / 10}
        onChange={(e) => {
          const n = e.currentTarget.valueAsNumber
          if (Number.isFinite(n)) set(Math.min(max, Math.max(min, n)))
          else e.currentTarget.value = String(Math.round(value * 10) / 10)
        }} />
    </label>
  )
  const opacity = number('Opacity', layer.opacity * 100, (n) => setDesign((d) => patchLayer(d, item.id, { opacity: n / 100 }), `${item.id}.opacity`), '%, lower is fainter', 5, 100)
  const setText = (f: Field, text: string) =>
    f.kind === 'text' && role !== 'participant' ? setItem(f.id, { byRole: { ...f.byRole, [role]: text } }) : setItem(f.id, { text })
  const insert = (token: string) => {
    const box = textBox.current
    if (!field || !box) return
    const [from, to] = [box.selectionStart, box.selectionEnd]
    setText(field, `${box.value.slice(0, from)}{${token}}${box.value.slice(to)}`)
    setTimeout(() => {
      box.focus()
      box.setSelectionRange(from + token.length + 2, from + token.length + 2)
    })
  }
  const words = field && field.kind !== 'name' && field.kind !== 'number' ? (field.byRole[role] ?? field.text) : null
  const token = onlyToken(words ?? '')
  const unknown = [...new Set(tokenNames(words ?? ''))].filter((n) => !names.some((x) => tokenKey(x) === tokenKey(n)))
  const useExample = (id: ExampleId) => {
    setDesign((d) => applyExample(d, id))
    setSelected('title')
    setTab('Fields')
    setStatus(`"${EXAMPLES[id].label}" is on the certificate. Fill in the details beside it. Undo brings the old one back.`)
  }
  const bg = design.background
  const area = bg.type === 'template' ? null : containRect(bg.width, bg.height, page)

  return (
    <>
    <PageHead title="Design the certificate" text="Start from a ready-made certificate, fill in the details, then change anything you like.">
      <button class="large primary" onClick={() => goTo(2)}>Continue to export</button>
    </PageHead>
    {menu && (
      <Menu key={`${menu.x} ${menu.y}`} x={menu.x} y={menu.y} title={menu.onItem ? nameOf(item.id) : 'Certificate'} groups={menuGroups()} note={menuNote} onClose={() => setMenu(null)}
        stack={menu.onItem ? { id: item.id, rows: stack.map((l) => ({ id: l.id, name: nameOf(l.id) })), move: (row) => setDesign((d) => moveLayer(d, item.id, stack.length - 1 - row)) } : undefined} />
    )}
    <div class="designer">
      <div class={`sticky stack ${design.page.landscape ? 'wide' : ''}`} style={{ '--aspect': page.width / page.height }}>
        <div class="row">
          <label>
            Preview with
            <select value={sample} onChange={(e) => setSample(e.currentTarget.value as typeof sample)}>
              <option value="longest">Longest name</option>
              <option value="typical">Typical name</option>
            </select>
          </label>
          <label>Show wording for <RoleSelect value={role} onChange={setRole} /></label>
          {!attendees.length && <span class="muted">Showing a sample name.</span>}
        </div>
        <div onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const p = pagePoint(e.currentTarget.querySelector('svg')!, e)
            const shown = new Set(layersOf(design).filter((l) => !l.hidden).map((l) => l.id))
            const under = design.art.findLast((a) => a.kind === 'slot' && shown.has(a.id) && p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + artHeight(a))
            void addPicture(e.dataTransfer?.files[0], under ? { into: under.id } : p)
          }}>
          <Preview design={design} who={who} fonts={fonts} backgroundUrl={background.url} edit={{
            selected: item.id,
            onSelect: setSelected,
            onOpen: open,
            onMove: (id, x, y, key) => setItem(id, { x, y }, key),
            onResize: (id, change, key) => setItem(id, 'w' in change && design.fields.some((f) => f.id === id) ? { x: change.x, width: change.w } : change, key),
            onCancel: undo,
            onMenu: openMenu,
            onRemove: (id) => design.fields.some((f) => f.id === id && !removable(f)) || setDesign((d) => removeItem(d, id)),
          }} />
          <input ref={pictureInput} type="file" hidden aria-label="Picture for the placeholder" accept=".png,.jpg,.jpeg" onChange={(e) => {
            void addPicture(e.currentTarget.files?.[0], { into: item.id })
            e.currentTarget.value = ''
          }} />
        </div>
        <p role="status">{status}</p>
        {background.error && <p class="error">{background.error}</p>}
        {field && fit?.layout.overflow && <p class="warning">{nameOf(field.id)} is too long for its space, even at the smallest letters. Shorten it, or drag its side handles to make it wider.</p>}
        {field && fit?.layout.shrunk && !fit.layout.overflow && <p class="muted">{nameOf(field.id)} prints in smaller letters so it fits.</p>}
      </div>

      <div class="panel inspector">
        <div class="tabs" role="group" aria-label="Design tools">
          {(Object.keys(TABS) as (keyof typeof TABS)[]).map((t) => <button key={t} aria-pressed={t === tab} onClick={() => setTab(t)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={TABS[t]} /></svg>{t}</button>)}
        </div>

        {tab === 'Templates' && (
          <section>
            <h2>Templates</h2>
            <Gallery page={design.page} current={bg.type === 'template' ? bg.id : ''} fonts={fonts} onExample={useExample} onPick={(id) => setDesign((d) => applyTemplate(d, id))} />
            <h3>From Canva, or your own background</h3>
            <p class="muted">In Canva, clear the name, title and other text that this app prints. Then choose Share, Download, and PDF Print or PNG, and upload the file here.</p>
            <label class="button">
              Upload PNG, JPG, or PDF
              <input type="file" accept=".png,.jpg,.jpeg,.pdf" onChange={(e) => upload(e.currentTarget)} />
            </label>
            {bg.type !== 'template' && <p class="muted">Background: {bg.fileName}</p>}
            {area && (page.width - area.width > 3 || page.height - area.height > 3) && (
              <p class="warning">The background has a different shape from the paper, so blank margins will show. It is never stretched.</p>
            )}
          </section>
        )}

        {tab === 'Fields' && (
          <Fields design={design} attendees={attendees} commit={commit} setField={(f, text) => setItem(f.id, { text })} onAdd={(token, at) => addField('token', at, token)} goToNames={() => goTo(0)} />
        )}
        {tab === 'Layers' && (
          <Layers design={design} selected={item.id} onSelect={setSelected} onChange={setDesign} onMenu={openMenu} background={bg.type === 'template' ? `Background: ${TEMPLATES[bg.id].label}` : bg.fileName} />
        )}
        {tab === 'Elements' && (
          <section>
            <h2>Elements</h2>
            <p class="muted">Click to add, or drag to the exact spot. You can also drop a picture file straight onto the certificate.</p>
            <h3>Text</h3>
            <div class="palette">
              <DragButton onPick={(at) => addField('text', at)}><svg viewBox="0 0 40 28" aria-hidden="true"><path class="ink" d="M10 5h20v5h-2.5V7.5h-6V21H24v2h-8v-2h2.5V7.5h-6V10H10z" /></svg>Text</DragButton>
              <DragButton onPick={(at) => addField('signer', at)}><svg viewBox="0 0 40 28" aria-hidden="true"><path class="ink" d="M5 14h30v1.5H5zM12 19h16v2H12zM15 23h10v1.5H15z" /><path class="pen" d="M9 11c4-9 6-8 5-3s3 3 5-1 3 4 6 2 3-1 5-1" /></svg>Signature line</DragButton>
              <DragButton onPick={(at) => addField('paragraph', at)}><svg viewBox="0 0 40 28" aria-hidden="true"><path class="pen" d="M7 6h26M7 11.5h26M7 17h26M7 22.5h15" /></svg>Paragraph</DragButton>
              <DragButton onPick={(at) => addField('given', at)}><svg viewBox="0 0 40 28" aria-hidden="true"><path class="pen" d="M12 6h16v16H12zM12 11h16M16 4v4M24 4v4" /></svg>Date and place</DragButton>
              <DragButton disabled={usesNumbers(design)} onPick={(at) => addField('number', at)}><svg viewBox="0 0 40 28" aria-hidden="true"><path class="pen" d="M17 5l-3 18M26 5l-3 18M11 11h19M10 17h19" /></svg>Certificate number</DragButton>
            </div>
            <h3>Pictures</h3>
            <div class="row">
              {(['signature', 'logo'] as const).map((place) => (
                <label key={place} class="button">
                  {place === 'signature' ? 'Signature image' : 'Logo or picture'}
                  <input type="file" accept=".png,.jpg,.jpeg" onChange={(e) => {
                    void addPicture(e.currentTarget.files?.[0], place)
                    e.currentTarget.value = ''
                  }} />
                </label>
              ))}
            </div>
            <p class="muted">A PNG with a clear background looks best. No picture yet? <DragButton class="link" onPick={(at) => addArt('slot', at)}>Add a picture placeholder</DragButton> and fill it later.</p>
            <ElementList onPick={addArt} />
          </section>
        )}

        {tab === 'Edit' && (
          <section>
            <h2>Edit</h2>
            <label>
              What do you want to change?
              <select value={item.id} onChange={(e) => setSelected(e.currentTarget.value)}>
                {GROUPS.map((group) => [group, named.filter((i) => i.group === group)] as const).filter(([, items]) => items.length).map(([group, items]) => (
                  <optgroup key={group} label={group}>
                    {items.map((i) => <option key={i.id} value={i.id}>{i.name}{design.art.some((a) => a.id === i.id && a.kind === 'slot') && ' (no picture yet)'}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <p class="muted">Or click it on the certificate.</p>
            {layer.hidden && <p class="muted">This is hidden, so it does not print. <button class="link" onClick={() => setDesign((d) => patchLayer(d, item.id, { hidden: false }))}>Show it</button></p>}
            {layer.locked && <p class="muted">This is locked in place. <button class="link" onClick={() => setDesign((d) => patchLayer(d, item.id, { locked: false }))}>Unlock it</button></p>}
            {field && (
              <>
                {field.kind === 'name'
                  ? <p class="muted">Filled in from your list of names.</p>
                  : field.kind === 'number' ? <p class="muted">Filled in when you give out numbers on the export page. Choose how it looks under Page.</p>
                  : field.kind === 'text' && role !== 'participant' ? (
                    <>
                      <label>
                        Text for this role: {ROLE_LABELS[role]}
                        <textarea ref={textBox} rows={2} value={field.byRole[role] ?? field.text} onInput={(e) => setText(field, e.currentTarget.value)} />
                      </label>
                      {field.byRole[role] === undefined
                        ? <p class="muted">Same as participants until you change it.</p>
                        : <button onClick={() => { const { [role]: _, ...byRole } = field.byRole; setItem(field.id, { byRole }, 'reset') }}>Use the participant text</button>}
                    </>
                  )
                  : (
                    <label>
                      {field.kind === 'text' ? 'Text' : filledLabel(field.kind)} {field.kind === 'date' && '(as it should print, such as March 3 to 5, 2026)'}
                      <textarea ref={textBox} rows={2} value={field.text} onInput={(e) => setText(field, e.currentTarget.value)} />
                    </label>
                  )}
                {words !== null && (
                  <div>
                    {token
                      ? <p class="muted">This spot is filled in with: {filledLabel(token)}. {tokenKey(token) === 'name' || tokenKey(token) === 'role' ? 'It comes from your list of names.' : <button class="link" onClick={() => setTab('Fields')}>Type it under Fields</button>}</p>
                      : tokenNames(words).length > 0 && <p class="muted">Words inside {'{ }'} are filled in for you when it prints.</p>}
                    <p class="muted">Add something that fills in by itself:</p>
                    <div class="chips" role="group" aria-label="Insert a field">
                      {names.filter((n) => tokenKey(n) !== field.kind).map((n) => <button key={n} class="token" onClick={() => insert(n)}>{filledLabel(n)}</button>)}
                    </div>
                  </div>
                )}
                {unknown.map((n) => <p key={n} class="warning">{`{${n}}`} will print exactly like that, because the app does not know it. <button class="link" onClick={() => setDesign((d) => addPlaceholders(d, [n]))}>Let me fill it in</button></p>)}
                <div class="grid">
                  {number('Letter size', field.size, (n) => setItem(field.id, { size: n, minSize: Math.min(field.minSize, n) }), '', 4, 200)}
                  <label>
                    Color
                    <input type="color" value={field.color} onInput={(e) => setItem(field.id, { color: e.currentTarget.value })} />
                  </label>
                  <label>
                    Font
                    <select value={field.font} onChange={(e) => setItem(field.id, { font: e.currentTarget.value as Field['font'] })}>
                      {FONT_IDS.map((id) => <option key={id} value={id}>{FONT_LABELS[id]}</option>)}
                    </select>
                  </label>
                  <label>
                    Line up text
                    <select value={field.align} onChange={(e) => setItem(field.id, { align: e.currentTarget.value as Field['align'] })}>
                      <option value="left">On the left</option>
                      <option value="center">In the middle</option>
                      <option value="right">On the right</option>
                    </select>
                  </label>
                </div>
                {(field.kind === 'text' || field.kind === 'name') && (
                  <label class="inline"><input type="checkbox" checked={field.rule} onChange={(e) => setItem(field.id, { rule: e.currentTarget.checked })} /> {field.kind === 'name' ? 'Line below the name' : 'Line above, for signing'}</label>
                )}
                {field.kind === 'text' && (
                  <label class="inline"><input type="checkbox" checked={field.wrap > 0} onChange={(e) => setItem(field.id, { wrap: e.currentTarget.checked ? 4 : 0 })} /> Continue long text on the next line</label>
                )}
                {field.wrap > 0 && <div class="grid">{number('Most lines', field.wrap, (n) => setItem(field.id, { wrap: Math.round(n) }), '', 1, 50)}</div>}
                {field.kind === 'text' && (
                  <label class="inline"><input type="checkbox" checked={field.stacked} onChange={(e) => setItem(field.id, { stacked: e.currentTarget.checked })} /> ALL CAPITALS, with a big first word</label>
                )}
                <details>
                  <summary>Exact position and more</summary>
                  <div class="grid">
                    {number('From the left', field.x / MM, (n) => setItem(field.id, { x: n * MM }), 'mm', -100, 400)}
                    {number('From the top', field.y / MM, (n) => setItem(field.id, { y: n * MM }), 'mm', -100, 400)}
                    {number('Width', field.width / MM, (n) => setItem(field.id, { width: n * MM }), 'mm', 5, 400)}
                    {number('Smallest letters', field.minSize, (n) => setItem(field.id, { minSize: n }), 'for long text', 4, field.size)}
                    {opacity}
                  </div>
                </details>
              </>
            )}
            {slot && <p class="muted">Holds a place for a picture. It never prints. Choose a picture below, or drop one on it.</p>}
            {!field && (
              <div class="grid">
                {number('From the left', item.x / MM, (n) => setItem(item.id, { x: n * MM }), 'mm', -100, 400)}
                {number('From the top', item.y / MM, (n) => setItem(item.id, { y: n * MM }), 'mm', -100, 400)}
                {number('Width', (picture ?? art)!.w / MM, (n) => setItem(item.id, { w: n * MM }), 'mm', 5, 400)}
                {art && STRETCHY.has(art.kind) && number('Height', artHeight(art) / MM, (n) => setItem(art.id, { h: n * MM }), 'mm', 1, 400)}
                {!slot && opacity}
                {art && !slot && (
                  <label>
                    Color
                    <input type="color" value={art.color} onInput={(e) => setItem(art.id, { color: e.currentTarget.value })} />
                  </label>
                )}
              </div>
            )}
            <div class="row">
              {(picture || slot) && <button class="soft" onClick={() => pictureInput.current?.click()}>{slot ? 'Choose picture' : 'Replace picture'}</button>}
              <button disabled={layer.locked} onClick={center}>Center on page</button>
              {(!field || removable(field)) && <button disabled={layer.locked} onClick={() => setDesign((d) => removeItem(d, item.id))}>Remove</button>}
            </div>
            <details>
              <summary>Keyboard shortcuts</summary>
              <dl class="keys">
                {SHORTCUTS.map(([keys, does]) => <><dt>{keys}</dt><dd>{does}</dd></>)}
              </dl>
            </details>
          </section>
        )}

        {tab === 'Page' && (
          <>
            <section>
              <h2>Paper</h2>
              <div class="grid">
                <label>
                  Paper
                  <select value={design.page.paper} onChange={(e) => setPage({ paper: e.currentTarget.value as Page['paper'] })}>
                    <option value="A4">A4</option>
                    <option value="Letter">Letter</option>
                  </select>
                </label>
                <label>
                  Orientation
                  <select value={design.page.landscape ? 'l' : 'p'} onChange={(e) => setPage({ landscape: e.currentTarget.value === 'l' })}>
                    <option value="l">Landscape</option>
                    <option value="p">Portrait</option>
                  </select>
                </label>
              </div>
            </section>
            <section>
              <h2>Certificate numbers</h2>
              {!usesNumbers(design)
                ? <button onClick={() => addField('number')}>Print a certificate number</button>
                : (
                  <>
                    <div class="grid">
                      <label>Prefix <input value={design.numbering.prefix} placeholder="SEM-2026-" onInput={(e) => setNumbering({ prefix: e.currentTarget.value })} /></label>
                      {number('Pad with zeros to', design.numbering.digits, (n) => setNumbering({ digits: Math.round(n) }), 'digits', 1, 10)}
                      {number('Next number', design.numbering.next, (n) => setNumbering({ next: Math.round(n) }), `above ${highest}`, highest + 1, 1e9)}
                    </div>
                    <p class="muted">You give out numbers on the export page. A person keeps the same number after that, and numbers of removed people are not reused. Changing the prefix or digits changes every certificate.</p>
                    {highest > 0 && <button onClick={clearNumbers}>Clear all numbers</button>}
                  </>
                )}
            </section>
          </>
        )}
      </div>
    </div>
    </>
  )
}

/** Every element, by group, with a box to find one by name. */
function ElementList({ onPick }: { onPick: (kind: ArtKind, at?: At) => void }) {
  const [query, setQuery] = useState('')
  const wanted = query.trim().toLowerCase()
  const groups = Object.entries(ART_GROUPS).map(([name, kinds]) => [name, kinds.filter((k) => `${ART_LABELS[k]} ${name}`.toLowerCase().includes(wanted))] as const).filter(([, kinds]) => kinds.length)
  return (
    <>
      <input type="search" class="search" placeholder="Find an element" aria-label="Find an element" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
      {!groups.length && <p class="muted">Nothing here matches "{query.trim()}".</p>}
      {groups.map(([name, kinds]) => (
        <div key={name}>
          <h3>{name}</h3>
          <div class="palette">
            {kinds.map((kind) => {
              const w = Math.min(36, 26 / ART_RATIO[kind])
              const h = w * ART_RATIO[kind]
              return (
                <DragButton key={kind} onPick={(at) => onPick(kind, at)}>
                  <svg class={h < 6 ? 'thin' : ''} viewBox="0 0 40 28" aria-hidden="true">{paths(artShapes({ kind, x: 20 - w / 2, y: 14 - h / 2, w, color: '#4f7ba6' }))}</svg>
                  {ART_LABELS[kind]}
                </DragButton>
              )
            })}
          </div>
        </div>
      ))}
    </>
  )
}

/** Each picture is a real certificate, so what you pick is what you get. */
function Gallery({ page, current, fonts, onPick, onExample }: { page: Page; current: TemplateId | ''; fonts: LoadedFonts; onPick: (id: TemplateId) => void; onExample: (id: ExampleId) => void }) {
  const [mode, setMode] = useState<'ready' | 'style'>('ready')
  // Opens on the category that holds the current template, seminars first.
  const [category, setCategory] = useState<Category | 'All'>(!current || TEMPLATES[current].for.includes('Seminars') ? 'Seminars' : TEMPLATES[current].for[0]!)
  const ready = useMemo(() => mode === 'style' ? [] : EXAMPLE_IDS.map((id) => {
    const design = exampleSample(page.paper, id)
    return { id, picture: <Preview class="thumb" design={design} who={recipientOf(design, { name: 'Maria Santos', role: 'participant', number: 1, extra: {} })} fonts={fonts} backgroundUrl="" /> }
  }), [mode, page.paper, fonts])
  const samples = useMemo(() => {
    if (mode === 'ready') return []
    const words = { event: 'Community Leadership Seminar', date: 'March 25, 2026' }
    const base = changePage(defaultDesign(), page)
    const design = { ...base, fields: base.fields.map((f) => (f.kind === 'event' || f.kind === 'date' ? { ...f, text: words[f.kind] } : f)) }
    return TEMPLATE_IDS.map((id) => ({
      id, picture: <Preview class="thumb" design={applyTemplate(design, id)} who={{ name: 'Maria Santos', role: 'participant', number: '' }} fonts={fonts} backgroundUrl="" />,
    }))
  }, [mode, page.paper, page.landscape, fonts])
  return (
    <>
    <div class="switch" role="group" aria-label="Kind of template">
      <button aria-pressed={mode === 'ready'} onClick={() => setMode('ready')}>Ready-made</button>
      <button aria-pressed={mode === 'style'} onClick={() => setMode('style')}>Style only</button>
    </div>
    <p class="muted">{mode === 'ready'
      ? 'Wording, fields and signature lines are already in place. Picking one replaces what is on the certificate, but keeps your details, pictures and signers.'
      : 'Changes the artwork, colors and fonts. Your words, pictures and elements stay. Click one, or drag it onto the certificate.'}</p>
    <div class="chips" role="group" aria-label="Category">
      {[...CATEGORIES, 'All' as const].map((c) => <button key={c} aria-pressed={c === category} onClick={() => setCategory(c)}>{c}</button>)}
    </div>
    <div class="templates" role="group" aria-label="Templates">
      {ready.filter(({ id }) => category === 'All' || (EXAMPLES[id].for as Category[]).includes(category)).map(({ id, picture }) => (
        <DragButton key={id} onPick={() => onExample(id)}>
          <span aria-hidden="true">{picture}</span>
          {EXAMPLES[id].label}
        </DragButton>
      ))}
      {samples.filter(({ id }) => category === 'All' || TEMPLATES[id].for.includes(category)).map(({ id, picture }) => (
        <DragButton key={id} aria-pressed={id === current} onPick={() => onPick(id)}>
          <span aria-hidden="true">{picture}</span>
          {TEMPLATES[id].label}
        </DragButton>
      ))}
    </div>
    </>
  )
}
