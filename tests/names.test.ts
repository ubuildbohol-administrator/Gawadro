import { describe, expect, it, test } from 'vitest'
import { compareKey, findIssues, fixName, flipLastFirst, looksGarbled, makeAttendee, suggestFlip } from '../src/core/names'

describe('fixName', () => {
  test.each([
    ['  Juan   dela  Cruz ', 'Juan dela Cruz'],
    ['JUAN DELA CRUZ', 'Juan dela Cruz'],
    ['juan dela cruz', 'Juan dela Cruz'],
    ['ROSA DE LOS SANTOS', 'Rosa de los Santos'],
    ['PEDRO DE LA PEÑA', 'Pedro de la Peña'],
    ['ANA DEL ROSARIO', 'Ana del Rosario'],
    ['MA. TERESA DELOS REYES', 'Ma. Teresa delos Reyes'],
    ['MA.TERESA CRUZ', 'Ma. Teresa Cruz'],
    ['MA TERESA CRUZ', 'Ma Teresa Cruz'],
    ['NIÑO MUÑOZ', 'Niño Muñoz'],
    ['ÑEZ ÑANDO', 'Ñez Ñando'],
    ['PEDRO SANTOS JR.', 'Pedro Santos Jr.'],
    ['PEDRO SANTOS SR', 'Pedro Santos Sr'],
    ['PEDRO SANTOS III', 'Pedro Santos III'],
    ['pedro santos iii', 'Pedro Santos III'],
    ['PEDRO SANTOS, IV', 'Pedro Santos, IV'],
    ['VI NGUYEN', 'Vi Nguyen'],
    ['LIZA SANTOS-REYES', 'Liza Santos-Reyes'],
    ['LIZA CRUZ-DE LEON', 'Liza Cruz-de Leon'],
    ["SEAN O'BRIEN", "Sean O'Brien"],
    ['JOHN MCDONALD', 'John McDonald'],
    ['J.P. RIZAL', 'J.P. Rizal'],
    ['JP SANTOS', 'JP Santos'],
    ['HENRY SY', 'Henry Sy'],
    ['ANA NG', 'Ana Ng'],
    ['ANA CRUZ, MD', 'Ana Cruz, MD'],
    ['Juan DELA CRUZ', 'Juan dela Cruz'],
    ['Juan Dela Cruz', 'Juan Dela Cruz'], // mixed case is a deliberate spelling
    ['JR Santos', 'Jr Santos'],
    ['PEDRO JR. SANTOS', 'Pedro Santos Jr.'],
    ['Pedro Jr. dela Cruz, MD', 'Pedro dela Cruz Jr., MD'],
    ['Sr. Maria Santos', 'Sr. Maria Santos'], // a religious sister
    ['Cruz, Pedro Jr. Reyes', 'Cruz, Pedro Jr. Reyes'],
    ['Ana Cruz, LPT', 'Ana Cruz, LPT'],
    ['Pen\u0303a', 'Peña'],
    ['Juan\u00a0Cruz\u200b', 'Juan Cruz'],
    ['', ''],
  ])('%j -> %j', (raw, expected) => expect(fixName(raw)).toBe(expected))

  it('gives the same answer when run twice', () => {
    for (const n of ['JUAN DELA CRUZ JR.', 'MA.TERESA CRUZ-DE LEON', 'JP SY III']) expect(fixName(fixName(n))).toBe(fixName(n))
  })
})

test.each([
  ['Dela Cruz, Juan', 'Juan Dela Cruz'],
  ['Cruz, Juan Jr.', 'Juan Cruz Jr.'],
  ['Cruz, Juan, III', 'Juan Cruz III'],
  ['Cruz, Juan V.', 'Juan V. Cruz'],
  ['Cruz, Ana, MD', 'Ana Cruz, MD'],
  ['Juan Cruz, Jr.', null],
  ['Ana Cruz, MD', null],
  ['Juan Cruz', null],
  ['Cruz, Juan, Manila', null],
])('flipLastFirst(%j) = %j', (a, b) => expect(flipLastFirst(a)).toBe(b))

test('flipping an ALL CAPS original restores particle casing', () => {
  expect(suggestFlip(makeAttendee(1, 'DELA CRUZ, JUAN', 'row 2'))).toBe('Juan dela Cruz')
})

test('compareKey treats spelling variants alike but keeps suffixes apart', () => {
  expect(compareKey('Dela Cruz, Juan')).toBe(compareKey('JUAN DE LA CRUZ'))
  expect(compareKey('Ma. Teresa Peña')).toBe(compareKey('Maria Teresa Pena'))
  expect(compareKey('Pedro Santos Jr.')).not.toBe(compareKey('Pedro Santos Sr.'))
  expect(compareKey('Pedro Santos Jr.')).not.toBe(compareKey('Pedro Santos'))
})

test('duplicates are flagged on every copy and never removed', () => {
  const list = ['Ana Reyes', 'ANA REYES', 'Pedro Santos Jr.', 'Pedro Santos Sr.', ' '].map((n, i) => makeAttendee(i, n, `row ${i + 1}`))
  const issues = findIssues(list)
  expect(list).toHaveLength(5)
  expect(issues.get(0)).toEqual([{ kind: 'duplicate', others: ['row 2'] }])
  expect(issues.get(1)).toEqual([{ kind: 'duplicate', others: ['row 1'] }])
  expect(issues.has(2)).toBe(false)
  expect(issues.get(4)).toEqual([{ kind: 'missing' }])
  list[1]!.include = false
  expect(findIssues(list).has(0)).toBe(false)
})

test('looksGarbled catches bad encodings, not real names', () => {
  expect(looksGarbled('PeÃ±a')).toBe(true)
  expect(looksGarbled('NIÃ‘O')).toBe(true)
  expect(looksGarbled('Pe\uFFFDa')).toBe(true)
  expect(looksGarbled('JOÃO Peña')).toBe(false)
})
