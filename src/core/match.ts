// Compares two records. Nothing here changes a record; it only decides how alike two of them are.
import { compareKey } from './names'

export type FileId = 'r' | 'a' | 'e' // registration, attendance, evaluation

export interface Rec {
  /** File letter + row number, e.g. "a12". */
  id: string
  row: number
  name: string
  email: string
  time: string
  /** Every cell, for the evaluation file only. The other files keep just name and email. */
  cells: string[]
}

export interface NameInfo {
  key: string
  first: string
  middle: string[]
  last: string
  suffix: string
  /** For the typing-slip check: letters without spaces, words in alphabetical order, and which letters occur. */
  compact: string
  sorted: string
  letters: number
}

const SUFFIXES: Record<string, string> = {
  jr: 'jr', junior: 'jr', sr: 'sr', senior: 'sr', ii: 'ii', '2nd': 'ii', iii: 'iii', '3rd': 'iii', iv: 'iv', v: 'v', vi: 'vi', vii: 'vii', viii: 'viii',
}

export function parseName(name: string): NameInfo | null {
  let suffix = ''
  const split = (text: string) => {
    const words = compareKey(text).split(' ').filter(Boolean)
    // "Juan Jr. Cruz" happens when "Juan Jr." is typed in the first-name column. A lone "v" may be a middle initial.
    const at = words.findIndex((w, i) => i > 0 && Object.hasOwn(SUFFIXES, w) && (w !== 'v' || (i === words.length - 1 && i > 1)))
    if (at > 0) suffix = SUFFIXES[words.splice(at, 1)[0]!]!
    return words
  }
  const key = split(name).join(' ')
  if (!key) return null
  // For parts, a surname is one unit: "dela Cruz" is not "Cruz", and "Reyes-Santos" is not "Santos".
  const parts: string[] = []
  let particle = ''
  for (const w of split(name.replace(/[-\u2010-\u2015]/g, ''))) {
    if (/^(de|del|dela|delas|delos)$/.test(w)) particle += w
    else {
      parts.push(particle + w)
      particle = ''
    }
  }
  if (particle) parts.push(particle)
  const compact = key.replace(/ /g, '')
  let letters = 0
  for (let i = 0; i < compact.length; i++) letters |= 1 << (compact.charCodeAt(i) % 32)
  return { key, first: parts[0]!, middle: parts.slice(1, -1), last: parts.at(-1)!, suffix, compact, sorted: key.split(' ').sort().join(' '), letters }
}

const initialOf = (a: string, b: string) => a === b || (a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b))

/**
 * same:      compatible. First name and surname are equal. Middle names may be missing or shortened to an initial, but not contradict.
 * suffix:    compatible, but only one side has Jr., Sr., III...
 * conflict:  compatible except for different suffixes. Never the same person.
 */
export function compareNames(a: NameInfo | null, b: NameInfo | null): 'same' | 'suffix' | 'conflict' | 'different' | 'missing' {
  if (!a || !b) return 'missing'
  if (a.key !== b.key) {
    if (a.first !== b.first || a.last !== b.last) return 'different'
    const [short, long] = a.middle.length <= b.middle.length ? [a.middle, b.middle] : [b.middle, a.middle]
    let from = 0
    for (const m of short) {
      const at = long.findIndex((l, i) => i >= from && initialOf(m, l))
      if (at < 0) return 'different'
      from = at + 1
    }
  }
  if (a.suffix === b.suffix) return 'same'
  return a.suffix && b.suffix ? 'conflict' : 'suffix'
}

/** Typing slips and swapped word order. Only ever used to make a suggestion. */
export function similarNames(a: NameInfo | null, b: NameInfo | null): boolean {
  if (!a || !b || (a.suffix && b.suffix && a.suffix !== b.suffix)) return false
  if (a.sorted === b.sorted) return true
  const shortest = Math.min(a.compact.length, b.compact.length)
  const max = shortest >= 10 ? 2 : 1
  if (shortest < 5 || Math.abs(a.compact.length - b.compact.length) > max) return false
  // One edit changes at most two entries in the set of letters. This rules out nearly every pair cheaply.
  let differing = 0
  for (let bits = a.letters ^ b.letters; bits; bits &= bits - 1) if (++differing > 2 * max) return false
  return withinEdits(a.compact, b.compact, max)
}

function withinEdits(a: string, b: string, max: number): boolean {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    if (Math.min(...next) > max) return false
    row = next
  }
  return row[b.length]! <= max
}

/** Trimmed and lowercased only. Dots and plus tags stay. "n/a" and the like are not an email. */
export function emailKey(email: string): string {
  const e = email.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+$/.test(e) ? e : ''
}

export type Why = 'emailName' | 'suffix' | 'noName' | 'sharedEmail' | 'sameName' | 'nameSuffix' | 'similar'
const STRENGTH: Why[] = ['emailName', 'suffix', 'noName', 'sharedEmail', 'sameName', 'nameSuffix', 'similar']

const cache = new WeakMap<Rec, { name: NameInfo | null; email: string }>()
export function info(rec: Rec) {
  let i = cache.get(rec)
  if (!i) cache.set(rec, (i = { name: parseName(rec.name), email: emailKey(rec.email) }))
  return i
}

/** Strongest reason that any record of one group matches any record of the other. */
export function whyMatch(as: Rec[], bs: Rec[]): Why | null {
  let best: Why | null = null
  for (const a of as) {
    for (const b of bs) {
      const [x, y] = [info(a), info(b)]
      const names = compareNames(x.name, y.name)
      let why: Why | null
      if (x.email && x.email === y.email) {
        why = names === 'same' ? 'emailName' : names === 'suffix' ? 'suffix' : names === 'missing' ? 'noName' : 'sharedEmail'
      } else why = names === 'same' ? 'sameName' : names === 'suffix' ? 'nameSuffix' : null
      if (why && (!best || STRENGTH.indexOf(why) < STRENGTH.indexOf(best))) best = why
    }
  }
  return best
}
