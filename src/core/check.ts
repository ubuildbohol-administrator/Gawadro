import type { Attendee } from './names'
import { fieldText, layoutText, lineScale, pageSize, recipientOf, SAMPLE_LINES, tokenKey, tokensIn, type Design, type Field, type FontId, type FontMetrics, type Recipient, type TextLayout } from './design'

export interface Fit {
  layout: TextLayout
  /** Text width at full size / box width. Above 1 means it had to shrink. */
  ratio: number
  missing: string[]
  offPage: boolean
}
export interface NameFit extends Fit {
  attendee: Attendee
}

export function fitField(design: Design, field: Field, who: Recipient, metrics: FontMetrics): Fit {
  const text = fieldText(field, who)
  const layout = layoutText(text, field, metrics)
  const page = pageSize(design.page)
  const widest = Math.max(...text.split('\n').map((l, i) => metrics.width(l) * lineScale(field, i)))
  return {
    layout,
    ratio: (widest * field.size) / field.width,
    missing: metrics.missing(text),
    offPage:
      text.trim() !== '' &&
      layout.lines.some(
        (l) => l.x < 0 || l.x + metrics.width(l.text) * l.size > page.width || l.y - l.size * 0.7 < 0 || l.y > page.height,
      ),
  }
}

/** Every included name, longest printed width first. */
export function fitNames(design: Design, attendees: Attendee[], metrics: Record<FontId, FontMetrics>): NameFit[] {
  const field = design.fields.find((f) => f.kind === 'name')!
  return attendees
    .filter((a) => a.include)
    .map((attendee) => ({ attendee, ...fitField(design, field, recipientOf(design, attendee), metrics[field.font]) }))
    .sort((a, b) => b.ratio - a.ratio)
}

/** What is wrong with one text, over everyone who gets it. */
export interface TextCheck {
  /** Different texts it prints. More than one means it changes from person to person. */
  versions: number
  empty: Recipient[]
  overflow: Recipient[]
  offPage: Recipient[]
  missing: string[]
  sample: boolean
  /** Placeholders without a value, and who that leaves with a gap. */
  blank: { name: string; people: Recipient[] }[]
  /** Text in braces that is not a placeholder, so it prints as typed. */
  unknown: string[]
}

export function checkText(design: Design, field: Field, people: Recipient[], metrics: FontMetrics): TextCheck {
  const groups = new Map<string, Recipient[]>()
  for (const who of people) {
    const text = fieldText(field, who)
    const same = groups.get(text)
    if (same) same.push(who)
    else groups.set(text, [who])
  }
  const result: TextCheck = { versions: groups.size, empty: [], overflow: [], offPage: [], missing: [], sample: false, blank: [], unknown: [] }
  const missing = new Set<string>()
  for (const [text, same] of groups) {
    if (!text.trim()) {
      result.empty.push(...same)
      continue
    }
    const fit = fitField(design, field, same[0]!, metrics)
    if (fit.layout.overflow) result.overflow.push(...same)
    if (fit.offPage) result.offPage.push(...same)
    fit.missing.forEach((ch) => missing.add(ch))
    if (text.split('\n').some((l) => SAMPLE_LINES.includes(l.trim()))) result.sample = true
  }
  result.missing = [...missing]
  if (field.kind === 'name' || field.kind === 'number') return result
  for (const key of new Set(people.flatMap((who) => tokensIn(field.byRole[who.role] ?? field.text)))) {
    const using = people.filter((who) => tokensIn(field.byRole[who.role] ?? field.text).includes(key))
    if (!using.some((who) => who.values && Object.hasOwn(who.values, key))) {
      result.unknown.push(key)
      continue
    }
    const gap = using.filter((who) => !who.values![key]!.trim())
    if (gap.length) result.blank.push({ name: design.placeholders.find((p) => tokenKey(p.name) === key)?.name ?? key[0]!.toUpperCase() + key.slice(1), people: gap })
  }
  return result
}
