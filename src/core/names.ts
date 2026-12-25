// Name clean-up. Everything here only *proposes* text; the UI always keeps the original.

const PARTICLES = new Set(['de', 'del', 'dela', 'delas', 'delos'])
const ROMAN = /^(ii|iii|iv|vi|vii|viii|ix)$/i
const SUFFIX = /^(jr|sr|ii|iii|iv|v|vi|vii|viii|ix)\.?$/i
// "MA" is left out on purpose: it is far more often "Maria" than a degree.
const CREDENTIALS = new Set(
  'MD RN RM LPT CPA MBA PHD EDD JD DDS DMD DVM RMT RPH RPM RND RCRIM RSW MAED MSC MPA MPH ENGR ESQ'.split(' '),
)

const isUpper = (s: string) => /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s)
const letters = (s: string) => s.replace(/[^\p{L}]/gu, '')

/** Trims, collapses spaces, removes invisible characters, and joins split accents (n + ~ = ñ). */
export function cleanSpaces(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
    .replace(/[\s\u0000-\u001F\u007F]+/g, ' ')
    .replace(/ +,/g, ',')
    .trim()
}

function titleWord(word: string): string {
  return word
    .toLowerCase()
    .replace(/(^|[-.'’(])(\p{L})/gu, (_, before: string, ch: string) => before + ch.toUpperCase())
    .replace(/(^|-)Mc(\p{L})/gu, (_, before: string, ch: string) => before + 'Mc' + ch.toUpperCase())
    .replace(/-(De|Del|Dela|Delas|Delos)$/, (m) => m.toLowerCase()) // "Cruz-de Leon"
}

function caseWord(word: string, i: number, words: string[], wholeNameOneCase: boolean): string {
  const bare = letters(word)
  const lower = bare.toLowerCase()
  const prev = i > 0 ? letters(words[i - 1]!).toLowerCase() : ''
  if (i > 0 && i === words.length - 1 && ROMAN.test(bare)) return word.toUpperCase()
  if (!wholeNameOneCase && !isUpper(word)) return word // already mixed case: respect the spelling
  if (i > 0 && (PARTICLES.has(lower) || (prev === 'de' && /^(la|las|los)$/.test(lower)))) return word.toLowerCase()
  // Initials such as "JP" or "MJ" have no vowel; "SY", "GO" and "NG" are surnames.
  if (bare.length === 2 && isUpper(word) && !/[aeiouy]/i.test(bare) && !/^(ng|jr|sr)$/i.test(bare)) return word
  if (!wholeNameOneCase && bare.length === 2 && !/^(ma|jr|sr)$/i.test(bare)) return word
  return titleWord(word)
}

const isSuffix = (s: string) => SUFFIX.test(s.trim())
const isCredential = (s: string) => s.split(' ').every((w) => CREDENTIALS.has(letters(w).toUpperCase()))

/** Proposed certificate spelling. Only touches casing of ALL CAPS / all lowercase text. */
export function fixName(raw: string): string {
  const clean = cleanSpaces(raw).replace(/^(ma\.)(?=\p{L})/iu, '$1 ')
  const oneCase = isUpper(clean) ? letters(clean).length > 1 : /\p{Ll}/u.test(clean) && !/\p{Lu}/u.test(clean)
  return clean
    // "Pedro Jr." typed in the first-name column: "Pedro Jr. Santos" -> "Pedro Santos Jr."
    .replace(/^([^,]+?) ([js]r\.?) ([^,]+)/i, '$1 $3 $2')
    .split(/, */)
    .map((segment, s) => {
      if (s > 0 && isCredential(segment)) return segment
      // A suffix that is a segment of its own ("Cruz, III") has no word before it.
      if (s > 0 && ROMAN.test(letters(segment))) return segment.toUpperCase()
      return segment
        .split(' ')
        .map((w, i, words) => caseWord(w, i, words, oneCase))
        .join(' ')
    })
    .join(', ')
}

/** "Dela Cruz, Juan" -> "Juan Dela Cruz". Returns null when the comma means something else. */
export function flipLastFirst(name: string): string | null {
  const parts = cleanSpaces(name).split(/, */).filter(Boolean)
  const last = parts.shift()
  const first = parts.shift()
  if (!last || !first || isSuffix(first) || isCredential(first)) return null
  // Anything after "Last, First" must be a suffix or degree, otherwise the order is a guess.
  if (!parts.every((p) => isSuffix(p) || isCredential(p))) return null
  const suffixes = parts.filter(isSuffix)
  const degrees = parts.filter((p) => !isSuffix(p))
  // "Cruz, Juan Jr." -> the suffix belongs after the surname. "V" alone is an initial, not a suffix.
  const firstWords = first.split(' ')
  if (firstWords.length > 1 && isSuffix(firstWords.at(-1)!) && !/^v\.?$/i.test(firstWords.at(-1)!)) {
    suffixes.unshift(firstWords.pop()!)
  }
  return [[...firstWords, last, ...suffixes].join(' '), ...degrees].join(', ')
}

/** Comparison key only. Never shown or printed. */
export function compareKey(name: string): string {
  return (flipLastFirst(name) ?? cleanSpaces(name))
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\bma\b/g, 'maria')
    .replace(/\bde (la|las|los)\b/g, 'de$1')
}

/** Text that was saved in one encoding and opened in another, e.g. "PeÃ±a". */
export const looksGarbled = (name: string) => /Ã[^\p{L}\s]|Â[\u0080-\u00BF]|\uFFFD/u.test(name)

export const ROLES = ['participant', 'speaker', 'organizer', 'winner'] as const
export type Role = (typeof ROLES)[number]

export interface Attendee {
  id: number
  /** Where it came from, e.g. "Row 12". */
  source: string
  /** Exactly what was imported. Never modified. */
  original: string
  /** What will be printed. */
  name: string
  include: boolean
  /** Attendance record this came from, when the list was built from the eligibility check. */
  link: string | null
  role: Role
  /** Certificate number. Given once and then kept, so issued certificates never change number. */
  number: number | null
  /** This person's own values for placeholders, by placeholder name. */
  extra: Record<string, string>
}

export function makeAttendee(id: number, original: string, source: string): Attendee {
  return { id, source, original, name: fixName(original), include: true, link: null, role: 'participant', number: null, extra: {} }
}

export type NameIssue =
  | { kind: 'missing' }
  | { kind: 'garbled' }
  | { kind: 'lastFirst'; suggestion: string }
  | { kind: 'duplicate'; others: string[] }

/** Flags for every record. Duplicates are only counted among included records. */
export function findIssues(list: Attendee[]): Map<number, NameIssue[]> {
  const groups = new Map<string, Attendee[]>()
  for (const a of list) {
    const key = a.include && compareKey(a.name)
    if (!key) continue
    const group = groups.get(key)
    if (group) group.push(a)
    else groups.set(key, [a])
  }
  const result = new Map<number, NameIssue[]>()
  for (const a of list) {
    const issues: NameIssue[] = []
    if (!a.name.trim()) issues.push({ kind: 'missing' })
    if (looksGarbled(a.name)) issues.push({ kind: 'garbled' })
    const suggestion = suggestFlip(a)
    if (suggestion) issues.push({ kind: 'lastFirst', suggestion })
    const same = a.include ? (groups.get(compareKey(a.name)) ?? []) : []
    if (same.length > 1) issues.push({ kind: 'duplicate', others: same.filter((o) => o !== a).map((o) => o.source) })
    if (issues.length) result.set(a.id, issues)
  }
  return result
}

/** Flip from the original when unedited, so "DELA CRUZ, JUAN" becomes "Juan dela Cruz". */
export function suggestFlip(a: Attendee): string | null {
  const flipped = flipLastFirst(a.name === fixName(a.original) ? a.original : a.name)
  return flipped === null ? null : fixName(flipped)
}
