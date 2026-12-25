import { layersOf, SAMPLE_LINES, tokenKey, tokenNames, type Design, type Field } from '../core/design'
import { ART_LABELS } from '../pdf/templates'

/** Plain names for the values the app fills in, by placeholder key. */
const FILLED: Record<string, string> = { name: 'Attendee name', event: 'Event title', date: 'Date', role: 'Role', number: 'Certificate number' }
export const filledLabel = (name: string) => FILLED[tokenKey(name)] ?? name

/** The placeholder a text consists of, when there is nothing else in it. */
export const onlyToken = (text: string) => {
  const [name, ...more] = tokenNames(text)
  return name && !more.length && /^\{[^{}]*\}$/.test(text.trim()) ? name : null
}

const isSigner = (f: Field) => f.kind === 'text' && f.rule

function textName(f: Field): string {
  if (f.kind !== 'text') return FILLED[f.kind]!
  const token = onlyToken(f.text)
  if (token) return filledLabel(token)
  const lines = f.text.split('\n').map((l) => l.trim()).filter(Boolean)
  if (isSigner(f)) {
    // Until a name is typed, the position tells the signers apart.
    const who = lines.find((l) => !SAMPLE_LINES.includes(l))
    return who ? `Signer: ${who}` : 'Signer'
  }
  const words = (lines[0] ?? '').replace(/[{}]/g, '')
  if (!words) return 'Empty text'
  return `“${words.length > 34 ? `${words.slice(0, 34).replace(/\s+\S*$/, '')}…` : words}”`
}

export type Group = 'Filled in for you' | 'Your words' | 'Signatures and pictures' | 'Shapes and symbols' | 'Hidden, does not print'
export interface Named {
  id: string
  name: string
  group: Group
}

/** Everything on the certificate with a name people recognize. Items that would read the same are numbered. */
export function nameItems(design: Design): Named[] {
  const layers = new Map(layersOf(design).map((l) => [l.id, l]))
  const items = [
    ...design.fields.map((f) => ({ id: f.id, name: textName(f), group: (isSigner(f) ? 'Signatures and pictures' : f.kind !== 'text' || onlyToken(f.text) ? 'Filled in for you' : 'Your words') as Group })),
    ...design.signatures.map((s) => ({ id: s.id, name: s.fileName, group: 'Signatures and pictures' as Group })),
    ...design.art.map((a) => ({ id: a.id, name: ART_LABELS[a.kind], group: (a.kind === 'slot' ? 'Signatures and pictures' : 'Shapes and symbols') as Group })),
  ].map((i) => {
    const layer = layers.get(i.id)!
    return { ...i, name: layer.name || i.name, group: layer.hidden ? ('Hidden, does not print' as Group) : i.group }
  })
  const key = (i: Named) => `${i.group.startsWith('Hidden')}|${i.name}`
  const total = new Map<string, number>()
  for (const i of items) total.set(key(i), (total.get(key(i)) ?? 0) + 1)
  const seen = new Map<string, number>()
  return items.map((i) => {
    if (total.get(key(i)) === 1) return i
    const n = (seen.get(key(i)) ?? 0) + 1
    seen.set(key(i), n)
    return { ...i, name: `${i.name} ${n}` }
  })
}
export const GROUPS: Group[] = ['Filled in for you', 'Your words', 'Signatures and pictures', 'Shapes and symbols', 'Hidden, does not print']
export const itemNames = (design: Design) => new Map(nameItems(design).map((i) => [i.id, i.name]))
